import { ApiError, request } from '../api/client'
import { ContractError, readChatReply, type AccessV2, type AnalystTool, type ChatLocale, type ChatRequest, type HistoryItem, type Match, type ToolResultItem } from './v3'

/** One question on the screen. Results stay visible after Stop or a failure. */
export interface Turn {
  id: string
  question: string
  status: 'running' | 'answered' | 'stopped' | 'failed'
  /** What the server is doing now, while running. */
  tools?: AnalystTool[]
  answer?: string
  error?: unknown
  results: ToolResultItem[]
  /** IDs for a draft bill, by call. For this page only; never part of the history. */
  toolData: Record<string, Match[]>
  /** The person has sent a report about this answer. It cannot be reported again. */
  reported?: boolean
}

/** A chat. It lives in this tab's memory only: never in storage or an address. */
export interface Chat { id: string; history: HistoryItem[]; turns: Turn[] }
export const newChat = (): Chat => ({ id: crypto.randomUUID(), history: [], turns: [] })

/** The chats of this tab, newest first. The open one may still be empty. */
export interface Chats { open: string; list: Chat[] }
const MAX_CHATS = 20
export const newChats = (): Chats => { const chat = newChat(); return { open: chat.id, list: [chat] } }
/** Opens an empty chat in front of the ones that were used. */
export const startChat = ({ list }: Chats): Chats => {
  const chat = newChat()
  return { open: chat.id, list: [chat, ...list.filter(c => c.turns.length)].slice(0, MAX_CHATS) }
}

const MAX_STEPS = 6
const MAX_RESENDS = 3
// The contract allows 60 items and 96 KB. Like the phone, leave room for the calls and
// results of the new question: nothing may be dropped once its first step is sent.
const OLD_ITEMS = 40
const OLD_BYTES = 64 * 1024
// A step can include a slow model, a backup model and the shop's own reports.
const STEP_TIMEOUT_MS = 90_000

/** Drops the oldest whole questions until the rest fits, so history starts at a question. */
export function boundHistory(history: HistoryItem[], maxItems = OLD_ITEMS, maxBytes = OLD_BYTES): HistoryItem[] {
  let start = 0
  const fits = () => history.length - start <= maxItems && new TextEncoder().encode(JSON.stringify(history.slice(start))).length <= maxBytes
  while (start < history.length && (history[start]!.type !== 'question' || !fits())) start++
  return history.slice(start)
}

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason) }
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve() }, ms)
  signal.addEventListener('abort', stop, { once: true })
})

/** How long to wait before sending the same step again, or null when that cannot help. */
function resendAfter(error: unknown, sent: number, waitMs: number): number | null {
  if (!(error instanceof ApiError)) return null
  // The reply was lost on the way: the server may or may not have asked the model.
  if (error.status === 0 || error.status === 408 || (!error.code.startsWith('ai_') && [502, 503, 504].includes(error.status))) return waitMs * sent
  if (['ai_throttled', 'ai_unavailable'].includes(error.code) && error.retryAfter && error.retryAfter <= 5) return error.retryAfter * 1000
  return null
}

async function sendStep(base: string, body: ChatRequest, signal: AbortSignal, waitMs: number) {
  for (let sent = 1; ; sent++) {
    try {
      const reply = readChatReply(await request<unknown>('POST', base + '/chat', { body, signal, timeoutMs: STEP_TIMEOUT_MS }))
      signal.throwIfAborted()
      if (reply.conversation_id !== body.conversation_id || reply.turn_id !== body.turn_id || reply.step !== body.step) {
        throw new ContractError('This answer belongs to another question.')
      }
      return reply
    } catch (error) {
      signal.throwIfAborted()
      const wait = sent > MAX_RESENDS ? null : resendAfter(error, sent, waitMs)
      if (wait === null) throw error
      await pause(wait, signal)
    }
  }
}

/**
 * Answers one question (contract 5.1 and 5.5). The API runs the tools, so this page only
 * repeats steps until the answer and shows the results found in `append`. It never sends
 * results. `history` is only returned with the answer: a stopped or failed question
 * leaves the chat as it was before.
 */
export async function askAnalyst({ base, chat, turnId, question, locale, signal, onProgress, waitMs = 1000 }: {
  base: string
  chat: Pick<Chat, 'id' | 'history'>
  turnId: string
  question: string
  locale: ChatLocale
  signal: AbortSignal
  onProgress: (found: { results: ToolResultItem[]; toolData: Record<string, Match[]>; tools: AnalystTool[]; access: AccessV2 }) => void
  waitMs?: number
}) {
  let history = boundHistory(chat.history)
  let providerState: string | undefined
  const results: ToolResultItem[] = []
  let toolData: Record<string, Match[]> = {}
  for (let step = 0; step < MAX_STEPS; step++) {
    const common = { v: 3 as const, conversation_id: chat.id, turn_id: turnId, locale, history }
    const reply = await sendStep(base, step === 0
      ? { ...common, step: 0, question }
      : { ...common, step, ...(providerState === undefined ? {} : { provider_state: providerState }) }, signal, waitMs)
    history = [...history, ...reply.append]
    results.push(...reply.append.filter(item => item.type === 'tool_result'))
    toolData = { ...toolData, ...reply.tool_data }
    if (reply.status === 'answer') {
      const shown = reply.cards.flatMap(id => results.find(r => r.call_id === id && !r.is_error) ?? [])
      return { answer: reply.answer, results: shown, toolData, history, access: reply.access }
    }
    providerState = reply.provider_state
    onProgress({ results: results.filter(r => !r.is_error), toolData, tools: reply.tool_calls.map(c => c.name), access: reply.access })
  }
  throw new ContractError('The answer took too many steps.')
}

/** Known codes only. Never show what a provider said. */
export function analystProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 408) return 'The answer did not arrive. Check your connection and try again.'
    switch (error.code) {
      case 'ai_daily_limit': return 'Today’s limit for this account is used. It resets at midnight IST.'
      case 'ai_capacity': return 'Storely AI has reached today’s limit for all shops. It resets at midnight IST. Billing, items and reports keep working.'
      case 'ai_throttled': return 'Storely AI is busy. Please try again in a minute.'
      case 'ai_invalid_task': return 'I could not finish that. Please ask again in other words.'
      case 'ai_unavailable': return 'Storely AI is unavailable right now. Please try again later.'
    }
    if (error.status === 403) return 'You no longer have access to Storely AI in this shop.'
  }
  return 'Could not complete this request. Please try again.'
}
