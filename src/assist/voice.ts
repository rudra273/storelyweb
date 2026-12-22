import { request } from '../api/client'
import { audioDevice, samples } from './audio'
import type { Events, Session, Ticket, Turn } from './contract'

export type VoiceTurn = Pick<Turn, 'turn_id' | 'base_revision' | 'previous_revision'>
export type VoiceState = 'Connecting' | 'Listening' | 'Processing' | 'Replying'
type Options = {
  base: string
  open: () => Promise<Session>
  turn: () => VoiceTurn
  update: (state: VoiceState, transcript: string) => void
  result: (turn: VoiceTurn, response: Events, signal: AbortSignal) => Promise<void>
  stopped: (error?: string) => void
}

export function liveUrl(base: string) {
  const target = new URL(import.meta.env.VITE_STORELY_VOICE_ORIGIN || ('wss://' + window.location.host))
  if (target.protocol !== 'wss:' || target.username || target.password || target.search || target.hash || target.pathname !== '/') {
    throw new Error('Invalid voice host')
  }
  return target.origin + base + '/live'
}

const fallback = 'Voice stopped. Check the bill and continue by typing.'
export function startVoice(options: Options) {
  const controller = new AbortController()
  const { signal } = controller
  let socket: WebSocket | undefined
  let device: ReturnType<typeof audioDevice> | undefined
  let state: VoiceState = 'Connecting'
  let turn: VoiceTurn | undefined
  let transcript = ''
  let timer: ReturnType<typeof setTimeout>
  let acknowledged: Promise<void> | undefined
  let interrupted = false
  let frames = 0
  // Keep only the last 300 ms in memory until five consecutive 20 ms
  // frames cross the speech threshold. Idle listening opens no provider turn.
  const preRoll: ArrayBuffer[] = []
  let speech = 0
  let quiet = 0
  let complete = false

  function stop(error?: string) {
    if (signal.aborted) return
    preRoll.length = 0
    controller.abort()
    clearTimeout(timer)
    socket?.close()
    options.stopped(error)
  }
  function deadline(ms: number) {
    clearTimeout(timer)
    timer = setTimeout(() => stop(fallback), ms)
  }
  function update(next: VoiceState) {
    state = next
    options.update(next, transcript)
  }
  function send(body: object) {
    if (socket?.readyState !== WebSocket.OPEN) throw new Error('Voice disconnected')
    socket.send(JSON.stringify(body))
  }
  function listen() {
    if (signal.aborted) return
    turn = undefined
    preRoll.length = 0
    frames = speech = quiet = 0
    acknowledged = undefined
    complete = interrupted = false
    transcript = ''
    device?.listen(true)
    update('Listening')
    deadline(29500)
  }
  function finish() {
    if (signal.aborted || state !== 'Listening') return
    if (!turn) return stop()
    device?.listen(false)
    update('Processing')
    try { send({ type: 'turn.end' }) } catch { stop(fallback) }
    deadline(45000)
  }
  function capture(bytes: ArrayBuffer) {
    if (state !== 'Listening' || signal.aborted) return
    if (!socket || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 64000) return stop(fallback)
    let sum = 0
    for (const value of samples(bytes)) sum += value * value
    const voiced = sum / 320 > 0.00025
    if (!turn) {
      preRoll.push(bytes)
      if (preRoll.length > 15) preRoll.shift()
      speech = voiced ? speech + 1 : 0
      if (++frames >= 750) return stop('Voice paused after 15 seconds of silence.')
      if (speech < 5) return
      turn = options.turn()
      send({ ...turn, type: 'turn.start' })
      for (const chunk of preRoll) socket.send(chunk)
      frames = preRoll.length
      preRoll.length = 0
      deadline(29500)
      return
    }
    socket.send(bytes)
    quiet = voiced ? 0 : quiet + 1
    if (++frames >= 1450 || quiet >= 50) finish()
  }
  async function receive(data: unknown) {
    if (signal.aborted || !device) return
    if (data instanceof ArrayBuffer) {
      if (!acknowledged || complete) return stop(fallback)
      if (!interrupted) device.play(data)
      return
    }
    if (typeof data !== 'string' || data.length > 65536) return stop(fallback)
    const message = JSON.parse(data)
    switch (message.type) {
      case 'session.ready':
        if (state !== 'Connecting') return stop(fallback)
        listen()
        device.capture(capture)
        break
      case 'input.partial':
        if (!turn || typeof message.text !== 'string') return stop(fallback)
        transcript = (transcript + message.text).slice(-1000)
        options.update(state, transcript)
        break
      case 'turn.result':
        if (!turn || state !== 'Processing' || acknowledged) return stop(fallback)
        update('Replying')
        acknowledged = options.result(turn, message, signal)
        void acknowledged.catch(() => stop(fallback))
        break
      case 'turn.complete':
        if (!acknowledged || complete) return stop(fallback)
        complete = true
        await Promise.all([acknowledged, device.drain()])
        listen()
        break
      case 'task.error':
        stop(message.code === 'ai_invalid_task' ? 'No item instruction detected. Try again or type instead.' : fallback)
        break
      default: stop(fallback)
    }
  }
  async function connect() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
      return stop('Voice needs a secure browser with microphone support. You can still type.')
    }
    device = audioDevice(signal, () => stop(fallback))
    deadline(45000)
    await device.prepare()
    signal.throwIfAborted()
    const session = await options.open()
    signal.throwIfAborted()
    const grant = await request<Ticket>('POST', options.base + '/sessions/' + encodeURIComponent(session.session_id) + '/ticket', { body: {}, signal })
    signal.throwIfAborted()
    socket = new WebSocket(liveUrl(options.base))
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => {
      if (!signal.aborted) send({ type: 'auth', ticket: grant.ticket, session_id: session.session_id })
    }
    socket.onmessage = event => void receive(event.data).catch(() => stop(fallback))
    socket.onclose = socket.onerror = () => stop(fallback)
    deadline(15000)
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) stop() }, { signal })
  window.addEventListener('pagehide', () => stop(), { signal })
  options.update(state, '')
  void connect().catch(err => stop(err?.name === 'NotAllowedError'
    ? 'Microphone access was denied. Check browser permissions or continue typing.' : fallback))
  return { stop, finish, interrupt() { interrupted = true; device?.interrupt() } }
}
