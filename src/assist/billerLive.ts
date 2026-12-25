import { ApiError, request } from '../api/client'
import { audioDevice } from './audio'
import type { BillerItems, BillerLink } from './billerItems'
import { liveUrl } from './liveUrl'
import { ContractError, readLiveMessage, readSessionReply, type LiveFromClient, type SessionReply, type SessionRequest } from './v3'

/** One open connection to the Biller server. Tests play a script through this. */
export interface LiveSocket {
  send(message: string): void
  sound(pcm: ArrayBuffer): void
  /** Bytes not sent yet. */
  backlog(): number
  close(): void
}
export interface LiveHandlers { open(): void; message(data: unknown): void; closed(): void }

/** The microphone: 16 kHz mono PCM, never written to storage. */
export interface BillerMic {
  start(sound: (pcm: ArrayBuffer) => void, lost: () => void): Promise<void>
  chime(): void
  stop(): void
}

function openWebSocket(url: string, on: LiveHandlers): LiveSocket {
  const socket = new WebSocket(url)
  socket.binaryType = 'arraybuffer'
  socket.onopen = on.open
  socket.onmessage = event => on.message(event.data)
  socket.onclose = socket.onerror = on.closed
  return {
    send: message => socket.send(message),
    sound: pcm => socket.send(pcm),
    backlog: () => socket.bufferedAmount,
    close: () => socket.close(),
  }
}

class Unsupported extends Error {}
function browserMic(): BillerMic {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw new Unsupported()
  const controller = new AbortController()
  let lost = () => {}
  // Made during the click, while the browser still allows sound.
  const device = audioDevice(controller.signal, () => lost())
  return {
    async start(sound, onLost) {
      lost = onLost
      await device.prepare()
      device.capture(sound)
    },
    chime: () => device.chime(),
    stop: () => controller.abort(),
  }
}

/** What the live session needs from the browser. Tests replace these two. */
export const billerDevices: { socket: (url: string, on: LiveHandlers) => LiveSocket; mic: () => BillerMic } = { socket: openWebSocket, mic: browserMic }

export type BillerPhase = 'connecting' | 'listening' | 'reconnecting' | 'stopping' | 'off'
/** Why the mic is off. `offline`: the connection could not be restored. `interrupted`: the browser
 *  or another app took the microphone. */
export type BillerEnd = 'user' | 'silence' | 'limit' | 'access_changed' | 'replaced' | 'offline' | 'permission' | 'unsupported' | 'interrupted' | 'failed'
export interface BillerStop { end: BillerEnd; code?: string }
export interface BillerView { phase: BillerPhase; transcript: string; warning: number | null }

const HELD_BYTES = 8 * 32_000
const READY_MS = 10_000
const WINDOW_MS = 30_000
/** A connection this long was a good one, so the next loss starts afresh. */
const GOOD_MS = 10_000
const LAST_WORDS_MS = 5_000
/** Tickets last 30 seconds. Answering the browser's microphone question can take longer. */
const TICKET_MS = 20_000
const RETRY_MS = [300, 2_000, 5_000]
const MAX_MESSAGE = 256_000

/** The live session of Storely Biller. The mic stays open for the whole bill; nothing the bill
 *  does ever pauses it. Create it inside the click, then call `run` once. */
export class BillerLive {
  private view: BillerView = { phase: 'connecting', transcript: '', warning: null }
  private readonly mic: BillerMic
  private held: ArrayBuffer[] = []
  private heldBytes = 0
  private hold = true
  private ready = false
  private wasReady = false
  private micOff = false
  private socket: LiveSocket | null = null
  private finish: ((stop: BillerStop | null) => void) | null = null
  private cancelled: BillerStop | null = null
  private cancel!: (stop: BillerStop) => void
  private readonly cancelling = new Promise<BillerStop>(resolve => { this.cancel = resolve })
  private lastWords: ReturnType<typeof setTimeout> | undefined
  private readonly options: {
    base: string
    languages: SessionRequest['languages']
    items: BillerItems
    show: (view: BillerView) => void
  }

  constructor(options: BillerLive['options']) {
    this.options = options
    this.mic = billerDevices.mic()
  }

  /** Runs until the mic is off, and says why. */
  async run(): Promise<BillerStop> {
    let stop: BillerStop
    try {
      stop = await this.session()
    } catch (error) {
      stop = error instanceof ApiError ? { end: 'failed', code: error.code } : { end: 'failed' }
    }
    clearTimeout(this.lastWords)
    this.closeMic()
    await this.options.items.settled()
    this.update({ phase: 'off', transcript: '', warning: null })
    return stop
  }

  /** Turns the mic off. Items already spoken may still arrive for a moment. */
  stop() {
    if (this.view.phase === 'stopping' || this.view.phase === 'off') return
    this.closeMic()
    if (!this.ready) return this.abort()
    this.update({ phase: 'stopping' })
    this.send({ type: 'mic.stop' })
    this.lastWords = setTimeout(() => this.abort(), LAST_WORDS_MS)
  }

  /** Ends at once, for example when the page is left. */
  abort(end: BillerEnd = 'user') {
    this.cancelled ??= { end }
    this.closeMic()
    this.cancel(this.cancelled)
    this.finish?.(this.cancelled)
  }

  chime() { this.mic.chime() }

  private async session(): Promise<BillerStop> {
    // The server refuses here when no time is left, before the mic opens.
    let grant: SessionReply | undefined = await this.ticket(READY_MS)
    if (this.cancelled) return this.cancelled
    if (grant.seconds_left === 0) return { end: 'limit' }
    const asked = performance.now()
    try {
      await this.mic.start(pcm => this.sound(pcm), () => this.abort('interrupted'))
    } catch (error) {
      if (this.cancelled) return this.cancelled
      return { end: error instanceof DOMException && error.name === 'NotAllowedError' ? 'permission' : 'unsupported' }
    }
    if (performance.now() - asked > TICKET_MS) grant = undefined
    let tries = 0
    let lostAt: number | null = null
    for (;;) {
      if (this.cancelled) return this.cancelled
      const left = lostAt === null ? READY_MS : WINDOW_MS - (performance.now() - lostAt)
      let failure: unknown
      let openMs = 0
      try {
        const result = await this.connect(Math.min(left, READY_MS), grant)
        if (result.stop) return result.stop
        openMs = result.openMs
      } catch (error) {
        // Refused, not lost: asking again cannot help. Too fast, or a timeout, can.
        if (error instanceof ContractError) throw error
        if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408 && !(this.wasReady && error.code === 'ai_throttled')) throw error
        failure = error
      }
      grant = undefined
      if (this.cancelled) return this.cancelled
      if (this.view.phase === 'stopping') return { end: 'user' }
      if (!this.wasReady) return { end: 'offline', ...(failure instanceof ApiError ? { code: failure.code } : {}) }
      if (openMs >= GOOD_MS) { tries = 0; lostAt = null }
      lostAt ??= performance.now()
      if (tries >= RETRY_MS.length || performance.now() - lostAt >= WINDOW_MS) return { end: 'offline' }
      // Sound from the gap is not sent, and a connection never replays old sound.
      this.hold = false
      this.release()
      this.update({ phase: 'reconnecting', transcript: '' })
      const wait = RETRY_MS[tries++]!
      const stopped = await Promise.race([new Promise<null>(resolve => setTimeout(() => resolve(null), wait)), this.cancelling])
      if (stopped) return stopped
    }
  }

  private async ticket(timeoutMs: number) {
    const body: SessionRequest = { v: 3, agent: 'biller', request_key: crypto.randomUUID(), languages: this.options.languages }
    return readSessionReply(await request<unknown>('POST', this.options.base + '/sessions', { body, timeoutMs }))
  }

  /** One connection. Without a `stop` it was lost, and may be opened again. */
  private async connect(most: number, granted?: SessionReply): Promise<{ stop: BillerStop | null; openMs: number }> {
    const { items } = this.options
    // The bill sent below must include what the last connection asked for.
    await items.settled()
    const grant = granted ?? await this.ticket(most)
    if (this.cancelled) return { stop: this.cancelled, openMs: 0 }
    let link: BillerLink | null = null
    let socket: LiveSocket | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let readyAt: number | null = null
    try {
      const stop = await new Promise<BillerStop | null>((resolve, reject) => {
        this.finish = resolve
        timer = setTimeout(() => resolve(null), most)
        const early: LiveFromClient[] = []
        let over = false
        const guard = (work: () => void) => { if (!over) try { work() } catch (error) { over = true; reject(error) } }
        socket = this.socket = billerDevices.socket(liveUrl(this.options.base), {
          open: () => guard(() => {
            this.send({ type: 'auth', v: 3, session_id: grant.session_id, ticket: grant.ticket })
            link = items.open(message => { if (this.ready) this.send(message); else early.push(message) })
            this.send(items.state())
          }),
          closed: () => { over = true; resolve(null) },
          message: data => guard(() => {
            if (typeof data !== 'string' || data.length > MAX_MESSAGE) throw new ContractError('Unexpected voice message from the server.')
            const message = readLiveMessage(JSON.parse(data))
            if (message.type === 'session.ended') {
              over = true
              return resolve(message.reason === 'provider_lost' ? null : message.reason === 'error' ? { end: 'failed', code: message.code } : { end: message.reason })
            }
            if ((message.type === 'session.ready') === this.ready || !link) throw new ContractError('Unexpected order of voice messages.')
            if (message.type === 'session.ready') {
              clearTimeout(timer)
              readyAt = performance.now()
              this.ready = this.wasReady = true
              for (const waiting of early) this.send(waiting)
              for (const pcm of this.held) this.socket!.sound(pcm)
              this.hold = false
              this.release()
              this.update({ phase: 'listening' })
            } else if (message.type === 'tool.call') items.receive(link, message)
            // For display only: nothing acts on these words.
            else if (message.type === 'transcript') this.update({ transcript: message.text })
            else this.update({ warning: message.seconds_left })
          }),
        })
      })
      return { stop, openMs: readyAt === null ? 0 : performance.now() - readyAt }
    } finally {
      clearTimeout(timer)
      this.finish = null
      this.ready = false
      this.socket = null
      items.close(link)
      ;(socket as LiveSocket | null)?.close()
    }
  }

  private send(message: LiveFromClient) { this.socket?.send(JSON.stringify(message)) }

  private sound(pcm: ArrayBuffer) {
    if (this.micOff || pcm.byteLength < 2 || pcm.byteLength > 8192 || pcm.byteLength % 2) return
    if (this.ready && this.socket) {
      // Too much waiting to be sent means the network is gone.
      if (this.socket.backlog() > HELD_BYTES) this.finish?.(null)
      else this.socket.sound(pcm)
    } else if (this.hold) {
      this.held.push(pcm)
      this.heldBytes += pcm.byteLength
      while (this.heldBytes > HELD_BYTES) this.heldBytes -= this.held.shift()!.byteLength
    }
  }

  private release() { this.held = []; this.heldBytes = 0 }

  private closeMic() {
    if (this.micOff) return
    this.micOff = true
    this.release()
    this.mic.stop()
  }

  private update(change: Partial<BillerView>) {
    this.view = { ...this.view, ...change }
    this.options.show(this.view)
  }
}
