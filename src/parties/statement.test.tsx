import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp } from '../test-utils'
import { statementFileName } from './queries'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const SHOP = ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }])
const ravi = { uuid: 'c1', name: 'Ravi Kumar', phone: '919876543210', email: null, gstin: null, pan: null, address: null, shipping_address: null, notes: null, category: null, custom_fields: {}, credit_period_days: null, credit_limit: null, opening_balance: '500.00', gst_legal_name: null, gst_trade_name: null, place_of_supply_state_code: null, created_at: '2026-10-01', due: '320.00', due_bills: 2, total_purchase_amount: '420.00', bill_count: 2, last_purchase_at: '2026-10-03', balance: '820.00' }
const detail = { customer: ravi, bills: [], payments: [] }
const ledger = {
  opening_balance: '500.00', balance: '820.00',
  entries: [
    { kind: 'opening_balance', title: 'Opening balance', uuid: 'c1', date: '2026-10-01T09:00:00', reference: null, bill_uuid: null, method: null, amount: '500.00', balance: '500.00' },
    { kind: 'sale', title: 'Sale', uuid: 'b1', date: '2026-10-02T10:00:00', reference: 'INV/1', bill_uuid: 'b1', method: null, amount: '210.00', balance: '710.00' },
    { kind: 'payment', title: 'Payment received', uuid: 'p1', date: '2026-10-02T11:00:00', reference: 'INV/1', bill_uuid: 'b1', method: 'upi', amount: '-100.00', balance: '610.00' },
    { kind: 'sale', title: 'Sale', uuid: 'b2', date: '2026-10-03T10:00:00', reference: 'INV/2', bill_uuid: 'b2', method: null, amount: '210.00', balance: '820.00' },
  ],
}

test('the Statement lists the opening balance, sales and payments newest first with the balance after each', async () => {
  fakeApi([...SIGNED_IN, SHOP, ok('GET', '/v1/shops/s1/customers/c1', detail), ok('GET', '/v1/shops/s1/customers/c1/ledger', ledger), ok('GET', '/v1/shops/s1/invoice-settings', {})])
  renderApp('/parties/customer/c1')
  const section = (await screen.findByRole('heading', { name: 'Statement' })).closest('section') as HTMLElement
  await within(section).findByText('Opening balance')
  const rows = within(section).getAllByRole('row').slice(1, -1).map(r => r.textContent)
  expect(rows).toEqual([
    expect.stringContaining('SaleINV/2+₹210.00₹820.00'),
    expect.stringContaining('Payment receivedINV/1−₹100.00₹610.00'),
    expect.stringContaining('SaleINV/1+₹210.00₹710.00'),
    expect.stringContaining('Opening balance+₹500.00₹500.00'),
  ])
  expect(within(section).getByRole('link', { name: 'INV/2' })).toHaveAttribute('href', '/billing/b2')
  expect(section).toHaveTextContent('Balance₹820.00')
})

test('Statement downloads the PDF the phone shares', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, ok('GET', '/v1/shops/s1/customers/c1', detail), ok('GET', '/v1/shops/s1/customers/c1/ledger', ledger), ok('GET', '/v1/shops/s1/invoice-settings', {}), ok('GET', '/v1/shops/s1/customers/c1/statement.pdf', {})])
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
  renderApp('/parties/customer/c1')
  await userEvent.click(await screen.findByRole('button', { name: 'Statement' }))
  await waitFor(() => expect(calls.some(c => c.path === '/v1/shops/s1/customers/c1/statement.pdf')).toBe(true))
  expect(statementFileName('Ravi Kumar')).toBe('Statement-Ravi-Kumar.pdf')
})
