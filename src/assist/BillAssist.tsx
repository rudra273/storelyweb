import { useLayoutEffect, useRef, useState } from 'react'
import { api, ApiError } from '../api/client'
import { Alert } from '../components/ui/ui'
import { describeError } from '../components/useAction'
import { billingLanguage } from '../lib/billCopy'
import type { ProductPage } from '../products/queries'
import { useAssist } from './access'
import type { Ack, Events, Operation, Result, Session, Start, Turn } from './contract'
import { accepts, catalogPage } from './editor'
import { GeminiNotice } from './GeminiNotice'
import { startVoice, type VoiceState, type VoiceTurn } from './voice'

type Editor = {
  shop: string
  disabled: boolean
  version: () => string
  apply: (revision: string, operations: Operation[], pages: ProductPage[]) => Promise<Result[]>
}

export function BillAssist(props: Editor) {
  const state = useAssist()
  if (!state.bill) return null
  return <Command key={state.scope} {...props} base={state.base} voice={!!state.access?.modes.includes('voice')} />
}

function Command({ base, disabled, shop, version, apply, voice }: Editor & { base: string; voice: boolean }) {
  const [cart] = useState(() => crypto.randomUUID())
  const [text, setText] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const session = useRef<Session | null>(null)
  const start = useRef<Start | null>(null)
  const [pending, setPending] = useState<Ack | null>(null)
  const [retry, setRetry] = useState<Turn | null>(null)
  const lastRevision = useRef<string | null>(null)
  const sequence = useRef(1)
  const seen = useRef(new Set<string>())
  const active = useRef(false)
  const stream = useRef<ReturnType<typeof startVoice> | null>(null)
  const [phase, setPhase] = useState<VoiceState>()
  const [transcript, setTranscript] = useState('')
  const editor = useRef({ apply, disabled })
  useLayoutEffect(() => { editor.current = { apply, disabled } }, [apply, disabled])
  useLayoutEffect(() => {
    active.current = true
    return () => { active.current = false; stream.current?.stop() }
  }, [])
  useLayoutEffect(() => { if (!voice) stream.current?.stop() }, [voice])

  async function open(mode: Start['mode']) {
    start.current ??= {
      request_key: crypto.randomUUID(), task: 'bill', mode, locale: billingLanguage === 'hi' ? 'hi' : 'hinglish',
      cart_id: cart, base_revision: version(), supports_named_bills: false,
    }
    session.current ??= await api.post<Session>(base + '/sessions', start.current)
    return session.current
  }

  function newTurn(): VoiceTurn {
    return { turn_id: crypto.randomUUID(), base_revision: version(), previous_revision: lastRevision.current ?? start.current?.base_revision }
  }

  async function acknowledge(receipt: Ack) {
    await api.post<Events>(base + '/sessions/' + encodeURIComponent(session.current!.session_id) + '/events', receipt)
    lastRevision.current = receipt.payload.revision
    setPending(null)
  }

  async function acceptTurn(turn: VoiceTurn, response: Events, signal?: AbortSignal) {
    const event = response.events[0]
    if (!active.current || signal?.aborted) return
    if (response.events.length !== 1 || !event || !session.current ||
        !accepts(event, session.current, cart, turn, sequence.current, seen.current)) {
      throw new Error('This edit could not be verified. Please continue manually.')
    }
    const operations = event.payload.operations
    const search = (q: string) => api.get<ProductPage>(
      '/v1/shops/' + encodeURIComponent(shop) + '/products?' + new URLSearchParams({ q, limit: '25' }), { signal },
    )
    const pages = await Promise.all(operations.map(op => catalogPage(op.mention, search)))
    if (!active.current || signal?.aborted) return
    const results = editor.current.disabled
      ? operations.map(op => ({ op_id: op.op_id, status: 'stale' as const }))
      : await editor.current.apply(turn.base_revision, operations, pages)
    if (!active.current) return
    sequence.current++
    for (const op of operations) seen.current.add(op.op_id)
    const receipt: Ack = { event_id: event.event_id, turn_id: turn.turn_id, type: 'draft.ack', payload: { revision: version(), results } }
    setRetry(null)
    setPending(receipt)
    if (!signal) setText('')
    setStatus(results.map(({ status }, i) => {
      const op = operations[i]!
      return op.mention + ' × ' + op.quantity + ' ' + op.unit + ' — ' + (status === 'applied' ? 'added' : status === 'stale' ? 'bill changed, check manually' : 'select manually')
    }).join(' · '))
    await acknowledge(receipt)
  }

  async function submit() {
    if (busy || disabled || phase || (!text.trim() && !pending)) return
    setBusy(true)
    setError('')
    try {
      if (pending) return await acknowledge(pending)
      setStatus('')
      const revision = version()
      const current = await open('text')
      if (!active.current) return
      if (revision !== version()) throw new Error('The bill changed. Try again.')
      const turn: Turn = retry ?? { ...newTurn(), text: text.trim() }
      setRetry(turn)
      const response = await api.post<Events>(base + '/sessions/' + encodeURIComponent(current.session_id) + '/turns', turn)
      await acceptTurn(turn, response)
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) setStatus('')
      if (err instanceof ApiError && (err.status === 422 || err.status === 429)) setRetry(null)
      setError(describeError(err))
    } finally { setBusy(false) }
  }

  const permissions = (document as Document & { featurePolicy?: { allowsFeature: (feature: string) => boolean } }).featurePolicy
  const needsReload = permissions?.allowsFeature('microphone') === false
  function talk() {
    if (busy || disabled || phase || retry || pending || !voice) return
    setError('')
    stream.current = startVoice({
      base, open: () => open('voice'), turn: newTurn,
      update(next, partial) { setPhase(next); setTranscript(partial) },
      async result(turn, events, signal) {
        setBusy(true)
        try { await acceptTurn(turn, events, signal) } finally { setBusy(false) }
      },
      stopped(message) {
        if (!active.current) return
        setPhase(undefined)
        setTranscript('')
        if (message) setError(message)
      },
    })
  }

  return <details className="card" onToggle={e => { if (!e.currentTarget.open) stream.current?.stop() }}>
    <summary>{voice ? 'Assist · Add items by voice or text' : 'Assist · Add items by text'}</summary>
    <GeminiNotice locale={billingLanguage} />
    <p className="muted">Assist adds exact item and unit matches to your draft. Check quantities and prices before saving. Use the item picker for unclear matches.</p>
    {voice && <>
      <p id="voice-disclosure">{billingLanguage === 'hi'
        ? 'बोलने पर आपकी आवाज़ Storely के ज़रिए Google Gemini को जाती है। निजी जानकारी न बोलें। हर जवाब के बाद माइक फिर शुरू होता है।'
        : 'Voice sends microphone audio through Storely to Google Gemini. Use examples only and avoid private details. Listening resumes after each reply until you stop.'}</p>
      <div className="actions">
        {needsReload ? <a href="/billing/new">Reload checkout to check microphone access</a>
          : !phase ? <button type="button" aria-describedby="voice-disclosure" disabled={busy || disabled || !!retry || !!pending} onClick={talk}>Start voice</button>
          : <>
            <button type="button" onClick={() => stream.current?.stop()}>Stop voice</button>
            {phase === 'Listening' && <button type="button" onClick={() => stream.current?.finish()}>Finish speaking</button>}
            {phase === 'Replying' && <button type="button" onClick={() => stream.current?.interrupt()}>Skip reply</button>}
          </>}
        <span role="status">{phase}</span>
      </div>
      {transcript && <p dir="auto">{transcript}</p>}
    </>}
    <form className="actions" onSubmit={e => { e.preventDefault(); void submit() }}>
      <input aria-label="Bill instruction" aria-describedby="assist-disclosure" placeholder="Add 1 kg rice" maxLength={500} value={text} disabled={disabled || busy || !!phase || !!pending || !!retry} onChange={e => setText(e.target.value)} />
      <button disabled={disabled || busy || !!phase || (!pending && !text.trim())}>{busy ? 'Working…' : pending ? 'Retry confirmation' : retry ? 'Retry instruction' : 'Update bill'}</button>
    </form>
    <div aria-live="polite">{status}</div>
    {error && <Alert>{error}</Alert>}
  </details>
}
