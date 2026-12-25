import { act, screen, waitFor, within } from '@testing-library/react'
import { focusManager } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, answerConfirm, fakeApi, ok, renderApp } from '../test-utils'

import { installInvoiceLocks } from './checkout/invoiceLocksTestSupport'

beforeEach(() => installInvoiceLocks())

const SHOP = (role: string) => ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role }])
const bill = { uuid: 'b1', bill_number: 'INV/2627/A0001', bill_type: 'b2c', document_type: 'invoice', customer_name: 'Ravi', customer_phone: null, customer_gstin: null, customer_address_snapshot: null, place_of_supply_state_code: null, subtotal_amount: '210.00', discount_amount: '21.00', taxable_amount: '180.00', cgst_amount: '4.50', sgst_amount: '4.50', igst_amount: '0.00', total_amount: '189.00', paid_amount: '0.00', balance_due: '189.00', payment_status: 'unpaid', cancelled: false, created_at: '2026-10-26T12:00:00' }
const detail = { bill, items: [{ uuid: 'i1', product_uuid: 'p1', product_name: 'Rice', quantity: '2', selling_price: '105.00', subtotal: '210.00', taxable_value: '90.00', gst: '4.50', line_taxable_value: '180.00', line_gst: '9.00', amount: '189.00', gst_percent: '5', unit: 'kg' }], payments: [], credit_notes: [], history: [] }
const product = { uuid: 'p1', name: 'Rice', selling_price: '105.00', quantity: '10', barcode: '8901' }
const preview = { reviewed_context: `br1:${'a'.repeat(64)}`, subtotal: '210.00', discount_amount: '21.00', taxable_amount: '180.00', cgst_amount: '4.50', sgst_amount: '4.50', igst_amount: '0.00', total: '189.00' }
const products = ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [product], next_cursor: null, total: 1 })
const lookup = ok('GET', /^\/v1\/shops\/s1\/products\/lookup\?code=8901$/, product)
const CHECKOUT = [products, lookup, ok('GET', '/v1/shops/s1/categories', [])]

/** Scans a barcode the way a keyboard-wedge scanner does: the code, then Enter. */
async function scan(code: string) {
  const escaped = code.replace(/[{[]/g, '$&$&')
  await userEvent.type(await screen.findByLabelText('Scan barcode or search items'), `${escaped}{Enter}`)
}
async function addRice() {
  await scan('8901')
  await screen.findByLabelText('Quantity for Rice')
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
}
const returnLine = { item_uuid: 'i1', product_name: 'Rice', unit: 'kg', sold: '2', already_returned: '0', remaining: '2', returning: '0.5', credit: '94.50', goes_back_to_stock: true }
const returnReview = { lines: [returnLine], subtotal: '90.00', taxable_amount: '90.00', cgst_amount: '2.25', sgst_amount: '2.25', igst_amount: '0.00', tax_amount: '4.50', credit_total: '94.50', settlement: 'refund', invoice_paid: '0.00', invoice_due: '189.00', invoice_due_after: '189.00', refund_to_customer: '94.50', reduces_invoice_due: '0.00', can_return: true }
afterEach(() => { vi.unstubAllGlobals(); focusManager.setFocused(undefined) })

test('staff can browse bills and filters are sent to the API', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', /^\/v1\/shops\/s1\/bills\?/, { items: [bill], total: 1, next_cursor: null })])
  renderApp('/billing')
  expect(await screen.findByRole('link', { name: new RegExp(bill.bill_number) })).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Payment status'), 'unpaid')
  await userEvent.type(screen.getByLabelText('Search bills'), 'Ravi & Co')
  await waitFor(() => expect(calls.some(c => c.path.includes('q=Ravi+%26+Co') && c.path.includes('status=unpaid'))).toBe(true))
})

test('staff can record payments but cannot void or return items', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', '/v1/shops/s1/bills/b1', detail)])
  renderApp('/billing/b1')
  expect(await screen.findByRole('button', { name: 'Record payment' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Return items' })).not.toBeInTheDocument()
  expect(screen.queryByText('Cancel bill')).not.toBeInTheDocument()
  const figures = screen.getByRole('group', { name: 'Amounts' })
  expect(within(figures).getAllByText('₹189.00')).toHaveLength(2) // total and balance due
  expect(screen.getByText('Unpaid')).toBeInTheDocument()
})

test('a payment sends the entered decimal and reference to the correct bill', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', '/v1/shops/s1/bills/b1', detail), ok('POST', '/v1/shops/s1/bills/b1/payments', detail)])
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }))
  const dialog = screen.getByRole('dialog')
  await userEvent.clear(within(dialog).getByLabelText('Amount received (₹)'))
  await userEvent.type(within(dialog).getByLabelText('Amount received (₹)'), '50.25')
  await userEvent.selectOptions(within(dialog).getByLabelText('Payment method'), 'upi')
  await userEvent.type(within(dialog).getByLabelText('Reference'), 'UPI123')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }))
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/payments') && c.method === 'POST' && (c.body as { amount: string; method: string; reference: string }).amount === '50.25' && (c.body as { method: string }).method === 'upi' && (c.body as { reference: string }).reference === 'UPI123')).toBe(true))
})

test('owners can issue a return for selected quantities', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/bills/b1', detail), ok('POST', '/v1/shops/s1/bills/b1/credit-note/preview', returnReview), ok('POST', '/v1/shops/s1/bills/b1/credit-note', detail)])
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Return items' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByRole('button', { name: 'Return items' })).toBeDisabled()
  await userEvent.type(within(dialog).getByLabelText('Return Rice'), '0.5')
  const summary = await within(dialog).findByRole('region', { name: 'Return summary' })
  expect(await within(summary).findByText('Credit note total')).toBeInTheDocument()
  expect(within(summary).getByText('Refund to customer')).toBeInTheDocument()
  expect(within(dialog).getByText(/can return 2/)).toBeInTheDocument()
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/credit-note/preview') && (c.body as { quantities: Record<string, string> }).quantities.i1 === '0.5')).toBe(true))
  await userEvent.selectOptions(within(dialog).getByLabelText('Settlement'), 'adjust')
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Return items' })).toBeEnabled())
  // The reason is optional, as on the phone.
  expect(within(dialog).getByLabelText('Reason for the return')).not.toBeRequired()
  await userEvent.type(within(dialog).getByLabelText('Reason for the return'), 'Damaged in transit')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Return items' }))
  await waitFor(() => expect(calls.find(c => c.path.endsWith('/credit-note'))?.body).toMatchObject({ quantities: { i1: '0.5' }, settlement: 'adjust', reason: 'Damaged in transit' }))
})

test('a voided invoice has no payment, void or return actions', async () => {
  fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/bills/b1', { ...detail, bill: { ...bill, cancelled: true, cancel_reason: 'Mistake' } })])
  renderApp('/billing/b1')
  await screen.findByText(/Cancelled: Mistake/)
  for (const name of ['Record payment', 'Return items', 'Cancel bill']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
})

test('a bill waits for server pricing and confirmation, then sends decimal input', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', detail), ok('GET', '/v1/shops/s1/bills/b1', detail)])
  renderApp('/billing/new')
  expect(await screen.findByRole('button', { name: /^Generate bill/ })).toBeDisabled()
  await addRice()
  await userEvent.click(screen.getByLabelText('Not paid yet'))
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByText(bill.bill_number)
  expect(calls.find(c => c.path === '/v1/shops/s1/bills')?.body).toMatchObject({ items: [{ product_uuid: 'p1', quantity: '1' }], discount_percent: '0', settlement_choice: 'unpaid', reviewed_context: preview.reviewed_context, allow_unassigned_credit: true, payment: { amount: '0', method: 'cash' } })
})

test('a bill cannot be created until the cashier says how the customer paid', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', detail), ok('GET', '/v1/shops/s1/bills/b1', detail)])
  renderApp('/billing/new')
  await addRice()
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose how the customer paid')
  expect(calls.some(c => c.path === '/v1/shops/s1/bills')).toBe(false)
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByText(bill.bill_number)
  expect(calls.find(c => c.path === '/v1/shops/s1/bills')?.body).toMatchObject({ settlement_choice: 'full', reviewed_context: preview.reviewed_context, allow_unassigned_credit: false, payment: { amount: preview.total, method: 'cash' } })
})

test('a failed save keeps an identical body for retry and locks the cart', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', { error: { code: 'network', message: 'Connection interrupted' } }, 503)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Not paid yet'))
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('cart is locked')
  expect(screen.getByLabelText('Quantity for Rice')).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Retry saving bill' }))
  const writes = calls.filter(c => c.path === '/v1/shops/s1/bills')
  expect(writes).toHaveLength(2)
  expect(writes[0]!.body).toEqual(writes[1]!.body)
  expect(writes[0]!.headers.get('Idempotency-Key')).toBeTruthy()
  expect(writes[0]!.headers.get('Idempotency-Key')).toBe(writes[1]!.headers.get('Idempotency-Key'))
})

test('an unfinished invoice survives leaving the page and can be discarded', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  const first = renderApp('/billing/new')
  await userEvent.click(await screen.findByRole('button', { name: 'Add customer' }))
  await userEvent.type(await screen.findByLabelText('Name'), 'Ravi')
  await userEvent.click(screen.getByRole('button', { name: 'Done' }))
  await addRice()
  await userEvent.click(screen.getByLabelText('Not paid yet'))
  first.unmount()

  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  expect(await screen.findByLabelText('Quantity for Rice')).toHaveValue('1')
  expect(screen.getByText('Ravi')).toBeInTheDocument()
  expect(screen.getByText(/unfinished bill from/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Discard draft' }))
  await answerConfirm('Clear this bill?', 'Clear bill')
  await waitFor(() => expect(screen.queryByLabelText('Quantity for Rice')).not.toBeInTheDocument())
  expect(screen.queryByText(/unfinished bill from/)).not.toBeInTheDocument()
  expect(screen.getByText('Walk-in / Cash')).toBeInTheDocument()
  expect(Object.keys(localStorage).filter(k => k.startsWith('storely.draft.'))).toEqual([])
})

test('Clear bill asks first, then leaves an empty bill that is ready to use', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  const view = renderApp('/billing/new')
  await screen.findByLabelText('Scan barcode or search items')
  expect(screen.queryByRole('button', { name: 'Clear bill' })).not.toBeInTheDocument()
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.click(screen.getByRole('button', { name: 'Clear bill' }))
  expect(await answerConfirm('Clear this bill?', 'Keep bill')).toContain('Saved bills are not affected.')
  expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('1')
  expect(screen.getByLabelText('Paid in full')).toBeChecked()
  await userEvent.click(screen.getByRole('button', { name: 'Clear bill' }))
  await answerConfirm('Clear this bill?', 'Clear bill')
  await waitFor(() => expect(screen.queryByLabelText('Quantity for Rice')).not.toBeInTheDocument())
  expect(screen.queryByRole('button', { name: 'Clear bill' })).not.toBeInTheDocument()
  expect(localStorage.getItem('storely.draft.bill.u1.s1')).toBeNull()
  await addRice()
  expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('1')
  expect(screen.getByLabelText('Paid in full')).not.toBeChecked()
  await userEvent.click(screen.getByRole('button', { name: 'Clear bill' }))
  await answerConfirm('Clear this bill?', 'Clear bill')
  await waitFor(() => expect(localStorage.getItem('storely.draft.bill.u1.s1')).toBeNull())
  view.unmount()
  renderApp('/billing/new')
  await screen.findByLabelText('Scan barcode or search items')
  expect(screen.queryByLabelText('Quantity for Rice')).not.toBeInTheDocument()
  expect(screen.queryByText(/unfinished bill from/)).not.toBeInTheDocument()
})

test('a bill whose save was not confirmed comes back locked with the same retry key', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', { error: { code: 'network', message: 'Connection interrupted' } }, 503)])
  const first = renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Not paid yet'))
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByRole('button', { name: 'Retry saving bill' })
  first.unmount()

  renderApp('/billing/new')
  expect(await screen.findByText(/was not confirmed before this page closed/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Discard draft' })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Quantity for Rice')).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Retry saving bill' }))
  const writes = calls.filter(c => c.path === '/v1/shops/s1/bills')
  expect(writes).toHaveLength(2)
  expect(writes[0]!.body).toEqual(writes[1]!.body)
  expect(writes[0]!.headers.get('Idempotency-Key')).toBe(writes[1]!.headers.get('Idempotency-Key'))
})

test('bills are grouped by day, say what is left to pay, and filter with one click', async () => {
  const now = new Date().toISOString()
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', /^\/v1\/shops\/s1\/bills\?/, { items: [{ ...bill, created_at: now, payment_status: 'partial', balance_due: '100.00' }, { ...bill, uuid: 'b2', bill_number: 'INV/2', customer_name: null }], total: 2, next_cursor: null })])
  renderApp('/billing')
  expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '26 Oct 2026' })).toBeInTheDocument()
  expect(screen.getByText('₹100.00 left')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Walk-in customer/ })).toHaveAttribute('href', '/billing/b2')
  await userEvent.click(screen.getByRole('button', { name: 'Cancelled' }))
  await waitFor(() => expect(calls.some(c => c.path.includes('cancelled=true'))).toBe(true))
  await userEvent.click(screen.getByRole('button', { name: 'Unpaid' }))
  await waitFor(() => expect(calls.some(c => c.path.includes('cancelled=false') && c.path.includes('status=unpaid'))).toBe(true))
})

test('empty and failed bill lists are explained', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', /^\/v1\/shops\/s1\/bills\?/, { items: [], total: 0, next_cursor: null })])
  const view = renderApp('/billing')
  expect(await screen.findByText('No bills yet')).toBeInTheDocument()
  view.unmount()
  fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', /^\/v1\/shops\/s1\/bills\?/, { error: { message: 'Please try later' } }, 500)])
  renderApp('/billing')
  expect(await screen.findByRole('alert')).toHaveTextContent('Please try later')
})

test('a rejected bill can be corrected without keeping the cart locked', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', { error: { code: 'overpayment', message: 'Only 189 is due' } }, 409)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Not paid yet'))
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Only 189 is due')
  expect(screen.getByLabelText('Not paid yet')).toBeEnabled()
})

for (const action of ['payment', 'return'] as const) {
  test(`an uncertain ${action} retries the frozen request with the same key`, async () => {
    const endpoint = action === 'payment' ? 'payments' : 'credit-note'
    const label = action === 'payment' ? 'Record payment' : 'Return items'
    const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/bills/b1', detail), ok('POST', '/v1/shops/s1/bills/b1/credit-note/preview', returnReview), ok('POST', `/v1/shops/s1/bills/b1/${endpoint}`, { error: { message: 'Connection interrupted' } }, 503)])
    renderApp('/billing/b1')
    await userEvent.click(await screen.findByRole('button', { name: label }))
    const dialog = screen.getByRole('dialog')
    if (action === 'return') {
      await userEvent.type(within(dialog).getByLabelText('Return Rice'), '0.5')
      await userEvent.type(within(dialog).getByLabelText('Reason for the return'), 'Damaged')
      await waitFor(() => expect(within(dialog).getByRole('button', { name: label })).toBeEnabled())
    }
    await userEvent.click(within(dialog).getByRole('button', { name: label }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Details are locked')
    expect(within(dialog).getByLabelText(action === 'payment' ? 'Amount received (₹)' : 'Return Rice')).toBeDisabled()
    expect(within(dialog).getAllByRole('button', { name: /^(Close|Cancel)$/ }).every(b => b.hasAttribute('disabled'))).toBe(true)
    await userEvent.click(within(dialog).getByRole('button', { name: `Retry ${action}` }))
    const writes = calls.filter(c => c.path.endsWith(`/${endpoint}`))
    expect(writes).toHaveLength(2)
    expect(writes[0]!.body).toEqual(writes[1]!.body)
    expect(writes[0]!.headers.get('Idempotency-Key')).toBeTruthy()
    expect(writes[0]!.headers.get('Idempotency-Key')).toBe(writes[1]!.headers.get('Idempotency-Key'))
  })
}

test('an idempotency conflict keeps the original bill request locked for safe retry', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', { error: { code: 'idempotency_conflict', message: 'Request conflict' } }, 409)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Not paid yet'))
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('cart is locked')
  expect(screen.getByLabelText('Quantity for Rice')).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Retry saving bill' }))
  const writes = calls.filter(c => c.path === '/v1/shops/s1/bills')
  expect(writes).toHaveLength(2)
  expect(writes[0]!.headers.get('Idempotency-Key')).toBe(writes[1]!.headers.get('Idempotency-Key'))
})

test('clearing bill filters restores the unfiltered request', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', /^\/v1\/shops\/s1\/bills\?/, { items: [bill], total: 1, next_cursor: null })])
  renderApp('/billing')
  await screen.findByRole('link', { name: new RegExp(bill.bill_number) })
  await userEvent.selectOptions(screen.getByLabelText('Payment status'), 'unpaid')
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  await waitFor(() => {
    const last = [...calls].reverse().find(c => c.path.includes('/bills?'))!
    expect(new URLSearchParams(last.path.split('?')[1]).has('status')).toBe(false)
  })
  expect(screen.getByLabelText('Payment status')).toHaveValue('')
})

test('business invoices show the required tax details only when chosen', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT])
  renderApp('/billing/new')
  await userEvent.click(await screen.findByRole('button', { name: 'Add customer' }))
  expect(screen.queryByLabelText('GSTIN')).not.toBeInTheDocument()
  await userEvent.click(screen.getByLabelText('Business (GST bill)'))
  expect(screen.getByLabelText('GSTIN')).toBeRequired()
})

test('an owner can bill an item that is not in the product list, with its own GST rate', async () => {
  const priced = { ...preview, total: '118.00', lines: [{ product_uuid: null, name: 'Gift wrap', quantity: '2', unit_price: '59.00', taxable_value: '100.00', gst: '18.00', amount: '118.00' }] }
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', priced), ok('POST', '/v1/shops/s1/bills', detail), ok('GET', '/v1/shops/s1/bills/b1', detail)])
  renderApp('/billing/new')
  await userEvent.click(await screen.findByRole('button', { name: '+ Item not in the list' }))
  const dialog = screen.getByRole('dialog', { name: 'Item not in the product list' })
  const save = within(dialog).getByRole('checkbox', { name: 'Save to my items' })
  expect(save).toBeChecked()
  await userEvent.click(save)
  await userEvent.type(within(dialog).getByLabelText('Item name'), 'Gift wrap')
  await userEvent.type(within(dialog).getByLabelText('Price (₹)'), '59')
  await userEvent.click(within(dialog).getByText('+ More'))
  await userEvent.clear(within(dialog).getByLabelText('Quantity'))
  await userEvent.type(within(dialog).getByLabelText('Quantity'), '2')
  await userEvent.selectOptions(within(dialog).getByLabelText('GST rate'), '18')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add to bill' }))
  const row = (await screen.findByText('Gift wrap')).closest('tr')!
  expect(await within(row).findByText('₹118.00')).toBeInTheDocument()
  expect(within(row).getByText('Not in the list · GST 18%')).toBeInTheDocument()
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByText(bill.bill_number)
  expect(calls.find(c => c.path === '/v1/shops/s1/bills')?.body).toMatchObject({ items: [{ name: 'Gift wrap', quantity: '2', unit_price: '59', gst_percent: '18', cost: null }] })
})

test('staff do not get the option to bill items outside the product list', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT])
  renderApp('/billing/new')
  await screen.findByLabelText('Scan barcode or search items')
  expect(screen.queryByRole('button', { name: '+ Item not in the list' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enter amount instead' })).not.toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Scan barcode or search items'), 'Unknown item')
  expect(screen.queryByRole('button', { name: /as new item/ })).not.toBeInTheDocument()
})

test('an owner can save a searched item to the catalog and generate a normal product line', async () => {
  const created = { ...product, uuid: 'quick-1', name: 'Paper bag', selling_price: '15.00', quantity: '0', track_stock: false, unit_name: 'pcs' }
  const calls = fakeApi([
    ...SIGNED_IN, SHOP('owner'),
    ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [], next_cursor: null, total: 0 }),
    ok('GET', '/v1/shops/s1/units', [{ uuid: 'u-pcs', name: 'pcs' }]),
    ok('GET', '/v1/shops/s1/categories', []),
    ok('GET', '/v1/shops/s1/invoice-settings', { gst_registered: true, default_gst_percent: '5.00' }),
    ok('POST', '/v1/shops/s1/products', { product: created, movements: [] }, 201),
    ok('POST', '/v1/shops/s1/bills/preview', { ...preview, total: '15.00' }),
    ok('POST', '/v1/shops/s1/bills', detail),
  ])
  renderApp('/billing/new')
  const search = await screen.findByLabelText('Scan barcode or search items')
  expect(screen.queryByLabelText('Matching items')).not.toBeInTheDocument()
  expect(calls.some(call => call.path.includes('/products?'))).toBe(false)
  await userEvent.type(search, 'Paper bag')
  await userEvent.click(await screen.findByRole('button', { name: '+ Add “Paper bag” as new item' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByLabelText('Item name')).toHaveValue('Paper bag')
  await waitFor(() => expect(dialog.getByLabelText('Unit (optional)')).toHaveValue('u-pcs'))
  expect(dialog.getByLabelText('GST rate')).toHaveValue('5')
  await userEvent.type(dialog.getByLabelText('Price (₹)'), '15')
  await userEvent.click(dialog.getByRole('button', { name: 'Add to bill' }))
  await screen.findByLabelText('Quantity for Paper bag')
  const productWrite = calls.find(call => call.method === 'POST' && call.path.endsWith('/products'))
  expect(productWrite?.headers.get('Idempotency-Key')).toBeTruthy()
  expect(productWrite?.body).toMatchObject({ name: 'Paper bag', selling_price: '15', unit_uuid: 'u-pcs', gst_percent: '5', track_stock: false })
  const generate = screen.getByRole('button', { name: /^Generate bill/ })
  await waitFor(() => expect(generate).toBeEnabled())
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.click(generate)
  await screen.findByText('Bill saved')
  const billWrite = calls.find(call => call.method === 'POST' && call.path.endsWith('/bills'))
  expect(billWrite?.body).toMatchObject({ items: [{ product_uuid: 'quick-1', quantity: '1' }] })
  expect(billWrite?.headers.get('Idempotency-Key')).toBeTruthy()
  expect(billWrite?.headers.get('Idempotency-Key')).not.toBe(productWrite?.headers.get('Idempotency-Key'))
})

test('an inclusive amount-only bill can be saved with a fresh cart and without previewing zero lines', async () => {
  const amountPreview = { ...preview, total: '118.00', lines: [{ product_uuid: null, name: 'Sale', quantity: '1', unit_price: '118.00', amount: '118.00' }] }
  const calls = fakeApi([
    ...SIGNED_IN, SHOP('owner'),
    ok('GET', '/v1/shops/s1/invoice-settings', { gst_registered: true, default_gst_percent: '18.00', default_tax_mode: 'exclusive', show: {}, shop_name: 'Asha Stores', invoice_title: 'TAX INVOICE', shop_logo: null, digital_signature: null }),
    ok('POST', '/v1/shops/s1/bills/preview', amountPreview),
    ok('POST', '/v1/shops/s1/bills', detail),
    ok('GET', '/v1/shops/s1/bills/b1', detail),
  ])
  renderApp('/billing/new')
  await userEvent.click(await screen.findByRole('button', { name: 'Enter amount instead' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Enter amount instead' }))
  expect(dialog.getByLabelText('GST rate')).toHaveValue('18')
  expect(dialog.queryByRole('checkbox', { name: 'Save to my items' })).not.toBeInTheDocument()
  await userEvent.type(dialog.getByLabelText('Amount (₹)'), '118')
  await userEvent.click(dialog.getByRole('button', { name: 'Add to bill' }))
  await screen.findByLabelText('Quantity for Sale')
  await userEvent.click(screen.getByText('+ Invoice options', { selector: 'summary' }))
  await userEvent.selectOptions(screen.getByLabelText('Paper size'), 'A5')
  await userEvent.selectOptions(screen.getByLabelText('Copies'), '2')
  const saveNew = screen.getByRole('button', { name: 'Save & New' })
  await waitFor(() => expect(saveNew).toBeEnabled())
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.click(saveNew)
  const savedBill = await screen.findByRole('link', { name: new RegExp(bill.bill_number) })
  expect(savedBill).toHaveAttribute('href', '/billing/b1')
  expect(screen.queryByLabelText('Quantity for Sale')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save & New' })).toBeDisabled()
  const expectedCart = { tax_mode: 'exclusive', items: [{ name: 'Sale', quantity: '1', unit_price: '118', gst_percent: '18', tax_mode: 'inclusive' }] }
  const previews = calls.filter(call => call.path.endsWith('/bills/preview'))
  expect(previews).toHaveLength(1)
  expect(previews[0]?.body).toMatchObject(expectedCart)
  const billPayload = calls.find(call => call.path.endsWith('/bills'))?.body
  expect(billPayload).toMatchObject(expectedCart)
  expect(billPayload).not.toHaveProperty('printOptions')
  expect(calls.some(call => call.method === 'POST' && call.path.endsWith('/products'))).toBe(false)
  await userEvent.click(savedBill)
  const invoice = within(await screen.findByRole('region', { name: 'Invoice options' }))
  expect(invoice.getByLabelText('Paper size')).toHaveValue('A5')
  expect(invoice.getByRole('radio', { name: '2' })).toBeChecked()
})

test('scanning a product again adds one more to the same line', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await addRice()
  await scan('8901')
  await waitFor(() => expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('2'))
  expect(screen.getAllByLabelText(/^Quantity for/)).toHaveLength(1)
  expect(screen.getByLabelText('Scan barcode or search items')).toHaveFocus()
  expect(screen.getByText('Rice × 2')).toBeInTheDocument()
})

test('a code no product has is reported, never guessed, and offers the permitted ways forward', async () => {
  const none = ok('GET', /^\/v1\/shops\/s1\/products\/lookup\?code=000$/, { error: { code: 'no_such_code', message: 'No product has this barcode or code.' } }, 404)
  fakeApi([...SIGNED_IN, SHOP('owner'), none, ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [], next_cursor: null, total: 0 }), ok('GET', '/v1/shops/s1/categories', [])])
  renderApp('/billing/new')
  await scan('000')
  const note = await screen.findByText(/No item has the barcode or code/, { selector: '.unknown-code p' })
  expect(note).toHaveTextContent('000')
  expect(screen.getByRole('button', { name: 'Create item with this barcode' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add as item not in the list' })).toBeInTheDocument()
  expect(screen.queryByLabelText(/^Quantity for/)).not.toBeInTheDocument()
})

test('two products sharing a code is shown as a catalogue error', async () => {
  const clash = ok('GET', /^\/v1\/shops\/s1\/products\/lookup\?code=7$/, { error: { code: 'ambiguous_code', message: 'More than one product uses this barcode or code. Fix the catalogue.' } }, 409)
  fakeApi([...SIGNED_IN, SHOP('staff'), clash, ok('GET', '/v1/shops/s1/categories', [])])
  renderApp('/billing/new')
  await scan('7')
  expect(await screen.findByText(/More than one product uses this barcode or code/)).toBeInTheDocument()
  expect(screen.queryByLabelText(/^Quantity for/)).not.toBeInTheDocument()
})

test('asking for more than the stock shown warns on the line, and an out-of-stock product is added with a warning', async () => {
  const tracked = { ...product, track_stock: true, quantity: '3', unit_name: 'kg' }
  const empty = { ...product, uuid: 'p2', name: 'Salt', barcode: '5555', track_stock: true, quantity: '0' }
  fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', /\/lookup\?code=8901$/, tracked), ok('GET', /\/lookup\?code=5555$/, empty), ok('GET', '/v1/shops/s1/categories', []), ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await scan('8901')
  const qty = await screen.findByLabelText('Quantity for Rice')
  expect(screen.getByText('3 kg in stock')).toBeInTheDocument()
  await userEvent.clear(qty)
  await userEvent.type(qty, '5')
  expect(screen.getByText('Only 3 kg in stock.')).toBeInTheDocument()
  await scan('5555')
  expect(await screen.findByText('Salt is out of stock. It is on the bill; stock will go below zero.')).toHaveClass('scan-warn')
  expect(screen.getByLabelText('Quantity for Salt')).toHaveValue('1')
  expect(screen.getByText('Out of stock.')).toBeInTheDocument()
  await scan('5555')
  expect(await screen.findByText('Salt × 2. Out of stock.')).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
})

test('Enter on an empty scan box moves to payment, and cash received shows the change', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.type(screen.getByLabelText('Scan barcode or search items'), '{Enter}')
  await waitFor(() => expect(screen.getByLabelText('Paid in full')).toHaveFocus())
  await userEvent.keyboard(' ')
  await userEvent.type(await screen.findByLabelText('Cash received'), '200')
  expect(await screen.findByText('₹11.00')).toBeInTheDocument()
  expect(screen.getByText(/Change to return/)).toBeInTheDocument()
})

test('unassigned credit requires a deliberate choice before saving', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Not paid yet'))
  const create = screen.getByRole('button', { name: /^Generate bill/ })
  const unassigned = await screen.findByLabelText('Keep this balance unassigned')
  expect(create).toBeDisabled()
  await userEvent.click(unassigned)
  await waitFor(() => expect(create).toBeEnabled())
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.click(screen.getByLabelText('Not paid yet'))
  expect(screen.getByLabelText('Keep this balance unassigned')).not.toBeChecked()
  expect(create).toBeDisabled()
})

test('a saved invoice shows what was recorded and the three next steps', async () => {
  const part = { ...detail, bill: { ...bill, total_amount: '189.00', paid_amount: '100.00', balance_due: '89.00' } }
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', part)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '100')
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  expect(await screen.findByRole('heading', { name: 'Bill saved' })).toBeInTheDocument()
  expect(screen.getByText('₹89.00')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Print' })).toHaveAttribute('href', '/billing/b1?print=1')
  expect(screen.getByRole('link', { name: 'View bill' })).toHaveAttribute('href', '/billing/b1')
  await userEvent.click(screen.getByRole('button', { name: 'New bill' }))
  expect(await screen.findByLabelText('Scan barcode or search items')).toHaveFocus()
  expect(screen.queryByLabelText('Quantity for Rice')).not.toBeInTheDocument()
  await addRice()
  for (const label of ['Paid in full', 'Partial', 'Not paid yet']) expect(screen.getByLabelText(label)).not.toBeChecked()
})

test('a business invoice explains it needs the GSTIN instead of asking the server to price it', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await addRice()
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/bills/preview'))).toBe(true))
  const before = calls.filter(c => c.path.endsWith('/bills/preview')).length
  await userEvent.click(screen.getByRole('button', { name: 'Add customer' }))
  await userEvent.click(screen.getByLabelText('Business (GST bill)'))
  expect(await screen.findByText(/needs the customer's GSTIN before it can be priced/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeDisabled()
  await new Promise(r => setTimeout(r, 400))
  expect(calls.filter(c => c.path.endsWith('/bills/preview')).length).toBe(before)
})


/** Calls that could change something on the server (signing in aside). */
const writes = (calls: { method: string; path: string }[]) => calls.filter(c => c.method !== 'GET' && !c.path.startsWith('/v1/auth/'))
const withMore = (body: object = detail) => [...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/bills/b1', body), ok('GET', '/v1/shops/s1/invoice-settings', { paper_size: 'A4', show: {}, invoice_title: 'TAX INVOICE', gst_scheme: 'regular', shop_name: 'Asha Stores', shop_address: '', shop_phone: '', shop_email: '', upi_id: '', shop_logo: null, digital_signature: null })]

test('voiding sits under More actions, shows its impact, and takes an optional reason', async () => {
  const paid = { ...detail, bill: { ...bill, paid_amount: '100.00', balance_due: '89.00' } }
  const calls = fakeApi([...withMore(paid), ok('POST', '/v1/shops/s1/bills/b1/cancel', { ...detail, bill: { ...bill, cancelled: true, cancel_reason: 'Wrong customer' } })])
  renderApp('/billing/b1')
  // Not in the routine row: it is behind the More actions menu.
  expect(screen.queryByRole('button', { name: /Cancel/ })).not.toBeInTheDocument()
  await userEvent.click(await screen.findByText('More actions'))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel bill' }))
  const dialog = screen.getByRole('dialog')
  const impact = within(dialog).getByRole('region', { name: 'What cancelling does' })
  expect(impact).toHaveTextContent('stay on record as cancelled')
  expect(impact).toHaveTextContent('Stock for 1 product goes back to the shelf')
  expect(impact).toHaveTextContent('₹100.00 of recorded payments')
  expect(impact).toHaveTextContent('Storely does not refund money')
  expect(within(dialog).getByLabelText('Reason for cancelling')).not.toBeRequired()
  await userEvent.type(within(dialog).getByLabelText('Reason for cancelling'), 'Wrong customer')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel bill' }))
  await waitFor(() => expect(calls.find(c => c.path.endsWith('/cancel'))?.body).toEqual({ reason: 'Wrong customer' }))
})

test('an invoice with a credit note cannot be voided until the note is', async () => {
  fakeApi(withMore({ ...detail, credit_notes: [{ uuid: 'c1', bill_number: 'CN/1', total_amount: '-10.00', created_at: '2026-10-27T10:00:00' }] }))
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByText('More actions'))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel bill' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Cancel it first')
  expect(within(dialog).getByRole('button', { name: 'Cancel bill' })).toBeDisabled()
})

test('a credit note says what happened to the money instead of Paid', async () => {
  const note = { ...detail, bill: { ...bill, document_type: 'credit_note', bill_number: 'CN/1', total_amount: '-105.00', payment_status: 'unpaid', original_bill_number: 'INV/2627/A0001', original_bill_uuid: 'b0' }, payments: [{ uuid: 'p1', amount: '-105.00', payment_method: 'cash', payment_reference: null, notes: 'Refund', received_at: '2026-10-27T10:00:00' }], history: [{ action: 'created', actor: 'Asha', details: 'Return against INV/2627/A0001', created_at: '2026-10-27T10:00:00' }] }
  fakeApi(withMore(note))
  renderApp('/billing/b1')
  expect(await screen.findByText('Refunded')).toBeInTheDocument()
  expect(screen.queryByText('Paid')).not.toBeInTheDocument()
  expect(screen.getByText('by Asha', { exact: false })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Return items' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'INV/2627/A0001' })).toHaveAttribute('href', '/billing/b0')
})

test('sharing on WhatsApp is reviewed first, opens a chat only when asked, and cancelling does nothing', async () => {
  const open = vi.fn()
  vi.stubGlobal('open', open)
  const calls = fakeApi(withMore({ ...detail, bill: { ...bill, customer_phone: '98765 43210' } }))
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Share on WhatsApp' }))
  let dialog = screen.getByRole('dialog')
  expect(within(dialog).getByLabelText('Send to')).toHaveValue('98765 43210')
  expect((within(dialog).getByLabelText('Message') as HTMLTextAreaElement).value).toContain('INV/2627/A0001')
  expect(within(dialog).getByText(/cannot attach the bill/)).toBeInTheDocument()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(open).not.toHaveBeenCalled()
  expect(writes(calls)).toHaveLength(0)
  await userEvent.click(screen.getByRole('button', { name: 'Share on WhatsApp' }))
  dialog = screen.getByRole('dialog')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Open WhatsApp' }))
  expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/wa\.me\/919876543210\?text=/), '_blank', 'noopener,noreferrer')
  expect(within(dialog).getByText(/cannot see whether you sent/)).toBeInTheDocument()
  expect(writes(calls)).toHaveLength(0)
})

test('a missing or unusable phone number is asked for, not guessed', async () => {
  const open = vi.fn()
  vi.stubGlobal('open', open)
  fakeApi(withMore())
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Share on WhatsApp' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText(/no phone number/)).toBeInTheDocument()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Open WhatsApp' }))
  expect(await within(dialog).findByText(/with its country code/)).toBeInTheDocument()
  expect(open).not.toHaveBeenCalled()
})

test('the paper chosen for one print does not change the saved paper', async () => {
  const calls = fakeApi(withMore())
  renderApp('/billing/b1')
  await screen.findByText('This is your shop’s saved paper.')
  await userEvent.selectOptions(screen.getByLabelText('Paper size'), '80mm')
  expect(screen.getByText(/For this print or PDF only/)).toHaveTextContent('Your saved paper stays A4')
  expect(writes(calls)).toHaveLength(0)
})

test('the PDF is asked for with the chosen paper, saved under the invoice number, and changes nothing', async () => {
  const created = vi.fn(() => 'blob:pdf')
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { expect(this.download).toBe('INV-2627-A0001.pdf') })
  const calls = fakeApi([...withMore(), ok('GET', /\/bills\/b1\/pdf\?paper=80mm$/, '%PDF-1.7')])
  renderApp('/billing/b1')
  await screen.findByText('This is your shop’s saved paper.')
  await userEvent.selectOptions(screen.getByLabelText('Paper size'), '80mm')
  await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
  expect(created).toHaveBeenCalledTimes(1)
  expect(calls.filter(c => c.path.includes('/pdf')).map(c => c.path)).toEqual(['/v1/shops/s1/bills/b1/pdf?paper=80mm'])
  expect(writes(calls)).toHaveLength(0)
  click.mockRestore()
})

test('a PDF that cannot be made says so and can be tried again', async () => {
  fakeApi([...withMore(), ok('GET', /\/pdf\?paper=A4$/, { error: { code: 'rate_limited', message: 'Too many requests. Please wait and try again.' } }, 429)])
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Download PDF' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests')
  expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled()
})

test('a voided invoice shows no balance and asks for no payment', async () => {
  const voided = { ...detail, bill: { ...bill, cancelled: true, cancel_reason: 'Wrong customer', paid_amount: '0.00', balance_due: '189.00' } }
  fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/bills/b1', voided), ok('GET', '/v1/shops/s1/invoice-settings', { paper_size: 'A4', show: { show_upi_qr: true }, invoice_title: 'TAX INVOICE', gst_scheme: 'regular', shop_name: 'Asha Stores', shop_address: '', shop_phone: '', shop_email: '', upi_id: 'asha@okaxis', shop_logo: null, digital_signature: null })])
  renderApp('/billing/b1')
  const sheet = await screen.findByLabelText('Invoice')
  expect(within(sheet).getByText(/VOID/)).toBeInTheDocument()
  expect(within(sheet).queryByText('Balance due')).not.toBeInTheDocument()
  expect(within(sheet).queryByRole('img', { name: /UPI QR/ })).not.toBeInTheDocument()
})

test('an unpaid invoice that is still live does ask for payment by UPI', async () => {
  fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/bills/b1', detail), ok('GET', '/v1/shops/s1/invoice-settings', { paper_size: 'A4', show: { show_upi_qr: true }, invoice_title: 'TAX INVOICE', gst_scheme: 'regular', shop_name: 'Asha Stores', shop_address: '', shop_phone: '', shop_email: '', upi_id: 'asha@okaxis', shop_logo: null, digital_signature: null })])
  renderApp('/billing/b1')
  const sheet = await screen.findByLabelText('Invoice')
  expect(await within(sheet).findByRole('img', { name: /UPI QR/ })).toBeInTheDocument()
  expect(within(sheet).getByText('Balance due')).toBeInTheDocument()
})

test('invoice list filters live in the address, so going back keeps them', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', /^\/v1\/shops\/s1\/bills\?/, { items: [bill], total: 1, next_cursor: null })])
  renderApp('/billing?status=unpaid&voided=1')
  await screen.findByRole('link', { name: new RegExp(bill.bill_number) })
  expect(screen.getByLabelText('Payment status')).toHaveValue('unpaid')
  expect(screen.getByRole('button', { name: 'Cancelled' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('link', { name: new RegExp(bill.bill_number) })).toHaveAttribute('href', '/billing/b1')
  expect(calls.some(c => c.path.includes('status=unpaid') && c.path.includes('cancelled=true'))).toBe(true)
})

test('invoice sending waits for durable storage and a storage failure never sends', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', detail)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  const original = Storage.prototype.setItem
  const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key.startsWith('storely.draft.bill.') && JSON.parse(value).data.attempt) throw new DOMException('Quota', 'QuotaExceededError')
    original.call(this, key, value)
  })
  try {
    await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
    expect(await screen.findByText(/This attempt has not been sent/)).toBeInTheDocument()
    expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(0)
    expect(screen.getByLabelText('Quantity for Rice')).toBeEnabled()
  } finally { storage.mockRestore() }
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByText(bill.bill_number)
  expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(1)
})

test('a cross-tab draft change blocks invoice creation instead of replacing it', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  const key = 'storely.draft.bill.u1.s1'
  const otherTab = localStorage.getItem(key)!.replace('"discount":"0"', '"discount":"5"')
  localStorage.setItem(key, otherTab)
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  expect(await screen.findByText(/draft changed in another tab/)).toBeInTheDocument()
  expect(screen.getByLabelText('Quantity for Rice')).toBeDisabled()
  expect(localStorage.getItem(key)).toBe(otherTab)
  expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(0)
})

test('an unclassified request conflict keeps the exact operation frozen for retry', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', { error: { code: 'request_conflict', message: 'Check this request' } }, 409)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  expect(await screen.findByRole('button', { name: 'Retry saving bill' })).toBeEnabled()
  expect(screen.getByLabelText('Quantity for Rice')).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Retry saving bill' }))
  const writes = calls.filter(c => c.path === '/v1/shops/s1/bills')
  expect(writes).toHaveLength(2)
  expect(writes[0]!.body).toEqual(writes[1]!.body)
  expect(writes[0]!.headers.get('Idempotency-Key')).toBe(writes[1]!.headers.get('Idempotency-Key'))
})

test('a network call sees the exact persisted body and key before invoice creation', async () => {
  let durable: { attempt: { key: string; body: unknown } } | undefined
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', () => {
    durable = JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data
    return detail
  })])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByText(bill.bill_number)
  const write = calls.find(c => c.path === '/v1/shops/s1/bills')!
  expect(durable?.attempt.body).toEqual(write.body)
  expect(durable?.attempt.key).toBe(write.headers.get('Idempotency-Key'))
})

test('malformed recovery data fails closed without a render crash or new invoice', async () => {
  localStorage.setItem('storely.draft.bill.u1.s1', JSON.stringify({ v: 1, savedAt: Date.now(), data: { attempt: { key: 'possibly-sent', body: {} }, items: 'broken' } }))
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT])
  renderApp('/billing/new')
  expect(await screen.findByText(/saved invoice could not be read/)).toBeInTheDocument()
  expect(screen.getByLabelText('Scan barcode or search items')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Discard draft' })).not.toBeInTheDocument()
  expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(0)
})

test('successful save with failed draft cleanup cannot start a fresh invoice until cleanup works', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', detail)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  const original = Storage.prototype.removeItem
  const storage = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key) {
    if (key.startsWith('storely.draft.bill.')) throw new DOMException('Blocked', 'SecurityError')
    original.call(this, key)
  })
  try {
    await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
    await screen.findByRole('heading', { name: 'Bill saved' })
    await userEvent.click(screen.getByRole('button', { name: 'New bill' }))
    expect(screen.getByRole('heading', { name: 'Bill saved' })).toBeInTheDocument()
    expect(screen.getByText(/draft could not be cleared/)).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.attempt.key).toBeTruthy()
  } finally { storage.mockRestore() }
  await userEvent.click(screen.getByRole('button', { name: 'New bill' }))
  await screen.findByLabelText('Scan barcode or search items')
  expect(localStorage.getItem('storely.draft.bill.u1.s1')).toBeNull()
  expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(1)
})

test('a browser without Web Locks cannot send an invoice', async () => {
  const original = navigator
  vi.stubGlobal('navigator', new Proxy(original, { get: (target, key) => key === 'locks' ? undefined : Reflect.get(target, key, target) }))
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  expect(await screen.findByText(/Web Locks on HTTPS or localhost/)).toBeInTheDocument()
  expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(0)
})

test('leaving checkout while its save lock is queued never sends from the old page', async () => {
  const locks = installInvoiceLocks()
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  const view = renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  let release!: () => void
  let entered!: () => void
  const ready = new Promise<void>(resolve => { entered = resolve })
  const held = locks.request('storely.draft.bill.u1.s1', () => new Promise<void>(resolve => { release = resolve; entered() }))
  await ready
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  view.unmount()
  release()
  await held
  await waitFor(() => expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.attempt).toBeNull())
  expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(0)
})

for (const restored of [false, true]) {
  for (const [status, code] of [[422, 'bad_quantity'], [409, 'overpayment'], [409, 'no_free_number'], [409, 'checkout_changed']] as const) {
    test(`a lost acknowledgement followed by ${status} ${code} stays frozen${restored ? ' after reload' : ''}`, async () => {
      let count = 0
      const response = ok('POST', '/v1/shops/s1/bills', () => {
        count++
        response.status = status
        return { error: count === 1 ? { code: 'network', message: 'Connection interrupted' } : { code, message: 'Retry rejected' } }
      }, 503)
      const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), response])
      const first = renderApp('/billing/new')
      await addRice()
      await userEvent.click(screen.getByLabelText(/^Paid in full/))
      await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
      await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
      await screen.findByText(/Connection interrupted/)
      const frozen = JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.attempt
      if (restored) { first.unmount(); renderApp('/billing/new') }
      await userEvent.click(await screen.findByRole('button', { name: 'Retry saving bill' }))
      expect(await screen.findByText(/Retry rejected/)).toHaveTextContent('cart is locked')
      expect(screen.getByLabelText('Quantity for Rice')).toBeDisabled()
      expect(screen.getByLabelText(/^Paid in full/)).toBeDisabled()
      expect(screen.queryByRole('button', { name: 'Discard draft' })).not.toBeInTheDocument()
      expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.attempt).toEqual(frozen)
      await userEvent.click(screen.getByRole('button', { name: 'Retry saving bill' }))
      const writes = calls.filter(c => c.path === '/v1/shops/s1/bills')
      expect(writes).toHaveLength(3)
      for (const write of writes) {
        expect(write.body).toEqual(frozen.body)
        expect(write.headers.get('Idempotency-Key')).toBe(frozen.key)
      }
    })
  }
}

test('a first fresh 422 durably releases the attempt and allows a corrected invoice with a new key', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', { error: { code: 'bad_quantity', message: 'Check quantity' } }, 422)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText(/^Paid in full/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  expect(await screen.findByText(/Check quantity/)).toHaveTextContent('Check your cart')
  expect(screen.getByLabelText('Quantity for Rice')).toBeEnabled()
  expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.attempt).toBeNull()
  await userEvent.clear(screen.getByLabelText('Quantity for Rice'))
  await userEvent.type(screen.getByLabelText('Quantity for Rice'), '2')
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByText(/Check quantity/)
  const writes = calls.filter(c => c.path === '/v1/shops/s1/bills')
  expect(writes).toHaveLength(2)
  expect(writes[0]!.headers.get('Idempotency-Key')).not.toBe(writes[1]!.headers.get('Idempotency-Key'))
  expect(writes[1]!.body).toMatchObject({ items: [{ product_uuid: 'p1', quantity: '2' }] })
})

for (const invalid of ['', 'bad', '-1', '0', '189', '190', '1.001']) {
  test(`partial settlement rejects ${JSON.stringify(invalid)} without sending or losing input`, async () => {
    const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
    renderApp('/billing/new')
    await addRice()
    await userEvent.click(screen.getByLabelText('Partial'))
    const amount = screen.getByLabelText(/^Amount received/)
    if (invalid) await userEvent.type(amount, invalid)
    await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Enter the amount paid now|Amount received is required/)
    expect(amount).toHaveValue(invalid)
    expect(screen.getByLabelText('Partial')).toBeChecked()
    expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(0)
  })
}

test('changing partial settlement amount or method requires fresh unassigned consent', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '10')
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '0')
  expect(screen.getByLabelText('Keep this balance unassigned')).not.toBeChecked()
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'upi')
  expect(screen.getByLabelText('Keep this balance unassigned')).not.toBeChecked()
  expect(screen.getByLabelText(/^Amount received/)).toHaveValue('100')
})

test('changed authoritative preview requires settlement review and retains entered fields', async () => {
  let changed = false
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', () => changed ? { ...preview, reviewed_context: `br1:${'b'.repeat(64)}`, total: '190.00', discount_amount: '20.00' } : preview)])
  renderApp('/billing/new')
  await addRice()
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '100')
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'upi')
  await userEvent.type(screen.getByLabelText('Reference'), 'UPI-keep')
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  changed = true
  act(() => { focusManager.setFocused(false); focusManager.setFocused(true) })
  expect(await screen.findByRole('alert')).toHaveTextContent('Review the updated bill amounts')
  expect(screen.getByLabelText('Partial')).not.toBeChecked()
  expect(screen.getByLabelText('Paid in full')).not.toBeChecked()
  await userEvent.click(screen.getByLabelText('Partial'))
  expect(screen.getByLabelText(/^Amount received/)).toHaveValue('100')
  expect(screen.getByLabelText('Reference')).toHaveValue('UPI-keep')
  expect(screen.getByLabelText('Keep this balance unassigned')).not.toBeChecked()
  expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(0)
})
test('a settings-only reviewed-context change requires settlement review and retains entered fields', async () => {
  let changed = false
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', () => changed ? { ...preview, reviewed_context: `br1:${'b'.repeat(64)}` } : preview)])
  renderApp('/billing/new')
  await addRice()
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '100')
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'upi')
  await userEvent.type(screen.getByLabelText('Reference'), 'UPI-keep')
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  changed = true
  act(() => { focusManager.setFocused(false); focusManager.setFocused(true) })
  expect(await screen.findByRole('alert')).toHaveTextContent('Review the updated bill amounts')
  expect(screen.getByLabelText('Partial')).not.toBeChecked()
  expect(screen.getByLabelText('Paid in full')).not.toBeChecked()
  await userEvent.click(screen.getByLabelText('Partial'))
  expect(screen.getByLabelText(/^Amount received/)).toHaveValue('100')
  expect(screen.getByLabelText('Reference')).toHaveValue('UPI-keep')
  expect(screen.getByLabelText('Keep this balance unassigned')).not.toBeChecked()
  expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(0)
})

for (const reviewed_context of [undefined, 'br2:' + 'a'.repeat(64), 'br1:bad']) {
  test(`a fresh invoice fails closed for an unsupported review token ${reviewed_context}`, async () => {
    const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', { ...preview, reviewed_context })])
    renderApp('/billing/new')
    await addRice()
    await userEvent.click(screen.getByLabelText('Partial'))
    await userEvent.type(screen.getByLabelText(/^Amount received/), '100')
    await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot confirm the reviewed bill')
    expect(screen.getByLabelText(/^Amount received/)).toHaveValue('100')
    expect(screen.getByLabelText('Partial')).toBeChecked()
    expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.attempt).toBeNull()
  })
}

test('a fresh checkout conflict releases only the rejected attempt and requires review with retained payment fields', async () => {
  let changed = false
  const latest = { ...preview, reviewed_context: `br1:${'b'.repeat(64)}`, total: '190.00', discount_amount: '20.00' }
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', () => changed ? latest : preview), ok('POST', '/v1/shops/s1/bills', () => { changed = true; return { error: { code: 'checkout_changed', message: 'Invoice settings changed' } } }, 409)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '100')
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'upi')
  await userEvent.type(screen.getByLabelText('Reference'), 'KEEP-REF')
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByText(/Invoice settings changed/)
  await waitFor(() => {
    expect(screen.getByLabelText('Partial')).not.toBeChecked()
    expect(screen.getByLabelText('Partial')).toBeEnabled()
  })
  expect(screen.getByLabelText('Quantity for Rice')).toBeEnabled()
  expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.attempt).toBeNull()
  await waitFor(() => expect(calls.filter(c => c.path.endsWith('/bills/preview')).length).toBeGreaterThan(1))
  await userEvent.click(screen.getByLabelText('Partial'))
  expect(screen.getByLabelText(/^Amount received/)).toHaveValue('100')
  expect(screen.getByLabelText('Reference')).toHaveValue('KEEP-REF')
  expect(screen.getByLabelText('Keep this balance unassigned')).not.toBeChecked()
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  const writes = calls.filter(c => c.path === '/v1/shops/s1/bills')
  expect(writes).toHaveLength(2)
  expect(writes[0]!.body).toMatchObject({ settlement_choice: 'partial', reviewed_context: preview.reviewed_context })
  expect(writes[1]!.body).toMatchObject({ settlement_choice: 'partial', reviewed_context: latest.reviewed_context, payment: { amount: '100', method: 'upi', reference: 'KEEP-REF' } })
  expect(writes[0]!.headers.get('Idempotency-Key')).not.toBe(writes[1]!.headers.get('Idempotency-Key'))
})

test('a restored legacy uncertain invoice retries its exact body without adding new settlement fields', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', { error: { code: 'network', message: 'Lost response' } }, 503)])
  const first = renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByText(/Lost response/)
  first.unmount()
  const key = 'storely.draft.bill.u1.s1'
  const draft = JSON.parse(localStorage.getItem(key)!)
  delete draft.data.attempt.body.settlement_choice
  delete draft.data.attempt.body.reviewed_context
  localStorage.setItem(key, JSON.stringify(draft))
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills', detail)])
  renderApp('/billing/new')
  await userEvent.click(await screen.findByRole('button', { name: 'Retry saving bill' }))
  await screen.findByRole('heading', { name: 'Bill saved' })
  const write = calls.find(c => c.path === '/v1/shops/s1/bills')!
  expect(write.body).toEqual(draft.data.attempt.body)
  expect(write.headers.get('Idempotency-Key')).toBe(draft.data.attempt.key)
  expect(calls.filter(c => c.path.endsWith('/bills/preview'))).toHaveLength(0)
})

test('checkout reload retains raw partial fields, cash and same-context unassigned consent', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  const first = renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.type(screen.getByLabelText('Cash received'), 'two notes')
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), 'bad raw amount')
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'upi')
  await userEvent.type(screen.getByLabelText('Reference'), 'KEEP-RAW')
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.allowUnassigned).toBe(true))
  first.unmount()
  renderApp('/billing/new')
  expect(await screen.findByLabelText(/^Amount received/)).toHaveValue('bad raw amount')
  expect(screen.getByLabelText('Reference')).toHaveValue('KEEP-RAW')
  await waitFor(() => expect(screen.getByLabelText('Keep this balance unassigned')).toBeChecked())
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'cash')
  expect(screen.getByLabelText('Cash received')).toHaveValue('two notes')
})

test('reload with changed reviewed context retains input but renews settlement and consent', async () => {
  let changed = false
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', () => ({ ...preview, reviewed_context: `br1:${(changed ? 'b' : 'a').repeat(64)}` }))])
  const first = renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '100')
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.allowUnassigned).toBe(true))
  first.unmount()
  changed = true
  renderApp('/billing/new')
  await screen.findByText(/Review the updated bill amounts/)
  expect(screen.getByLabelText('Partial')).not.toBeChecked()
  await userEvent.click(screen.getByLabelText('Partial'))
  expect(screen.getByLabelText(/^Amount received/)).toHaveValue('100')
  expect(screen.getByLabelText('Keep this balance unassigned')).not.toBeChecked()
  expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeDisabled()
})

test('hold and resume swap complete checkout drafts without overwriting the current cart', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('GET', /^\/v1\/shops\/s1\/customers\/accounts\?/, { items: [] }), ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByRole('button', { name: 'Add customer' }))
  await userEvent.type(screen.getByLabelText('Name'), 'A')
  await userEvent.click(screen.getByRole('button', { name: 'Done' }))
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '100')
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'upi')
  await userEvent.type(screen.getByLabelText('Reference'), 'A-REF')
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await userEvent.click(screen.getByRole('button', { name: 'Hold bill' }))
  const held = await screen.findByRole('region', { name: 'Held bills' })
  expect(within(held).getByText('A')).toBeInTheDocument()
  expect(screen.queryByLabelText('Quantity for Rice')).not.toBeInTheDocument()
  await addRice()
  await userEvent.click(screen.getByRole('button', { name: 'Add customer' }))
  await userEvent.type(screen.getByLabelText('Name'), 'B')
  await userEvent.click(screen.getByRole('button', { name: 'Done' }))
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.type(screen.getByLabelText('Cash received'), '300')
  await userEvent.click(within(screen.getByRole('region', { name: 'Held bills' })).getByRole('button', { name: 'Resume held bill' }))
  expect(await screen.findByLabelText(/^Amount received/)).toHaveValue('100')
  expect(screen.getByLabelText('Reference')).toHaveValue('A-REF')
  await waitFor(() => expect(screen.getByLabelText('Keep this balance unassigned')).toBeChecked())
  const swapped = within(screen.getByRole('region', { name: 'Held bills' }))
  expect(swapped.getByText('B')).toBeInTheDocument()
  expect(swapped.queryByText('A')).not.toBeInTheDocument()
  expect(swapped.getAllByRole('listitem')).toHaveLength(1)
  await userEvent.click(swapped.getByRole('button', { name: 'Discard held bill' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Held bills' })).not.toBeInTheDocument())
  expect(screen.getByLabelText(/^Amount received/)).toHaveValue('100')
})

test('failed hold keeps the current checkout fields and succeeds on explicit retry', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.type(screen.getByLabelText('Cash received'), '200')
  const original = Storage.prototype.setItem
  const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key.startsWith('storely.draft.bill.') && JSON.parse(value).held?.length) throw new DOMException('Quota', 'QuotaExceededError')
    original.call(this, key, value)
  })
  try {
    await userEvent.click(screen.getByRole('button', { name: 'Hold bill' }))
    await screen.findByText(/could not be saved in this browser/)
    expect(screen.getByLabelText('Cash received')).toHaveValue('200')
    expect(screen.getByLabelText('Quantity for Rice')).toBeEnabled()
    expect(screen.queryByRole('region', { name: 'Held bills' })).not.toBeInTheDocument()
  } finally { storage.mockRestore() }
  await userEvent.click(screen.getByRole('button', { name: 'Hold bill' }))
  expect(await screen.findByRole('region', { name: 'Held bills' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Quantity for Rice')).not.toBeInTheDocument()
})

test('an uncertain invoice cannot be held as an editable clone', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', { error: { code: 'network', message: 'Lost acknowledgement' } }, 503)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByText(/Lost acknowledgement/)
  expect(screen.getByRole('button', { name: 'Hold bill' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Clear bill' })).toBeDisabled()
  expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).held).toEqual([])
  expect(calls.filter(c => c.path === '/v1/shops/s1/bills')).toHaveLength(1)
})

const ENTRY_PRODUCT = { ...product, uuid: 'created-exact', name: 'New Salt', barcode: 'edited-code', selling_price: '12.00', quantity: '4', track_stock: true }
function entryRoutes() {
  return [...SIGNED_IN, SHOP('owner'), lookup, ok('GET', '/v1/shops/s1/categories', []), ok('GET', '/v1/shops/s1/units', []), ok('GET', '/v1/shops/s1/suppliers', []), ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [], total: 0, next_cursor: null }), ok('POST', '/v1/shops/s1/bills/preview', preview)]
}
async function openUnknownProduct() {
  await scan('000')
  await userEvent.click(await screen.findByRole('button', { name: 'Create item with this barcode' }))
  return screen.findByRole('dialog', { name: 'Create new item' })
}
async function enterScannedProduct(dialog: HTMLElement) {
  await userEvent.type(within(dialog).getByLabelText('Item name'), 'New Salt')
  await userEvent.clear(within(dialog).getByLabelText('Item code / Barcode'))
  await userEvent.type(within(dialog).getByLabelText('Item code / Barcode'), 'edited-code')
  await userEvent.type(within(dialog).getByLabelText('Sales price (₹)'), '12')
  await userEvent.type(within(dialog).getByLabelText('Opening stock'), '4')
}

test('barcode product creation adds the exact saved result even when its barcode was edited', async () => {
  let created = false
  const calls = fakeApi([ok('GET', '/v1/shops/s1/products/lookup?code=000', () => created ? product : { error: { code: 'no_such_code', message: 'No such code' } }, 404), ...entryRoutes(), ok('POST', '/v1/shops/s1/products', () => { created = true; return { product: ENTRY_PRODUCT, movements: [] } })])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.type(screen.getByLabelText('Cash received'), '200')
  const dialog = await openUnknownProduct()
  expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.cash).toBe('200')
  expect(screen.getByLabelText('Quantity for Rice')).toBeDisabled()
  await enterScannedProduct(dialog)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  expect(await screen.findByLabelText('Quantity for New Salt')).toHaveValue('1')
  expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('1')
  expect(calls.filter(c => c.path === '/v1/shops/s1/products/lookup?code=000')).toHaveLength(1)
  expect(calls.find(c => c.method === 'POST' && c.path === '/v1/shops/s1/products')?.body).toMatchObject({ barcode: 'edited-code', name: 'New Salt' })
  expect(screen.queryByRole('dialog', { name: 'Create new item' })).not.toBeInTheDocument()
})

test('checkout is durably retained before opening a scanned product and storage failure blocks the editor', async () => {
  fakeApi([...entryRoutes(), ok('GET', '/v1/shops/s1/products/lookup?code=000', { error: { code: 'no_such_code', message: 'No such code' } }, 404)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.type(screen.getByLabelText('Cash received'), '200')
  await scan('000')
  const create = await screen.findByRole('button', { name: 'Create item with this barcode' })
  const original = Storage.prototype.setItem
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key.startsWith('storely.draft.bill.')) throw new DOMException('Blocked', 'QuotaExceededError')
    original.call(this, key, value)
  })
  try {
    await userEvent.click(create)
    await screen.findByText(/could not be saved in this browser/)
    expect(screen.queryByRole('dialog', { name: 'Create new item' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Cash received')).toHaveValue('200')
  } finally { blocked.mockRestore() }
  await userEvent.click(create)
  const dialog = await screen.findByRole('dialog', { name: 'Create new item' })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByLabelText('Cash received')).toHaveValue('200')
  expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('1')
})

test('failed scanned product creation keeps editor fields and cancel retains the bill', async () => {
  const calls = fakeApi([...entryRoutes(), ok('GET', '/v1/shops/s1/products/lookup?code=000', { error: { code: 'no_such_code', message: 'No such code' } }, 404), ok('POST', '/v1/shops/s1/products', { error: { code: 'unavailable', message: 'Try product save again' } }, 503)])
  renderApp('/billing/new')
  await addRice()
  const dialog = await openUnknownProduct()
  await enterScannedProduct(dialog)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Try product save again')
  expect(within(dialog).getByLabelText('Item code / Barcode')).toHaveValue('edited-code')
  expect(within(dialog).getByLabelText('Item name')).toHaveValue('New Salt')
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('1')
  expect(calls.filter(c => c.path === '/v1/shops/s1/products/lookup?code=000')).toHaveLength(1)
})

for (const code of ['https://storely.app/product', '{"type":"product"}', '12345678-1234-1234-1234-1234567890ab']) {
  test(`unknown internal payload ${code} cannot become a new barcode`, async () => {
    fakeApi([...entryRoutes(), ok('GET', /^\/v1\/shops\/s1\/products\/lookup\?/, { error: { code: 'no_such_code', message: 'No such code' } }, 404)])
    renderApp('/billing/new')
    await scan(code)
    await screen.findByText(/No item has the barcode or code/, { selector: '.unknown-code p' })
    expect(screen.queryByRole('button', { name: 'Create item with this barcode' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add as item not in the list' })).toBeInTheDocument()
  })
}

test('partial name search requires explicit selection and never creates a barcode', async () => {
  fakeApi([
    ...SIGNED_IN,
    SHOP('owner'),
    ok('GET', '/v1/shops/s1/products/lookup?code=Ric', { error: { code: 'no_such_code', message: 'No such code' } }, 404),
    ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [product], next_cursor: null, total: 1 }),
    ok('GET', '/v1/shops/s1/categories', []),
  ])
  renderApp('/billing/new')
  await scan('Ric')
  const status = await screen.findByText('1 items match “Ric”. Choose one below.')
  expect(status).toHaveClass('scan-status', 'scan-warn')
  expect(screen.getByLabelText('Scan barcode or search items')).toHaveValue('Ric')
  expect(screen.queryByLabelText('Quantity for Rice')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Create item with this barcode' })).not.toBeInTheDocument()
  const picker = await screen.findByLabelText('Matching items')
  expect(await within(picker).findByRole('button', { name: /Rice/ })).toBeInTheDocument()
})

test('ambiguous code conflict shows an error status without offering barcode creation', async () => {
  const clash = ok('GET', '/v1/shops/s1/products/lookup?code=7', { error: { code: 'ambiguous_code', message: 'More than one product uses this barcode or code. Fix the catalogue.' } }, 409)
  fakeApi([...SIGNED_IN, SHOP('owner'), clash, ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [], next_cursor: null, total: 0 }), ok('GET', '/v1/shops/s1/categories', [])])
  renderApp('/billing/new')
  await scan('7')
  const status = await screen.findByText('More than one product uses this barcode or code. Fix the catalogue.')
  expect(status).toHaveClass('scan-status', 'scan-error')
  expect(screen.queryByRole('button', { name: 'Create item with this barcode' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText(/^Quantity for/)).not.toBeInTheDocument()
})

test('zero-stock tracked product created from checkout closes editor, is added with a warning, and keeps existing cart and raw fields', async () => {
  const zeroStockProduct = { ...product, uuid: 'created-zero', name: 'Zero Salt', barcode: '000', selling_price: '12.00', quantity: '0', track_stock: true }
  fakeApi([
    ok('GET', '/v1/shops/s1/products/lookup?code=000', { error: { code: 'no_such_code', message: 'No such code' } }, 404),
    ...entryRoutes(),
    ok('POST', '/v1/shops/s1/products', { product: zeroStockProduct, movements: [] }),
  ])
  renderApp('/billing/new')
  await addRice()
  const riceQty = screen.getByLabelText('Quantity for Rice')
  await userEvent.clear(riceQty)
  await userEvent.type(riceQty, '2')
  const discount = screen.getByLabelText('Discount (%)')
  await userEvent.clear(discount)
  await userEvent.type(discount, '10')
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '50.001')
  const dialog = await openUnknownProduct()
  await userEvent.type(within(dialog).getByLabelText('Item name'), 'Zero Salt')
  await userEvent.type(within(dialog).getByLabelText('Sales price (₹)'), '12')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Create new item' })).not.toBeInTheDocument())
  const status = await screen.findByText('Zero Salt is out of stock. It is on the bill; stock will go below zero.')
  expect(status).toHaveClass('scan-status', 'scan-warn')
  expect(screen.getByLabelText('Quantity for Zero Salt')).toHaveValue('1')
  expect(screen.queryByRole('button', { name: 'Create item with this barcode' })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('2')
  expect(screen.getByLabelText('Quantity for Rice')).toBeEnabled()
  expect(screen.getByLabelText('Discount (%)')).toHaveValue(10)
  expect(screen.getByLabelText(/^Amount received/)).toHaveValue('50.001')
})

test('staff scanning an unknown barcode cannot open product creation', async () => {
  fakeApi([
    ...SIGNED_IN,
    SHOP('staff'),
    ok('GET', '/v1/shops/s1/products/lookup?code=000', { error: { code: 'no_such_code', message: 'No product has this barcode or code.' } }, 404),
    ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [], next_cursor: null, total: 0 }),
    ok('GET', '/v1/shops/s1/categories', []),
  ])
  renderApp('/billing/new')
  await scan('000')
  const note = await screen.findByText(/No item has the barcode or code/, { selector: '.unknown-code p' })
  expect(note).toHaveTextContent('000')
  expect(screen.queryByRole('button', { name: 'Create item with this barcode' })).not.toBeInTheDocument()
  expect(screen.getByText('Ask the owner to add this item to the list.')).toBeInTheDocument()
  expect(screen.queryByLabelText(/^Quantity for/)).not.toBeInTheDocument()
})

for (const [method, label, rawRef, expectedRef] of [
  ['cash', 'Cash', null, null],
  ['upi', 'UPI', '  UTR-101  ', 'UTR-101'],
  ['card', 'Card', '  AUTH-202  ', 'AUTH-202'],
  ['bank', 'Bank transfer', '   ', null],
  ['online', 'Online', '', null],
] as const) {
  test(`checkout Paid by supports ${label} (${method}) and submits trimmed/nullable reference`, async () => {
    const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', detail)])
    renderApp('/billing/new')
    await addRice()
    await userEvent.click(screen.getByLabelText('Paid in full'))
    const paidBy = screen.getByLabelText('Paid by')
    expect(within(paidBy).getAllByRole('option').map(o => [(o as HTMLOptionElement).value, o.textContent])).toEqual([
      ['cash', 'Cash'],
      ['upi', 'UPI'],
      ['card', 'Card'],
      ['bank', 'Bank transfer'],
      ['online', 'Online'],
    ])
    await userEvent.selectOptions(paidBy, label)
    expect(paidBy).toHaveValue(method)
    if (method === 'cash') {
      expect(screen.queryByLabelText('Reference')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Cash received')).toBeInTheDocument()
      expect(screen.queryByText(/Storely does not collect/)).not.toBeInTheDocument()
    } else {
      const refInput = screen.getByLabelText('Reference')
      expect(refInput).toHaveAttribute('maxlength', '100')
      expect(screen.getByText(/Storely does not collect or confirm this payment/)).toBeInTheDocument()
      if (rawRef) await userEvent.type(refInput, rawRef)
    }
    await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
    await screen.findByRole('heading', { name: 'Bill saved' })
    const sent = calls.find(c => c.path === '/v1/shops/s1/bills')?.body as { payment: { amount: string; method: string; reference: string | null } }
    expect(sent.payment).toEqual({ amount: preview.total, method, reference: expectedRef })
  })
}

test('switching Paid by from UPI with reference to Cash hides reference, persists exact cash change across reload, and sends cash with null reference', async () => {
  const paidDetail = { ...detail, bill: { ...bill, customer_name: 'Walk-in customer', paid_amount: '189.00', balance_due: '0.00', payment_status: 'paid' } }
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', paidDetail)])
  const first = renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'upi')
  await userEvent.type(screen.getByLabelText('Reference'), 'UTR-999')
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'cash')
  expect(screen.queryByLabelText('Reference')).not.toBeInTheDocument()
  const cashInput = screen.getByLabelText('Cash received')
  await userEvent.type(cashInput, '200.001')
  expect(screen.queryByText(/Change to return/)).not.toBeInTheDocument()
  await userEvent.clear(cashInput)
  await userEvent.type(cashInput, '200.50')
  expect(await screen.findByText(/Change to return/)).toHaveTextContent('Change to return ₹11.50')
  await waitFor(() => expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data).toMatchObject({ method: 'cash', cash: '200.50', reviewedContext: preview.reviewed_context }))
  first.unmount()

  renderApp('/billing/new')
  expect(await screen.findByLabelText('Paid by')).toHaveValue('cash')
  expect(screen.getByLabelText('Cash received')).toHaveValue('200.50')
  expect(screen.queryByLabelText('Reference')).not.toBeInTheDocument()
  expect(await screen.findByText(/Change to return/)).toHaveTextContent('Change to return ₹11.50')
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByRole('heading', { name: 'Bill saved' })
  const write = calls.find(c => c.path === '/v1/shops/s1/bills')!
  expect((write.body as { payment: unknown }).payment).toEqual({ amount: preview.total, method: 'cash', reference: null })
  expect(JSON.stringify(write.body)).not.toContain('UTR-999')
  expect(JSON.stringify(write.body)).not.toContain('200.50')
})

test('partial checkout completion shows summary and actions, and New bill clears cart, settlement, method, cash received, and reference', async () => {
  const partialBill = { ...detail, bill: { ...bill, customer_name: 'Walk-in customer', total_amount: '189.00', paid_amount: '100.00', balance_due: '89.00', payment_status: 'partial' } }
  fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', partialBill)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.type(screen.getByLabelText('Cash received'), '250')
  await userEvent.click(screen.getByLabelText('Partial'))
  await userEvent.type(screen.getByLabelText(/^Amount received/), '100')
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'bank')
  await userEvent.type(screen.getByLabelText('Reference'), 'NEFT-777')
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))

  const completion = (await screen.findByRole('heading', { name: 'Bill saved' })).closest('section')!
  expect(within(completion).getByText(bill.bill_number)).toBeInTheDocument()
  expect(within(completion).getByText('Walk-in customer')).toBeInTheDocument()
  expect(within(completion).getByText('Total').closest('div')).toHaveTextContent('Total₹189.00')
  expect(within(completion).getByText('Received').closest('div')).toHaveTextContent('Received₹100.00')
  expect(within(completion).getByText('Balance due').closest('div')).toHaveTextContent('Balance due₹89.00')
  expect(within(completion).getByRole('link', { name: 'Print' })).toHaveAttribute('href', '/billing/b1?print=1')
  expect(within(completion).getByRole('link', { name: 'View bill' })).toHaveAttribute('href', '/billing/b1')

  await userEvent.click(within(completion).getByRole('button', { name: 'New bill' }))
  expect(await screen.findByLabelText('Scan barcode or search items')).toHaveFocus()
  expect(screen.queryByLabelText('Quantity for Rice')).not.toBeInTheDocument()
  expect(localStorage.getItem('storely.draft.bill.u1.s1')).toBeNull()

  await addRice()
  for (const label of ['Paid in full', 'Partial', 'Not paid yet']) expect(screen.getByLabelText(label)).not.toBeChecked()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  expect(screen.getByLabelText('Paid by')).toHaveValue('cash')
  expect(screen.getByLabelText('Cash received')).toHaveValue('')
  expect(screen.queryByText(/Change to return/)).not.toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'bank')
  expect(screen.getByLabelText('Reference')).toHaveValue('')
  await userEvent.click(screen.getByLabelText('Partial'))
  expect(screen.getByLabelText(/^Amount received/)).toHaveValue('')
})

test('unpaid checkout normalizes payment method to cash and reference to null even after non-cash selection', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', preview), ok('POST', '/v1/shops/s1/bills', detail)])
  renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.selectOptions(screen.getByLabelText('Paid by'), 'upi')
  await userEvent.type(screen.getByLabelText('Reference'), 'UTR-SKIP')
  await userEvent.click(screen.getByLabelText('Not paid yet'))
  await userEvent.click(screen.getByLabelText('Keep this balance unassigned'))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
  await screen.findByRole('heading', { name: 'Bill saved' })
  const sent = calls.find(c => c.path === '/v1/shops/s1/bills')?.body as { settlement_choice: string; payment: unknown }
  expect(sent.settlement_choice).toBe('unpaid')
  expect(sent.payment).toEqual({ amount: '0', method: 'cash', reference: null })
})

for (const [method, reference, expected] of [['cash', 'UTR-OLD', null], ['upi', '  UTR-001  ', 'UTR-001'], ['card', '  AUTH-002  ', 'AUTH-002'], ['bank', '   ', null], ['online', '  WEB-003  ', 'WEB-003']] as const) {
  test(`record-payment ${method} uses canonical method and reference normalization`, async () => {
    const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', '/v1/shops/s1/bills/b1', detail), ok('POST', '/v1/shops/s1/bills/b1/payments', detail)])
    renderApp('/billing/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }))
    const dialog = screen.getByRole('dialog', { name: 'Record payment' })
    const selector = within(dialog).getByLabelText('Payment method')
    expect(within(selector).getAllByRole('option').map(option => [(option as HTMLOptionElement).value, option.textContent])).toEqual([['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card'], ['bank', 'Bank transfer'], ['online', 'Online']])
    await userEvent.selectOptions(selector, method === 'cash' ? 'upi' : method)
    await userEvent.type(within(dialog).getByLabelText('Reference'), reference)
    if (method === 'cash') await userEvent.selectOptions(selector, 'cash')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect(calls.find(call => call.path.endsWith('/payments'))?.body).toMatchObject({ method, reference: expected }))
  })
}

test('saved catalogue product survives failed invoice handoff and reload without a second catalogue POST', async () => {
  const calls = fakeApi([...entryRoutes(), ok('GET', '/v1/shops/s1/products/lookup?code=000', { error: { code: 'no_such_code', message: 'No such code' } }, 404), ok('POST', '/v1/shops/s1/products', { product: ENTRY_PRODUCT, movements: [] }), ok('GET', '/v1/shops/s1/products/created-exact', { product: ENTRY_PRODUCT, movements: [] })])
  const first = renderApp('/billing/new')
  await addRice()
  await userEvent.click(screen.getByLabelText('Paid in full'))
  await userEvent.type(screen.getByLabelText('Cash received'), '200')
  const dialog = await openUnknownProduct()
  await enterScannedProduct(dialog)
  const original = Storage.prototype.setItem
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key.startsWith('storely.draft.bill.') && JSON.parse(value).data?.items?.some((line: { product: { uuid: string } }) => line.product.uuid === ENTRY_PRODUCT.uuid)) throw new DOMException('Quota', 'QuotaExceededError')
    original.call(this, key, value)
  })
  try {
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await screen.findByRole('button', { name: 'Retry adding saved product' })
    expect(screen.queryByRole('dialog', { name: 'Create new item' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Quantity for New Salt')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('1')
    expect(screen.getByLabelText('Cash received')).toHaveValue('200')
    expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.pendingCatalogProduct.uuid).toBe(ENTRY_PRODUCT.uuid)
    first.unmount()
    renderApp('/billing/new')
    expect(await screen.findByRole('button', { name: 'Retry adding saved product' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Quantity for New Salt')).not.toBeInTheDocument()
  } finally { blocked.mockRestore() }
  await userEvent.click(screen.getByRole('button', { name: 'Retry adding saved product' }))
  expect(await screen.findByLabelText('Quantity for New Salt')).toHaveValue('1')
  expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.items.map((line: { product: { uuid: string } }) => line.product.uuid)).toEqual(['p1', ENTRY_PRODUCT.uuid])
  expect(screen.queryByRole('button', { name: 'Retry adding saved product' })).not.toBeInTheDocument()
  expect(calls.filter(call => call.method === 'POST' && call.path === '/v1/shops/s1/products')).toHaveLength(1)
})

for (const leave of [false, true]) {
  test(`catalogue return waits for durable handoff ${leave ? 'and cannot write after checkout unmount' : 'before closing the editor'}`, async () => {
    let release!: () => void
    const calls = fakeApi([...entryRoutes(), ok('GET', '/v1/shops/s1/products/lookup?code=000', { error: { code: 'no_such_code', message: 'No such code' } }, 404), ok('POST', '/v1/shops/s1/products', () => {
      void navigator.locks.request('storely.draft.bill.u1.s1', () => new Promise<void>(resolve => { release = resolve }))
      return { product: ENTRY_PRODUCT, movements: [] }
    })])
    const app = renderApp('/billing/new')
    await addRice()
    const dialog = await openUnknownProduct()
    await enterScannedProduct(dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    try {
      expect(await within(dialog).findByRole('button', { name: 'Saving…' })).toBeDisabled()
      expect(screen.queryByLabelText('Quantity for New Salt')).not.toBeInTheDocument()
      expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.items.map((line: { product: { uuid: string } }) => line.product.uuid)).toEqual(['p1'])
      if (leave) app.unmount()
    } finally { release() }
    if (leave) {
      await navigator.locks.request('storely.draft.bill.u1.s1', () => {})
      expect(JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data.items.map((line: { product: { uuid: string } }) => line.product.uuid)).toEqual(['p1'])
    } else {
      expect(await screen.findByLabelText('Quantity for New Salt')).toHaveValue('1')
      expect(screen.queryByRole('dialog', { name: 'Create new item' })).not.toBeInTheDocument()
    }
    expect(calls.filter(call => call.method === 'POST' && call.path === '/v1/shops/s1/products')).toHaveLength(1)
  })
}

for (const result of ['available', 'deleted', 'empty', 'wrong-identity'] as const) {
  test(`pending catalogue return refreshes exact identity before retry: ${result}`, async () => {
    const latest = { ...ENTRY_PRODUCT, name: 'Current Salt', selling_price: '15.00', quantity: result === 'empty' ? '0' : '2', uuid: result === 'wrong-identity' ? 'another-product' : ENTRY_PRODUCT.uuid }
    const calls = fakeApi([...entryRoutes(), ok('GET', '/v1/shops/s1/products/created-exact', result === 'deleted' ? { error: { code: 'not_found', message: 'The product was deleted' } } : { product: latest, movements: [] }, result === 'deleted' ? 404 : 200)])
    const first = renderApp('/billing/new')
    await addRice()
    first.unmount()
    const key = 'storely.draft.bill.u1.s1'
    const draft = JSON.parse(localStorage.getItem(key)!)
    draft.data.pendingCatalogProduct = ENTRY_PRODUCT
    localStorage.setItem(key, JSON.stringify(draft))
    renderApp('/billing/new')
    await userEvent.click(await screen.findByRole('button', { name: 'Retry adding saved product' }))
    if (result === 'available' || result === 'empty') {
      expect(await screen.findByLabelText('Quantity for Current Salt')).toHaveValue('1')
      const persisted = JSON.parse(localStorage.getItem(key)!).data
      expect(persisted.items[1].product).toMatchObject({ uuid: ENTRY_PRODUCT.uuid, selling_price: '15.00', quantity: latest.quantity })
      expect(persisted.pendingCatalogProduct).toBeNull()
    } else {
      await screen.findByText(/The product was saved in the catalogue, but it has not been added/)
      expect(screen.queryByLabelText('Quantity for Current Salt')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('Quantity for New Salt')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('1')
      expect(JSON.parse(localStorage.getItem(key)!).data.pendingCatalogProduct.uuid).toBe(ENTRY_PRODUCT.uuid)
      await userEvent.click(screen.getByRole('button', { name: 'Continue without adding product' }))
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry adding saved product' })).not.toBeInTheDocument())
      expect(screen.getByLabelText('Quantity for Rice')).toHaveValue('1')
    }
    expect(calls.filter(call => call.path === '/v1/shops/s1/products/created-exact')).toHaveLength(1)
    expect(calls.filter(call => call.method === 'POST' && call.path === '/v1/shops/s1/products')).toHaveLength(0)
  })
}

for (const custom of [false, true]) {
  test(`${custom ? 'custom' : 'catalog'} sale quantity preserves invalid text, blocks pricing/save and normalizes valid trailing zeros`, async () => {
    const priced = custom ? { ...preview, lines: [{ product_uuid: null, name: 'Gift wrap', quantity: '1.23', unit_price: '59.00', taxable_value: '72.57', gst: '0.00', amount: '72.57' }] } : preview
    const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ...CHECKOUT, ok('POST', '/v1/shops/s1/bills/preview', priced), ok('POST', '/v1/shops/s1/bills', detail), ok('GET', '/v1/shops/s1/bills/b1', detail)])
    renderApp('/billing/new')
    if (custom) {
      await userEvent.click(await screen.findByRole('button', { name: '+ Item not in the list' }))
      const dialog = screen.getByRole('dialog', { name: 'Item not in the product list' })
      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Save to my items' }))
      await userEvent.type(within(dialog).getByLabelText('Item name'), 'Gift wrap')
      await userEvent.type(within(dialog).getByLabelText('Price (₹)'), '59')
      await userEvent.selectOptions(within(dialog).getByLabelText('GST rate'), '0')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add to bill' }))
      await screen.findByLabelText('Quantity for Gift wrap')
    } else await addRice()
    const quantity = screen.getByLabelText(`Quantity for ${custom ? 'Gift wrap' : 'Rice'}`)
    await userEvent.clear(quantity)
    await userEvent.type(quantity, '1.2345')
    const previewCount = calls.filter(c => c.path.endsWith('/bills/preview')).length
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)) })
    expect(quantity).toHaveValue('1.2345')
    expect(quantity).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeDisabled()
    expect(calls.filter(c => c.path.endsWith('/bills/preview'))).toHaveLength(previewCount)
    expect(calls.some(c => c.path === '/v1/shops/s1/bills')).toBe(false)
    const saved = JSON.parse(localStorage.getItem('storely.draft.bill.u1.s1')!).data
    expect((custom ? saved.custom : saved.items)[0].quantity).toBe('1.2345')
    await userEvent.clear(quantity)
    await userEvent.type(quantity, ' 0001.23000 ')
    await waitFor(() => expect(calls.filter(c => c.path.endsWith('/bills/preview')).at(-1)?.body).toMatchObject({ items: [custom ? { name: 'Gift wrap', quantity: '1.23' } : { product_uuid: 'p1', quantity: '1.23' }] }))
    expect(quantity).toHaveValue(' 0001.23000 ')
    await userEvent.click(screen.getByLabelText(/^Paid in full/))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Generate bill/ })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: /^Generate bill/ }))
    await screen.findByText(bill.bill_number)
    expect(calls.find(c => c.path === '/v1/shops/s1/bills')?.body).toMatchObject({ items: [custom ? { name: 'Gift wrap', quantity: '1.23' } : { product_uuid: 'p1', quantity: '1.23' }] })
  })
}

for (const method of ['bank', 'bank_transfer']) {
  test(`saved invoice payment ${method} displays the same bank label`, async () => {
    fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/bills/b1', {
      ...detail, payments: [{ uuid: 'bank-history', received_at: '2026-11-21', amount: '10.00', payment_method: method, payment_reference: 'BANK-HISTORY', notes: null }],
    })])
    renderApp('/billing/b1')
    const history = (await screen.findByText(/BANK-HISTORY/)).closest('li')!
    expect(history).toHaveTextContent('Bank transfer')
    expect(history).not.toHaveTextContent('bank_transfer')
  })
}

test('return quantity keeps invalid edits and blocks requests until valid, including known remaining quantity', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/bills/b1', detail), ok('POST', '/v1/shops/s1/bills/b1/credit-note/preview', { ...returnReview, lines: [{ ...returnLine, remaining: '1.5', already_returned: '0.5' }] }), ok('POST', '/v1/shops/s1/bills/b1/credit-note', detail)])
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Return items' }))
  const dialog = screen.getByRole('dialog')
  await within(dialog).findByText(/can return 1.5/)
  const quantity = within(dialog).getByLabelText('Return Rice')
  await userEvent.type(within(dialog).getByLabelText('Reason for the return'), 'Damaged in transit')
  for (const raw of ['1.2345', '2', '1000001', '1e0', '-1']) {
    await userEvent.clear(quantity)
    await userEvent.type(quantity, raw)
    const count = calls.filter(c => c.path.endsWith('/credit-note/preview')).length
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) })
    expect(quantity).toHaveValue(raw)
    expect(quantity).toHaveAttribute('aria-invalid', 'true')
    expect(within(dialog).getByRole('button', { name: 'Return items' })).toBeDisabled()
    expect(calls.filter(c => c.path.endsWith('/credit-note/preview'))).toHaveLength(count)
    expect(calls.some(c => c.path.endsWith('/credit-note'))).toBe(false)
  }
  await userEvent.clear(quantity)
  await userEvent.type(quantity, '0.0000')
  expect(within(dialog).getByRole('button', { name: 'Return items' })).toBeDisabled()
  await userEvent.clear(quantity)
  await userEvent.type(quantity, ' 0001.23000 ')
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Return items' })).toBeEnabled())
  expect(calls.filter(c => c.path.endsWith('/credit-note/preview')).at(-1)?.body).toMatchObject({ quantities: { i1: '1.23' } })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Return items' }))
  await waitFor(() => expect(calls.find(c => c.path.endsWith('/credit-note'))?.body).toMatchObject({ quantities: { i1: '1.23' } }))
})

test('an uncertain return retries its frozen normalized body and key without revalidating editable quantity', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/bills/b1', detail), ok('POST', '/v1/shops/s1/bills/b1/credit-note/preview', returnReview), ok('POST', '/v1/shops/s1/bills/b1/credit-note', { error: { code: 'unavailable', message: 'Return acknowledgement lost' } }, 500)])
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Return items' }))
  const dialog = screen.getByRole('dialog')
  await userEvent.type(within(dialog).getByLabelText('Return Rice'), '0.5000')
  await userEvent.type(within(dialog).getByLabelText('Reason for the return'), 'Damaged item')
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Return items' })).toBeEnabled())
  await userEvent.click(within(dialog).getByRole('button', { name: 'Return items' }))
  await within(dialog).findByText(/Return acknowledgement lost/)
  expect(within(dialog).getByLabelText('Return Rice')).toBeDisabled()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Retry return' }))
  await waitFor(() => expect(calls.filter(c => c.path.endsWith('/credit-note'))).toHaveLength(2))
  const writes = calls.filter(c => c.path.endsWith('/credit-note'))
  expect(writes[0]!.body).toMatchObject({ quantities: { i1: '0.5' } })
  expect(writes[1]!.body).toEqual(writes[0]!.body)
  expect(writes[0]!.headers.get('Idempotency-Key')).toBeTruthy()
  expect(writes[1]!.headers.get('Idempotency-Key')).toBe(writes[0]!.headers.get('Idempotency-Key'))
})

test('a bill can be voided without a reason, as on the phone', async () => {
  const calls = fakeApi([...withMore(detail), ok('POST', '/v1/shops/s1/bills/b1/cancel', { ...detail, bill: { ...bill, cancelled: true } })])
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByText('More actions'))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel bill' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel bill' }))
  await waitFor(() => expect(calls.find(c => c.path.endsWith('/cancel'))?.body).toEqual({ reason: null }))
})
