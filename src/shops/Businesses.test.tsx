import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp, type Route, shopMenu } from '../test-utils'

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

const PREMIUM = { plan: 'premium', effective_status: 'active', starts_at: '2026-01-01T00:00:00Z', ends_at: '2099-01-01T00:00:00Z' }
const FREE = { plan: 'free', effective_status: 'free', starts_at: null, ends_at: null }
const me = (premium: object, owned: number): Route => ok('GET', '/v1/me', { id: 'u1', email: 'a@b.c', full_name: 'Asha', email_verified: true, has_password: false, premium, owned_businesses: owned, business_limit: 5 })
const shop = (shop_id: string, name: string, extra: object = {}) => ({ shop_id, name, role: 'owner', plan: 'premium', is_owner: true, ...extra })
const nav = () => screen.getByRole('navigation', { name: 'Main' }).parentElement as HTMLElement

test('a Premium owner under the limit adds a business, which opens at once', async () => {
  const user = userEvent.setup()
  let shops = [shop('s1', 'Asha Stores')]
  const calls = fakeApi([
    me(PREMIUM, 1),
    ok('POST', '/v1/shops', () => { shops = [...shops, shop('s2', 'Asha Wholesale')]; return { shop_id: 's2', status: 'created' } }, 201),
    ...SIGNED_IN,
    ok('GET', '/v1/shops', () => shops),
  ])
  renderApp('/')
  await user.click(await shopMenu())
  const add = await screen.findByRole('link', { name: 'Add business' })
  expect(add).toHaveAttribute('href', '/businesses/new')
  await user.click(add)
  expect(await screen.findByRole('heading', { name: 'Add a business' })).toBeInTheDocument()
  expect(screen.getByText(/Premium covers all your businesses\. Businesses: 1 of 5\./)).toBeInTheDocument()
  const create = screen.getByRole('button', { name: 'Create business' })
  expect(create).toBeDisabled()
  await user.type(screen.getByLabelText('Business name'), '  Asha Wholesale ')
  await user.type(screen.getByLabelText('City'), 'Pune')
  await user.selectOptions(screen.getByLabelText('State'), '27')
  await user.click(create)
  expect(await shopMenu('Shop: Asha Wholesale')).toBeInTheDocument()
  const body = calls.find(c => c.method === 'POST' && c.path === '/v1/shops')?.body as Record<string, unknown>
  expect(body).toMatchObject({ name: 'Asha Wholesale', city: 'Pune', state_code: '27', phone: null })
  expect(body).toMatchObject({ preset_units: true })
  expect(body.shop_id).toMatch(/^[0-9a-f-]{36}$/)
  expect(calls.filter(c => c.method === 'POST' && c.path === '/v1/shops')).toHaveLength(1)
  expect(localStorage.getItem('storely.shop.u1')).toBe('s2')
  // The account is read again, so the business count is current.
  expect(calls.filter(c => c.method === 'GET' && c.path === '/v1/me').length).toBeGreaterThan(1)
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Add a business' })).not.toBeInTheDocument())
})

test('a free owner can tap Add business and sees what Premium unlocks', async () => {
  const user = userEvent.setup()
  const calls = fakeApi([me(FREE, 1), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'Asha Stores', { plan: 'free' })])])
  renderApp('/')
  await user.click(await shopMenu())
  const add = await screen.findByRole('link', { name: 'Add business' })
  expect(add).toHaveAttribute('href', '/businesses/new')
  await user.click(add)
  expect(await screen.findByRole('heading', { name: 'Another business needs Premium' })).toBeInTheDocument()
  const benefits = screen.getByRole('list', { name: 'What Premium unlocks' })
  expect(within(benefits).getAllByRole('listitem').map(li => li.textContent)).toEqual([
    'Multiple businesses, up to 5',
    'Unlimited cloud sync, no 100 item or 500 bill limit',
    'Add staff who sign in on their own phones',
    'Use your business on more phones',
    'Add and edit from the web app',
    'And more Premium features as they arrive',
  ])
  expect(screen.getByRole('link', { name: 'Upgrade to Premium' })).toHaveAttribute('href', '/request-premium')
  expect(screen.queryByLabelText('Business name')).not.toBeInTheDocument()
  expect(calls.some(c => c.method === 'POST' && c.path === '/v1/shops')).toBe(false)
})

test('an owner at the limit cannot add another business', async () => {
  fakeApi([me(PREMIUM, 5), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'One'), shop('s2', 'Two')])])
  renderApp('/')
  await userEvent.click(await shopMenu())
  const button = await screen.findByRole('button', { name: 'Add business' })
  expect(button).toBeDisabled()
  expect(button).toHaveAccessibleDescription('You own 5 of 5 businesses, the most Premium allows.')
  expect(within(nav()).queryByRole('link', { name: 'Request Premium' })).not.toBeInTheDocument()
})

test('staff who own no business are not offered to add one', async () => {
  fakeApi([me(FREE, 0), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'Boss Stores', { role: 'staff', is_owner: false })])])
  renderApp('/')
  await screen.findByRole('navigation', { name: 'Main' })
  expect(await screen.findByText('Boss Stores')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Shop: / })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add business' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Add business' })).not.toBeInTheDocument()
})

test('the switcher shows each business plan when they differ', async () => {
  fakeApi([me(FREE, 1), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'Mine', { plan: 'free' }), shop('s2', 'Boss Stores', { role: 'staff', is_owner: false })])])
  renderApp('/')
  await userEvent.click(await shopMenu())
  expect(within(screen.getByRole('group', { name: 'Your shops' })).getAllByRole('button').map(o => o.textContent)).toEqual(['Mine · Free', 'Boss Stores · Premium'])
})

for (const [code, status, message] of [
  ['business_limit', 409, 'Your account already owns 5 businesses, the most Premium allows.'],
  ['premium_required', 403, 'Another business needs Premium on your account.'],
] as const) {
  test(`the create page explains ${code}`, async () => {
    const user = userEvent.setup()
    fakeApi([me(PREMIUM, 1), ok('POST', '/v1/shops', { error: { code, message } }, status), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'Asha Stores')])])
    renderApp('/businesses/new')
    await user.type(await screen.findByLabelText('Business name'), 'Second')
    await user.click(screen.getByRole('button', { name: 'Create business' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(message)
    if (code === 'premium_required') expect(within(alert).getByRole('link', { name: 'Request Premium' })).toHaveAttribute('href', '/request-premium')
    else expect(within(alert).queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Business name')).toHaveValue('Second')
  })
}

test('free owners see the upgrade card on Subscription', async () => {
  fakeApi([me(FREE, 1), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'Asha Stores', { plan: 'free' })]), ok('GET', '/v1/me/premium-requests', [])])
  renderApp('/subscription')
  expect(await screen.findByRole('heading', { name: 'Upgrade to Premium' })).toBeInTheDocument()
  expect(screen.getByRole('list', { name: 'What Premium unlocks' })).toBeInTheDocument()
})

test('free owners see what Premium unlocks on Request Premium', async () => {
  fakeApi([me(FREE, 1), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'Asha Stores', { plan: 'free' })]), ok('GET', '/v1/me/premium-requests', [])])
  renderApp('/request-premium')
  expect(await screen.findByRole('heading', { name: 'What Premium unlocks' })).toBeInTheDocument()
  expect(screen.getByRole('list', { name: 'What Premium unlocks' })).toBeInTheDocument()
})

test('Premium owners see no upgrade card', async () => {
  fakeApi([me(PREMIUM, 2), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'One'), shop('s2', 'Two')]), ok('GET', '/v1/me/premium-requests', [])])
  renderApp('/subscription')
  await screen.findByRole('heading', { name: 'Premium is active on your account' })
  expect(screen.queryByRole('list', { name: 'What Premium unlocks' })).not.toBeInTheDocument()
})

test('the subscription page shows the account Premium and businesses used', async () => {
  fakeApi([me(PREMIUM, 2), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'One'), shop('s2', 'Two')]), ok('GET', '/v1/me/premium-requests', [])])
  renderApp('/subscription')
  expect(await screen.findByRole('heading', { name: 'Premium is active on your account' })).toBeInTheDocument()
  expect(screen.getByText('Businesses: 2 of 5')).toBeInTheDocument()
  expect(screen.getAllByText(/Premium covers all your businesses/).length).toBeGreaterThan(0)
  expect(screen.getByRole('link', { name: 'Add a business' })).toHaveAttribute('href', '/businesses/new')
  expect(screen.queryByText(/Do not create another shop/)).not.toBeInTheDocument()
  expect(screen.queryByText(/duplicate/)).not.toBeInTheDocument()
})

test('an approved new web shop that is not created yet can still be created; a linked one cannot', async () => {
  const row = { id: 'req-new', local_shop_id: 'req-new', shop_name: 'Web shop', status: 'activated', revision: 2, created_at: '2026-10-29T00:00:00Z', updated_at: '2026-10-29T00:00:00Z', starts_at: null, ends_at: null, channel: 'web', request_kind: 'new_cloud' }
  fakeApi([me(PREMIUM, 1), ...SIGNED_IN, ok('GET', '/v1/shops', [shop('s1', 'Asha Stores')]), ok('GET', '/v1/me/premium-requests', [row, { ...row, id: 'req-linked', local_shop_id: 's1', shop_name: 'Asha Stores' }])])
  renderApp('/subscription')
  expect(await screen.findByRole('button', { name: 'Activate new web shop' })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Activate new web shop' })).toHaveLength(1)
  expect(screen.getByText(/Confirm below to create your new cloud shop/)).toBeInTheDocument()
  expect(screen.getByText('Premium is on for your account. It covers all your businesses.')).toBeInTheDocument()
})
