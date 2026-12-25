import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { ApiError } from '../api/client'
import { NavIcon } from '../components/layout/NavIcon'
import { Alert } from '../components/ui/ui'
import { analystMessage, type useAssist } from './access'
import { AiNotice } from './AiNotice'
import { AnalystFace, type AnalystMood } from './AnalystFace'
import { analystProblem, askAnalyst, newChats, startChat, type Chat, type Chats, type Turn } from './analyst'
import { offerBill } from './billHandoff'
import { agreeNotice, noticeAgreed } from './notice'
import { ReportAnswer, ReportDialog } from './ReportAnswer'
import { ResultCard } from './ResultCard'
import type { AccessV2, AnalystTool, ChatLocale } from './v3'

const DOING: Partial<Record<AnalystTool, string>> = {
  low_stock: 'Checking stock…', search_products: 'Finding items…', inventory_overview: 'Checking stock…',
  customer_dues: 'Checking dues…', supplier_dues: 'Checking dues…', customer_activity: 'Finding the customer…',
  list_bills: 'Finding bills…', purchases_summary: 'Checking purchases…', profit_summary: 'Working out profit…', propose_bill: 'Preparing the bill…',
}

const LANGUAGES: [ChatLocale, string][] = [['auto', 'Any language'], ['en', 'English'], ['hi', 'हिन्दी'], ['hinglish', 'Hinglish']]

function moodOf(turn: Turn): AnalystMood {
  if (turn.status === 'running') return turn.results.length ? 'writing' : 'thinking'
  if (turn.status === 'answered') return 'happy'
  const code = turn.status === 'failed' && turn.error instanceof ApiError ? turn.error.code : ''
  return code === 'network' ? 'offline' : code === 'ai_daily_limit' || code === 'ai_capacity' ? 'limit' : 'ready'
}

/** Storely Analyst. The chats are held in the query cache, in this tab's memory: they survive a
 *  look at another page, and are gone on reload, sign-out or a change of shop, role or jobs. */
export function AnalystChat({ state, agents, helpers, shopName }: { state: ReturnType<typeof useAssist>; agents: AccessV2; helpers: ReactNode; shopName: string }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const key = ['analyst-chat', state.userId, state.shop, state.who]
  const { data: chats } = useQuery({ queryKey: key, queryFn: newChats, enabled: false, initialData: newChats, staleTime: Infinity, gcTime: Infinity })
  const chat = chats.list.find(c => c.id === chats.open) ?? chats.list[0]!
  const [text, setText] = useState('')
  const [locale, setLocale] = useState<ChatLocale>('auto')
  const [waiting, setWaiting] = useState<string | null>(null)
  const [reporting, setReporting] = useState<Turn | null>(null)
  const running = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const stop = () => running.current?.abort()
  useEffect(() => stop, [])
  const last = chat.turns.at(-1)
  const busy = last?.status === 'running'
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }) }, [last?.id, last?.status, last?.results.length])

  const { questions_left: questions, chats_left: chatsLeft, available } = agents.analyst
  // Today's last new chat may go on: the server decides about each question.
  const blocked = agents.reason === 'ai_unavailable' ? 'Storely AI is unavailable right now.'
    : agents.reason === 'ai_capacity' ? 'Storely AI has reached today’s limit for all shops. It resets at midnight IST.'
      : questions === 0 ? 'Today’s questions are used. They reset at midnight IST.'
        : !chat.turns.length && (chatsLeft === 0 || !available) ? 'Today’s new chats are used. They reset at midnight IST.' : ''

  // After sign-out the cache is empty, and stays so: a late answer has nowhere to go.
  const update = (change: (chat: Chat) => Chat) => { client.setQueryData<Chats>(key, old => old && { ...old, list: old.list.map(c => c.id === chat.id ? change(c) : c) }) }
  const switchTo = (change: (chats: Chats) => Chats) => { stop(); setText(''); client.setQueryData<Chats>(key, old => old && change(old)) }
  const patch = (id: string, change: Partial<Turn>) => update(c => ({ ...c, turns: c.turns.map(t => t.id === id ? { ...t, ...change } : t) }))

  async function ask(question: string) {
    question = question.trim()
    if (!question || busy || blocked) return
    if (!noticeAgreed(state.userId, agents.notice_version)) { setWaiting(question); return }
    const controller = new AbortController()
    running.current = controller
    const id = crypto.randomUUID()
    update(c => ({ ...c, turns: [...c.turns, { id, question, status: 'running', results: [], toolData: {} }] }))
    setText('')
    const allowed = (access: AccessV2) => { if (client.getQueryData(state.queryKey)) client.setQueryData(state.queryKey, access) }
    try {
      const done = await askAnalyst({
        base: state.base, chat, turnId: id, question, locale, signal: controller.signal,
        onProgress: ({ access, ...found }) => { allowed(access); patch(id, found) },
      })
      allowed(done.access)
      update(c => ({ ...c, history: done.history }))
      patch(id, { status: 'answered', answer: done.answer, results: done.results, toolData: done.toolData, tools: undefined })
    } catch (error) {
      // The history is still the one from before this question. Results already shown stay.
      if (controller.signal.aborted) { patch(id, { status: 'stopped' }); return }
      patch(id, { status: 'failed', error })
      // A history the server refuses would fail every later question too.
      if (error instanceof ApiError && error.code === 'ai_invalid_task') update(c => ({ ...c, history: [] }))
      void state.query.refetch()
    }
  }

  function openBill(turn: Turn, callId: string, customer: unknown) {
    offerBill(client, state.userId, state.shop, { items: turn.toolData[callId]!, ...(typeof customer === 'string' && customer ? { customerName: customer } : {}) })
    void navigate('/billing/new')
  }

  // Each draft replaces the one before, so only the newest can be opened.
  const newestDraft = chat.turns.flatMap(t => t.results.filter(r => r.name === 'propose_bill').map(r => t.id + r.call_id)).at(-1)
  const suggestions = state.reports
    ? [['trend', 'Sales', 'Aaj kitni sale hui?'], ['products', 'Stock', 'Which items are running low?'], ['expenses', 'Dues', 'Who owes me money?'], ...(state.billing ? [['invoice', 'Make a bill', 'Ramesh ka bill: 2 kg chini'] as const] : [])] as const
    : [['products', 'Stock', 'Which items are running low?'], ['search', 'Items', 'Do we have potatoes in stock?']] as const
  const past = chats.list.filter(c => c.turns.length)

  return <div className="ai-page">
    <nav className="ai-chats" aria-label="Your chats">
      <button type="button" className="secondary" disabled={!chat.turns.length} onClick={() => switchTo(startChat)}><NavIcon name="plus" />New chat</button>
      {past.length > 0 && <ul className="plain">{past.map(c => <li key={c.id}>
        <button type="button" dir="auto" title={c.turns[0]!.question} aria-label={`Open chat: ${c.turns[0]!.question}`} aria-current={c.id === chat.id || undefined} onClick={() => { if (c.id !== chat.id) switchTo(old => ({ ...old, open: c.id })) }} >{c.turns[0]!.question}</button>
      </li>)}</ul>}
      <small className="muted">Private to you and this shop. Chats are cleared when you reload or close this page.</small>
    </nav>
    <section className="analyst" aria-label="Chat with Storely Analyst">
    {helpers}
    <div className="analyst-log" role="log" aria-label="Conversation">
      {!chat.turns.length && <div className="ai-welcome">
        <AnalystFace mood={blocked && agents.reason !== 'ai_unavailable' ? 'limit' : 'ready'} size={64} />
        <h2>Namaste! How can I help today?</h2>
        <p>I know {shopName}’s sales, stock, customers and bills.</p>
        <ul className="plain ai-suggestions">{suggestions.map(([icon, kind, question]) => <li key={question}><button type="button" aria-label={question} disabled={!!blocked} onClick={() => void ask(question)}>
          <span><i aria-hidden="true"><NavIcon name={icon} /></i>{kind}</span><strong>{question}</strong>
        </button></li>)}</ul>
      </div>}
      {chat.turns.map((turn, index) => <article key={turn.id} className="analyst-turn">
        <p id={`question-${turn.id}`} className="analyst-question" dir="auto">{turn.question}</p>
        {turn.results
          // Only the last draft of an answer counts.
          .filter((r, i, all) => r.name !== 'propose_bill' || !all.slice(i + 1).some(x => x.name === 'propose_bill'))
          .map(r => <ResultCard key={r.call_id} item={r}>
            {r.name === 'propose_bill' && turn.status === 'answered' && (!state.canBill
              ? <p className="muted">{state.billing ? 'Your web access is read-only. Make this bill in the Storely app.' : 'Billing is not part of your work in this shop. The owner can allow it from Staff.'}</p>
              : turn.toolData[r.call_id] && turn.id + r.call_id === newestDraft && <div className="actions">
                <button type="button" className="primary" onClick={() => openBill(turn, r.call_id, r.result.customer_name)}>Open in bill</button>
                <small className="muted">Nothing is saved until you create the bill.</small>
              </div>)}
          </ResultCard>)}
        <div className="analyst-reply"><AnalystFace mood={index === chat.turns.length - 1 ? moodOf(turn) : 'ready'} size={36} /><div>
        {turn.status === 'running' && <p className="loading" role="status">{turn.results.length ? 'Writing the answer…' : DOING[turn.tools?.[0] as AnalystTool] ?? 'Thinking…'}</p>}
        {turn.answer && <p className="analyst-answer" dir="auto">{turn.answer}</p>}
        {turn.status === 'answered' && turn.answer && <ReportAnswer reported={!!turn.reported} describedBy={`question-${turn.id}`} onReport={() => setReporting(turn)} />}
        {turn.status === 'stopped' && <p className="muted">You stopped this answer.</p>}
        {turn.status === 'failed' && <Alert>{analystProblem(turn.error)} {index === chat.turns.length - 1 && !blocked && <button type="button" className="link" onClick={() => {
          update(c => ({ ...c, turns: c.turns.filter(t => t.id !== turn.id) }))
          void ask(turn.question)
        }}>Try again</button>}</Alert>}
        </div></div>
      </article>)}
      <div ref={end} className="analyst-end" />
    </div>
    {blocked && !busy && <Alert kind="info">{blocked}</Alert>}
    <form className="analyst-form" onSubmit={e => { e.preventDefault(); void ask(text) }}>
      <div className="chip-row" role="group" aria-label="Answer in">{LANGUAGES.map(([value, label]) => <button key={value} type="button" className="chip" aria-pressed={locale === value} onClick={() => setLocale(value)}>{label}</button>)}</div>
      <div className="ai-composer">
      <textarea aria-label="Your question" rows={1} maxLength={1000} value={text} placeholder="Ask about sales, stock or dues" disabled={!!blocked && !busy}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(text) } }} />
        {busy ? <button type="button" className="ai-send" aria-label="Stop" onClick={stop}><NavIcon name="stop" /></button>
          : <button type="submit" className="ai-send" aria-label="Ask" disabled={!!blocked || !text.trim()}><NavIcon name="send" /></button>}
      </div>
      <small className="muted">{analystMessage(agents)}. Answers cover records synced to the cloud only, and may contain mistakes. Check important figures in Reports.</small>
    </form>
    {waiting !== null && <AiNotice onClose={() => setWaiting(null)} onAgree={() => {
      agreeNotice(state.userId, agents.notice_version)
      setWaiting(null)
      void ask(waiting)
    }} />}
    {reporting && <ReportDialog base={state.base} question={reporting.question} answer={reporting.answer!} onClose={() => setReporting(null)} onSent={() => {
      // Closed first: the "Reported" mark can take the focus only when no dialog is open.
      setReporting(null)
      patch(reporting.id, { reported: true })
    }} />}
    </section>
  </div>
}
