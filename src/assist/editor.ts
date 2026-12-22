import { MAX_LINES, outOfStock, type CartItem } from '../billing/checkout/cart'
import { saleQuantity } from '../billing/checkout/quantity'
import type { ProductPage } from '../products/queries'
import type { Operation, ProposalEvent, Result, Session, Turn } from './contract'

export function accepts(event: ProposalEvent, session: Session, cart: string, turn: Pick<Turn, 'turn_id' | 'base_revision'>, seq: number, seen: Set<string>) {
  const ops = event?.payload?.operations
  return event?.v === 1 && event.type === 'draft.proposed' && !!event.event_id &&
    event.cart_id === cart && event.session_id === session.session_id && event.task_id === session.task_id &&
    event.turn_id === turn.turn_id && event.base_revision === turn.base_revision && event.seq === seq &&
    Array.isArray(ops) && ops.length > 0 && ops.length <= 10 &&
    ops.every(op => op.op === 'add' && !!op.op_id && !seen.has(op.op_id) &&
      typeof op.mention === 'string' && op.mention.trim() && op.mention.length <= 100 &&
      typeof op.quantity === 'string' && saleQuantity(op.quantity) && ['kg', 'pc', 'pack'].includes(op.unit)) &&
    new Set(ops.map(op => op.op_id)).size === ops.length
}

const normalized = (text: string) => text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
// The server never sends 'catalog' to this client (supports_named_bills is false).
const units: Record<Operation['unit'], string[]> = { catalog: [], kg: ['kg', 'kilogram', 'kgs', 'किलो'], pack: ['pack', 'packs', 'packet', 'पैक', 'पैकेट'], pc: ['pc', 'pcs', 'piece', 'pieces'] }

const alternate = new Map([['rice', 'चावल'], ['चावल', 'rice'], ['milk', 'दूध'], ['दूध', 'milk']])

/** Keep the original result for exact, ambiguous and incomplete matches. A
 * translation can only nominate the exact alternate name, never a variant. */
export async function catalogPage(mention: string, search: (name: string) => Promise<ProductPage>) {
  const first = await search(mention)
  const name = normalized(mention)
  const alias = alternate.get(name)
  if (!alias || first.next_cursor || first.items.some(p => normalized(p.name) === name)) return first
  const second = await search(alias)
  return second.items.length ? second : first
}

export function resolveAdds(items: CartItem[], customCount: number, operations: Operation[], pages: ProductPage[]) {
  let next = items
  const results: Result[] = operations.map(({ op_id, mention, quantity, unit }, index) => {
    const page = pages[index]!
    const name = normalized(mention)
    const target = page.items.some(p => normalized(p.name) === name) ? name : alternate.get(name)
    const matches = page.items.filter(p => normalized(p.name) === target && units[unit].includes(normalized(p.unit_name ?? '')))
    const product = matches[0]
    if (!page.items.length) return { op_id, status: 'unavailable' }
    if (page.next_cursor || matches.length !== 1 || !product) return { op_id, status: 'needs_choice' }
    if (outOfStock(product) || product.selling_price == null) return { op_id, status: 'unavailable' }
    const prior = next.find(i => i.product.uuid === product.uuid)
    if (!prior && next.length + customCount >= MAX_LINES) return { op_id, status: 'invalid' }
    if (prior && (!saleQuantity(prior.quantity) || prior.product.unit_name !== product.unit_name)) return { op_id, status: 'invalid' }
    // Both operands have at most three decimal places. Keep the editor's decimal strings.
    const sum = saleQuantity((Number(prior?.quantity ?? 0) + Number(quantity)).toFixed(3))
    if (!sum) return { op_id, status: 'invalid' }
    next = prior ? next.map(i => i === prior ? { ...i, quantity: sum } : i) : [...next, { product, quantity: sum }]
    return { op_id, status: 'applied' }
  })
  return { next, results }
}
