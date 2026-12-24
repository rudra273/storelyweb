import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { ApiError } from '../api/client'
import { Alert } from '../components/ui/ui'
import { can } from '../permissions'
import { analystMessage, type useAssist } from './access'
import { AiNotice } from './AiNotice'
import { analystProblem, askAnalyst, newChat, type Chat, type Turn } from './analyst'
import { offerBill } from './billHandoff'
import { agreeNotice, noticeAgreed } from './notice'
import { ResultCard } from './ResultCard'
import type { AccessV2, AnalystTool, ChatLocale } from './v3'

const DOING: Partial<Record<AnalystTool, string>> = {
  low_stock: 'Checking stock…', search_products: 'Finding items…', inventory_overview: 'Checking stock…',
  customer_dues: 'Checking dues…', supplier_dues: 'Checking dues…', customer_activity: 'Finding the customer…',
  list_bills: 'Finding bills…', purchases_summary: 'Checking purchases…', profit_summary: 'Working out profit…', propose_bill: 'Preparing the bill…',
}

/** Storely Analyst. The chat is held in the query cache, in this tab's memory: it survives a
 *  look at another page, and is gone on reload, sign-out or a change of shop or role. */
export function AnalystChat({ state, agents }: { state: ReturnType<typeof useAssist>; agents: AccessV2 }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const key = ['analyst-chat', state.userId, state.shop, state.role]
  const { data: chat } = useQuery({ queryKey: key, queryFn: newChat, enabled: false, initialData: newChat, staleTime: Infinity, gcTime: Infinity })
  const [text, setText] = useState('')
  const [locale, setLocale] = useState<ChatLocale>('auto')
  const [waiting, setWaiting] = useState<string | null>(null)
  const running = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const stop = () => running.current?.abort()
  useEffect(() => stop, [])
  const last = chat.turns.at(-1)
  const busy = last?.status === 'running'
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }) }, [last?.id, last?.status, last?.results.length])

  const { questions_left: questions, chats_left: chats, available } = agents.analyst
  // Today's last new chat may go on: the server decides about each question.
  const blocked = agents.reason === 'ai_unavailable' ? 'Storely AI is unavailable right now.'
    : agents.reason === 'ai_capacity' ? 'Storely AI has reached today’s limit for all shops. It resets at midnight IST.'
      : questions === 0 ? 'Today’s questions are used. They reset at midnight IST.'
        : !chat.turns.length && (chats === 0 || !available) ? 'Today’s new chats are used. They reset at midnight IST.' : ''

  // After sign-out the cache is empty, and stays so: a late answer has nowhere to go.
  const update = (change: (chat: Chat) => Chat) => { client.setQueryData<Chat>(key, old => old && change(old)) }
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
  const suggestions = can(state.role, 'reports.view')
    ? ['Aaj kitni sale hui?', 'Who owes me money?', 'Which items are running low?', 'सबसे ज़्यादा क्या बिका?']
    : ['Which items are running low?', 'Do we have potatoes in stock?']

  return <section className="analyst" aria-label="Chat with Storely Analyst">
    <div className="analyst-bar">
      <p className="muted">{analystMessage(agents)}</p>
      {chat.turns.length > 0 && <button type="button" className="link" onClick={() => { stop(); client.setQueryData<Chat>(key, newChat()) }}>New chat</button>}
    </div>
    <div className="analyst-log" role="log" aria-label="Conversation">
      {!chat.turns.length && <div className="empty">
        <h3>Ask about your shop</h3>
        <p>Sales, stock, dues, purchases and profit, in English, Hindi or Hinglish.</p>
        <div className="chip-row">{suggestions.map(s => <button type="button" className="chip" key={s} disabled={!!blocked} onClick={() => void ask(s)}>{s}</button>)}</div>
      </div>}
      {chat.turns.map((turn, index) => <article key={turn.id} className="analyst-turn">
        <p className="analyst-question" dir="auto">{turn.question}</p>
        {turn.results
          // Only the last draft of an answer counts.
          .filter((r, i, all) => r.name !== 'propose_bill' || !all.slice(i + 1).some(x => x.name === 'propose_bill'))
          .map(r => <ResultCard key={r.call_id} item={r}>
            {r.name === 'propose_bill' && turn.status === 'answered' && (!state.canBill
              ? <p className="muted">Your web access is read-only. Make this bill in the Storely app.</p>
              : turn.toolData[r.call_id] && turn.id + r.call_id === newestDraft && <div className="actions">
                <button type="button" className="primary" onClick={() => openBill(turn, r.call_id, r.result.customer_name)}>Open in bill</button>
                <small className="muted">Nothing is saved until you create the bill.</small>
              </div>)}
          </ResultCard>)}
        {turn.status === 'running' && <p className="loading" role="status">{turn.results.length ? 'Writing the answer…' : DOING[turn.tools?.[0] as AnalystTool] ?? 'Thinking…'}</p>}
        {turn.answer && <p className="analyst-answer" dir="auto">{turn.answer}</p>}
        {turn.status === 'stopped' && <p className="muted">You stopped this answer.</p>}
        {turn.status === 'failed' && <Alert>{analystProblem(turn.error)} {index === chat.turns.length - 1 && !blocked && <button type="button" className="link" onClick={() => {
          update(c => ({ ...c, turns: c.turns.filter(t => t.id !== turn.id) }))
          void ask(turn.question)
        }}>Try again</button>}</Alert>}
      </article>)}
      <div ref={end} className="analyst-end" />
    </div>
    {blocked && !busy && <Alert kind="info">{blocked}</Alert>}
    <form className="analyst-form" onSubmit={e => { e.preventDefault(); void ask(text) }}>
      <textarea aria-label="Your question" rows={2} maxLength={1000} value={text} placeholder="Ask about sales, stock or dues" disabled={!!blocked && !busy}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(text) } }} />
      <div className="actions">
        <label>Answer in <select value={locale} onChange={e => setLocale(e.target.value as ChatLocale)}>
          <option value="auto">The language I ask in</option><option value="en">English</option><option value="hi">हिन्दी</option><option value="hinglish">Hinglish</option>
        </select></label>
        {busy ? <button type="button" className="secondary" onClick={stop}>Stop</button>
          : <button type="submit" className="primary" disabled={!!blocked || !text.trim()}>Ask</button>}
      </div>
    </form>
    {waiting !== null && <AiNotice onClose={() => setWaiting(null)} onAgree={() => {
      agreeNotice(state.userId, agents.notice_version)
      setWaiting(null)
      void ask(waiting)
    }} />}
  </section>
}
