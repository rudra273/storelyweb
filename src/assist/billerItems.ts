import { outOfStock } from '../billing/checkout/cart'
import type { Product } from '../products/queries'
import { amountIn } from './units'
import { ContractError, isAiQuantity, readCorrection, readProposal, readSpokenCustomer, type LiveFromClient, type LiveToolCall, type Match, type ToolOutcome, type VoiceItem, type VoiceStatus } from './v3'

type Option = Match['options'][number]

/** One spoken addition, not a bill line: two of them may share a line. Quantities are
 *  thousandths, so adding and taking away is exact. */
export interface BillerItem {
  /** `v1`, `v2`, … for voice. `d1`, … for an unclear item of an Analyst draft: the live
   *  model never hears of those. */
  ref: string
  status: VoiceStatus
  /** What was said. */
  mention: string
  unit: string
  thousandths: number
  options: Option[]
  /** The item it became on the bill. */
  product?: Option
  /** Why an exact match was not added. For the screen only: the model hears `needs_choice`. */
  outOfStock?: true
}
/** Saved with the bill draft. `next` only grows, so a ref is never used twice on a bill. */
export interface BillerSaved { next: number; items: BillerItem[] }

/** The open bill, as Storely Biller may change it. It holds no way to save a bill. */
export interface BillerHost {
  product(uuid: string): Promise<Product>
  /** The bill cannot change now, for example while it is being saved. */
  blocked(): boolean
  /** Adds `delta` to the product's line, making or removing the line when needed.
   *  False, with nothing changed, when the line cannot take it or `product` is out of stock. */
  change(uuid: string, delta: number, product?: Product): boolean
  /** Null without a line, undefined while its typed quantity is not valid. */
  lineQuantity(uuid: string): number | null | undefined
  /** Saves the lines and the voice items in this browser. */
  save(): Promise<void>
  customer(name: string): void
  added(): void
  corrected(callId: string, before: BillerItem, after: BillerItem | null): void
  refused(why: 'locked' | 'unknown' | 'tooMuch' | 'failed'): void
}

const MAX_REF = 9999
const MAX_STATE = 100
const MAX_BATCH = 20
const HAND_EDIT_MS = 500

export const thousandths = (quantity: string) => Math.round(Number(quantity) * 1000)
export const quantityText = (amount: number) => String(amount / 1000)
export const isUnclear = (item: BillerItem) => item.status === 'needs_choice' || item.status === 'not_found'
export const itemName = (item: BillerItem) => item.product?.name ?? item.mention
export const itemUnit = (item: BillerItem) => item.product ? item.product.unit : item.unit === 'catalog' ? '' : item.unit
const isVoice = (item: BillerItem) => item.ref.startsWith('v')
const number = (item: BillerItem) => Number(item.ref.slice(1)) + (isVoice(item) ? 0 : MAX_REF)
const cut = (text: string, most: number) => [...text].slice(0, most).join('')
export const asOption = (product: Product): Option => ({ product_uuid: product.uuid, name: product.name, unit: product.unit_name ?? '' })

const wire = (item: BillerItem): VoiceItem => ({
  ref: item.ref, status: item.status, name: cut(itemName(item), 200), quantity: quantityText(item.thousandths), unit: cut(itemUnit(item), 40),
})

/** Unreadable voice items are left out. The bill's own lines are checked separately. */
export function readBillerSaved(value: unknown): BillerSaved {
  const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  const option = (v: unknown): v is Option => record(v) && [v.product_uuid, v.name, v.unit].every(x => typeof x === 'string')
  const item = (v: unknown): v is BillerItem => record(v) && typeof v.ref === 'string' && /^[vd][1-9]\d{0,3}$/.test(v.ref) &&
    ['added', 'needs_choice', 'not_found', 'locked'].includes(String(v.status)) && typeof v.mention === 'string' && typeof v.unit === 'string' &&
    Number.isSafeInteger(v.thousandths) && isAiQuantity(quantityText(v.thousandths as number)) &&
    Array.isArray(v.options) && v.options.every(option) && (v.product === undefined ? v.status !== 'added' && v.status !== 'locked' : option(v.product))
  if (!record(value) || !Number.isSafeInteger(value.next) || (value.next as number) < 1 || !Array.isArray(value.items) || !value.items.every(item)) return { next: 1, items: [] }
  const items = value.items as BillerItem[]
  return { next: Math.max(value.next as number, ...items.filter(isVoice).map(i => number(i) + 1)), items }
}

interface Call { seq: number; call: LiveToolCall; link: BillerLink; products: Promise<(Product | null)[]> }
export interface BillerLink { send: (message: LiveFromClient) => void }

/**
 * What voice added to the open bill, and the only code that lets voice change it.
 * Products load side by side; calls are written one by one in spoken order (contract 6.3).
 */
export class BillerItems {
  private host!: BillerHost
  private next: number
  private readonly items = new Map<string, BillerItem>()
  private readonly applied = new Map<string, ToolOutcome>()
  private readonly undoable = new Map<string, { before: BillerItem; after: BillerItem | null }>()
  private readonly queue: Call[] = []
  /** Changed by touch, and not told to the server yet. */
  private readonly touched = new Set<string>()
  private link: BillerLink | null = null
  private pump: Promise<void> | null = null
  private writing = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly listeners = new Set<() => void>()
  private saved: BillerSaved

  constructor(saved?: unknown) {
    this.saved = readBillerSaved(saved)
    this.next = this.saved.next
    for (const item of this.saved.items) this.items.set(item.ref, item)
  }

  /** The bill page gives its current self after every render. */
  attach(host: BillerHost) { this.host = host }

  // ── For React ──

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  snapshot = () => this.saved
  private changed() {
    this.saved = { next: this.next, items: [...this.items.values()].sort((a, b) => number(a) - number(b)) }
    for (const listener of this.listeners) listener()
  }

  // ── Voice ──

  /** Starts a connection. Everything before it is covered by `state()`. */
  open(send: BillerLink['send']): BillerLink {
    clearTimeout(this.timer)
    this.touched.clear()
    return this.link = { send }
  }
  close(link: BillerLink | null) {
    if (this.link !== link) return
    clearTimeout(this.timer)
    this.link = null
  }

  /** `bill.state`: voice items only, the newest hundred. */
  state(): LiveFromClient {
    return { type: 'bill.state', items: this.saved.items.filter(isVoice).slice(-MAX_STATE).map(wire) }
  }

  receive(link: BillerLink, call: LiveToolCall) {
    if (this.link !== link) return
    const known = this.applied.has(call.call_id) || this.queue.some(c => c.call.call_id === call.call_id)
    const products = known || !call.match ? Promise.resolve([]) : Promise.all(call.match.map(m =>
      // An item that cannot be loaded goes to the list on the bill, so nothing said is lost.
      m.status === 'matched' && m.product_uuid ? this.host.product(m.product_uuid).catch(() => null) : null))
    const at = this.queue.findIndex(c => c.link === link && c.seq > call.seq)
    this.queue.splice(at < 0 ? this.queue.length : at, 0, { seq: call.seq, call, link, products })
    this.resume()
  }

  /** Goes on writing after the bill was blocked. */
  resume() {
    if (this.pump || !this.queue.length || this.host.blocked()) return
    this.pump = this.run().finally(() => {
      this.pump = null
      // Something may have come in while the last write ended.
      this.resume()
    })
  }

  /** Resolves when every received call that can be written is written and saved. */
  async settled() {
    while (this.pump) await this.pump
  }

  private async run() {
    while (this.queue.length) {
      const next = this.queue[0]!
      const products = await next.products
      if (this.queue[0] !== next) continue
      if (this.host.blocked()) return
      const { call_id: id, name } = next.call
      this.writing = true
      let outcome = this.applied.get(id)
      try {
        outcome ??= await (name === 'propose_bill' ? this.propose(next.call, products) : name === 'set_bill_customer' ? this.customer(next.call) : this.correct(next.call))
      } catch (error) {
        this.host.refused('failed')
        outcome = { name, result: { error: error instanceof ContractError ? error.message : 'The page could not change the bill' }, is_error: true }
        // A bad input stays bad. Anything else changed nothing, so it may be tried again.
        if (error instanceof ContractError) this.applied.set(id, outcome)
      } finally {
        this.writing = false
        this.queue.splice(this.queue.indexOf(next), 1)
      }
      if (this.link === next.link) next.link.send({ type: 'tool.result', call_id: id, ...outcome })
      // A result never goes to a newer connection. That one hears what changed instead.
      else if ('items' in outcome.result) for (const item of outcome.result.items) this.touched.add(item.ref)
      else if ('ref' in outcome.result && this.items.has(outcome.result.ref) || 'status' in outcome.result && outcome.result.status === 'removed') this.touched.add(outcome.result.ref)
      this.tell()
    }
  }

  /** Saves, or takes the change back. */
  private async save(callId: string, revert: () => void) {
    this.changed()
    try {
      await this.host.save()
    } catch (error) {
      this.applied.delete(callId)
      revert()
      this.changed()
      throw error
    }
  }

  private async propose(call: LiveToolCall, products: (Product | null)[]): Promise<ToolOutcome> {
    const said = readProposal(call.arguments)
    if (this.next + said.items.length - 1 > MAX_REF) throw new ContractError('This bill has too many voice items')
    const match = call.match?.length === said.items.length ? call.match : undefined
    const now = said.items.map(({ mention, quantity, unit }, i): BillerItem => {
      const found = match?.[i]
      const product = products[i]
      const amount = thousandths(quantity)
      const common = { ref: 'v' + this.next++, mention, unit, thousandths: amount }
      // A matched item comes with the quantity in its own unit.
      const own = found ? thousandths(found.quantity) : amount
      if (product && this.host.change(product.uuid, own, product)) return { ...common, thousandths: own, status: 'added', options: [], product: asOption(product) }
      const options = product ? [asOption(product)] : found?.options ?? []
      return { ...common, status: options.length ? 'needs_choice' : 'not_found', options, ...(product && outOfStock(product) ? { outOfStock: true } : {}) }
    })
    for (const item of now) this.items.set(item.ref, item)
    const outcome: ToolOutcome = { name: 'propose_bill', result: { items: now.map(wire) } }
    this.applied.set(call.call_id, outcome)
    await this.save(call.call_id, () => {
      for (const item of now) {
        // Changed by touch meanwhile: it is the merchant's now.
        if (this.items.get(item.ref) !== item) continue
        if (item.product) this.host.change(item.product.product_uuid, -item.thousandths)
        this.items.delete(item.ref)
      }
    })
    if (now.some(i => i.status === 'added')) this.host.added()
    if (said.customer_name) this.host.customer(said.customer_name)
    return outcome
  }

  /** A name said without an item. The server is never told whether it is saved. */
  private customer(call: LiveToolCall): ToolOutcome {
    const { customer_name } = readSpokenCustomer(call.arguments)
    const outcome: ToolOutcome = { name: 'set_bill_customer', result: { status: 'noted' } }
    this.applied.set(call.call_id, outcome)
    this.host.customer(customer_name)
    return outcome
  }

  private async correct(call: LiveToolCall): Promise<ToolOutcome> {
    const ask = readCorrection(call.arguments)
    const before = this.items.get(ask.ref)
    const answer = (status: 'changed' | 'removed' | 'unknown_item' | 'locked' | 'too_much', quantity?: string) => {
      const outcome: ToolOutcome = { name: 'correct_bill_item', result: { ref: ask.ref, status, ...(quantity ? { quantity } : {}) } }
      this.applied.set(call.call_id, outcome)
      return outcome
    }
    if (!before || before.status === 'locked') {
      this.host.refused(before ? 'locked' : 'unknown')
      return answer(before ? 'locked' : 'unknown_item')
    }
    const asked = ask.action === 'remove' ? 0 : thousandths(ask.quantity)
    const amount = ask.action === 'reduce' ? before.thousandths - asked : asked
    if (amount < 0) {
      this.host.refused('tooMuch')
      return answer('too_much')
    }
    const after = amount === 0 ? null : { ...before, thousandths: amount }
    if (!this.swap(before, after)) throw new ContractError('The bill cannot take this quantity')
    const outcome = after ? answer('changed', quantityText(after.thousandths)) : answer('removed')
    await this.save(call.call_id, () => { if ((this.items.get(before.ref) ?? null) === after) this.swap(after, before) })
    this.undoable.set(call.call_id, { before, after })
    this.host.corrected(call.call_id, before, after)
    return outcome
  }

  /** Replaces one voice item and moves its line by the difference. */
  private swap(from: BillerItem | null, to: BillerItem | null, product?: Product) {
    const item = (from ?? to)!
    const delta = (to?.thousandths ?? 0) - (from?.thousandths ?? 0)
    if (item.product && delta !== 0 && !this.host.change(item.product.product_uuid, delta, product)) return false
    if (to) this.items.set(item.ref, to)
    else this.items.delete(item.ref)
    return true
  }

  // ── Touch ──

  /** Tells the server what was changed by touch, after any write in progress. */
  private tell() {
    clearTimeout(this.timer)
    if (this.writing || !this.link || !this.touched.size) return
    const refs = [...this.touched]
    this.touched.clear()
    for (let i = 0; i < refs.length; i += MAX_BATCH) {
      const batch = refs.slice(i, i + MAX_BATCH)
      this.link.send({
        type: 'bill.changed',
        changed: batch.flatMap(ref => { const item = this.items.get(ref); return item ? [wire(item)] : [] }),
        removed: batch.filter(ref => !this.items.has(ref)),
      })
    }
  }

  private touch(refs: string[], wait = 0) {
    for (const ref of refs) if (ref.startsWith('v')) this.touched.add(ref)
    this.changed()
    clearTimeout(this.timer)
    if (wait) this.timer = setTimeout(() => this.tell(), wait)
    else this.tell()
  }

  /** The merchant picked `product` for an unclear item. False when the bill cannot take it. */
  async choose(ref: string, product: Product) {
    const item = this.items.get(ref)
    if (!item || !isUnclear(item) || this.host.blocked()) return false
    const { amount } = amountIn(item.thousandths, item.unit, product.unit_name ?? '')
    if (!this.host.change(product.uuid, amount, product)) return false
    // An Analyst item becomes an ordinary line.
    if (isVoice(item)) this.items.set(ref, { ...item, thousandths: amount, status: 'added', options: [], product: asOption(product), outOfStock: undefined })
    else this.items.delete(ref)
    this.touch([ref])
    await this.host.save()
    return true
  }

  /** The merchant does not want an unclear item. */
  async remove(ref: string) {
    const item = this.items.get(ref)
    if (!item || !isUnclear(item) || this.host.blocked()) return
    this.items.delete(ref)
    this.touch([ref])
    await this.host.save()
  }

  /** Takes back one spoken correction. False when the item changed since. */
  async undo(callId: string) {
    const change = this.undoable.get(callId)
    if (!change || this.host.blocked()) return false
    this.undoable.delete(callId)
    const { before, after } = change
    const same = () => (this.items.get(before.ref) ?? null) === after
    if (!same()) return false
    // The line may be gone: load the product again to bring it back.
    const product = before.product && this.host.lineQuantity(before.product.product_uuid) === null
      ? await this.host.product(before.product.product_uuid).catch(() => undefined) : undefined
    if (this.host.blocked() || !same() || !this.swap(after, before, product)) return false
    this.touch([before.ref])
    await this.host.save()
    return true
  }

  /** The merchant changed or removed this product's line by hand: voice can no longer change it. */
  lineEdited(uuid: string) {
    const line = this.host.lineQuantity(uuid)
    const refs: string[] = []
    for (const item of this.saved.items) {
      if (item.product?.product_uuid !== uuid) continue
      if (line === null) this.items.delete(item.ref)
      // The contract has room for six digits. A half-typed quantity keeps the last good one.
      else this.items.set(item.ref, { ...item, status: 'locked', thousandths: line === undefined ? item.thousandths : Math.min(line, 999_999_999) })
      refs.push(item.ref)
    }
    // Wait for the typing to end. The lock itself does not wait.
    if (refs.length) this.touch(refs, line === null ? 0 : HAND_EDIT_MS)
  }

  /** The bill was cleared or replaced by hand. The numbering goes on. */
  clear() {
    if (!this.items.size) return
    const refs = [...this.items.keys()]
    this.items.clear()
    this.touch(refs)
  }

  /** The unclear items of an Analyst draft join the same list on the bill. */
  addUnclear(found: (Match & { outOfStock?: true })[]) {
    let last = Math.max(0, ...this.saved.items.filter(i => !isVoice(i)).map(i => Number(i.ref.slice(1))))
    for (const { mention, unit, quantity, options, outOfStock } of found) {
      const ref = 'd' + ++last
      this.items.set(ref, { ref, mention, unit, thousandths: thousandths(quantity), options, status: options.length ? 'needs_choice' : 'not_found', ...(outOfStock ? { outOfStock } : {}) })
    }
    if (found.length) this.changed()
  }
}
