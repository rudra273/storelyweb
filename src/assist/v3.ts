import type { Language } from './billingLanguages'
/**
 * Storely AI contract v3: message types and the checks that guard them.
 *
 * TEMPORARY SOURCE. Types normally come from the API's OpenAPI schema (`src/api/schema.d.ts`),
 * but the v3 messages are not in it yet. This file is derived by hand from
 * `fixtures/v3/messages.schema.json` (and the two Biller tools in `fixtures/v3/tools.json`).
 * Step 4 of the AI upgrade replaces the types here with the generated ones. Nothing else
 * in the app describes a v3 message, and `v3.test.ts` compares the checks with the schema.
 */
type Check<T> = (value: unknown) => value is T
type Of<C> = C extends Check<infer T> ? T : never
type Checks = Record<string, Check<unknown>>
type Shape<R extends Checks, O extends Checks> =
  { [K in keyof R]: Of<R[K]> } & { [K in keyof O]?: Of<O[K]> }

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** Exactly these fields: anything unknown is refused, as in the schema. */
const obj = <R extends Checks, O extends Checks = Record<never, never>>(required: R, optional?: O): Check<Shape<R, O>> =>
  (v): v is Shape<R, O> => isRecord(v) &&
    Object.keys(required).every(k => Object.hasOwn(v, k) && required[k]!(v[k])) &&
    Object.keys(v).every(k => Object.hasOwn(required, k) || (!!optional && Object.hasOwn(optional, k) && optional[k]!(v[k])))
const lit = <const T extends string | number | boolean | null>(...values: T[]): Check<T> => (v): v is T => (values as unknown[]).includes(v)
const text = (min = 0, max = Infinity): Check<string> => (v): v is string => typeof v === 'string' && [...v].length >= min && [...v].length <= max
const pattern = (p: RegExp): Check<string> => (v): v is string => typeof v === 'string' && p.test(v)
const int = (min = 0, max = Number.MAX_SAFE_INTEGER): Check<number> => (v): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max
const list = <T>(item: Check<T>, min = 0, max = Infinity): Check<T[]> => (v): v is T[] => Array.isArray(v) && v.length >= min && v.length <= max && v.every(item)
const either = <T extends Check<unknown>[]>(...checks: T): Check<Of<T[number]>> => (v): v is Of<T[number]> => checks.some(c => c(v))
const bool: Check<boolean> = (v): v is boolean => typeof v === 'boolean'
const time: Check<string> = (v): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))

const id = pattern(/^[a-zA-Z0-9_.:-]{1,128}$/)
const ref = pattern(/^v[1-9][0-9]{0,3}$/)
const quantity = pattern(/^(?!0+(\.0+)?$)[0-9]{1,6}(\.[0-9]{1,3})?$/)
const providerState = text(1, 65536)
export const isAiQuantity = quantity

// ── Access ──

const isAccess = obj({
  v: lit(2),
  analyst: obj({ available: bool, questions_left: int(), chats_left: either(int(), lit(null)) }),
  biller: obj({ available: bool, seconds_left: int() }),
  resets_at: time,
  reason: lit(null, 'ai_unavailable', 'ai_daily_limit', 'ai_capacity'),
  providers: list(lit('google', 'openai')),
  notice_version: int(1),
})
export type AccessV2 = Of<typeof isAccess>

// ── Analyst ──

const analystTool = lit(
  'low_stock', 'search_products', 'sales_summary', 'sales_by_day', 'top_items', 'customer_dues', 'supplier_dues',
  'customer_activity', 'list_bills', 'purchases_summary', 'profit_summary', 'inventory_overview', 'propose_bill',
)
export type AnalystTool = Of<typeof analystTool>

const toolResultItem = obj({ type: lit('tool_result'), call_id: id, name: analystTool, result: isRecord }, { is_error: lit(true) })
const historyItem = either(
  obj({ type: lit('question'), text: text(1, 1000) }),
  obj({ type: lit('tool_call'), call_id: id, name: analystTool, arguments: isRecord }),
  toolResultItem,
  obj({ type: lit('answer'), text: text(1, 4000) }),
)
export type HistoryItem = Of<typeof historyItem>
export type ToolResultItem = Of<typeof toolResultItem>

const match = obj({
  mention: text(), quantity, unit: text(), status: lit('matched', 'needs_choice', 'not_found'),
  options: list(obj({ product_uuid: id, name: text(), unit: text() }), 0, 20),
}, { product_uuid: id })
/** One spoken or typed item, matched by the API. IDs are for this page only, never for a model. */
export type Match = Of<typeof match>

const matches = list(match, 1, 10)
const toolData: Check<Record<string, Match[]>> = (v): v is Record<string, Match[]> => isRecord(v) && Object.values(v).every(matches)

const reply = {
  v: lit(3), conversation_id: id, turn_id: id, step: int(0, 5), append: list(historyItem, 1), access: isAccess,
}
const isChatReply = either(
  obj({ ...reply, status: lit('tool_calls'), tool_calls: list(obj({ call_id: id, name: analystTool, arguments: isRecord }), 1, 8) },
    { provider_state: providerState, tool_data: toolData }),
  obj({ ...reply, status: lit('answer'), answer: text(1, 4000), cards: list(id) }, { tool_data: toolData }),
)
export type ChatReply = Of<typeof isChatReply>

export type ChatLocale = 'auto' | 'en' | 'hi' | 'hinglish'
/** The website's request. `tool_results` is left out of the type: the API runs the tools, and
 *  refuses a website request that carries results. */
export type ChatRequest = { v: 3; conversation_id: string; turn_id: string; locale: ChatLocale; history: HistoryItem[] }
  & ({ step: 0; question: string } | { step: number; provider_state?: string })

// ── Biller ──

export type SessionRequest = { v: 3; agent: 'biller'; request_key: string; languages: Language[] }
const isSessionReply = obj({
  v: lit(3), session_id: id, ticket: pattern(/^[A-Za-z0-9_-]{43}$/), ticket_expires_at: time, seconds_left: int(),
})
export type SessionReply = Of<typeof isSessionReply>

export type VoiceStatus = 'added' | 'needs_choice' | 'not_found' | 'locked'
/** All the live model knows about an item. Never a price, a total or an item added by hand. */
export interface VoiceItem { ref: string; name: string; quantity: string; unit: string; status: VoiceStatus }

export type ToolOutcome =
  | { name: 'propose_bill'; result: { items: VoiceItem[] } }
  | { name: 'correct_bill_item'; result: { ref: string; status: 'changed' | 'removed' | 'unknown_item' | 'locked' | 'too_much'; quantity?: string } }
  | { name: 'set_bill_customer'; result: { status: 'noted' } }
  | { name: LiveToolCall['name']; result: { error: string }; is_error: true }

export type LiveFromClient =
  | { type: 'auth'; v: 3; session_id: string; ticket: string }
  | { type: 'bill.state'; items: VoiceItem[] }
  | { type: 'bill.changed'; changed: VoiceItem[]; removed: string[] }
  | ({ type: 'tool.result'; call_id: string } & ToolOutcome)
  | { type: 'mic.stop' }

const errorCode = lit('ai_daily_limit', 'ai_capacity', 'ai_throttled', 'ai_unavailable', 'ai_invalid_task', 'ai_key_conflict')
const toolCall = obj({
  type: lit('tool.call'), seq: int(1), call_id: id, name: lit('propose_bill', 'correct_bill_item', 'set_bill_customer'), arguments: isRecord,
}, { match: matches })
export type LiveToolCall = Of<typeof toolCall>
const isLiveMessage = either(
  obj({ type: lit('session.ready'), seconds_left: int() }),
  obj({ type: lit('transcript'), text: text(1, 2000) }),
  toolCall,
  obj({ type: lit('limit.warning'), seconds_left: int() }),
  obj({ type: lit('session.ended'), reason: lit('user', 'silence', 'limit', 'provider_lost', 'access_changed', 'replaced'), seconds_used: int() }),
  obj({ type: lit('session.ended'), reason: lit('error'), code: errorCode, seconds_used: int() }),
)
export type LiveFromServer = Of<typeof isLiveMessage>

// The Biller tools' inputs, from tools.json.
const isProposal = obj({
  items: list(obj({ mention: text(1, 100), quantity, unit: lit('kg', 'pack', 'pc', 'catalog') }, { names: list(text(1, 60), 0, 4) }), 1, 10),
}, { customer_name: text(1, 80) })
export type Proposal = Of<typeof isProposal>
const isCorrection = either(
  obj({ ref, action: lit('set_quantity', 'reduce'), quantity }),
  obj({ ref, action: lit('remove') }),
)
export type Correction = Of<typeof isCorrection>
const isSpokenCustomer = obj({ customer_name: text(1, 80) })

// ── Reading ──

export class ContractError extends Error {}
const reader = <T>(what: string, check: Check<T>) => (value: unknown): T => {
  if (!check(value)) throw new ContractError(`Unexpected ${what} from the server.`)
  return value
}
export const readAccess = reader('AI access', isAccess)
export const readChatReply = reader('AI answer', isChatReply)
export const readSessionReply = reader('voice session', isSessionReply)
export const readLiveMessage = reader('voice message', isLiveMessage)
export const readProposal = reader('bill items', isProposal)
export const readCorrection = reader('bill correction', isCorrection)
export const readSpokenCustomer = reader('bill customer', isSpokenCustomer)
