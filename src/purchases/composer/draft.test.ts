import { afterEach, expect, test } from 'vitest'
import { amountInCents, centsText, draftError, draftKey, itemGst, lineAmounts, newDraft, readDraft, subtotal, suggestedCost, todayInShop, toInput, toPreview, type DraftLine } from './draft'

afterEach(() => localStorage.clear())
const line = (changes: Partial<DraftLine> = {}): DraftLine => ({ id: 'line1', product_uuid: 'p1', name: 'Tea', unit: 'kg', quantity: '2.5', unit_cost: '1.2345', batch_no: '', expiry_date: '', ...changes })

test('decimal totals use exact half-up per-line rounding', () => {
  expect(centsText(amountInCents('2.5', '1.2345')!)).toBe('3.09')
  expect(centsText(amountInCents('1', '0.005')!)).toBe('0.01')
  expect(centsText(amountInCents('9999999999.9999', '9999999999.9999')!)).toBe('99999999999998000000.00')
  const draft = { ...newDraft(), items: [line({ quantity: '1', unit_cost: '0.005' }), line({ quantity: '1', unit_cost: '0.005' })] }
  expect(subtotal(draft)).toBe('0.02')
})

test('reject invalid numbers and calendar dates instead of submitting partial totals', () => {
  for (const input of ['-1', '1e3', 'NaN', '', '1.00001']) expect(amountInCents(input, '1')).toBeNull()
  expect(amountInCents('0', '1')).toBeNull()
  expect(amountInCents('1', '0')).toBe(0n)
  const draft = { ...newDraft(), items: [line({ expiry_date: '2026-02-30' })] }
  expect(draftError(draft)).toContain('expiry date')
  expect(subtotal({ ...draft, items: [line({ quantity: '' })] })).toBeNull()
})

test('dates use shop time around the UTC day boundary', () => {
  expect(todayInShop(new Date('2026-10-28T20:00:00Z'))).toBe('2026-10-29')
})

test('draft recovery retains exact frozen request and isolates accounts and shops', () => {
  const key = draftKey('u1', 's1')
  const draft = { ...newDraft(), items: [line()] }
  draft.submitted = toInput(draft)
  localStorage.setItem(key, JSON.stringify(draft))
  expect(readDraft(key).draft).toEqual(draft)
  expect(readDraft(draftKey('u2', 's1')).draft.items).toEqual([])
  expect(readDraft(draftKey('u1', 's2')).draft.items).toEqual([])
  expect(readDraft(key).draft.submitted?.request_key).toBe(draft.request_key)
})

test('corrupt saved data is preserved for explicit recovery', () => {
  const key = draftKey('u1', 's1')
  localStorage.setItem(key, '{broken')
  expect(readDraft(key).error).toContain('could not be read')
  expect(localStorage.getItem(key)).toBe('{broken')
})

test('receipt amounts display exact large values and four-place unit costs', async () => {
  const { receiptMoney } = await import('./money')
  expect(receiptMoney('99999999999998000000.01')).toBe('₹9,99,99,99,99,99,99,80,00,000.01')
  expect(receiptMoney('18.2555')).toBe('₹18.2555')
})

test('billed lines turn into stock and unit cost by the same rules as the phone', () => {
  const of = (changes: Partial<DraftLine>) => lineAmounts(line({ quantity: '10', unit_cost: '100', ...changes }))
  expect(of({ gst_percent: '18' })).toMatchObject({ unit_cost: '100', tax: 18000n })
  expect(of({ gst_percent: '18', unit_cost: '118', rate_includes_tax: true })).toMatchObject({ unit_cost: '100', tax: 18000n })
  expect(of({ gst_percent: '18', cost_includes_tax: true })).toMatchObject({ unit_cost: '118' })
  expect(of({ unit_cost: '240', free_quantity: '1', pack_size: '12', line_discount: '24' })).toMatchObject({ quantity: '132', free: '12', unit_cost: '18' })
  expect(of({ quantity: '1.25', unit_cost: '0.005' })?.unit_cost).toBe('0.005')
  expect(of({ line_discount: '1001' })).toBeNull()
  expect(suggestedCost('100', '18', false, false)).toEqual({ unit_cost: '118', rate_includes_tax: true })
  expect(suggestedCost('100', '18', false, true)).toEqual({ unit_cost: '100', rate_includes_tax: false })
  // Nothing saved for the item: a shop without GST still types costs with it.
  expect(suggestedCost('', undefined, false, false)).toEqual({ unit_cost: '', rate_includes_tax: true })
})

test('a bill with free goods and GST adds up to the printed total', () => {
  const draft = { ...newDraft(), round_off: '0.01', charges_amount: '10', discount_amount: '5', printed_total: '110.00', items: [line({ quantity: '3', free_quantity: '4', unit_cost: '33.33', gst_percent: '5' })] }
  const body = toInput(draft)
  expect(body).toMatchObject({ tax_amount: '5.00', printed_total: '110.00', items: [{ quantity: '7', unit_cost: '14.2843', rate: '33.33', free_quantity: '4', line_tax: '5.00' }] })
  expect(toPreview(draft)).toMatchObject({ tax_amount: body.tax_amount, round_off: body.round_off, items: [{ quantity: '7', unit_cost: '14.2843' }] })
  expect(Number(subtotal(draft)) + 5 + 10 - 5 + Number(body.round_off)).toBeCloseTo(110, 2)
})

test('a plain purchase is sent as it was before', () => {
  const body = toInput({ ...newDraft(), items: [line()] })
  expect(body.items[0]).toEqual({ product_uuid: 'p1', quantity: '2.5', unit_cost: '1.2345', batch_no: null, expiry_date: null })
  expect(body).not.toHaveProperty('round_off')
  expect(body).not.toHaveProperty('file_keys')
})

test('a typed cost is before GST in a registered shop and with it in others', () => {
  expect(itemGst('18', false, true)).toEqual({ gst_percent: '18', rate_includes_tax: false })
  expect(itemGst('18', false, false)).toEqual({ gst_percent: '18', rate_includes_tax: true })
  expect(itemGst('18', true, undefined)).toEqual({ gst_percent: '18', rate_includes_tax: true })
  for (const none of ['', '0', null, undefined]) expect(itemGst(none, false, true)).toEqual({})
})

test('a due date that is not on screen neither blocks saving nor is sent', () => {
  const draft = { ...newDraft(), supplier_uuid: 's1', items: [line()], record_payment_terms: true, due_date: '2020-01-01' }
  for (const payment_choice of ['unpaid', 'partial'] as const) expect(draftError({ ...draft, payment_choice, paid_now: '1' })).toContain('due date')
  expect(draftError({ ...draft, payment_choice: 'paid' })).toBeNull()
  expect(toInput({ ...draft, payment_choice: 'paid' }).due_date).toBeNull()
  expect(draftError({ ...draft, payment_choice: 'not_recorded', record_payment_terms: false })).toBeNull()
  expect(toInput({ ...draft, payment_choice: 'not_recorded', record_payment_terms: false })).not.toHaveProperty('due_date')
  expect(toInput({ ...draft, payment_choice: 'unpaid', due_date: '2099-01-01' }).due_date).toBe('2099-01-01')
})
