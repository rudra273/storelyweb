import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp } from '../test-utils'
import { installInvoiceLocks } from './checkout/invoiceLocksTestSupport'
import { InvoiceDocument } from './invoice/InvoiceDocument'
import type { BillDetail, InvoiceSettings } from './queries'

beforeEach(() => installInvoiceLocks())
afterEach(() => vi.unstubAllGlobals())

const SHOP = ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'staff' }])
const product = { uuid: 'p1', name: 'Cola', selling_price: '140.00', quantity: '10', barcode: '8901', track_stock: true, gst_percent: '28', tax_type: 'taxable', cess_percent: '12', item_type: 'product' }
const preview = { reviewed_context: `br1:${'a'.repeat(64)}`, subtotal: '140.00', discount_amount: '0.00', taxable_amount: '100.00', cgst_amount: '14.00', sgst_amount: '14.00', igst_amount: '0.00', cess_amount: '12.00', round_off_amount: '0.00', total: '140.00', lines: [{ product_uuid: 'p1', name: 'Cola', quantity: '1', unit_price: '140.00', amount: '140.00', taxable_value: '100.00', gst: '28.00', cess: '12.00', cess_percent: '12', tax_type: 'taxable', item_type: 'product', discount_amount: '0', discount_mode: 'percent', discount_value: '0' }] }
const RAVI = { uuid: 'cu1', name: 'Ravi Traders', phone: '9876543210', gstin: '27ABCDE1234F1Z5', gst_legal_name: null, gst_trade_name: null, address: null, place_of_supply_state_code: null, balance: '120.00' }
const CHECKOUT = [
  ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [product], next_cursor: null, total: 1 }),
  ok('GET', /^\/v1\/shops\/s1\/products\/lookup\?code=8901$/, product),
  ok('GET', '/v1/shops/s1/categories', []),
  ok('POST', '/v1/shops/s1/bills/preview', preview),
]

test('Create bill starts with a Walk-in / Cash party bar, with scanning right below it', async () => {
  fakeApi([...SIGNED_IN, SHOP, ...CHECKOUT])
  renderApp('/billing/new')
  const bar = await screen.findByRole('region', { name: 'Customer' })
  expect(within(bar).getByText('Walk-in / Cash')).toBeInTheDocument()
  expect(within(bar).getByRole('button', { name: 'Add customer' })).toBeInTheDocument()
  const scan = screen.getByLabelText('Scan barcode or search items')
  // The bar comes first; the scan box keeps the focus so counter billing stays one step.
  expect(bar.compareDocumentPosition(scan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(scan).toHaveFocus()
  await userEvent.type(scan, '8901{Enter}')
  expect(await screen.findByLabelText('Quantity for Cola')).toBeInTheDocument()
  expect(within(bar).getByText('Walk-in / Cash')).toBeInTheDocument()
})

test('the party bar finds a saved customer by name and can go back to Walk-in', async () => {
  const path = '/v1/shops/s1/customers/accounts?q=Ravi&workspace_search=true&limit=6'
  const calls = fakeApi([...SIGNED_IN, SHOP, ...CHECKOUT, ok('GET', path, { items: [RAVI] })])
  renderApp('/billing/new')
  const bar = await screen.findByRole('region', { name: 'Customer' })
  await userEvent.type(within(bar).getByLabelText('Find a customer'), 'Ravi')
  const customer = await within(bar).findByRole('button', { name: /Ravi Traders · 9876543210/ })
  expect(within(customer).getByText('Balance ₹120.00')).toBeVisible()
  await userEvent.click(customer)
  expect(within(bar).getByText('Ravi Traders')).toBeInTheDocument()
  expect(within(bar).getByText('Business')).toBeInTheDocument()
  expect(calls.some(c => c.path === path)).toBe(true)
  await userEvent.click(within(bar).getByRole('button', { name: 'Remove' }))
  expect(within(bar).getByText('Walk-in / Cash')).toBeInTheDocument()
})

test('cess shows in the invoice summary when the preview carries some', async () => {
  fakeApi([...SIGNED_IN, SHOP, ...CHECKOUT])
  renderApp('/billing/new')
  await userEvent.type(await screen.findByLabelText('Scan barcode or search items'), '8901{Enter}')
  const totals = await screen.findByRole('region', { name: 'Invoice total' })
  await waitFor(() => expect(within(totals).getByText('Cess').closest('div')).toHaveTextContent('₹12.00'))
  expect(screen.getByText(/GST 28% \+ 12% cess/)).toBeInTheDocument()
})

const settings = { shop_name: 'Asha Stores', shop_address: null, shop_phone: null, shop_email: null, shop_gstin: '27AABCU9603R1ZM', gst_scheme: 'regular', gst_registered: true, invoice_title: 'TAX INVOICE', paper_size: 'A4', shop_logo: null, digital_signature: null, upi_id: null, bank_details: null, terms_text: null, footer_text: null, show: {} } as unknown as InvoiceSettings
const detail = (cess: string) => ({
  bill: { uuid: 'b1', bill_number: 'INV/1', bill_type: 'b2c', document_type: 'invoice', customer_name: 'Walk-in customer', customer_phone: null, customer_gstin: null, customer_address_snapshot: null, place_of_supply_state_code: null, subtotal_amount: '200.00', discount_amount: '0.00', discount_percent: '0', taxable_amount: '160.00', cgst_amount: '14.00', sgst_amount: '14.00', igst_amount: '0.00', cess_amount: cess, round_off_amount: '0.00', total_amount: '200.00', paid_amount: '200.00', balance_due: '0.00', payment_status: 'paid', cancelled: false, created_at: '2026-11-28T10:00:00', tax_mode: 'inclusive' },
  items: [
    { uuid: 'i1', product_name: 'Cola', hsn_code: '2202', quantity: '1', unit: null, selling_price: '140.00', line_taxable_value: '100.00', line_gst: '28.00', gst_percent: '28', line_cess: cess, cess_percent: cess === '0.00' ? '0' : '12', tax_type: 'taxable', amount: '140.00', discount_amount: '0' },
    { uuid: 'i2', product_name: 'Milk', hsn_code: '0401', quantity: '1', unit: null, selling_price: '60.00', line_taxable_value: '60.00', line_gst: '0.00', gst_percent: '0', line_cess: '0.00', cess_percent: '0', tax_type: 'exempt', amount: '60.00', discount_amount: '0' },
  ],
  payments: [], credit_notes: [], history: [],
}) as unknown as BillDetail

test('the invoice shows a Cess column and total when the bill has cess, and names exempt lines', () => {
  const { rerender } = render(<InvoiceDocument detail={detail('12.00')} settings={settings} paper="A4" />)
  // In the items table and in the HSN tax summary.
  expect(screen.getAllByRole('columnheader', { name: 'Cess' })).toHaveLength(2)
  expect(screen.getByText('₹12.00 (12%)')).toBeInTheDocument()
  expect(screen.getByText('Cess', { selector: 'dt' }).closest('div')).toHaveTextContent('₹12.00')
  expect(screen.getByText('Exempt')).toBeInTheDocument()
  rerender(<InvoiceDocument detail={detail('0.00')} settings={settings} paper="A4" />)
  expect(screen.queryByRole('columnheader', { name: 'Cess' })).not.toBeInTheDocument()
  expect(screen.queryByText('Cess', { selector: 'dt' })).not.toBeInTheDocument()
})

test('a picked customer is sent by uuid, the cart is priced again for them, and their own prices are noted', async () => {
  const meena = { ...RAVI, uuid: 'cu2', name: 'Meena', phone: '9123456780', gstin: null }
  const calls = fakeApi([...SIGNED_IN, SHOP, ...CHECKOUT,
    ok('GET', '/v1/shops/s1/item-settings', { category_gst: false, wholesale_price: false, party_wise_price: true, serial_tracking: false, serial_label: 'Serial no.', serial_on_invoice: false }),
    ok('GET', '/v1/shops/s1/customers/accounts?q=Meena&workspace_search=true&limit=6', { items: [meena] }),
    ok('GET', '/v1/shops/s1/customers/cu2/item-prices', [{ uuid: 'ip1', product_uuid: 'p1', product_name: 'Cola', price: '120.00', regular_price: '140.00', updated_at: 'x' }]),
  ])
  renderApp('/billing/new')
  await userEvent.type(await screen.findByLabelText('Scan barcode or search items'), '8901{Enter}')
  await screen.findByLabelText('Quantity for Cola')
  const previews = () => calls.filter(c => c.path.endsWith('/bills/preview'))
  await waitFor(() => expect(previews().length).toBeGreaterThan(0))
  expect(previews().at(-1)?.body).toMatchObject({ customer_uuid: null })
  const before = previews().length
  const bar = screen.getByRole('region', { name: 'Customer' })
  await userEvent.type(within(bar).getByLabelText('Find a customer'), 'Meena')
  await userEvent.click(await within(bar).findByRole('button', { name: /Meena · 9123456780/ }))
  await waitFor(() => expect(previews().slice(before).some(c => (c.body as { customer_uuid?: string }).customer_uuid === 'cu2')).toBe(true))
  expect(await screen.findByText("Customer's prices applied to 1 item.")).toBeInTheDocument()
})
