import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp } from '../test-utils'
import { installInvoiceLocks } from './checkout/invoiceLocksTestSupport'
import { billReminderLink } from './billReminder'

beforeEach(() => installInvoiceLocks())
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const SHOP = (role: string) => ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role }])
const bill = { uuid: 'b1', bill_number: 'INV/1', bill_type: 'b2c', document_type: 'invoice', customer_name: 'Ravi', customer_phone: '919876543210', customer_gstin: null, customer_address_snapshot: null, place_of_supply_state_code: null, subtotal_amount: '210.00', discount_amount: '0.00', taxable_amount: '200.00', cgst_amount: '5.00', sgst_amount: '5.00', igst_amount: '0.00', round_off_amount: '0.00', total_amount: '210.00', paid_amount: '100.00', balance_due: '110.00', payment_status: 'partial', cancelled: false, created_at: '2026-10-02T12:00:00' }
const items = [{ uuid: 'i1', product_uuid: 'p1', product_name: 'Rice', quantity: '2', selling_price: '105.00', subtotal: '210.00', taxable_value: '100.00', gst: '5.00', line_taxable_value: '200.00', line_gst: '10.00', amount: '210.00', gst_percent: '5', unit: 'kg' }]
const profit = { sales: '210.00', gst: '10.00', cost: '120.00', gross_profit: '80.00', commission_percent: '0.00' }
const detail = { bill, items, payments: [], credit_notes: [], history: [] }
const paid = { ...detail, bill: { ...bill, paid_amount: '210.00', balance_due: '0.00', payment_status: 'paid' } }
const PATH = '/v1/shops/s1/bills/b1'

test('Mark Paid asks how it was paid and sends Online with the transaction id', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', PATH, detail), ok('POST', `${PATH}/paid-status`, paid)])
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Mark Paid' }))
  const dialog = screen.getByRole('dialog', { name: 'Payment Method' })
  expect(within(dialog).getByText('How was this bill paid?')).toBeInTheDocument()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Online' }))
  await userEvent.type(screen.getByLabelText('Transaction ID (optional)'), 'TXN42')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.find(c => c.path === `${PATH}/paid-status`)?.body).toEqual({ paid: true, method: 'online', reference: 'TXN42' }))
})

test('Mark Paid by cash sends no reference', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', PATH, detail), ok('POST', `${PATH}/paid-status`, paid)])
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Mark Paid' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cash' }))
  await waitFor(() => expect(calls.find(c => c.path === `${PATH}/paid-status`)?.body).toEqual({ paid: true, method: 'cash' }))
})

test('a paid bill: owners can Mark Unpaid after a warning, staff cannot', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', PATH, { ...paid, profit }), ok('POST', `${PATH}/paid-status`, detail)])
  const view = renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Mark Unpaid' }))
  const dialog = screen.getByRole('dialog', { name: 'Mark as unpaid?' })
  expect(dialog).toHaveTextContent('This removes all recorded payments on this bill (₹210.00). Use this only to correct a mistake.')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Mark Unpaid' }))
  await waitFor(() => expect(calls.find(c => c.path === `${PATH}/paid-status`)?.body).toEqual({ paid: false }))
  view.unmount()
  vi.unstubAllGlobals()
  fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', PATH, paid)])
  renderApp('/billing/b1')
  expect(await screen.findByRole('button', { name: 'Print' })).toBeInTheDocument()
  for (const name of ['Mark Unpaid', 'Mark Paid', 'View Profit', 'Remind']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
})

test('Remind opens WhatsApp with the phone\'s reminder for this one bill', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', PATH, detail)])
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'Remind' }))
  const url = new URL(open.mock.calls[0]![0] as string)
  expect(url.origin + url.pathname).toBe('https://wa.me/919876543210')
  expect(url.searchParams.get('text')).toBe('Namaste Ravi,\n\nThis is a gentle reminder from Asha Stores. Your pending amount is ₹110.00 on 1 bill (since 02 Oct 2026).\n\nThank you!')
})

test('a bill without a phone has no reminder link', () => {
  expect(billReminderLink({ ...bill, customer_phone: null }, 'Asha', null)).toBeNull()
})

test('View Profit shows the profit sheet and Save Commission sends the percentage', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', PATH, { ...detail, profit }), ok('PUT', `${PATH}/commission`, { ...detail, profit: { ...profit, commission_percent: '25.00' } })])
  renderApp('/billing/b1')
  await userEvent.click(await screen.findByRole('button', { name: 'View Profit' }))
  const dialog = screen.getByRole('dialog', { name: 'INV/1 Profit' })
  expect(dialog).toHaveTextContent('Sales (after discount)₹210.00')
  expect(dialog).toHaveTextContent('Cost₹120.00')
  expect(dialog).toHaveTextContent('Gross Profit₹80.00')
  await userEvent.type(within(dialog).getByLabelText('Partner Commission %'), '25')
  expect(dialog).toHaveTextContent('Commission Payable−₹20.00')
  expect(dialog).toHaveTextContent('Net Profit₹60.00')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save Commission' }))
  await waitFor(() => expect(calls.find(c => c.path === `${PATH}/commission`)?.body).toEqual({ percent: '25.00' }))
  expect(await screen.findByText('Commission saved for this bill')).toBeInTheDocument()
})
