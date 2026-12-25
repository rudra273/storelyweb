import { GST_RATE_PROBLEM, isGstRate } from '../../lib/tax'
import type { BilledFields, NewReceiptProduct, ReceiptInput, ReceiptItemInput } from './contracts'

export interface DraftLine {
  id: string
  product_uuid: string
  name: string
  unit: string | null
  quantity: string
  unit_cost: string
  batch_no: string
  expiry_date: string
  new_product?: NewReceiptProduct
  import_key?: string
  import_row_number?: number
  // As billed. With a pack size, quantity, free quantity and unit cost are per pack.
  free_quantity?: string
  pack_name?: string
  pack_size?: string
  rate_includes_tax?: boolean
  line_discount?: string
  gst_percent?: string
  supplier_item_name?: string
  new_selling_price?: string
  new_mrp_price?: string
  /** The item's own cost is kept with GST in it. */
  cost_includes_tax?: boolean
  /** The item's cost before this purchase, in its own GST setting. */
  last_cost?: string
}
const LINE_TEXT = ['free_quantity', 'pack_name', 'pack_size', 'line_discount', 'gst_percent', 'supplier_item_name', 'new_selling_price', 'new_mrp_price', 'last_cost'] as const
export interface PurchaseDraft {
  version: 1
  request_key: string
  purchase_date: string
  supplier_uuid: string
  invoice_number: string
  notes: string
  items: DraftLine[]
  // Freeze the actual request before sending. An uncertain response must be
  // resolved with exactly this payload, even after closing/reloading the app.
  submitted: ReceiptInput | null
  payment_choice?: 'not_recorded' | 'unpaid' | 'partial' | 'paid'
  paid_now?: string
  payment_method?: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'online'
  tax_amount?: string
  charges_amount?: string
  discount_amount?: string
  round_off?: string
  printed_total?: string
  file_keys?: string[]
  record_payment_terms?: boolean
  due_date?: string
  allow_duplicate_import_keys?: string[]
}
export function todayInShop(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  return ['year', 'month', 'day'].map(type => parts.find(p => p.type === type)?.value).join('-')
}
export function draftKey(user: string, shop: string) {
  return `storely.purchase-draft.v1:${encodeURIComponent(user)}:${encodeURIComponent(shop)}`
}
export function newDraft(): PurchaseDraft {
  return { version: 1, request_key: crypto.randomUUID(), purchase_date: todayInShop(), supplier_uuid: '', invoice_number: '', notes: '', items: [], submitted: null }
}
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'
const strings = (value: Record<string, unknown>, keys: string[]) => keys.every(key => typeof value[key] === 'string')
function validNewProduct(value: unknown): value is NewReceiptProduct {
  return object(value) && strings(value, ['client_key', 'name']) && ['product_code', 'barcode', 'selling_price', 'unit_name', 'category_name', 'hsn_code', 'gst_percent', 'reorder_level', 'mrp_price'].every(key => value[key] === undefined || value[key] === null || typeof value[key] === 'string')
}
function validInput(value: unknown): value is ReceiptInput {
  return object(value) && strings(value, ['request_key', 'purchase_date']) &&
    ['supplier_uuid', 'invoice_number', 'notes'].every(key => value[key] === null || typeof value[key] === 'string') &&
    Array.isArray(value.items) && value.items.length > 0 && value.items.length <= 200 && value.items.every(line => object(line) && strings(line, ['quantity', 'unit_cost']) && (typeof line.product_uuid === 'string' || line.product_uuid === null && validNewProduct(line.new_product)) && ['batch_no', 'expiry_date'].every(key => line[key] === null || typeof line[key] === 'string'))
}
export function readDraft(key: string): { draft: PurchaseDraft; error: string | null; serialized: string | null } {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return { draft: newDraft(), error: null, serialized: null }
    const d: unknown = JSON.parse(raw)
    if (!object(d) || d.version !== 1 || !strings(d, ['request_key', 'purchase_date', 'supplier_uuid', 'invoice_number', 'notes']) || !Array.isArray(d.items) || d.items.length > 200 || !d.items.every(line => object(line) && strings(line, ['id', 'product_uuid', 'name', 'quantity', 'unit_cost', 'batch_no', 'expiry_date']) && (line.unit === null || typeof line.unit === 'string') && (line.new_product === undefined || validNewProduct(line.new_product)) && (line.import_key === undefined || typeof line.import_key === 'string') && LINE_TEXT.every(field => line[field] === undefined || typeof line[field] === 'string')) || (d.submitted !== null && !validInput(d.submitted))) throw new Error('invalid draft')
    if (d.allow_duplicate_import_keys !== undefined && (!Array.isArray(d.allow_duplicate_import_keys) || !d.allow_duplicate_import_keys.every(key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)))) throw new Error('invalid import acknowledgements')
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(String(d.request_key))) throw new Error('invalid request key')
    if (d.submitted && (d.submitted as ReceiptInput).request_key !== d.request_key) throw new Error('invalid retry key')
    return { draft: d as unknown as PurchaseDraft, error: null, serialized: raw }
  } catch {
    return { draft: newDraft(), error: 'The saved purchase draft could not be read. Resolve or discard it before saving a purchase.', serialized: null }
  }
}
const scaled = (value: string): bigint | null => {
  if (!/^\d{1,10}(\.\d{1,4})?$/.test(value.trim())) return null
  const [whole = '0', fraction = ''] = value.trim().split('.')
  return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'))
}
export function amountInCents(quantity: string, cost: string): bigint | null {
  const q = scaled(quantity), c = scaled(cost)
  return q === null || c === null || q <= 0n ? null : (q * c + 500000n) / 1000000n
}
const cents = (value: string | undefined): bigint | null => !value?.trim() ? 0n : /^\d{1,12}(\.\d{1,2})?$/.test(value.trim()) ? scaled4(value) / 100n : null
const scaled4 = (value: string): bigint => { const [whole = '0', fraction = ''] = value.trim().split('.'); return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0')) }
const divide = (value: bigint, by: bigint) => (value * 2n + by) / (by * 2n)
function fourText(value: bigint): string {
  const fraction = (value % 10000n).toString().padStart(4, '0').replace(/0+$/, '')
  return `${value / 10000n}${fraction ? `.${fraction}` : ''}`
}
export interface LineAmounts { quantity: string; free: string; unit_cost: string; taxable: bigint; tax: bigint; cost: bigint }
/**
 * The stock a billed line brings and what one unit of it costs, by the same rules as the phone.
 * The server prices the purchase from these; this only turns the bill's units into the item's.
 */
export function lineAmounts(line: DraftLine): LineAmounts | null {
  const paid = scaled(line.quantity), rate = scaled(line.unit_cost)
  const free = line.free_quantity?.trim() ? scaled(line.free_quantity) : 0n
  const pack = line.pack_size?.trim() ? scaled(line.pack_size) : 10000n
  const discount = cents(line.line_discount)
  const percent = line.gst_percent?.trim()
  if (percent && !/^\d{1,3}(\.\d{1,2})?$/.test(percent)) return null
  const gst = percent ? scaled4(percent) / 100n : 0n
  if (paid === null || rate === null || free === null || pack === null || discount === null || paid <= 0n || pack <= 0n || gst > 10000n) return null
  const stock = (paid + free) * pack
  if (stock % 10000n !== 0n) return null
  const net = divide(paid * rate, 1000000n) - discount
  if (net < 0n) return null
  const taxable = line.rate_includes_tax ? divide(net * 10000n, 10000n + gst) : net
  const tax = line.rate_includes_tax ? net - taxable : divide(net * gst, 10000n)
  const cost = line.cost_includes_tax ? taxable + tax : taxable
  const units = stock / 10000n
  // A plain rate is the cost exactly as typed, even below a paisa.
  const plain = units === paid && discount === 0n && (gst === 0n || !!line.rate_includes_tax === !!line.cost_includes_tax)
  return { quantity: fourText(units), free: fourText(free * pack / 10000n), unit_cost: fourText(plain ? rate : divide(cost * 1000000n, units)), taxable, tax, cost }
}
const billed = (line: DraftLine) => [line.free_quantity, line.pack_size, line.line_discount, line.gst_percent].some(value => value?.trim())
/** The suggested last cost, turned to the way this shop types costs: before GST when registered, with it when not. */
export function suggestedCost(cost: string, gst: string | undefined, costIncludesTax: boolean, registered: boolean | undefined): { unit_cost: string; rate_includes_tax: boolean } {
  const value = scaled(cost), withTax = registered === undefined ? costIncludesTax : !registered
  if (!gst || value === null || withTax === costIncludesTax) return { unit_cost: cost, rate_includes_tax: withTax }
  const factor = 10000n + scaled4(gst) / 100n
  return { unit_cost: fourText(withTax ? divide(value * factor, 10000n) : divide(value * 10000n, factor)), rate_includes_tax: withTax }
}
/** The GST a typed or imported cost starts with: before GST when the shop is registered, with it when not. */
export function itemGst(gst: string | null | undefined, costIncludesTax: boolean, registered: boolean | undefined): Pick<DraftLine, 'gst_percent' | 'rate_includes_tax'> {
  const percent = gst?.trim()
  return percent && Number(percent) > 0 ? { gst_percent: percent, rate_includes_tax: registered === undefined ? costIncludesTax : !registered } : {}
}
/** How far this bill's cost is from the item's cost before it. Null when it is the same or unknown. */
export function costChange(line: DraftLine): { up: boolean; percent: string } | null {
  const cost = Number(lineAmounts(line)?.unit_cost ?? NaN), last = Number(line.last_cost ?? NaN)
  if (line.new_product || !(last > 0) || !(Math.abs(cost - last) >= 0.005)) return null
  return { up: cost > last, percent: (Math.abs(cost - last) / last * 100).toFixed(1) }
}
/** GST of the lines that is not already inside an item's cost. */
export function lineTax(draft: PurchaseDraft): bigint {
  return draft.items.reduce((sum, line) => sum + (line.cost_includes_tax ? 0n : lineAmounts(line)?.tax ?? 0n), 0n)
}
/** What the server prices: tax from the lines unless typed, and a round-off that also takes up split paise. */
function billAmounts(draft: PurchaseDraft): { tax_amount?: string; round_off?: string } {
  let roundOff = signedCents(draft.round_off) ?? 0n
  for (const line of draft.items) {
    const amounts = lineAmounts(line)
    if (amounts) roundOff += amounts.cost - amountInCents(amounts.quantity, amounts.unit_cost)!
  }
  const tax = draft.tax_amount?.trim() ? draft.tax_amount.trim() : lineTax(draft) > 0n ? centsText(lineTax(draft)) : ''
  return {
    ...(tax ? { tax_amount: tax } : {}),
    ...(roundOff !== 0n ? { round_off: `${roundOff < 0n ? '-' : ''}${centsText(roundOff < 0n ? -roundOff : roundOff)}` } : {}),
  }
}
const signedCents = (value: string | undefined): bigint | null => {
  const text = value?.trim() ?? ''
  const size = cents(text.replace(/^-/, ''))
  return size === null ? null : text.startsWith('-') ? -size : size
}
function itemInput(line: DraftLine): Pick<ReceiptItemInput, 'quantity' | 'unit_cost'> & BilledFields {
  const amounts = billed(line) ? lineAmounts(line) : null
  if (!amounts) return { quantity: line.quantity.trim(), unit_cost: line.unit_cost.trim() }
  const pack = line.pack_size?.trim(), gst = line.gst_percent?.trim(), discount = line.line_discount?.trim()
  return {
    quantity: amounts.quantity, unit_cost: amounts.unit_cost, rate: line.unit_cost.trim(), rate_includes_tax: !!line.rate_includes_tax,
    ...(amounts.free !== '0' ? { free_quantity: amounts.free } : {}),
    ...(pack ? { pack_size: pack, ...(line.pack_name?.trim() ? { pack_name: line.pack_name.trim() } : {}) } : {}),
    ...(discount ? { line_discount: discount } : {}),
    ...(gst ? { gst_percent: gst, line_tax: centsText(amounts.tax) } : {}),
  }
}
export function centsText(cents: bigint): string {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`
}
export function subtotal(draft: PurchaseDraft): string | null {
  let total = 0n
  for (const line of draft.items) {
    const amounts = lineAmounts(line)
    if (amounts === null) return null
    total += amountInCents(amounts.quantity, amounts.unit_cost)!
  }
  return centsText(total)
}
export function validDate(value: string): boolean {
  return value >= '0001-01-01' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}
/** The due date as shown: the field is there only when something stays owed. A date typed before choosing Paid in full is kept, not used. */
function dueDate(draft: PurchaseDraft): string {
  const choice = draft.payment_choice ?? (draft.record_payment_terms ? 'unpaid' : 'not_recorded')
  return choice === 'unpaid' || choice === 'partial' ? draft.due_date ?? '' : ''
}
export function draftError(draft: PurchaseDraft): string | null {
  if (!validDate(draft.purchase_date) || draft.purchase_date > todayInShop()) return 'Choose a valid receipt date up to today.'
  if (new Set(draft.items.flatMap(line => line.import_key ? [line.import_key] : [])).size > 20) return 'A purchase supports up to 20 source files.'
  if (draft.payment_choice === 'partial' && (!draft.paid_now || !/^\d{1,12}(\.\d{1,2})?$/.test(draft.paid_now) || !/[1-9]/.test(draft.paid_now))) return 'Enter the amount paid now, greater than zero with up to two decimal places.'
  if (draft.round_off && (signedCents(draft.round_off) === null || signedCents(draft.round_off)! > 1000n || signedCents(draft.round_off)! < -1000n)) return 'Enter a round-off of up to ₹10, with a minus sign when the bill was rounded down.'
  if (draft.printed_total && cents(draft.printed_total) === null) return 'Enter the total printed on the bill with up to two decimal places.'
  for (const field of ['tax_amount', 'charges_amount', 'discount_amount'] as const) {
    if (draft[field] && !/^\d{1,12}(\.\d{1,2})?$/.test(draft[field]!)) return 'Enter tax, charges and discount with up to two decimal places.'
  }
  if ((draft.record_payment_terms || draft.payment_choice && draft.payment_choice !== 'not_recorded') && !draft.supplier_uuid) return 'Choose a supplier to record payment terms.'
  const due = dueDate(draft)
  if (due && (!validDate(due) || due < draft.purchase_date)) return 'Choose a due date on or after the purchase date.'
  if (!draft.items.length) return 'Add at least one product.'
  for (const [index, line] of draft.items.entries()) {
    if (amountInCents(line.quantity, line.unit_cost) === null) return `Item ${index + 1}: enter a positive quantity and a non-negative unit cost with up to four decimal places.`
    if (lineAmounts(line) === null) return `Item ${index + 1}: check its GST, box size, free quantity and discount.`
    for (const field of ['new_selling_price', 'new_mrp_price'] as const) {
      if (line[field]?.trim() && amountInCents('1', line[field]!) === null) return `Item ${index + 1}: check the new selling price and MRP.`
    }
    if (line.expiry_date && !validDate(line.expiry_date)) return `Item ${index + 1}: choose a valid expiry date.`
  }
  for (const value of draft.items.filter(item => item.new_product).map(item => item.new_product!)) {
    if (!value.name.trim() || value.name.length > 200) return 'New products need a name up to 200 characters.'
    if (value.gst_percent && !isGstRate(value.gst_percent)) return `${value.name}: ${GST_RATE_PROBLEM}`
    for (const field of ['selling_price', 'reorder_level', 'mrp_price'] as const) {
      if (value[field] != null && amountInCents('1', value[field]!) === null) return 'Check the new product prices and reorder level.'
    }
  }
  return null
}
export function toInput(draft: PurchaseDraft): ReceiptInput {
  return {
    request_key: draft.request_key, purchase_date: draft.purchase_date,
    ...billAmounts(draft),
    ...(draft.printed_total ? { printed_total: draft.printed_total } : {}),
    ...(draft.charges_amount ? { charges_amount: draft.charges_amount } : {}),
    ...(draft.discount_amount ? { discount_amount: draft.discount_amount } : {}),
    ...(draft.payment_choice === 'paid' ? { paid_in_full: true, payment_method: draft.payment_method ?? 'cash' } : {}),
    ...(draft.payment_choice === 'partial' ? { paid_now: draft.paid_now, payment_method: draft.payment_method ?? 'cash' } : {}),
    ...(draft.record_payment_terms || draft.payment_choice === 'unpaid' ? { record_payment_terms: true, due_date: dueDate(draft) || null } : {}),
    supplier_uuid: draft.supplier_uuid || null, invoice_number: draft.invoice_number.trim() || null, notes: draft.notes.trim() || null,
    ...(draft.items.some(line => line.import_key) ? { import_keys: [...new Set(draft.items.flatMap(line => line.import_key ? [line.import_key] : []))].sort(), allow_duplicate_import_keys: draft.allow_duplicate_import_keys?.filter(key => draft.items.some(line => line.import_key === key)) ?? [] } : {}),
    ...(draft.file_keys?.length && draft.items.some(line => line.import_key) ? { file_keys: draft.file_keys } : {}),
    items: draft.items.map(line => ({ product_uuid: line.new_product ? null : line.product_uuid, ...(line.new_product ? { new_product: line.new_product } : {}), ...(line.import_key ? { import_key: line.import_key, import_row_number: line.import_row_number } : {}), ...itemInput(line), ...(line.supplier_item_name ? { supplier_item_name: line.supplier_item_name } : {}), ...(!line.new_product && line.new_selling_price?.trim() ? { new_selling_price: line.new_selling_price.trim() } : {}), ...(!line.new_product && line.new_mrp_price?.trim() ? { new_mrp_price: line.new_mrp_price.trim() } : {}), batch_no: line.batch_no.trim() || null, expiry_date: line.expiry_date || null })),
  }
}

/** The figures that decide the total, for the server to price before saving. */
export function toPreview(draft: PurchaseDraft) {
  return {
    items: draft.items.map(line => { const { quantity, unit_cost } = itemInput(line); return { quantity, unit_cost } }),
    ...billAmounts(draft),
    ...(draft.printed_total ? { printed_total: draft.printed_total } : {}),
    ...(draft.charges_amount ? { charges_amount: draft.charges_amount } : {}),
    ...(draft.discount_amount ? { discount_amount: draft.discount_amount } : {}),
    ...(draft.payment_choice === 'paid' ? { paid_in_full: true } : {}),
    ...(draft.payment_choice === 'partial' ? { paid_now: draft.paid_now } : {}),
    ...(draft.record_payment_terms || draft.payment_choice === 'unpaid' ? { record_payment_terms: true } : {}),
  }
}
