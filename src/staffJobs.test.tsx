import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { Job } from './permissions'
import { SIGNED_IN, fakeApi, ok, renderApp, type Route } from './test-utils'

/** What a staff member meets on the pages their jobs do and do not open. */
afterEach(() => vi.unstubAllGlobals())
const RICE = { uuid: 'p1', name: 'Rice', selling_price: '118', quantity: '10', track_stock: true, unit_name: 'kg', low_stock: true, updated_at: '2026-01-01T00:00:00Z' }
const EXPENSE = { uuid: 'e1', category: 'Rent', amount: '500.00', expense_date: '2026-12-20', payment_method: 'cash', notes: null }
const page = (items: object[]) => ({ items, total: items.length, next_cursor: null })
const as = (path: string, permissions: Job[], ...routes: Route[]) => {
  const calls = fakeApi([...routes, ...SIGNED_IN, ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'staff', permissions }]),
    ok('GET', /^\/v1\/shops\/s1\/products\?/, page([RICE])), ok('GET', '/v1/shops/s1/categories', []), ok('GET', '/v1/shops/s1/units', [])])
  const view = renderApp(path)
  return { calls, view }
}
const button = (name: string | RegExp) => screen.queryByRole('button', { name })

test('Items adds and edits without ever showing or sending the cost', async () => {
  const { calls } = as('/products', ['items'], ok('POST', '/v1/shops/s1/products', { product: { ...RICE, uuid: 'p2' } }, 201))
  await screen.findByRole('button', { name: 'Rice' })
  expect(button('Import')).toBeNull()
  expect(button('Restock Rice')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Add item' }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).not.toHaveTextContent('Purchase price')
  await userEvent.type(screen.getByLabelText(/^Item name/), 'Dal')
  await userEvent.type(screen.getAllByLabelText(/^Sales price/)[0]!, '90')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.path.endsWith('/products'))).toBe(true))
  const body = calls.find(c => c.method === 'POST' && c.path.endsWith('/products'))!.body as object
  for (const key of ['purchase_price', 'purchase_tax_mode', 'supplier_uuid']) expect(body).not.toHaveProperty(key)
})

test('Purchases restocks but does not edit items', async () => {
  as('/products', ['purchases'])
  await screen.findByRole('button', { name: 'Rice' })
  expect(button('Add item')).toBeNull()
  expect(button('Restock Rice')).toBeInTheDocument()
})

test('Reports reads expenses but does not change them; Expenses does', async () => {
  const routes = [ok('GET', /^\/v1\/shops\/s1\/expenses/, page([EXPENSE]))]
  const { view } = as('/expenses', ['reports'], ...routes)
  expect((await screen.findAllByText('Rent')).length).toBeGreaterThan(0)
  expect(button('Add expense')).toBeNull()
  expect(button(/Rent.*500/)).toBeNull()
  view.unmount()
  as('/expenses', ['expenses'], ...routes)
  expect(await screen.findByRole('button', { name: /Rent.*500/ })).toBeInTheDocument()
  expect(button('Add expense')).toBeInTheDocument()
})

test('a page outside their jobs says so and asks the server for nothing', async () => {
  for (const [path, jobs] of [['/purchases', ['billing', 'items']], ['/billing/new', ['items']], ['/reports', ['purchases']], ['/reports/supplier-dues', ['reports']], ['/parties/settings', ['purchases']], ['/expenses', ['billing']]] as [string, Job[]][]) {
    const { calls, view } = as(path, jobs)
    expect(await screen.findByText(/The owner can allow it from Staff/)).toBeInTheDocument()
    expect(calls.filter(c => /purchase-receipts|\/reports\/|\/expenses|party-settings/.test(c.path))).toEqual([])
    view.unmount()
  }
})

test('staff without Billing look up bills but have no way to start one', async () => {
  as('/billing', ['items'], ok('GET', /^\/v1\/shops\/s1\/bills\?/, page([])))
  expect(await screen.findByRole('heading', { name: 'Bills' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'New bill' })).toBeNull()
})
