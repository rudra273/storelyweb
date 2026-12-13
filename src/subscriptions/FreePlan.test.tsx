import { act, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from '../api/client'
import { reportUpgradeNeeded } from '../api/shopAccessEvents'
import { ACCOUNT_SESSION, ACTIVE_ENTITLEMENT, fakeApi, ok, renderApp } from '../test-utils'
import { billCopy } from '../lib/billCopy'
import { UPGRADE_NUDGE_MS } from './FreePlan'

const shop = { shop_id: 's1', name: 'Asha Stores', role: 'owner' }
const FREE_ENTITLEMENT = {
  ...ACTIVE_ENTITLEMENT,
  plan: 'free', status: 'free', effective_status: 'free', starts_at: null, ends_at: null,
  premium: false, tier: 'free', web_write: false, staff: false,
  limits: { products: 100, bills: 500, devices: 1 },
  usage: { products: 42, bills: 120 },
}
const FREE_SHOP = [
  ...ACCOUNT_SESSION,
  ok('GET', '/v1/shops', [shop]),
  ok('GET', '/v1/me/premium-requests', []),
  ok('GET', '/v1/shops/s1/entitlement', FREE_ENTITLEMENT),
]
const READ_ONLY = /Free plan: view only/
const upgradeDialog = () => screen.queryByRole('dialog', { name: 'Upgrade to Premium' })

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('free plan on the web', () => {
  it('opens the shop read-only and closes pages that only create', async () => {
    fakeApi(FREE_SHOP)
    renderApp('/billing/new')
    expect(await screen.findByRole('heading', { name: 'View only on the free plan' })).toBeInTheDocument()
    expect(screen.getByText(READ_ONLY)).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    // The shop's records are open to read; the New bill shortcut is gone.
    expect(within(nav).getByRole('link', { name: 'Bills' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: billCopy.createInvoice })).not.toBeInTheDocument()
  })

  it('shows the plan, its limits and what is in the cloud', async () => {
    fakeApi(FREE_SHOP)
    renderApp('/subscription')
    expect(await screen.findByRole('heading', { name: 'Free plan' })).toBeInTheDocument()
    expect(screen.getByText(/first 100 items and 500 bills/)).toBeInTheDocument()
    expect(screen.getByText(/42 items, 120 bills/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Request Premium from the web' })).toBeInTheDocument()
  })

  it('brings the upgrade card back every minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fakeApi(FREE_SHOP)
    renderApp('/subscription')
    expect(await screen.findByRole('heading', { name: 'Free plan' })).toBeInTheDocument()
    expect(upgradeDialog()).not.toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(UPGRADE_NUDGE_MS) })
    expect(upgradeDialog()).toBeInTheDocument()
    await act(async () => { within(upgradeDialog()!).getByRole('button', { name: 'Not now' }).click() })
    expect(upgradeDialog()).not.toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(UPGRADE_NUDGE_MS) })
    expect(upgradeDialog()).toBeInTheDocument()
  })

  it('opens the upgrade card at once when a change is refused', async () => {
    fakeApi(FREE_SHOP)
    renderApp('/subscription')
    expect(await screen.findByRole('heading', { name: 'Free plan' })).toBeInTheDocument()
    await act(async () => { reportUpgradeNeeded() })
    expect(upgradeDialog()).toBeInTheDocument()
  })

  it('a refused web change reports that an upgrade is needed', async () => {
    fakeApi([
      ...FREE_SHOP,
      ok('POST', '/v1/shops/s1/categories', { error: { code: 'free_web_read_only', message: 'The web is read-only on the free plan.' } }, 403),
    ])
    const seen = vi.fn()
    const { subscribeUpgradeNeeded } = await import('../api/shopAccessEvents')
    const stop = subscribeUpgradeNeeded(seen)
    await expect(api.post('/v1/shops/s1/categories', { name: 'Snacks' })).rejects.toBeInstanceOf(ApiError)
    stop()
    expect(seen).toHaveBeenCalledOnce()
  })

  it('a Premium shop sees neither the banner nor the card', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fakeApi([...FREE_SHOP.slice(0, -1), ok('GET', '/v1/shops/s1/entitlement', { ...ACTIVE_ENTITLEMENT, premium: true, tier: 'premium', web_write: true, staff: true, limits: null })])
    renderApp('/subscription')
    expect(await screen.findByRole('heading', { name: 'Premium is active' })).toBeInTheDocument()
    expect(screen.queryByText(READ_ONLY)).not.toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(UPGRADE_NUDGE_MS) })
    expect(upgradeDialog()).not.toBeInTheDocument()
  })
})
