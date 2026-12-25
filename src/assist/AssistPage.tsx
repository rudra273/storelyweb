import { GeminiNotice } from './GeminiNotice'
import { useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../api/client'
import { Alert, Card, Loading } from '../components/ui/ui'
import { PageHeader } from '../components/ui/workspace'
import { describeError } from '../components/useAction'
import { accessMessage, useAssist } from './access'
import { Picture } from '../components/ui/pictures'
import { useShop } from '../shops/context'
import { can } from '../permissions'
import { AnalystChat } from './AnalystChat'
import type { Answer, Question } from './contract'

export function AssistPage() {
  const state = useAssist()
  const { access, agents, query, enabled, bill, help, readOnly, canBill } = state
  const { current } = useShop()
  if (agents) return <>
    <h1 className="sr-only">Storely AI</h1>
    {readOnly && <p className="muted">Your web access is read-only. You can ask questions here and make bills in the Storely app.</p>}
    <AnalystChat key={JSON.stringify([state.userId, state.shop, state.who])} state={state} agents={agents} shopName={current?.name ?? 'your shop'} helpers={<Helpers biller={canBill} stocker={can(current, 'purchases.manage')} />} />
  </>
  if (enabled && query.isPending) return <><h1 className="sr-only">Storely AI</h1><Loading label="Opening Storely AI…" /></>
  // The old typed help, until every server has the new agents (step 4 removes it).
  return <>
    <PageHeader title="Storely AI" description="Ask Gemini about using Storely. Answers may be inaccurate and cannot confirm your shop’s sales or stock." actions={bill ? <Link className="button" to="/billing/new">Open bill</Link> : null} />
    {readOnly && <p className="muted">Your web access is read-only.</p>}
    {access && help
      ? <Questions key={state.scope} state={state} access={access} />
      : <Alert kind="info">Typed help is unavailable for this shop. {enabled && <button type="button" className="link" onClick={() => void query.refetch()}>Check again</button>}</Alert>}
  </>
}

/** The three helpers, by job. Stocker works only in the phone app until the server opens it to the website. */
function Helpers({ biller, stocker }: { biller: boolean | undefined; stocker: boolean }) {
  return <ul className="plain ai-helpers" aria-label="Storely AI helpers">
    <li><div className="ai-helper on" aria-current="true"><Picture name="ask" size={52} /><span><strong>Storely Analyst</strong><small>Answers about your shop</small></span></div></li>
    {biller && <li><Link className="ai-helper" to="/billing/new" reloadDocument><Picture name="biller" size={52} /><span><strong>Storely Biller</strong><small>Speak, and it makes the bill</small></span></Link></li>}
    {stocker && <li><div className="ai-helper off"><Picture name="photo" size={52} /><span><strong>Storely Stocker</strong><small>Reads supplier bills. In the phone app for now</small></span></div></li>}
  </ul>
}

function Questions({ state, access }: { state: ReturnType<typeof useAssist>; access: NonNullable<ReturnType<typeof useAssist>['access']> }) {
  const client = useQueryClient()
  const [prompt, setPrompt] = useState('')
  const [locale, setLocale] = useState<Question['locale']>('en')
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState<Question | null>(null)
  async function ask() {
    if (busy || !prompt.trim() || ((access.remaining === 0 || access.questions_left === 0) && !retry)) return
    const body: Question = retry ?? { request_key: crypto.randomUUID(), prompt: prompt.trim(), locale, intent: 'help' }
    setRetry(body)
    setBusy(true)
    setError('')
    setAnswer('')
    try {
      const result = await api.post<Answer>(state.base + '/questions', body)
      client.setQueryData(state.queryKey, result.allowance)
      setRetry(null)
      setAnswer(result.answer)
      setPrompt('')
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) client.removeQueries({ queryKey: state.queryKey })
      setError(describeError(err))
      void state.query.refetch()
    } finally { setBusy(false) }
  }
  return <Card title="Ask about using Storely">
    <p className="muted">{accessMessage(access)}</p>
    <form onSubmit={e => { e.preventDefault(); void ask() }}>
      <label className="field">Language<select disabled={busy} value={locale} onChange={e => { setRetry(null); setLocale(e.target.value as Question['locale']) }}>
        <option value="en">English</option><option value="hi">हिन्दी</option><option value="hinglish">Hinglish</option>
      </select></label>
      <GeminiNotice locale={locale} />
      <label className="field">Your question<textarea aria-describedby="assist-disclosure" rows={3} disabled={busy} maxLength={500} value={prompt} placeholder="How do I create a bill?" onChange={e => { setRetry(null); setPrompt(e.target.value) }} /></label>
      <button disabled={busy || !prompt.trim() || ((access.remaining === 0 || access.questions_left === 0) && !retry)}>{busy ? 'Asking…' : retry ? 'Retry question' : 'Ask'}</button>
    </form>
    {error && <Alert>{error}</Alert>}
    <div aria-live="polite">{answer && <p dir="auto" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{answer}</p>}</div>
  </Card>
}
