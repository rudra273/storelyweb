import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { answerConfirm, SIGNED_IN, fakeApi, ok, renderApp, pickShop, shopMenu } from '../test-utils'

afterEach(() => vi.unstubAllGlobals())

const SHOP = ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }])
const page = { items: [], has_more: false, count: 0, total: '0.00', cash_total: '0.00', by_category: [], categories: ['Rent', 'Other'] }
const list = ok('GET', /^\/v1\/shops\/s1\/expenses\?/, page)

test('adding an expense again after a lost response replays the same request', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, list, ok('POST', '/v1/shops/s1/expenses', { error: { code: 'network', message: 'Connection interrupted' } }, 503)])
  renderApp('/expenses')
  await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }))
  const dialog = screen.getByRole('dialog')
  await userEvent.type(within(dialog).getByLabelText(/Amount/), '75')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add expense' }))
  await within(dialog).findByRole('alert')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add expense' }))
  await waitFor(() => expect(calls.filter(c => c.method === 'POST' && c.path === '/v1/shops/s1/expenses')).toHaveLength(2))
  const [first, second] = calls.filter(c => c.method === 'POST' && c.path === '/v1/shops/s1/expenses')
  expect(first!.headers.get('Idempotency-Key')).toBeTruthy()
  expect(first!.headers.get('Idempotency-Key')).toBe(second!.headers.get('Idempotency-Key'))
})

test('changing the details gets a new retry key', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, list, ok('POST', '/v1/shops/s1/expenses', { error: { code: 'network', message: 'Connection interrupted' } }, 503)])
  renderApp('/expenses')
  await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }))
  const dialog = screen.getByRole('dialog')
  await userEvent.type(within(dialog).getByLabelText(/Amount/), '75')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add expense' }))
  await within(dialog).findByRole('alert')
  await userEvent.type(within(dialog).getByLabelText(/Amount/), '0')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add expense' }))
  await waitFor(() => expect(calls.filter(c => c.method === 'POST' && c.path === '/v1/shops/s1/expenses')).toHaveLength(2))
  const [first, second] = calls.filter(c => c.method === 'POST' && c.path === '/v1/shops/s1/expenses')
  expect(first!.headers.get('Idempotency-Key')).not.toBe(second!.headers.get('Idempotency-Key'))
})

test('an expense list that is cut off says so', async () => {
  fakeApi([...SIGNED_IN, SHOP, ok('GET', /^\/v1\/shops\/s1\/expenses\?/, { ...page, items: [{ uuid: 'e1', expense_date: '2026-11-01T09:00:00.000', amount: '10.00', category: 'Rent', payment_method: 'cash', notes: null, created_at: 'x', updated_at: 'x' }], has_more: true, count: 1001, total: '10010.00' })])
  renderApp('/expenses')
  expect(await screen.findByText(/Showing the latest 1 of 1001 expenses/)).toBeInTheDocument()
})

test('a form with unsaved changes asks before closing, a clean one does not', async () => {
  fakeApi([...SIGNED_IN, SHOP, list])
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  renderApp('/expenses')
  await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }))
  let dialog = screen.getByRole('dialog')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(confirm).not.toHaveBeenCalled()
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

  await userEvent.click(screen.getByRole('button', { name: 'Add expense' }))
  dialog = screen.getByRole('dialog')
  await userEvent.type(within(dialog).getByLabelText(/Amount/), '75')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(within(screen.getByRole('dialog')).getByLabelText(/Amount/)).toHaveValue('75')

  confirm.mockReturnValue(true)
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  confirm.mockRestore()
})

test('switching shop with an unsaved form asks first and keeps the form if declined', async () => {
  fakeApi([...SIGNED_IN, ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }, { shop_id: 's2', name: 'Asha Stores', role: 'owner' }]), list, ok('GET', /^\/v1\/shops\/s2\/expenses\?/, page), ok('GET', /^\/v1\/shops\/s2\/entitlement$/, { shop_id: 's2', plan: 'premium', status: 'active', effective_status: 'active' })])
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  renderApp('/expenses')
  await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }))
  await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/Amount/), '75')
  await pickShop('Asha Stores · S2')
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(await shopMenu('Shop: Asha Stores · S1')).toBeInTheDocument()
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  confirm.mockRestore()
})

test('expense filters stay in the address so Back returns to the same view', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, ok('GET', /^\/v1\/shops\/s1\/expenses\?/, page)])
  renderApp('/expenses?start=2026-10-01&end=2026-10-15&category=Rent&q=office')
  expect(await screen.findByLabelText('Search')).toHaveValue('office')
  await waitFor(() => expect(calls.some(c => c.path.includes('/expenses?start=2026-10-01&end=2026-10-15&category=Rent&q=office'))).toBe(true))
})

const rent = { uuid: 'e1', expense_date: '2026-10-05', amount: '12000.00', category: 'Rent', payment_method: 'bank', notes: 'Shop rent', created_at: 'x', updated_at: 'x' }
const full = { ...page, items: [rent], count: 2, total: '12650.00', cash_total: '650.00', by_category: [{ category: 'Rent', amount: '12000.00' }, { category: 'Transport', amount: '650.00' }] }

test('category tiles filter the list, and the other tiles stay while one is chosen', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, ok('GET', /expenses\?.*category=Rent/, { ...full, count: 1, total: '12000.00', cash_total: '0.00', by_category: [full.by_category[0]] }), ok('GET', /^\/v1\/shops\/s1\/expenses\?/, full)])
  renderApp('/expenses')
  await userEvent.click(await screen.findByRole('button', { name: /^Rent ?₹12,000/ }))
  await waitFor(() => expect(calls.some(c => c.path.includes('category=Rent'))).toBe(true))
  expect(await screen.findByText(/1 expense · ₹0.00 paid in cash/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Rent ?₹12,000/ })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: /^Transport ?₹650/ })).toBeInTheDocument()
})

test('the month arrows move one month, and never past this month', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, list])
  renderApp('/expenses?month=2026-03')
  await userEvent.click(await screen.findByRole('button', { name: 'Previous month' }))
  await waitFor(() => expect(calls.some(c => c.path.includes('start=2026-02-01&end=2026-02-28'))).toBe(true))
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled()
})

test('an expense is deleted from its own form, only after saying yes', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, ok('GET', /^\/v1\/shops\/s1\/expenses\?/, full), ok('DELETE', '/v1/shops/s1/expenses/e1', undefined, 204)])
  renderApp('/expenses')
  await userEvent.click(within(await screen.findByRole('list', { name: 'Expenses' })).getByRole('button', { name: /Rent/ }))
  await userEvent.click(within(screen.getByRole('dialog', { name: 'Edit expense' })).getByRole('button', { name: 'Delete' }))
  expect(await answerConfirm('Delete this expense?', 'Cancel')).toContain('Rent, ₹12,000.00 on 5 Oct 2026')
  expect(calls.some(c => c.method === 'DELETE')).toBe(false)
  await userEvent.click(within(screen.getByRole('dialog', { name: 'Edit expense' })).getByRole('button', { name: 'Delete' }))
  await answerConfirm('Delete this expense?', 'Delete')
  await waitFor(() => expect(calls.some(c => c.method === 'DELETE' && c.path === '/v1/shops/s1/expenses/e1')).toBe(true))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
})
