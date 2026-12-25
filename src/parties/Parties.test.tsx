import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { answerConfirm, SIGNED_IN, fakeApi, ok, renderApp } from '../test-utils'
import { ITEM_SETTINGS } from '../test-fallbacks'
import { reminderMessage, whatsAppLink } from './duesReminder'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const SHOP = (role = 'owner') => ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role }])
const party = { phone: null, email: null, gstin: null, pan: null, address: null, shipping_address: null, notes: null, category: null, custom_fields: {}, credit_period_days: null, credit_limit: null, opening_balance: '0.00', gst_legal_name: null, gst_trade_name: null, place_of_supply_state_code: null, created_at: '2026-11-01' }
const ravi = { ...party, uuid: 'c1', name: 'Ravi', phone: '919876543210', category: 'Retail', custom_fields: { f1: 'North' }, due: '205.00', due_bills: 2, total_purchase_amount: '210.00', bill_count: 2, last_purchase_at: '2026-11-01', balance: '305.00', opening_balance: '100.00' }
const asha = { ...party, uuid: 'v1', name: 'Asha Wholesale', balance_due: '40.00', overdue_due: '0.00', balance: '-40.00' }
const ACCOUNTS = ok('GET', /^\/v1\/shops\/s1\/customers\/accounts\?/, { items: [ravi], has_more: false, owing_customers: 1, total_due: '205.00', unassigned_due: '0.00', unassigned_bills: 0 })
const SETTINGS = ok('GET', '/v1/shops/s1/party-settings', { categories: ['Retail', 'Wholesale'], custom_fields: [{ id: 'f1', name: 'Route' }] })
const customerPath = '/v1/shops/s1/customers/c1'
const detail = { customer: ravi, bills: [{ uuid: 'b1', bill_number: 'INV/1', document_type: 'invoice', created_at: '2026-10-02T10:00:00', total_amount: '205.00', paid_amount: '0.00', balance_due: '205.00', payment_status: 'unpaid', cancelled: false }], payments: [] }

test('Parties lists customers and suppliers with To collect and To pay, and filters by type, category and search', async () => {
  fakeApi([...SIGNED_IN, SHOP(), ACCOUNTS, SETTINGS, ok('GET', '/v1/shops/s1/suppliers', [asha])])
  renderApp('/parties')
  expect(await screen.findByRole('link', { name: /^Ravi/ })).toHaveAttribute('href', '/parties/customer/c1')
  const kpi = (label: string) => (screen.getByText(label, { selector: '.kpi-label' }).closest('.kpi') as HTMLElement)
  expect(kpi('You will collect')).toHaveTextContent('₹305.00from 1 customer')
  expect(kpi('You will pay')).toHaveTextContent('₹40.00to 1 supplier')
  await userEvent.selectOptions(screen.getByLabelText('Category'), 'Wholesale')
  expect(screen.getByText('Nobody is in this filter right now.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Show all' }))
  await userEvent.type(screen.getByLabelText('Search'), '98765')
  expect(screen.getByRole('link', { name: /^Ravi/ })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Settled' }))
  expect(screen.queryByRole('link', { name: /^Ravi/ })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'To collect' }))
  expect(screen.getByRole('link', { name: /^Ravi/ })).toBeInTheDocument()
  await userEvent.clear(screen.getByLabelText('Search'))
  await userEvent.click(screen.getByRole('radio', { name: 'Suppliers' }))
  expect(screen.queryByRole('link', { name: /^Ravi/ })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: /^Asha Wholesale/ })).toHaveAttribute('href', '/parties/supplier/v1')
  expect(screen.getByRole('button', { name: 'Add supplier' })).toBeInTheDocument()
})

test('staff see customers only, never request suppliers, and get no create, edit or delete, but may take a payment', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ACCOUNTS, SETTINGS, ok('GET', customerPath, detail), ok('GET', '/v1/shops/s1/invoice-settings', {})])
  renderApp('/parties')
  expect(await screen.findByRole('link', { name: /^Ravi/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument()
  expect(screen.queryByText('You will pay', { selector: '.kpi-label' })).not.toBeInTheDocument()
  expect(calls.some(c => c.path.endsWith('/suppliers'))).toBe(false)
  await userEvent.click(screen.getByRole('link', { name: /^Ravi/ }))
  expect(await screen.findByRole('heading', { name: 'Ravi' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Remind' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Payment in' })).toBeInTheDocument()
  for (const name of ['Edit', 'Delete']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
})

test('the old Customers address opens Parties', async () => {
  fakeApi([...SIGNED_IN, SHOP(), ACCOUNTS, SETTINGS, ok('GET', '/v1/shops/s1/suppliers', [asha]), ok('GET', customerPath, detail), ok('GET', '/v1/shops/s1/invoice-settings', {})])
  renderApp('/customers/c1')
  expect(await screen.findByRole('heading', { name: 'Ravi' })).toBeInTheDocument()
  expect(screen.getByText('Customer · Retail')).toBeInTheDocument()
})

test('Create party sends the phone\'s fields, with the opening balance signed by To collect / To pay', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP(), ACCOUNTS, SETTINGS, ok('GET', '/v1/shops/s1/suppliers', [asha]),
    ok('POST', '/v1/shops/s1/suppliers', { ...asha, uuid: 'v2', name: 'Kiran Traders' }, 201),
    ok('GET', '/v1/shops/s1/suppliers/v2/statement', { balance_due: '0', overdue: '0', purchased_total: '0', paid_total: '0', unrecorded_purchases: 0, purchases: [], payments: [], ledger: [] })])
  renderApp('/parties')
  await userEvent.click(await screen.findByRole('button', { name: 'Add customer' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Create party' }))
  await userEvent.click(dialog.getByLabelText('Supplier'))
  expect(dialog.getByLabelText('To pay')).toBeChecked()
  await userEvent.type(dialog.getByLabelText(/Party name/), 'K')
  await userEvent.click(dialog.getByRole('button', { name: 'Save party' }))
  expect(await dialog.findByText('Enter at least 2 characters')).toBeInTheDocument()
  await userEvent.type(dialog.getByLabelText(/Party name/), 'iran Traders')
  await userEvent.selectOptions(dialog.getByLabelText('Party category'), 'Wholesale')
  await userEvent.type(dialog.getByLabelText('PAN'), 'abcde1234f')
  await userEvent.type(dialog.getByLabelText('Billing address'), 'Market Road')
  await userEvent.type(dialog.getByLabelText('Opening balance (₹)'), '1500')
  await userEvent.type(dialog.getByLabelText('Credit period (days)'), '30')
  await userEvent.type(dialog.getByLabelText('Route'), 'East')
  await userEvent.click(dialog.getByRole('button', { name: 'Save party' }))
  await waitFor(() => expect(calls.find(c => c.method === 'POST' && c.path === '/v1/shops/s1/suppliers')?.body).toEqual({
    name: 'Kiran Traders', phone: null, category: 'Wholesale', gstin: null, pan: 'ABCDE1234F', address: 'Market Road', shipping_address: 'Market Road',
    opening_balance: '-1500.00', credit_period_days: 30, credit_limit: null, email: null, notes: null, custom_fields: { f1: 'East' },
  }))
})

test('creating a customer keeps the same Idempotency-Key on retry after failure', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP(), ACCOUNTS, SETTINGS, ok('GET', '/v1/shops/s1/suppliers', []),
    ok('POST', '/v1/shops/s1/customers', { error: { code: 'internal_error', message: 'Temporary failure' } }, 500)])
  renderApp('/parties')
  await userEvent.click(await screen.findByRole('button', { name: 'Add customer' }))
  const dialog = within(screen.getByRole('dialog'))
  await userEvent.type(dialog.getByLabelText(/Party name/), 'Meena')
  await userEvent.click(dialog.getByRole('button', { name: 'Save party' }))
  expect(await dialog.findByRole('alert')).toHaveTextContent('Temporary failure')
  await userEvent.click(dialog.getByRole('button', { name: 'Save party' }))
  await waitFor(() => expect(calls.filter(c => c.method === 'POST' && c.path === '/v1/shops/s1/customers')).toHaveLength(2))
  const posts = calls.filter(c => c.method === 'POST' && c.path === '/v1/shops/s1/customers')
  expect(posts[0]!.body).toMatchObject({ name: 'Meena', opening_balance: '0.00' })
  expect(posts[0]!.headers.get('Idempotency-Key')).toBeTruthy()
  expect(posts[0]!.headers.get('Idempotency-Key')).toBe(posts[1]!.headers.get('Idempotency-Key'))
})

test('a customer shows type · category, custom fields, the balance with opening balance, and Remind opens WhatsApp', async () => {
  fakeApi([...SIGNED_IN, SHOP(), SETTINGS, ok('GET', customerPath, detail), ok('GET', '/v1/shops/s1/invoice-settings', { shop_name: 'Asha Stores', upi_id: 'asha@upi' })])
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  renderApp('/parties/customer/c1')
  expect(await screen.findByText('Customer · Retail')).toBeInTheDocument()
  expect(screen.getByText('Route: North')).toBeInTheDocument()
  const balance = screen.getByText('To collect', { selector: '.kpi-label' }).closest('.kpi') as HTMLElement
  expect(balance).toHaveTextContent('₹305.00')
  expect(balance).toHaveTextContent('Includes opening balance ₹100.00')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remind' })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: 'Remind' }))
  const url = new URL(open.mock.calls[0]![0] as string)
  expect(url.origin + url.pathname).toBe('https://wa.me/919876543210')
  expect(url.searchParams.get('text')).toBe('Namaste Ravi,\n\nThis is a gentle reminder from Asha Stores. Your pending amount is ₹205.00 on 2 bills (since 02 Oct 2026).\n\nPay by UPI: asha@upi\n\nThank you!')
})

test('the reminder dates from the oldest unpaid bill even when it is not on the page shown', async () => {
  fakeApi([...SIGNED_IN, SHOP(), SETTINGS, ok('GET', customerPath, { ...detail, customer: { ...ravi, oldest_due_at: '2026-01-15T10:00:00' } }), ok('GET', '/v1/shops/s1/invoice-settings', { shop_name: 'Asha Stores', upi_id: null })])
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  renderApp('/parties/customer/c1')
  await userEvent.click(await screen.findByRole('button', { name: 'Remind' }))
  expect(new URL(open.mock.calls.at(-1)![0] as string).searchParams.get('text')).toContain('(since 15 Jan 2026)')
})

test('the reminder text and link match the phone', () => {
  expect(reminderMessage({ customerName: 'Ravi', shopName: 'Asha Stores', due: '50', billCount: 1, oldest: null })).toBe('Namaste Ravi,\n\nThis is a gentle reminder from Asha Stores. Your pending amount is ₹50.00 on 1 bill.\n\nThank you!')
  expect(whatsAppLink('98765 43210', 'Hi')).toBe('https://wa.me/919876543210?text=Hi')
  expect(whatsAppLink('', 'Hi')).toBeNull()
  expect(whatsAppLink('+91', 'Hi')).toBeNull()
})

test('Payment in reviews the allocation and confirmation sends the review key', async () => {
  const review = { due_before: '205.00', due_after: '55.00', review_key: 'reviewed', allocations: [{ bill_uuid: 'b1', bill_number: 'INV/1', amount: '150.00', due_after: '55.00' }] }
  const calls = fakeApi([...SIGNED_IN, SHOP(), SETTINGS, ok('GET', customerPath, detail), ok('GET', '/v1/shops/s1/invoice-settings', {}),
    ok('POST', `${customerPath}/payments/preview`, review), ok('POST', `${customerPath}/payments`, detail)])
  renderApp('/parties/customer/c1')
  await userEvent.click(await screen.findByRole('button', { name: 'Payment in' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Payment from Ravi' }))
  const amount = dialog.getByLabelText(/Amount received/)
  await userEvent.clear(amount)
  await userEvent.type(amount, '150')
  await userEvent.click(dialog.getByRole('button', { name: 'Review payment' }))
  expect(await dialog.findByRole('row', { name: /INV\/1.*₹150\.00.*₹55\.00/ })).toBeInTheDocument()
  await userEvent.click(dialog.getByRole('button', { name: 'Confirm payment' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  const save = calls.find(c => c.path === `${customerPath}/payments`)
  expect(save?.body).toMatchObject({ amount: '150', review_key: 'reviewed' })
  expect(save?.headers.get('Idempotency-Key')).toBeTruthy()
})

test('Delete asks first and removes the party', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP(), SETTINGS, ACCOUNTS, ok('GET', '/v1/shops/s1/suppliers', []), ok('GET', customerPath, detail), ok('GET', '/v1/shops/s1/invoice-settings', {}), ok('DELETE', customerPath, undefined, 204)])
  renderApp('/parties/customer/c1')
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  expect(await answerConfirm('Delete this party?', 'Cancel')).toContain('Bills and purchases already made keep their details.')
  expect(calls.some(c => c.method === 'DELETE')).toBe(false)
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  await answerConfirm('Delete this party?', 'Delete')
  await waitFor(() => expect(calls.some(c => c.method === 'DELETE' && c.path === customerPath)).toBe(true))
  expect(await screen.findByRole('heading', { name: 'Parties' })).toBeInTheDocument()
})

test('item prices show only with party-wise prices on, and a price is set for a picked item', async () => {
  const prices = [{ uuid: 'ip1', product_uuid: 'p1', product_name: 'Rice', price: '95.00', regular_price: '105.00', updated_at: 'x' }]
  const calls = fakeApi([...SIGNED_IN.filter(r => !String(r.path).includes('item-settings')), ok('GET', /\/item-settings$/, { ...ITEM_SETTINGS, party_wise_price: true }), SHOP(), SETTINGS, ok('GET', customerPath, detail), ok('GET', '/v1/shops/s1/invoice-settings', {}),
    ok('GET', `${customerPath}/item-prices`, prices),
    ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [{ uuid: 'p2', name: 'Sugar', selling_price: '50.00' }, { uuid: 'p1', name: 'Rice', selling_price: '105.00' }], total: 2, next_cursor: null }),
    ok('PUT', `${customerPath}/item-prices/p2`, prices)])
  renderApp('/parties/customer/c1')
  const section = within(await screen.findByRole('region', { name: 'Item prices' }))
  expect(await section.findByRole('row', { name: /Rice.*₹105\.00.*₹95\.00/ })).toBeInTheDocument()
  await userEvent.click(section.getByRole('button', { name: 'Add item price' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Prices for Ravi' }))
  await userEvent.click(await dialog.findByRole('button', { name: /Sugar/ }))
  expect(dialog.queryByRole('button', { name: /^Rice/ })).not.toBeInTheDocument()
  const price = dialog.getByLabelText(/Price/)
  await userEvent.clear(price)
  await userEvent.type(price, '45')
  await userEvent.click(dialog.getByRole('button', { name: 'Save price' }))
  await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ price: '45' }))
})

test('item prices are hidden when party-wise prices are off', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP(), SETTINGS, ok('GET', customerPath, detail), ok('GET', '/v1/shops/s1/invoice-settings', {})])
  renderApp('/parties/customer/c1')
  await screen.findByRole('heading', { name: 'Ravi' })
  expect(screen.queryByRole('region', { name: 'Item prices' })).not.toBeInTheDocument()
  expect(calls.some(c => c.path.includes('item-prices'))).toBe(false)
})

test('party settings add, rename and delete categories and cap custom fields at five', async () => {
  const fields = [1, 2, 3, 4].map(n => ({ id: `f${n}`, name: `Field ${n}` }))
  const calls = fakeApi([...SIGNED_IN.filter(r => !String(r.path).includes('party-settings')), SHOP(),
    ok('GET', '/v1/shops/s1/party-settings', { categories: ['Retail'], custom_fields: fields }),
    ok('PUT', '/v1/shops/s1/party-settings', (_p: string, body: unknown) => body)])
  renderApp('/parties/settings')
  await userEvent.click(await screen.findByRole('button', { name: 'Rename Retail' }))
  const name = within(screen.getByRole('dialog', { name: 'Rename category' })).getByLabelText('Name')
  await userEvent.clear(name)
  await userEvent.type(name, 'Shops')
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.filter(c => c.method === 'PUT').at(-1)?.body).toEqual({ categories: ['Shops'], custom_fields: fields, renamed_categories: { Retail: 'Shops' } }))
  await userEvent.click(screen.getByRole('button', { name: 'Add custom field' }))
  await userEvent.type(within(screen.getByRole('dialog', { name: 'New custom field' })).getByLabelText('Name'), 'Route')
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Add custom field' })).not.toBeInTheDocument())
  expect(calls.filter(c => c.method === 'PUT').at(-1)?.body).toMatchObject({ custom_fields: [...fields, { name: 'Route' }] })
  await userEvent.click(screen.getByRole('button', { name: 'Delete Shops' }))
  await answerConfirm('Delete “Shops”?', 'Delete')
  await waitFor(() => expect(calls.filter(c => c.method === 'PUT').at(-1)?.body).toMatchObject({ categories: [] }))
})
