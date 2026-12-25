import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { installInvoiceLocks } from '../billing/checkout/invoiceLocksTestSupport'
import { ACTIVE_ENTITLEMENT, answerConfirm, fakeApi, ok, renderApp, SIGNED_IN, type Route } from '../test-utils'
import { billerDevices, type LiveHandlers } from './billerLive'
import messages from './fixtures/v3/cases/messages.json'
import shopData from './fixtures/v3/cases/tools.json'
import type { AccessV2 } from './v3'

// Storely Biller on the real bill page. The scripts of the contract run in biller.test.ts.
const access = messages.valid[0]!.message as AccessV2
const root = '/v1/shops/s1/ai'
// Salt is the one item that is out of stock.
const products = shopData.data.products.map(p => ({ ...p, unit_name: p.unit, gst_percent: '0' }))
const context = 'br1:' + 'a'.repeat(64)
const sent: Record<string, unknown>[] = []
const mic = { start: vi.fn(async () => {}), stop: vi.fn(), chime: vi.fn() }
const original = { ...billerDevices }
let on: LiveHandlers

beforeEach(() => {
  installInvoiceLocks()
  localStorage.setItem('storely.ai-notice.u1', '2')
  localStorage.setItem('storely.ai-languages.u1', 'hi')
  sent.length = 0
  billerDevices.mic = () => mic
  billerDevices.socket = (_, handlers) => {
    on = handlers
    return { send: message => sent.push(JSON.parse(message)), sound: () => {}, backlog: () => 0, close: () => {} }
  }
})
afterEach(() => { Object.assign(billerDevices, original); vi.unstubAllGlobals(); vi.clearAllMocks(); localStorage.clear() })

const receive = (message: object) => act(async () => on.message(JSON.stringify(message)))
const item = (mention: string, quantity: string, unit: string) => ({ mention, quantity, unit })
const found = (mention: string, quantity: string, uuid: string) => {
  const { unit } = products.find(p => p.uuid === uuid)!
  return { ...item(mention, quantity, unit), status: 'matched', product_uuid: uuid, options: [] }
}
const milk = { ...item('milk', '1', 'pack'), status: 'needs_choice', options: ['p1', 'p2'].map(id => ({ product_uuid: id, name: products.find(p => p.uuid === id)!.name, unit: 'pack' })) }
const say = (seq: number, match: { mention: string; quantity: string; unit: string }[], more: object = {}) =>
  receive({ type: 'tool.call', seq, call_id: 'k' + seq, name: 'propose_bill', arguments: { items: match.map(m => item(m.mention, m.quantity, m.unit)), ...more }, match })
const fix = (seq: number, args: object) => receive({ type: 'tool.call', seq, call_id: 'k' + seq, name: 'correct_bill_item', arguments: args })

function open(...routes: Route[]) {
  const calls = fakeApi([...routes, ...SIGNED_IN, ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'staff' }]),
    ok('GET', root + '/access?v=2', access),
    ok('POST', root + '/sessions', { v: 3, session_id: 's1', ticket: 'A'.repeat(43), ticket_expires_at: '2099-01-01T00:00:00Z', seconds_left: 240 }),
    ok('GET', /\/products\/p\d$/, (path: string) => ({ product: products.find(p => path.endsWith('/' + p.uuid)) })),
    ok('GET', /customers\/accounts/, { items: [], next_cursor: null }),
    ok('POST', '/v1/shops/s1/bills/preview', { subtotal: '80.00', discount_amount: '0', cgst_amount: '0', sgst_amount: '0', igst_amount: '0', total: '80.00', reviewed_context: context, lines: [] }),
  ])
  return { calls, ...renderApp('/billing/new') }
}
async function listen() {
  fireEvent.click(await screen.findByRole('button', { name: 'Start voice billing' }))
  await waitFor(() => expect(mic.start).toHaveBeenCalled())
  await act(async () => { await Promise.resolve(); on.open() })
  await receive({ type: 'session.ready', seconds_left: 240 })
  expect(await screen.findByText('Listening')).toBeVisible()
}

test('adds spoken items in order, corrects one with Undo, and a hand edit locks it', async () => {
  const { calls } = open()
  await listen()
  expect(screen.queryByText(/Assist · Add items/)).toBeNull()
  await receive({ type: 'transcript', text: 'do kilo aloo' })
  expect(screen.getByText('do kilo aloo')).toBeVisible()
  expect(screen.queryByLabelText('Quantity for Potato')).toBeNull()
  await say(1, [found('aloo', '2', 'p3')])
  await say(2, [found('sabun', '1', 'p5')])
  expect(await screen.findByLabelText('Quantity for Potato')).toHaveValue('2')
  expect(await screen.findByLabelText('Quantity for Soap')).toHaveValue('1')
  await waitFor(() => expect(mic.chime).toHaveBeenCalledTimes(2))
  await fix(3, { ref: 'v1', action: 'set_quantity', quantity: '3' })
  expect(await screen.findByText('Potato: 3 kg')).toBeVisible()
  expect(screen.getByLabelText('Quantity for Potato')).toHaveValue('3')
  fireEvent.click(screen.getByText('Undo'))
  await waitFor(() => expect(screen.getByLabelText('Quantity for Potato')).toHaveValue('2'))
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ type: 'bill.changed', changed: [{ ref: 'v1', quantity: '2', status: 'added' }] }))
  fireEvent.change(screen.getByLabelText('Quantity for Potato'), { target: { value: '5' } })
  await fix(4, { ref: 'v1', action: 'remove' })
  expect(await screen.findByText('You changed this item by hand. Fix it by touch.')).toBeVisible()
  expect(screen.getByLabelText('Quantity for Potato')).toHaveValue('5')
  await fix(5, { ref: 'v2', action: 'remove' })
  expect(await screen.findByText('Soap removed')).toBeVisible()
  expect(screen.queryByLabelText('Quantity for Soap')).toBeNull()
  fireEvent.click(screen.getByText('Undo'))
  expect(await screen.findByLabelText('Quantity for Soap')).toHaveValue('1')
  // No price ever leaves in a live message, and no agent saves a bill.
  expect(JSON.stringify(sent)).not.toMatch(/price|total|40\.00/)
  expect(calls.some(c => c.method === 'POST' && c.path.endsWith('/bills'))).toBe(false)
})

test('asks for the billing languages once, before the first voice bill', async () => {
  localStorage.removeItem('storely.ai-languages.u1')
  const { calls } = open()
  fireEvent.click(await screen.findByRole('button', { name: 'Start voice billing' }))
  const dialog = await screen.findByRole('dialog', { name: 'Which languages do you bill in?' })
  const box = (name: RegExp) => within(dialog).getByRole('checkbox', { name })
  expect(box(/Hindi/)).toBeChecked()
  expect(mic.start).not.toHaveBeenCalled()
  fireEvent.click(box(/Hindi/))
  fireEvent.click(box(/Odia/))
  fireEvent.click(box(/Hindi/))
  expect(box(/Bengali/)).toBeDisabled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(mic.start).toHaveBeenCalled())
  await waitFor(() => expect(calls.find(c => c.path === root + '/sessions')?.body).toMatchObject({ languages: ['or', 'hi'] }))
  expect(localStorage.getItem('storely.ai-languages.u1')).toBe('or,hi')
})

test('an out-of-stock item is added by voice and by choosing it, with a warning', async () => {
  open()
  await listen()
  await say(1, [found('namak', '2', 'p4'), found('aloo', '2', 'p3')])
  expect(await screen.findByLabelText('Quantity for Salt')).toHaveValue('2')
  expect(screen.getByLabelText('Quantity for Potato')).toHaveValue('2')
  const why = 'Salt is out of stock. It is on the bill; stock will go below zero.'
  expect(screen.getAllByText(why)).toHaveLength(1)
  expect(screen.queryByRole('region', { name: /needs a choice/ })).toBeNull()
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ result: { items: [{ ref: 'v1', status: 'added', name: 'Salt' }, { ref: 'v2', status: 'added' }] } }))
  expect(JSON.stringify(sent)).not.toMatch(/stock/i)
  await say(2, [{ ...item('namak', '1', 'kg'), status: 'needs_choice', options: [{ product_uuid: 'p4', name: 'Salt', unit: 'kg' }] } as never])
  fireEvent.click(await screen.findByRole('button', { name: 'Choose item: namak' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByText('Salt'))
  await waitFor(() => expect(screen.getByLabelText('Quantity for Salt')).toHaveValue('3'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getAllByText(why)).toHaveLength(2)
})

test('clearing the bill ends voice billing, and an item still being looked up does not come back', async () => {
  let load = () => {}
  const first = open()
  const other = globalThis.fetch
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('/products/p5')) await new Promise<void>(resolve => { load = resolve })
    return other(path, init)
  })
  await listen()
  await say(1, [found('aloo', '2', 'p3')])
  await screen.findByLabelText('Quantity for Potato')
  await say(2, [found('sabun', '1', 'p5')])
  fireEvent.click(screen.getByRole('button', { name: 'Clear bill' }))
  await answerConfirm('Clear this bill?', 'Clear bill')
  await waitFor(() => expect(screen.queryByLabelText('Quantity for Potato')).toBeNull())
  expect(mic.stop).toHaveBeenCalled()
  await act(async () => { load(); await Promise.resolve() })
  expect(await screen.findByRole('button', { name: 'Start voice billing' })).toBeEnabled()
  expect(screen.queryByLabelText(/^Quantity for/)).toBeNull()
  expect(localStorage.getItem('storely.draft.bill.u1.s1')).toBeNull()
  first.unmount()
  open()
  await screen.findByRole('button', { name: 'Start voice billing' })
  expect(screen.queryByLabelText(/^Quantity for/)).toBeNull()
})

test('checkout first turns the mic off, then asks about unclear items, then saves', async () => {
  const { calls } = open(ok('POST', '/v1/shops/s1/bills', { bill: { uuid: 'b1', bill_number: 'INV-1', total: '80.00', items: [] }, items: [], payments: [] }))
  await listen()
  await say(1, [found('aloo', '2', 'p3'), milk])
  const list = await screen.findByRole('region', { name: '1 item needs a choice' })
  expect(within(list).getByText(/Not on the bill or in the total/)).toBeVisible()
  const create = await screen.findByRole('button', { name: /Generate bill/ })
  await waitFor(() => expect(create).toBeEnabled())
  fireEvent.click(create)
  expect(await screen.findByText(/The mic was turned off/)).toBeVisible()
  expect(sent.at(-1)).toEqual({ type: 'mic.stop' })
  await receive({ type: 'session.ended', reason: 'user', seconds_used: 9 })
  await screen.findByRole('button', { name: 'Start voice billing' })
  fireEvent.click(create)
  expect(await screen.findByText('1 item is not on the bill yet. Choose or remove it first.')).toBeVisible()
  await waitFor(() => expect(list).toHaveFocus())
  expect(calls.some(c => c.path.endsWith('/bills') && c.method === 'POST')).toBe(false)
  fireEvent.click(within(list).getByRole('button', { name: 'Remove: milk' }))
  await waitFor(() => expect(screen.queryByText(/not on the bill yet/)).toBeNull())
  fireEvent.click(await screen.findByLabelText('Paid in full'))
  await waitFor(() => expect(create).toBeEnabled())
  fireEvent.click(create)
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/bills') && c.method === 'POST')).toBe(true))
})

test('voice items and unclear items come back after a reload, and refs go on', async () => {
  const first = open()
  await listen()
  await say(1, [found('aloo', '2', 'p3'), milk])
  await screen.findByRole('region', { name: '1 item needs a choice' })
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ type: 'tool.result' }))
  first.unmount()
  expect(mic.stop).toHaveBeenCalled()
  open()
  expect(await screen.findByLabelText('Quantity for Potato')).toHaveValue('2')
  expect(screen.getByRole('region', { name: '1 item needs a choice' })).toBeVisible()
  sent.length = 0
  mic.start.mockClear()
  await listen()
  expect(sent[1]).toMatchObject({ type: 'bill.state', items: [{ ref: 'v1', status: 'added' }, { ref: 'v2', status: 'needs_choice' }] })
  await say(1, [found('sabun', '1', 'p5')])
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ result: { items: [{ ref: 'v3', name: 'Soap' }] } }))
})

const row = (uuid: string, name: string) => ({ uuid, name, phone: null, balance: '0.00', gstin: null })
const parties = (...rows: object[]) => ok('GET', /customers\/accounts/, { items: rows, next_cursor: null })
const owner = ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }])
const bar = () => within(screen.getByRole('region', { name: 'Customer' }))

test('the only party that fits goes on the bill at once, with Undo', async () => {
  open(parties(row('c1', 'Ramesh Kumar'), row('c2', 'Rameshwar Traders')))
  await listen()
  await say(1, [found('aloo', '1', 'p3')], { customer_name: 'Ramesh' })
  expect(await screen.findByText('Ramesh Kumar added to the bill')).toBeVisible()
  expect(bar().getByText('Ramesh Kumar', { selector: 'strong' })).toBeVisible()
  // Hearing the short name again asks nothing; another name never replaces the customer.
  await say(2, [found('aloo', '1', 'p3')], { customer_name: 'Ramesh' })
  expect(screen.queryByText('You said “Ramesh”. Who is it?')).toBeNull()
  fireEvent.click(screen.getByText('Ramesh Kumar added to the bill').parentElement!.querySelector('button')!)
  expect(bar().getByText('Walk-in / Cash')).toBeVisible()
  // Taken back once, so it is only offered.
  await say(3, [found('aloo', '1', 'p3')], { customer_name: 'Ramesh' })
  expect(bar().getByText('Walk-in / Cash')).toBeVisible()
  fireEvent.click(await screen.findByRole('button', { name: /Ramesh Kumar · No phone/ }))
  expect(bar().getByText('Ramesh Kumar', { selector: 'strong' })).toBeVisible()
  await say(4, [found('aloo', '1', 'p3')], { customer_name: 'Suresh' })
  expect(await screen.findByText('You said “Suresh”. Who is it?')).toBeVisible()
  expect(bar().getByText('Ramesh Kumar', { selector: 'strong' })).toBeVisible()
  expect(await screen.findByLabelText('Quantity for Potato')).toHaveValue('4')
  expect(JSON.stringify(sent)).not.toMatch(/Ramesh|Suresh/)
})

test('a name said alone in the middle of the bill is used', async () => {
  open(parties(row('c1', 'Ramesh Kumar')))
  await listen()
  await say(1, [found('aloo', '1', 'p3')])
  await receive({ type: 'tool.call', seq: 2, call_id: 'k2', name: 'set_bill_customer', arguments: { customer_name: 'Ramesh' } })
  expect(await screen.findByText('Ramesh Kumar added to the bill')).toBeVisible()
  expect(bar().getByText('Ramesh Kumar', { selector: 'strong' })).toBeVisible()
  // The server is never told whether the party is saved.
  expect(sent).toContainEqual({ type: 'tool.result', call_id: 'k2', name: 'set_bill_customer', result: { status: 'noted' } })
  expect(JSON.stringify(sent)).not.toMatch(/Ramesh/)
})

test('several parties are listed, and a new one is made only when tapped', async () => {
  const { calls } = open(owner, parties(row('c1', 'Ravi Kumar'), row('c2', 'Ravi Shah')), ok('POST', '/v1/shops/s1/customers', { customer: row('c9', 'Ravi') }))
  await listen()
  await say(1, [found('aloo', '1', 'p3')], { customer_name: 'Ravi' })
  const list = within(await screen.findByRole('region', { name: 'You said “Ravi”. Who is it?' }))
  expect(list.getByRole('button', { name: /Ravi Kumar/ })).toBeVisible()
  expect(list.getByRole('button', { name: /Ravi Shah/ })).toBeVisible()
  expect(bar().getByText('Walk-in / Cash')).toBeVisible()
  const made = () => calls.filter(c => c.method === 'POST' && c.path === '/v1/shops/s1/customers')
  expect(made()).toHaveLength(0)
  fireEvent.click(list.getByRole('button', { name: '+ Create new party “Ravi”' }))
  expect(await bar().findByText('Ravi', { selector: 'strong' })).toBeVisible()
  expect(made()).toHaveLength(1)
  expect(made()[0]!.body).toEqual({ name: 'Ravi' })
  expect(made()[0]!.headers.get('Idempotency-Key')).toBeTruthy()
})

test('staff can use a new name on the bill but not save a party', async () => {
  const { calls } = open()
  await listen()
  await say(1, [found('aloo', '1', 'p3')], { customer_name: 'Suresh' })
  fireEvent.click(await screen.findByRole('button', { name: '+ Use “Suresh” on this bill' }))
  expect(bar().getByText('Suresh', { selector: 'strong' })).toBeVisible()
  expect(calls.some(c => c.method === 'POST' && c.path.endsWith('/customers'))).toBe(false)
})

test('a typed name without a match offers a new party', async () => {
  open(owner, ok('POST', '/v1/shops/s1/customers', { customer: row('c9', 'Mohan Stores') }))
  fireEvent.change(await screen.findByLabelText('Find a customer'), { target: { value: 'Mohan Stores' } })
  fireEvent.click(await screen.findByRole('button', { name: '+ Create new party “Mohan Stores”' }))
  expect(await bar().findByText('Mohan Stores', { selector: 'strong' })).toBeVisible()
})

test('shows the time warning and why the mic turned off', async () => {
  open()
  await listen()
  await receive({ type: 'limit.warning', seconds_left: 60 })
  expect(await screen.findByText('Voice time ends in 60 seconds')).toBeVisible()
  await receive({ type: 'session.ended', reason: 'limit', seconds_used: 240 })
  expect(await screen.findByText(/Today’s voice time is used/)).toBeVisible()
})

test('leaving the page ends the session', async () => {
  open()
  await listen()
  act(() => { window.dispatchEvent(new Event('pagehide')) })
  expect(mic.stop).toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: 'Start voice billing' })).toBeVisible()
})

test('no voice time left, or a Free shop: the mic cannot start', async () => {
  const none = { ...access, biller: { available: false, seconds_left: 0 }, reason: 'ai_daily_limit' }
  const first = open(ok('GET', root + '/access?v=2', none))
  expect(await screen.findByText(/Today’s voice time is used/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Start voice billing' })).toBeDisabled()
  first.unmount()
  open(ok('GET', '/v1/shops/s1/entitlement', { ...ACTIVE_ENTITLEMENT, premium: false, plan: 'free', tier: 'free', web_write: false }))
  await screen.findByRole('navigation', { name: 'Main' })
  expect(screen.queryByRole('button', { name: 'Start voice billing' })).toBeNull()
})
