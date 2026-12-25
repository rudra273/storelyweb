import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError } from '../api/client'
import { installInvoiceLocks } from '../billing/checkout/invoiceLocksTestSupport'
import { ACTIVE_ENTITLEMENT, fakeApi, ok, renderApp, SIGNED_IN } from '../test-utils'
import { askAnalyst, boundHistory } from './analyst'
import { valid } from './contractSupport'
import cases from './fixtures/v3/cases/analyst.json'
import messages from './fixtures/v3/cases/messages.json'
import shopData from './fixtures/v3/cases/tools.json'
import type { AccessV2, HistoryItem } from './v3'

const example = messages.valid[0]!.message as AccessV2
// The contract's example has no new chat left, which closes an empty chat.
const access: AccessV2 = { ...example, analyst: { ...example.analyst, questions_left: 5, chats_left: 1 } }
const root = '/v1/shops/s1/ai'
beforeEach(() => localStorage.setItem('storely.ai-notice.u1', '2'))
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear() })

type Body = Record<string, unknown>
interface Exchange { request: Body; reply?: Body; error?: string; reply_lost?: boolean; times?: number }
const exchanges = (id: string) => (cases.cases.find(c => c.id === id) as unknown as { exchanges: Exchange[] }).exchanges
/** The website never sends results, so the phone's request is compared without them. */
const forWeb = (request: Body) => { const copy = { ...request }; delete copy.tool_results; return copy }

// The cases a website can cause. `analyst-history-changed`, `-wrong-result` and
// `-website-sends-results` are requests this page cannot make; the rest are server rules.
test.each(['analyst-website', 'analyst-one-tool', 'analyst-no-tool', 'analyst-lost-reply', 'analyst-lost-reply-too-often', 'analyst-same-ids-other-body', 'analyst-backup-mid-question'])('%s', async id => {
  let script = exchanges(id).flatMap(e => Array<Exchange>(e.times ?? 1).fill(e))
  if (id === 'analyst-same-ids-other-body') script = script.slice(1)
  let at = 0
  const calls = fakeApi([ok('POST', root + '/chat', () => {
    const step = script[at++]!
    if (step.reply_lost) throw new TypeError('lost')
    return step.reply
  })])
  const failure = script.at(-1)!.error
  if (failure) {
    const answer = globalThis.fetch
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => script[at]?.error
      ? (calls.push({ method: 'POST', path, body: JSON.parse(init.body as string), headers: new Headers() }), at++, new Response(JSON.stringify({ error: { code: failure, message: 'x' } }), { status: 409 }))
      : answer(path, init))
  }
  const first = script[0]!.request
  const asked = askAnalyst({
    base: root, chat: { id: 'c1', history: first.history as HistoryItem[] }, turnId: 't1', question: first.question as string,
    locale: 'auto', signal: new AbortController().signal, onProgress: () => {}, waitMs: 1,
  })
  if (id === 'analyst-lost-reply-too-often') {
    // The page sends at most 4 times itself, so it never makes the fifth request.
    await expect(asked).rejects.toMatchObject({ code: 'network' })
    expect(calls).toHaveLength(4)
  } else if (failure) await expect(asked).rejects.toMatchObject({ code: failure })
  else {
    const done = await asked
    const last = script.at(-1)!.reply!
    expect(done.answer).toBe(last.answer)
    expect(done.results.map(r => r.call_id)).toEqual(last.cards)
    expect(done.history).toEqual([...first.history as [], ...script.filter(e => !e.reply_lost).flatMap(e => e.reply!.append as [])])
  }
  expect(calls.map(c => c.body)).toEqual(script.slice(0, calls.length).map(e => forWeb(e.request)))
  for (const { body } of calls) {
    expect(valid('chat_request', body)).toBe(true)
    expect(body).not.toHaveProperty('tool_results')
  }
})

test('history drops the oldest whole questions, never part of one', () => {
  const turn = (n: number): HistoryItem[] => [
    { type: 'question', text: 'q' + n }, { type: 'tool_call', call_id: 'k' + n, name: 'low_stock', arguments: {} },
    { type: 'tool_result', call_id: 'k' + n, name: 'low_stock', result: {} }, { type: 'answer', text: 'a' + n },
  ]
  const long = Array.from({ length: 12 }, (_, n) => turn(n)).flat()
  expect(boundHistory(long)).toEqual(long.slice(8))
  expect(boundHistory(long, 6)).toEqual(long.slice(44))
  expect(boundHistory(long, 60, 400)[0]!.type).toBe('question')
  expect(boundHistory([{ type: 'question', text: 'x'.repeat(900) }], 60, 100)).toEqual([])
})

const shop = (role = 'owner') => ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role }])
const FREE = ok('GET', '/v1/shops/s1/entitlement', { ...ACTIVE_ENTITLEMENT, premium: false, plan: 'free', tier: 'free', web_write: false })
const website = exchanges('analyst-website')
/** Replies carry the IDs of the request. */
const answering = (replies: Body[]) => {
  let at = 0
  return ok('POST', root + '/chat', (_: string, body: Body) => ({ ...replies[at++], conversation_id: body.conversation_id, turn_id: body.turn_id }))
}
const ask = async (text: string) => {
  fireEvent.change(await screen.findByLabelText('Your question'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
}
const chats = (calls: { path: string; body: unknown }[]) => calls.filter(c => c.path.endsWith('/chat')).map(c => c.body as Body)

test('answers with cards from the results, says they are synced records, and keeps the chat out of storage and the address', async () => {
  const calls = fakeApi([...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', access), answering([...website, ...website].map(e => e.reply!))])
  renderApp('/assist')
  expect(await screen.findByRole('heading', { name: 'Storely AI' })).toBeVisible()
  expect(await screen.findByText(/records synced to the cloud only/)).toBeVisible()
  const moods = () => [...document.querySelectorAll('.analyst-face')].map(face => face.getAttribute('data-mood'))
  expect(moods()).toEqual(['ready'])
  await ask('Ramesh ka kitna baki hai?')
  expect(await screen.findByText('Ramesh Kumar ka ₹70.00 baki hai.')).toBeVisible()
  expect(moods()).toEqual(['happy'])
  const card = screen.getByRole('region', { name: 'Customer dues' })
  expect(within(card).getByText('Ramesh Kumar')).toBeVisible()
  expect(within(card).getByText(/Synced records only · As of 23 Dec/)).toBeVisible()
  expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.location.href, window.history.state])).not.toMatch(/Ramesh|opaque|70\.00/)
  expect(calls.some(c => /Ramesh|opaque/.test(c.path))).toBe(false)
  // The next question carries the history as it was received, and starts without the old state.
  await ask('Phir se?')
  await waitFor(() => expect(chats(calls)).toHaveLength(4))
  // The older answer keeps a plain face.
  await waitFor(() => expect(moods()).toEqual(['ready', 'happy']))
  expect(chats(calls)[2]).toMatchObject({ step: 0, history: website.flatMap(e => e.reply!.append as []) })
  expect(chats(calls)[2]).not.toHaveProperty('provider_state')
  expect(chats(calls)[3]).toMatchObject({ step: 1, provider_state: 'opaque-1' })
  expect(calls.some(c => c.path === root + '/access' || c.path.endsWith('/questions'))).toBe(false)
})

test('the chat survives a look at another page, and New chat clears it', async () => {
  fakeApi([...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', access), answering(website.map(e => e.reply!))])
  renderApp('/assist')
  await ask('Ramesh ka kitna baki hai?')
  await screen.findByText('Ramesh Kumar ka ₹70.00 baki hai.')
  fireEvent.click(screen.getByRole('link', { name: 'Subscription' }))
  await waitFor(() => expect(screen.queryByText('Ramesh Kumar ka ₹70.00 baki hai.')).toBeNull())
  fireEvent.click(await screen.findByRole('link', { name: 'Storely AI' }))
  expect(await screen.findByText('Ramesh Kumar ka ₹70.00 baki hai.')).toBeVisible()
  fireEvent.click(screen.getByText('New chat'))
  expect(await screen.findByText('Namaste! How can I help today?')).toBeVisible()
})

test('Stop keeps shown cards, ignores the late answer and keeps the history from before', async () => {
  let release = () => {}
  const calls = fakeApi([...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', access)])
  const other = globalThis.fetch
  let at = 0
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (!path.endsWith('/chat')) return other(path, init)
    const body = JSON.parse(init.body as string) as Body
    calls.push({ method: 'POST', path, body, headers: new Headers() })
    if (at++ === 1) await new Promise<void>((resolve, reject) => { release = resolve; init.signal!.addEventListener('abort', () => reject(init.signal!.reason)) })
    // The first step already carries a result, so a card is on screen before the answer.
    const reply = at === 1 ? { ...website[0]!.reply!, append: [...website[0]!.reply!.append as [], (website[1]!.reply!.append as unknown[])[0]] } : website[1]!.reply!
    return new Response(JSON.stringify({ ...reply, step: body.step, conversation_id: body.conversation_id, turn_id: body.turn_id }))
  })
  renderApp('/assist')
  await ask('Ramesh ka kitna baki hai?')
  expect(await screen.findByRole('region', { name: 'Customer dues' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
  expect(await screen.findByText('You stopped this answer.')).toBeVisible()
  release()
  await ask('Aur?')
  await waitFor(() => expect(chats(calls)).toHaveLength(3))
  expect(chats(calls)[2]).toMatchObject({ step: 0, history: [] })
  expect(screen.getByText('You stopped this answer.')).toBeVisible()
  expect(screen.getAllByRole('region', { name: 'Customer dues' })[0]).toBeVisible()
})

test('a failed question can be asked again, and used-up questions close the box', async () => {
  let failed = false
  const none: AccessV2 = { ...access, analyst: { available: false, questions_left: 0, chats_left: null }, reason: 'ai_daily_limit' }
  const calls = fakeApi([...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', access)])
  const other = globalThis.fetch
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (!path.endsWith('/chat')) return other(path, init)
    const body = JSON.parse(init.body as string) as Body
    calls.push({ method: 'POST', path, body, headers: new Headers() })
    if (!failed) { failed = true; return new Response(JSON.stringify({ error: { code: 'ai_unavailable', message: 'provider text' } }), { status: 503 }) }
    return new Response(JSON.stringify({ ...exchanges('analyst-no-tool')[0]!.reply, access: none, conversation_id: body.conversation_id, turn_id: body.turn_id }))
  })
  renderApp('/assist')
  await ask('How do I add an item?')
  expect(await screen.findByText(/Storely AI is unavailable right now/)).toBeVisible()
  expect(screen.queryByText(/provider text/)).toBeNull()
  fireEvent.click(await screen.findByText('Try again'))
  expect(await screen.findByText('Open Items and tap Add.')).toBeVisible()
  expect(chats(calls)[1]!.turn_id).not.toBe(chats(calls)[0]!.turn_id)
  expect(await screen.findByText(/Today’s questions are used/)).toBeVisible()
  expect(screen.getByLabelText('Your question')).toBeDisabled()
})

test('the AI notice names Google and OpenAI, and shows again when its version changes', async () => {
  localStorage.clear()
  let version = 2
  const calls = fakeApi([...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', () => ({ ...access, notice_version: version })),
    ok('POST', root + '/chat', (_: string, body: Body) => ({ ...exchanges('analyst-no-tool')[0]!.reply, access: { ...access, notice_version: version }, conversation_id: body.conversation_id, turn_id: body.turn_id }))])
  renderApp('/assist')
  await ask('How do I add an item?')
  const notice = await screen.findByRole('dialog')
  expect(notice).toHaveTextContent(/Google and OpenAI.*whichever plan/)
  expect(chats(calls)).toHaveLength(0)
  version = 3
  fireEvent.click(within(notice).getByText('Agree and continue'))
  await screen.findByText('Open Items and tap Add.')
  expect(localStorage.getItem('storely.ai-notice.u1')).toBe('2')
  await ask('Again')
  fireEvent.click(within(await screen.findByRole('dialog')).getByText('Not now'))
  expect(chats(calls)).toHaveLength(1)
})

const products = shopData.data.products.map(p => ({ ...p, unit_name: p.unit, gst_percent: '0' }))
const money = (amount: string) => ({ amount, display: '₹' + amount })
const draftReplies = (() => {
  const call = { call_id: 'k1', name: 'propose_bill', arguments: { items: [{ mention: 'aloo', quantity: '2', unit: 'kg' }, { mention: 'milk', quantity: '1', unit: 'pack' }] } }
  const options = ['p1', 'p2'].map(id => products.find(p => p.uuid === id)!)
  const result = { type: 'tool_result', call_id: 'k1', name: 'propose_bill', result: {
    items: [{ mention: 'aloo', status: 'matched', product: 'Potato', quantity: '2', unit: 'kg', price: money('40.00'), amount: money('80.00') },
      { mention: 'milk', status: 'needs_choice', quantity: '1', unit: 'pack', options: options.map(p => ({ name: p.name, unit: p.unit, price: money(p.selling_price) })) }],
    all_matched: false, draft_total: money('80.00'), saved: false, note: 'Draft only', source: 'cloud', coverage: 'synced_records', as_of: '2026-12-23T21:00:00+05:30',
  } }
  const tool_data = { k1: [{ mention: 'aloo', quantity: '2', unit: 'kg', status: 'matched', product_uuid: 'p3', options: [] },
    { mention: 'milk', quantity: '1', unit: 'pack', status: 'needs_choice', options: options.map(p => ({ product_uuid: p.uuid, name: p.name, unit: p.unit })) }] }
  return [
    { ...website[0]!.reply, append: [{ type: 'question', text: 'bill' }, { type: 'tool_call', ...call }], tool_calls: [call] },
    { ...website[1]!.reply, append: [result, { type: 'answer', text: 'Draft ready.' }], answer: 'Draft ready.', tool_data },
  ] as Body[]
})()

test('a draft bill opens on the bill page, unclear items wait for a choice, and nothing is saved', async () => {
  installInvoiceLocks()
  for (const reply of draftReplies) expect(valid('chat_reply', reply)).toBe(true)
  const calls = fakeApi([...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', access), answering(draftReplies),
    ok('GET', /\/products\/p\d$/, (path: string) => ({ product: products.find(p => path.endsWith('/' + p.uuid)) }))])
  renderApp('/assist')
  await ask('2 kilo aloo aur ek milk ka bill')
  const card = await screen.findByRole('region', { name: 'Draft bill' })
  expect(within(card).getByText('₹80.00', { selector: 'dd' })).toBeVisible()
  // The IDs are for the page only.
  expect(JSON.stringify(chats(calls))).not.toMatch(/p3|tool_data/)
  fireEvent.click(await within(card).findByText('Open in bill'))
  expect(await screen.findByLabelText('Quantity for Potato')).toHaveValue('2')
  const list = screen.getByRole('region', { name: '1 item needs a choice' })
  fireEvent.click(within(list).getByRole('button', { name: 'Choose item: milk' }))
  fireEvent.click(await screen.findByText('Amul Milk 500ml'))
  expect(await screen.findByLabelText('Quantity for Amul Milk 500ml')).toHaveValue('1')
  expect(screen.queryByText(/needs a choice/)).toBeNull()
  expect(calls.some(c => c.method === 'POST' && c.path.endsWith('/bills'))).toBe(false)
  expect(window.location.href).not.toMatch(/p3|aloo/)
})

test('a Free shop gets answers but no draft bill to open', async () => {
  fakeApi([FREE, ...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', access), answering(draftReplies)])
  renderApp('/assist')
  expect(await screen.findByText(/Your web access is read-only. You can ask/)).toBeVisible()
  await ask('bill')
  expect(await screen.findByText(/Make this bill in the Storely app/)).toBeVisible()
  expect(screen.queryByText('Open in bill')).toBeNull()
  expect(screen.queryByText('Open bill')).toBeNull()
})

test('the menu keeps Assist while today’s limit is used, and an access outage does not close an open chat', async () => {
  let down = false
  const spent = { ...access, analyst: { ...access.analyst, available: false }, reason: 'ai_daily_limit' }
  const calls = fakeApi([...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', () => { if (down) throw new ApiError(0, 'network', 'x'); return spent })])
  renderApp('/assist')
  expect(await screen.findByRole('link', { name: 'Storely AI' })).toBeVisible()
  await screen.findByRole('heading', { name: 'Storely AI' })
  down = true
  const asked = calls.filter(c => c.path.includes('/access')).length
  window.dispatchEvent(new Event('visibilitychange'))
  await waitFor(() => expect(calls.filter(c => c.path.includes('/access')).length).toBeGreaterThan(asked))
  expect(screen.getByRole('heading', { name: 'Storely AI' })).toBeVisible()
  expect(calls.some(c => c.path === root + '/access')).toBe(false)
})

test('an earlier chat of this tab can be opened again and goes on from its own history', async () => {
  const calls = fakeApi([...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', access), answering([...website, ...website, ...website].map(e => ({ ...e.reply!, access })))])
  renderApp('/assist')
  await ask('Ramesh ka kitna baki hai?')
  await screen.findByText('Ramesh Kumar ka ₹70.00 baki hai.')
  fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
  await ask('Doosra sawal')
  await screen.findByText('Ramesh Kumar ka ₹70.00 baki hai.')
  expect(chats(calls)[2]).toMatchObject({ history: [] })
  fireEvent.click(screen.getByRole('button', { name: 'Open chat: Ramesh ka kitna baki hai?' }))
  await ask('Phir se?')
  await waitFor(() => expect(chats(calls)).toHaveLength(6))
  expect(chats(calls)[4]).toMatchObject({ conversation_id: chats(calls)[0]!.conversation_id, history: website.flatMap(e => e.reply!.append as []) })
  expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toMatch(/Ramesh|sawal/)
})

test('Stocker is named as phone-only, and only to people who may use it', async () => {
  fakeApi([...SIGNED_IN, shop(), ok('GET', root + '/access?v=2', access)])
  const owner = renderApp('/assist')
  expect(await screen.findByText(/In the phone app for now/)).toBeVisible()
  expect(screen.queryByRole('link', { name: /Storely Stocker/ })).toBeNull()
  owner.unmount()
  fakeApi([...SIGNED_IN, shop('staff'), ok('GET', root + '/access?v=2', access)])
  renderApp('/assist')
  expect(await screen.findByRole('link', { name: /Storely Biller/ })).toHaveAttribute('href', '/billing/new')
  expect(screen.queryByText('Storely Stocker')).toBeNull()
})

test('the dashboard offers Biller only where the server does and bills can be made', async () => {
  const offer = (available: boolean) => ok('GET', root + '/access?v=2', { ...access, biller: { available, seconds_left: 600 } })
  fakeApi([...SIGNED_IN, shop('staff'), offer(true)])
  let view = renderApp('/')
  expect(await screen.findByRole('link', { name: /Speak, I’ll bill/ })).toHaveAttribute('href', '/billing/new')
  view.unmount()
  for (const routes of [[...SIGNED_IN, shop('staff'), offer(false)], [FREE, ...SIGNED_IN, shop(), offer(true)]]) {
    fakeApi(routes)
    view = renderApp('/')
    expect(await screen.findByRole('link', { name: /Ask about your shop/ })).toBeVisible()
    expect(screen.queryByRole('link', { name: /Speak, I’ll bill/ })).toBeNull()
    view.unmount()
  }
})

test('staff are told the real reason they cannot open a draft bill, and are offered only their own work', async () => {
  const staff = ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'staff', permissions: ['reports'] }])
  fakeApi([...SIGNED_IN, staff, ok('GET', root + '/access?v=2', access), answering(draftReplies)])
  renderApp('/assist')
  expect(await screen.findByRole('button', { name: 'Who owes me money?' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /Ramesh ka bill/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /supplier|purchase/i })).toBeNull()
  await ask('bill')
  expect(await screen.findByText(/Billing is not part of your work in this shop/)).toBeVisible()
  expect(screen.queryByText(/read-only/)).toBeNull()
})
