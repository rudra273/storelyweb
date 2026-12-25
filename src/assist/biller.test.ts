import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { outOfStock } from '../billing/checkout/cart'
import type { Product } from '../products/queries'
import cases from './fixtures/v3/cases/biller.json'
import matching from './fixtures/v3/cases/matching.json'
import shop from './fixtures/v3/cases/tools.json'
import { asOption, BillerItems, isUnclear, itemName, quantityText, type BillerHost } from './billerItems'
import { billerDevices, BillerLive, type BillerStop, type BillerView, type LiveHandlers } from './billerLive'
import { valid } from './contractSupport'
import { amountIn } from './units'
import { fakeApi, ok } from '../test-utils'
import type { Match } from './v3'

// Everything is in stock unless a case lists it in `out_of_stock`.
const products = shop.data.products.map(p => ({ ...p, unit_name: p.unit, quantity: '50' }) as unknown as Product)
const byName = (name: string) => products.find(p => p.name === name)!
const TICKET = 'A'.repeat(43)

type Item = { mention: string; quantity: string; unit: string }
/** What the server puts in `tool.call.match`, for the tests below. The shared scripts carry
 *  their own as `web_match`. The outcome for each word comes from the shared matching cases. */
function matchOf({ mention, quantity, unit }: Item): Match {
  const known = matching.cases.find(c => c.item.mention === mention)!
  const base = { mention, quantity, unit }
  return known.status === 'matched' ? { ...base, status: 'matched', product_uuid: byName(known.product!).uuid, options: [] }
    : { ...base, status: known.status as 'needs_choice' | 'not_found', options: (known.options ?? []).map(name => asOption(byName(name))) }
}

class Bill implements BillerHost {
  lines: { product: Product; quantity: number }[] = []
  busy = false
  fail = false
  readonly loading = new Map<string, () => void>()
  /** Products wait here until the test lets them go. */
  slow = false
  sold: string[] = []
  saves = vi.fn()
  customer = vi.fn()
  added = vi.fn()
  corrected = vi.fn()
  refused = vi.fn()
  product(uuid: string) {
    const found = products.find(p => p.uuid === uuid)!
    const product = this.sold.includes(found.name) ? { ...found, quantity: '0' } : found
    return this.slow ? new Promise<Product>(resolve => { this.loading.set(uuid, () => resolve(product)) }) : Promise.resolve(product)
  }
  blocked() { return this.busy }
  change(uuid: string, delta: number, product?: Product) {
    if (delta > 0 && product && outOfStock(product)) return false
    const line = this.lines.find(l => l.product.uuid === uuid)
    if (!line) { this.lines.push({ product: product ?? products.find(p => p.uuid === uuid)!, quantity: delta }); return true }
    line.quantity += delta
    this.lines = this.lines.filter(l => l.quantity > 0)
    return true
  }
  lineQuantity(uuid: string) { return this.lines.find(l => l.product.uuid === uuid)?.quantity ?? null }
  async save() { if (this.fail) throw new Error('storage'); this.saves(this.shown()) }
  shown() { return this.lines.map(l => [l.product.name, quantityText(l.quantity)]) }
}

class Script {
  static last: Script
  sent: Record<string, unknown>[] = []
  sounds: ArrayBuffer[] = []
  closed = false
  waiting = 0
  readonly on: LiveHandlers
  constructor(on: LiveHandlers) { this.on = on; Script.last = this }
  send(message: string) { this.sent.push(JSON.parse(message)) }
  sound(pcm: ArrayBuffer) { this.sounds.push(pcm) }
  backlog() { return this.waiting }
  close() { this.closed = true }
  receive(message: object) { this.on.message(JSON.stringify(message)) }
  ready(seconds = 240) { this.receive({ type: 'session.ready', seconds_left: seconds }) }
}

const mic = { sound: (() => {}) as (pcm: ArrayBuffer) => void, lost: () => {}, start: vi.fn(), stop: vi.fn(), chime: vi.fn() }
const original = { ...billerDevices }
const flush = () => vi.advanceTimersByTimeAsync(0)
let session = 0

beforeEach(() => {
  vi.useFakeTimers()
  session = 0
  mic.start.mockImplementation(async (sound, lost) => { Object.assign(mic, { sound, lost }) })
  billerDevices.mic = () => mic
  billerDevices.socket = (url, on) => {
    expect(url).toBe('wss://' + window.location.host + '/ai/live')
    return new Script(on)
  }
})
afterEach(() => { Object.assign(billerDevices, original); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks() })

const granted = () => ({ v: 3, session_id: 's' + ++session, ticket: TICKET, ticket_expires_at: '2099-01-01T00:00:00Z', seconds_left: 240 })
function start(bill = new Bill(), reply: Parameters<typeof ok>[2] = granted, status = 200, items = new BillerItems()) {
  const calls = fakeApi([ok('POST', '/ai/sessions', reply, status)])
  items.attach(bill)
  const views: BillerView[] = []
  const live = new BillerLive({ base: '/ai', items, languages: ['hi'], show: view => views.push(view) })
  let stop: BillerStop | undefined
  void live.run().then(s => { stop = s })
  return { bill, items, live, calls, views, stop: () => stop }
}

type Step = { from: 'client' | 'server'; message: Record<string, unknown>; web_match?: Match[] } | { from: 'user'; action: Record<string, string> }

test.each(cases.cases.map(c => [c.id, c] as const))('%s', async (_, c) => {
  const script = c.script as unknown as Step[]
  const bill = new Bill()
  for (const [name, quantity] of ('bill_before' in c ? c.bill_before : []) as [string, string][]) bill.change(byName(name).uuid, Number(quantity) * 1000, byName(name))
  bill.slow = 'match_finishes' in c
  bill.sold = 'out_of_stock' in c ? c.out_of_stock as string[] : []
  const run = start(bill)
  await flush()
  let socket = Script.last
  socket.on.open()
  // Most scripts begin after the start.
  let seen = 0
  if (script[0]!.from !== 'client' || (script[0]!.message.type !== 'auth')) {
    expect(socket.sent.map(m => m.type)).toEqual(['auth', 'bill.state'])
    seen = 2
    socket.ready()
  }
  for (const step of script) {
    if (step.from === 'server') {
      socket.receive(step.web_match ? { ...step.message, match: step.web_match } : step.message)
      await flush()
    } else if (step.from === 'user') {
      const { choose, product, undo, set_line, quantity } = step.action
      if (choose) expect(await run.items.choose(choose, byName(product!))).toBe(true)
      if (undo) expect(await run.items.undo(undo)).toBe(true)
      if (set_line) {
        bill.lines.find(l => l.product.name === set_line)!.quantity = Number(quantity) * 1000
        run.items.lineEdited(byName(set_line).uuid)
        await vi.advanceTimersByTimeAsync(500)
      }
    } else {
      if (bill.slow) {
        // The second match is ready first, and must wait its turn.
        for (const call of (c as unknown as { match_finishes: string[] }).match_finishes) {
          const at = script.find(s => s.from === 'server' && s.message.call_id === call) as unknown as { message: { arguments: { items: Item[] } } }
          bill.loading.get(matchOf(at.message.arguments.items[0]!).product_uuid!)!()
          await flush()
        }
        bill.slow = false
      }
      if (step.message.type === 'auth' && step.message.session_id !== 's1') {
        // The page asks for a new ticket and opens a new connection.
        await vi.advanceTimersByTimeAsync(300)
        expect(Script.last).not.toBe(socket)
        socket = Script.last
        socket.on.open()
        seen = 0
      }
      if (step.message.type === 'mic.stop') run.live.stop()
      expect(socket.sent[seen]).toEqual(step.message)
      expect(valid('live_from_client', socket.sent[seen])).toBe(true)
      seen++
    }
  }
  expect(socket.sent).toHaveLength(seen)
  expect(bill.shown()).toEqual(c.bill)
  expect(bill.customer.mock.calls.flat()).toEqual('customers' in c ? c.customers : [])
  expect(run.items.snapshot().items.filter(isUnclear).map(itemName)).toEqual(c.unclear)
  // The bill is saved before each result, and voice never saves a real bill.
  if (c.bill.length && script.some(s => s.from === 'client' && s.message.type === 'tool.result' && s.message.name === 'propose_bill')) expect(bill.saves).toHaveBeenCalled()
  if (c.id === 'biller-start-and-stop') { await flush(); expect(run.stop()).toEqual({ end: 'user' }); expect(mic.stop).toHaveBeenCalled() }
  if (c.id === 'biller-limit') { expect(run.stop()).toEqual({ end: 'limit' }); expect(run.views.some(v => v.warning === 60)).toBe(true) }
})

test.each(matching.units)('$quantity $unit sold in $sold_in', ({ quantity, unit, sold_in, becomes, same }) => {
  expect(amountIn(Math.round(Number(quantity) * 1000), unit, sold_in)).toEqual({ amount: Math.round(Number(becomes) * 1000), same })
})

const call = (seq: number, id: string, items: Item[], more: object = {}) => ({ type: 'tool.call', seq, call_id: id, name: 'propose_bill', arguments: { items, ...more }, match: items.map(matchOf) })
const aloo = { mention: 'aloo', quantity: '2', unit: 'kg' }
const milk = { mention: 'milk', quantity: '1', unit: 'pack' }
const correct = (seq: number, id: string, args: object) => ({ type: 'tool.call', seq, call_id: id, name: 'correct_bill_item', arguments: args })
async function listening(...args: Parameters<typeof start>) {
  const run = start(...args)
  await flush()
  Script.last.on.open()
  Script.last.ready()
  return { ...run, socket: Script.last }
}

test('asks for the session with the contract message and never puts a ticket in the address', async () => {
  const { calls, socket } = await listening()
  expect(valid('session_request', calls[0]!.body)).toBe(true)
  expect(socket.sent[0]).toEqual({ type: 'auth', v: 3, session_id: 's1', ticket: TICKET })
})

test('no time left: the mic never opens', async () => {
  const run = start(new Bill(), { error: { code: 'ai_daily_limit', message: 'x' } }, 429)
  await flush()
  expect(run.stop()).toEqual({ end: 'failed', code: 'ai_daily_limit' })
  expect(mic.start).not.toHaveBeenCalled()
})

test('early sound waits, at most 8 seconds of it, and goes first', async () => {
  start()
  await flush()
  for (let i = 0; i < 450; i++) mic.sound(new Uint16Array([i, ...Array(319).fill(0)]).buffer)
  const socket = Script.last
  socket.on.open()
  expect(socket.sounds).toHaveLength(0)
  socket.ready()
  expect(socket.sounds).toHaveLength(400)
  expect(new Uint16Array(socket.sounds[0]!)[0]).toBe(50)
  mic.sound(new ArrayBuffer(640))
  mic.sound(new ArrayBuffer(3))
  mic.sound(new ArrayBuffer(9000))
  expect(socket.sounds).toHaveLength(401)
})

test('a lost network reconnects 3 times, sends no old sound, then stops the mic', async () => {
  const { socket, views, stop, bill } = await listening()
  socket.receive(call(1, 'k1', [aloo]))
  await flush()
  for (const wait of [300, 2000, 5000]) {
    Script.last.on.closed()
    await flush()
    expect(views.at(-1)!.phase).toBe('reconnecting')
    mic.sound(new ArrayBuffer(640))
    await vi.advanceTimersByTimeAsync(wait)
    Script.last.on.open()
    expect(Script.last.sent[1]).toMatchObject({ type: 'bill.state', items: [{ ref: 'v1', quantity: '2' }] })
    Script.last.ready()
    expect(Script.last.sounds).toHaveLength(0)
  }
  Script.last.on.closed()
  await flush()
  expect(stop()).toEqual({ end: 'offline' })
  expect(mic.stop).toHaveBeenCalled()
  expect(bill.shown()).toEqual([['Potato', '2']])
})

test.each([['silence', {}], ['access_changed', {}], ['replaced', {}], ['limit', {}]])('%s turns the mic off without reconnecting', async (reason, more) => {
  const { socket, stop, calls } = await listening()
  socket.receive({ type: 'session.ended', reason, seconds_used: 5, ...more })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(stop()).toEqual({ end: reason })
  expect(mic.stop).toHaveBeenCalled()
  expect(calls).toHaveLength(1)
})

test('an error shows its code, and an unknown message ends the session', async () => {
  const first = await listening()
  first.socket.receive({ type: 'session.ended', reason: 'error', code: 'ai_capacity', seconds_used: 5 })
  await flush()
  expect(first.stop()).toEqual({ end: 'failed', code: 'ai_capacity' })
  const second = await listening()
  second.socket.receive({ type: 'turn.result', events: [] })
  await flush()
  expect(second.stop()).toEqual({ end: 'failed' })
  expect(second.socket.closed).toBe(true)
})

test('after the mic is off, the last items still arrive, for 5 seconds at most', async () => {
  const { live, socket, stop, bill } = await listening()
  live.stop()
  expect(mic.stop).toHaveBeenCalled()
  expect(socket.sent.at(-1)).toEqual({ type: 'mic.stop' })
  socket.receive(call(1, 'k1', [aloo]))
  await flush()
  expect(socket.sent.at(-1)).toMatchObject({ type: 'tool.result', call_id: 'k1' })
  expect(stop()).toBeUndefined()
  await vi.advanceTimersByTimeAsync(5000)
  expect(stop()).toEqual({ end: 'user' })
  expect(bill.shown()).toEqual([['Potato', '2']])
})

test('writing waits while the bill is busy, and the mic does not', async () => {
  const { socket, bill, items } = await listening()
  bill.busy = true
  socket.receive(call(1, 'k1', [aloo]))
  socket.receive(call(2, 'k2', [milk]))
  mic.sound(new ArrayBuffer(640))
  await flush()
  expect(bill.shown()).toEqual([])
  expect(socket.sounds).toHaveLength(1)
  bill.busy = false
  items.resume()
  await flush()
  expect(socket.sent.slice(2).map(m => m.call_id)).toEqual(['k1', 'k2'])
  expect(bill.shown()).toEqual([['Potato', '2']])
})

test('a call written after the connection dropped is in the next connection, not answered on it', async () => {
  const { socket, bill, items } = await listening()
  bill.busy = true
  socket.receive(call(1, 'k1', [aloo]))
  await flush()
  socket.receive({ type: 'session.ended', reason: 'provider_lost', seconds_used: 1 })
  await vi.advanceTimersByTimeAsync(300)
  Script.last.on.open()
  Script.last.ready()
  expect(Script.last.sent[1]).toEqual({ type: 'bill.state', items: [] })
  bill.busy = false
  items.resume()
  await flush()
  expect(bill.shown()).toEqual([['Potato', '2']])
  expect(socket.sent.some(m => m.type === 'tool.result') || Script.last.sent.some(m => m.type === 'tool.result')).toBe(false)
  expect(Script.last.sent.at(-1)).toMatchObject({ type: 'bill.changed', changed: [{ ref: 'v1', status: 'added' }] })
})

test('a failed save takes the item back and reports an error', async () => {
  const { socket, bill, items } = await listening()
  bill.fail = true
  socket.receive(call(1, 'k1', [aloo]))
  await flush()
  expect(bill.shown()).toEqual([])
  expect(items.snapshot().items).toEqual([])
  expect(socket.sent.at(-1)).toMatchObject({ is_error: true, call_id: 'k1' })
  expect(valid('live_from_client', socket.sent.at(-1))).toBe(true)
  expect(bill.added).not.toHaveBeenCalled()
})

test('bad inputs change nothing, and an item the page cannot load joins the list', async () => {
  const { socket, bill, items } = await listening()
  socket.receive({ ...call(1, 'k1', [aloo]), arguments: { items: [{ ...aloo, price: '1' }] } })
  await flush()
  expect(bill.shown()).toEqual([])
  expect(socket.sent.at(-1)).toMatchObject({ is_error: true })
  bill.product = () => Promise.reject(new Error('gone'))
  socket.receive(call(2, 'k2', [aloo]))
  await flush()
  expect(items.snapshot().items).toMatchObject([{ ref: 'v1', status: 'not_found', mention: 'aloo' }])
  // Without a match from the server the item is still not lost.
  const { match: _, ...bare } = call(3, 'k3', [milk])
  socket.receive(bare)
  await flush()
  expect(items.snapshot().items).toMatchObject([{ ref: 'v1' }, { ref: 'v2', status: 'not_found' }])
})

test('unclear items can be corrected, removed by voice, and undone', async () => {
  const { socket, items } = await listening()
  socket.receive(call(1, 'k1', [milk]))
  socket.receive(correct(2, 'k2', { ref: 'v1', action: 'set_quantity', quantity: '3' }))
  socket.receive(correct(3, 'k3', { ref: 'v1', action: 'remove' }))
  await flush()
  expect(items.snapshot().items).toEqual([])
  expect(await items.undo('k3')).toBe(true)
  expect(items.snapshot().items).toMatchObject([{ ref: 'v1', status: 'needs_choice', thousandths: 3000 }])
  expect(socket.sent.at(-1)).toMatchObject({ type: 'bill.changed', changed: [{ ref: 'v1', status: 'needs_choice', quantity: '3' }] })
  // k2 can still be undone: the item is what k2 left.
  expect(await items.undo('k2')).toBe(true)
  expect(await items.undo('k2')).toBe(false)
})

test('typing a quantity tells the server once, locks at once, and removing the line removes its refs', async () => {
  const { socket, bill, items } = await listening()
  socket.receive(call(1, 'k1', [aloo]))
  await flush()
  const sent = socket.sent.length
  for (const quantity of [1, 12, 120]) { bill.lines[0]!.quantity = quantity * 1000; items.lineEdited('p3') }
  expect(items.snapshot().items[0]!.status).toBe('locked')
  await vi.advanceTimersByTimeAsync(500)
  expect(socket.sent.slice(sent)).toEqual([{ type: 'bill.changed', changed: [{ ref: 'v1', status: 'locked', name: 'Potato', quantity: '120', unit: 'kg' }], removed: [] }])
  bill.lines = []
  items.lineEdited('p3')
  expect(socket.sent.at(-1)).toEqual({ type: 'bill.changed', changed: [], removed: ['v1'] })
  socket.receive(call(2, 'k2', [aloo]))
  await flush()
  expect(items.snapshot()).toMatchObject({ next: 3, items: [{ ref: 'v2' }] })
})

test('saved voice items come back, refs go on, and Analyst items stay away from the model', async () => {
  const items = new BillerItems({ next: 4, items: [{ ref: 'v3', status: 'needs_choice', mention: 'milk', unit: 'pack', thousandths: 1000, options: [] }] })
  items.attach(new Bill())
  items.addUnclear([matchOf(milk)])
  const { socket } = await listening(new Bill(), granted, 200, items)
  expect(socket.sent[1]).toEqual({ type: 'bill.state', items: [{ ref: 'v3', status: 'needs_choice', name: 'milk', quantity: '1', unit: 'pack' }] })
  const sent = socket.sent.length
  expect(await items.choose('d1', byName('Amul Milk 500ml'))).toBe(true)
  expect(socket.sent).toHaveLength(sent)
  socket.receive(call(1, 'k1', [aloo]))
  await flush()
  expect(socket.sent.at(-1)).toMatchObject({ result: { items: [{ ref: 'v4' }] } })
  expect(new BillerItems({ next: 'x' }).snapshot()).toEqual({ next: 1, items: [] })
})

test('grams go on the bill in the unit the item is sold in', async () => {
  const { bill, items } = await listening()
  const sold = (uuid: string, name: string, unit: string) => ({ ...products[0]!, uuid, name, unit, unit_name: unit }) as unknown as Product
  const haldi = sold('g1', 'Haldi', 'g'), jeera = sold('g2', 'Jeera', 'pkt')
  products.push(haldi, jeera)
  try {
    const said = (mention: string) => ({ mention, quantity: '0.2', unit: 'kg' })
    Script.last.receive({
      type: 'tool.call', seq: 1, call_id: 'k1', name: 'propose_bill', arguments: { items: [said('haldi'), said('jeera')] },
      match: [{ mention: 'haldi', quantity: '200', unit: 'g', status: 'matched', product_uuid: 'g1', options: [] }, { ...said('jeera'), status: 'needs_choice', options: [asOption(jeera)] }],
    })
    await flush()
    expect(bill.shown()).toEqual([['Haldi', '200']])
    // 200 grams is one packet once chosen, never 0.2 of a packet.
    expect(await items.choose('v2', jeera)).toBe(true)
    expect(bill.shown()).toEqual([['Haldi', '200'], ['Jeera', '1']])
    expect(Script.last.sent.at(-1)).toMatchObject({ type: 'bill.changed', changed: [{ ref: 'v2', quantity: '1', unit: 'pkt' }] })
  } finally { products.splice(-2) }
})
