import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp } from '../../test-utils'

afterEach(() => vi.unstubAllGlobals())
const shop = (role: string) => ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role }])
const activePath = '/v1/shops/s1/bills?kind=invoice&cancelled=false&limit=1'
const cancelledPath = '/v1/shops/s1/bills?kind=invoice&cancelled=true&limit=1'
const page = (items: object[]) => ({ items, total: items.length, next_cursor: null })
const noInvoices = [ok('GET', activePath, page([])), ok('GET', cancelledPath, page([]))]
const catalog = (items: object[]) => ok('GET', /^\/v1\/shops\/s1\/products\?/, page(items))

test('owners see server figures for today and links to outstanding work', async () => {
  const calls = fakeApi([...SIGNED_IN, shop('owner'), ok('GET', activePath, page([{ uuid: 'b1', document_type: 'invoice' }])), ok('GET', /^\/v1\/shops\/s1\/reports\/kpis\?/, {
    revenue: '125.50', collected: '100', invoices: 1, unpaid_total: '25.50', unpaid_count: 1,
    inventory_value: '980', low_stock_count: 2, out_of_stock_count: 1,
    daily: [], by_payment_method: [{ method: 'upi', total: '60' }, { method: 'cash', total: '40' }],
    comparisons: { previous_from: '2026-01-01', previous_to: '2026-01-01', revenue: { text: '12% more than yesterday', direction: 'up' } },
  })])
  renderApp('/')
  expect(await screen.findByText('₹125.50')).toBeInTheDocument()
  expect(screen.getByText('1 unpaid bill · all time')).toBeInTheDocument()
  expect(screen.getByText('UPI ₹60.00')).toBeInTheDocument()
  expect(screen.getByText('12% more than yesterday')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /To collect ₹25.50/ })).toHaveAttribute('href', '/parties?type=customer')
  const request = calls.find(c => c.path.includes('/reports/kpis'))!
  const params = new URLSearchParams(request.path.split('?')[1])
  expect(params.get('from')).toBe(params.get('to'))
  const before = calls.length
  await userEvent.click(screen.getByRole('button', { name: 'Month' }))
  expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true')
  await waitFor(() => expect(calls.slice(before).some(c => c.path.includes('/reports/kpis'))).toBe(true))
})

test('staff get daily tools without restricted report or setup requests', async () => {
  const calls = fakeApi([...SIGNED_IN, shop('staff'), ok('GET', '/v1/shops/s1/bills?limit=5', page([{ uuid: 'b1', document_type: 'invoice', customer_name: 'Ravi Das', bill_number: 'INV-1', total_amount: '118', payment_status: 'unpaid', created_at: '2026-12-01T10:00:00Z' }]))])
  renderApp('/')
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  for (const link of screen.getAllByRole('link', { name: /Create bill/ })) expect(link).toHaveAttribute('href', '/billing/new')
  expect(within(screen.getByRole('navigation', { name: 'Shortcuts' })).getAllByRole('link').map(a => a.textContent)).toEqual(['Bills'])
  expect(await screen.findByRole('link', { name: /Ravi Das.*₹118.00/ })).toHaveAttribute('href', '/billing/b1')
  expect(calls.some(c => c.path.includes('/reports/') || c.path.includes('/bills?kind') || c.path.includes('/products?'))).toBe(false)
  expect(screen.queryByRole('heading', { name: 'Today' })).not.toBeInTheDocument()
})

test('a fresh shop offers one first-product action and retains secondary setup links', async () => {
  fakeApi([...SIGNED_IN, shop('owner'), ...noInvoices, catalog([])])
  renderApp('/')
  expect(await screen.findByRole('heading', { name: 'Get your shop ready' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Add your first item' })).toHaveAttribute('href', '/products?new=1')
  expect(screen.queryByRole('link', { name: 'Create your first bill' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Shop identity/ })).toHaveAttribute('href', '/settings?tab=shop')
  expect(screen.getByText(/actual opening stock/)).toBeInTheDocument()
})

test('catalog products advance guidance to the first invoice rather than completing it', async () => {
  fakeApi([...SIGNED_IN, shop('owner'), ...noInvoices, catalog([{ uuid: 'p1', name: 'Rice' }])])
  renderApp('/')
  expect(await screen.findByRole('link', { name: 'Create your first bill' })).toHaveAttribute('href', '/billing/new')
  expect(screen.queryByRole('link', { name: 'Add your first item' })).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Get your shop ready' })).toBeInTheDocument()
})

for (const cancelled of [false, true]) {
  test(`a saved ${cancelled ? 'cancelled' : 'active'} original invoice completes guidance even without catalog products`, async () => {
    const calls = fakeApi([...SIGNED_IN, shop('owner'), ok('GET', activePath, page(cancelled ? [] : [{ uuid: 'b1', document_type: 'invoice' }])), ok('GET', cancelledPath, page([{ uuid: 'b1', document_type: 'invoice', cancelled: true }]))])
    renderApp('/')
    await waitFor(() => expect(calls.some(call => call.path === (cancelled ? cancelledPath : activePath))).toBe(true))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Setup progress' })).not.toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: 'Get your shop ready' })).not.toBeInTheDocument()
    expect(calls.some(call => call.path.includes('/products?'))).toBe(false)
    if (!cancelled) expect(calls.some(call => call.path === cancelledPath)).toBe(false)
  })
}

test('credit notes and local draft data do not complete the sales-invoice milestone', async () => {
  localStorage.setItem('storely.draft.bill.u1.s1', JSON.stringify({ held: [{ id: 'draft', data: {} }], data: { attempt: { key: 'pending-invoice', body: {} } } }))
  fakeApi([...SIGNED_IN, shop('owner'), ok('GET', activePath, page([{ uuid: 'credit', document_type: 'credit_note' }])), ok('GET', cancelledPath, page([])), catalog([{ uuid: 'p1', name: 'Rice' }])])
  renderApp('/')
  expect(await screen.findByRole('link', { name: 'Create your first bill' })).toBeInTheDocument()
})

test('invoice progress failure offers retry without falsely showing setup completion', async () => {
  const active = ok('GET', activePath, { error: { code: 'unavailable', message: 'Unavailable' } }, 503)
  fakeApi([...SIGNED_IN, shop('owner'), active, ok('GET', cancelledPath, page([])), catalog([])])
  renderApp('/')
  await screen.findByText(/Could not check your first-bill progress/)
  expect(screen.queryByRole('link', { name: 'Add your first item' })).not.toBeInTheDocument()
  active.body = page([]); active.status = 200
  await userEvent.click(screen.getByRole('button', { name: 'Retry setup progress' }))
  expect(await screen.findByRole('link', { name: 'Add your first item' })).toBeInTheDocument()
})

test('catalog failure keeps a retry action instead of silently dropping first-invoice guidance', async () => {
  const products = ok('GET', /^\/v1\/shops\/s1\/products\?/, { error: { code: 'unavailable', message: 'Unavailable' } }, 503)
  fakeApi([...SIGNED_IN, shop('owner'), ...noInvoices, products])
  renderApp('/')
  await screen.findByText(/Could not check your catalog/)
  products.body = page([{ uuid: 'p1', name: 'Rice' }]); products.status = 200
  await userEvent.click(screen.getByRole('button', { name: 'Retry setup progress' }))
  expect(await screen.findByRole('link', { name: 'Create your first bill' })).toBeInTheDocument()
})

test('a failed sales or bills request says so and can be tried again; no figure is made up', async () => {
  const down = { error: { code: 'unavailable', message: 'Unavailable' } }
  const kpis = ok('GET', /\/reports\/kpis\?/, down, 503)
  const bills = ok('GET', '/v1/shops/s1/bills?limit=5', down, 503)
  fakeApi([...SIGNED_IN, shop('owner'), kpis, bills])
  renderApp('/')
  await screen.findByRole('button', { name: 'Retry sales' })
  expect(within(screen.getByRole('region', { name: 'Sales' })).queryByText(/₹/)).not.toBeInTheDocument()
  bills.body = page([]); bills.status = 200
  await userEvent.click(await screen.findByRole('button', { name: 'Retry bills' }))
  expect(await screen.findByRole('heading', { name: 'No bills yet' })).toBeInTheDocument()
})
