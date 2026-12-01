import { screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp } from '../test-utils'

afterEach(() => vi.unstubAllGlobals())

const SHOP = ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }])
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, i) => ({ day, bills: i === 1 ? 2 : 0, revenue: i === 1 ? '420.00' : '0.00' }))
const ANALYTICS = {
  top_by_revenue: [{ name: 'Basmati Rice', revenue: '420.00', units: '4' }, { name: 'Mustard Oil', revenue: '118.00', units: '1' }],
  top_by_units: [{ name: 'Basmati Rice', units: '4' }],
  top_by_profit: [{ name: 'Basmati Rice', profit: '160.00' }],
  low_margin: [{ name: 'Mustard Oil', profit: '20.00', margin_percent: '20.00' }, { name: 'Loose Sugar', profit: '0.00', margin_percent: null }],
  busy_days: DAYS,
  profit_by_category: [{ category: 'Grains', profit: '160.00' }],
  gross_profit: '180.00', commission_paid: '20.00', net_profit: '160.00',
  profit_trend: [{ month: '2026-09', profit: '40.00' }, { month: '2026-10', profit: '180.00' }],
}

test('Analytics shows commission and net profit, the best and lowest margin items and busy days', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, ok('GET', /^\/v1\/shops\/s1\/reports\/analytics\?/, ANALYTICS)])
  renderApp('/reports/analytics')
  const kpi = (label: string) => (screen.getByText(label, { selector: '.kpi-label' }).closest('.kpi') as HTMLElement)
  expect(await screen.findByText('Net Profit', { selector: '.kpi-label' })).toBeInTheDocument()
  expect(kpi('Gross Profit')).toHaveTextContent('₹180.00')
  expect(kpi('Commission Paid')).toHaveTextContent('₹20.00')
  expect(kpi('Net Profit')).toHaveTextContent('₹160.00')
  expect(screen.getByRole('img', { name: /Busy Day of Week \(Revenue\): Sun ₹0.00, Mon ₹420.00/ })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Monthly Profit Trend: 2026-09 ₹40.00, 2026-10 ₹180.00' })).toBeInTheDocument()
  const low = screen.getByRole('heading', { name: 'Bottom 10 — Lowest Margin Items' }).closest('section') as HTMLElement
  expect(within(low).getByText('20.00%')).toBeInTheDocument()
  expect(within(low).getByText('No cost price')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Top 10 — Highest Profit Items' })).toBeInTheDocument()
  expect(screen.getByText('Grains')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Analytics' })).toHaveAttribute('aria-current', 'page')
  const q = new URLSearchParams(calls.find(c => c.path.includes('/reports/analytics'))!.path.split('?')[1])
  expect(q.get('from')).toBeTruthy()
})

test('an empty period says so', async () => {
  fakeApi([...SIGNED_IN, SHOP, ok('GET', /^\/v1\/shops\/s1\/reports\/analytics\?/, { ...ANALYTICS, top_by_revenue: [], top_by_units: [], top_by_profit: [], low_margin: [], profit_by_category: [], profit_trend: [], gross_profit: '0.00', commission_paid: '0.00', net_profit: '0.00' })])
  renderApp('/reports/analytics')
  expect(await screen.findByText('No sales in this period')).toBeInTheDocument()
})
