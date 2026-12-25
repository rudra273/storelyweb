import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, ok, renderApp, SIGNED_IN } from '../test-utils'
import { access, ADMIN, auditItem, dashboard, list, premium } from './testData'

afterEach(() => vi.unstubAllGlobals())
const home = (part: Partial<typeof dashboard>) => [...SIGNED_IN, access, ok('GET', /^\/v1\/platform\/dashboard\?/, { ...dashboard, ...part })]

describe('admin panel frame', () => {
  it('keeps the admin address through sign-in', async () => {
    const user = userEvent.setup()
    fakeApi([ok('POST', '/v1/auth/refresh', {}, 401), ok('POST', '/v1/auth/email-code', { status: 'code_sent' }, 202), ok('POST', '/v1/auth/email-code/verify', { access_token: 't' }), ok('GET', '/v1/me', { id: 'u1', email: 'dev@example.com', email_verified: true }), access, ok('GET', /dashboard/, dashboard)])
    renderApp('/platform')
    await user.click(await screen.findByRole('button', { name: 'Continue with email' }))
    await user.type(screen.getByLabelText('Email'), 'dev@example.com')
    await user.click(screen.getByRole('button', { name: 'Email me a code' }))
    await user.type(await screen.findByLabelText('6-digit code'), '246810')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  })

  for (const path of ['', '/users', '/users/u-9', '/shops', '/shops/s-1', '/premium', '/usage', '/ai', '/health', '/app', '/audit']) it(`refuses a shop user at /platform${path} before asking for anything`, async () => {
    const calls = fakeApi([...SIGNED_IN, ok('GET', '/v1/platform/access', { error: { code: 'platform_access_required', message: 'Developer access with MFA is required.' } }, 403)])
    renderApp(`/platform${path}`)
    expect(await screen.findByRole('heading', { name: 'Developer access required' })).toBeInTheDocument()
    expect(calls.filter(c => c.path.startsWith('/v1/platform/')).every(c => c.path === '/v1/platform/access')).toBe(true)
    expect(calls.some(c => c.path === '/v1/me/shops')).toBe(false)
    expect(within(screen.getByRole('navigation', { name: 'Admin' })).queryAllByRole('link')).toHaveLength(0)
    expect(screen.getAllByRole('link', { name: 'Account security' })[0]).toHaveAttribute('href', '/platform/account/security')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('has one menu for every page and counts waiting requests', async () => {
    fakeApi(ADMIN)
    renderApp('/platform')
    const nav = await screen.findByRole('navigation', { name: 'Admin' })
    expect(await within(nav).findByRole('link', { name: 'Premium, 3 requests waiting' })).toHaveAttribute('href', '/platform/premium')
    expect(within(nav).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['/platform', '/platform/users', '/platform/shops', '/platform/premium', '/platform/usage', '/platform/ai', '/platform/health', '/platform/app', '/platform/audit'])
  })

  it('sends old addresses to the new pages with their filters', async () => {
    const calls = fakeApi([...ADMIN, ok('GET', /platform\/audit/, list([auditItem], { actions: ['subscription_changed'] }))])
    renderApp('/platform/history?account_id=u-9')
    expect(await screen.findByText('Renewal approved')).toBeInTheDocument()
    expect(calls.some(c => c.path.startsWith('/v1/platform/audit') && c.path.includes('account_id=u-9'))).toBe(true)
  })
  it('sends the old requests address to Premium', async () => {
    fakeApi([...ADMIN, ok('GET', /platform\/premium\?/, premium), ok('GET', /premium-requests/, []), ok('GET', /payments/, list([]))])
    renderApp('/platform/requests')
    expect(await screen.findByRole('heading', { name: 'Premium', level: 1 })).toBeInTheDocument()
  })

  it('finds a person or shop and opens them', async () => {
    const user = userEvent.setup()
    const calls = fakeApi([...ADMIN, ok('GET', /platform\/search/, { users: [{ user_id: 'u-9', name: 'Asha Rao', email: 'asha@example.com' }], shops: [{ shop_id: 's-1', name: 'Asha Store', owner_email: 'asha@example.com' }] })])
    renderApp('/platform')
    const box = await screen.findByRole('searchbox', { name: 'Find a person or shop' })
    await user.type(box, 'a')
    await user.type(box, 'sha')
    expect(await screen.findByRole('link', { name: 'Asha Rao' })).toHaveAttribute('href', '/platform/users/u-9')
    expect(screen.getByRole('link', { name: 'Asha Store' })).toHaveAttribute('href', '/platform/shops/s-1')
    expect(calls.filter(c => c.path.includes('/search')).map(c => c.path)).toEqual(['/v1/platform/search?q=asha'])
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('link', { name: 'Asha Rao' })).not.toBeInTheDocument()
  })
})

describe('Home', () => {
  it('shows the headline numbers, their change and what needs attention', async () => {
    fakeApi(ADMIN)
    renderApp('/platform')
    const active = (await screen.findByRole('heading', { name: 'Active people' })).closest('div')!
    expect(active).toHaveTextContent('62▲ 35% more from the 30 days before')
    expect(screen.getByText(/33% of 58 shops · 77 accounts/)).toBeInTheDocument()
    expect(screen.getByText(/estimated cost at least ₹465/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /12 Free shops close to the limit/ })).toHaveAttribute('href', '/platform/shops?status=near_limit')
    expect(screen.getByRole('link', { name: /Premium ends this week for 6 accounts/ })).toHaveAttribute('href', '/platform/premium?ending=7')
    expect(screen.queryByText(/server error/)).not.toBeInTheDocument()
    expect(screen.getByText('Not known')).toBeInTheDocument()
  })
  it('says since when it counts and gives no percentage for a part-counted period', async () => {
    fakeApi(home({ recorded_from: '2026-10-20' }))
    renderApp('/platform')
    const active = (await screen.findByRole('heading', { name: 'Active people' })).closest('div')!
    expect(active).toHaveTextContent('62Counting since 20 Oct 2026')
    expect(active).not.toHaveTextContent('%')
  })
  it('gives no percentage when only the earlier period was not counted', async () => {
    fakeApi(home({ recorded_from: '2026-09-15' }))
    renderApp('/platform')
    expect(await screen.findByText('No earlier period to compare yet')).toBeInTheDocument()
  })
  it('never shows an unknown AI cost as zero', async () => {
    fakeApi(home({ ai: { ...dashboard.ai, cost: null }, attention: { ...dashboard.attention, ai_enabled: false } }))
    renderApp('/platform')
    expect(await screen.findByText(/estimated cost unknown/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Storely AI is stopped/ })).toBeInTheDocument()
  })
  it('asks again for another period and reads a chart with the keyboard', async () => {
    const user = userEvent.setup()
    const calls = fakeApi(ADMIN)
    renderApp('/platform')
    const chart = await screen.findByRole('group', { name: /Active people each day chart/ })
    chart.focus()
    await user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(within(chart).getByRole('status')).toHaveTextContent('29 Oct29 People')
    await user.click(screen.getByRole('radio', { name: '7 days' }))
    await waitFor(() => expect(calls.some(c => c.path === '/v1/platform/dashboard?days=7')).toBe(true))
  })
  it('offers to try again after a failure', async () => {
    let broken = true
    fakeApi([...SIGNED_IN, access, ok('GET', '/v1/platform/dashboard?days=30', () => { if (broken) throw new Error('offline'); return dashboard })])
    renderApp('/platform')
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server')
    broken = false
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { name: 'Active people' })).toBeInTheDocument()
  })
})
