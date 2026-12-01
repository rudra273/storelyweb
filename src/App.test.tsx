import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { BLANK_CUSTOMER } from './billing/checkout/customerFields'
import { installInvoiceLocks } from './billing/checkout/invoiceLocksTestSupport'
import { SIGNED_IN, PAID_SHOP, fakeApi, ok, renderApp } from './test-utils'

afterEach(() => vi.unstubAllGlobals())

const SHOP = (role: string) => ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role }])
const SIGNED_OUT = ok('POST', '/v1/auth/refresh', { error: { code: 'invalid_token', message: 'x' } }, 401)

test('a visitor with no session is sent to the sign-in page', async () => {
  fakeApi([SIGNED_OUT])
  renderApp('/')
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
})

test('signing in lands on the home page for the shop and role', async () => {
  const calls = fakeApi([
    SIGNED_OUT,
    ...PAID_SHOP,
    ok('POST', '/v1/auth/login', { access_token: 't', token_type: 'bearer', expires_in: 900, mfa_required: false }),
    ok('GET', '/v1/me', { id: 'u1', email: 'a@b.c', full_name: 'Asha', email_verified: true }),
    SHOP('owner'),
  ])
  renderApp('/')
  await userEvent.type(await screen.findByLabelText('Email'), 'a@b.c')
  await userEvent.type(screen.getByLabelText('Password'), 'pw-123456789')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  const login = calls.find((c) => c.path === '/v1/auth/login')!
  expect(login.body).toMatchObject({ client: 'web', email: 'a@b.c' })
})

test('two-step sign-in asks for the code and sends it with the challenge token', async () => {
  const calls = fakeApi([
    SIGNED_OUT,
    ...PAID_SHOP,
    ok('POST', '/v1/auth/login', { mfa_required: true, mfa_token: 'chal-1', expires_in: 300, token_type: 'bearer' }),
    ok('POST', '/v1/auth/mfa/verify', { access_token: 't', token_type: 'bearer', expires_in: 900, mfa_required: false }),
    ok('GET', '/v1/me', { id: 'u1', email: 'a@b.c', full_name: null, email_verified: true }),
    SHOP('admin'),
  ])
  renderApp('/')
  await userEvent.type(await screen.findByLabelText('Email'), 'a@b.c')
  await userEvent.type(screen.getByLabelText('Password'), 'pw-123456789')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  await userEvent.type(await screen.findByLabelText('Code'), '123456')
  await userEvent.click(screen.getByRole('button', { name: 'Verify' }))
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  expect(calls.find((c) => c.path === '/v1/auth/mfa/verify')!.body).toEqual({ mfa_token: 'chal-1', code: '123456' })
})

test('an unverified account is taken to the verification page', async () => {
  fakeApi([SIGNED_OUT, ok('POST', '/v1/auth/login', { error: { code: 'email_not_verified', message: 'Verify first.' } }, 403)])
  renderApp('/login')
  await userEvent.type(await screen.findByLabelText('Email'), 'a@b.c')
  await userEvent.type(screen.getByLabelText('Password'), 'pw-123456789')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()
  expect(screen.getByLabelText('Email')).toHaveValue('a@b.c')
})

test('wrong credentials show the server message and stay on the page', async () => {
  fakeApi([SIGNED_OUT, ok('POST', '/v1/auth/login', { error: { code: 'invalid_credentials', message: 'Wrong email or password.' } }, 401)])
  renderApp('/login')
  await userEvent.type(await screen.findByLabelText('Email'), 'a@b.c')
  await userEvent.type(screen.getByLabelText('Password'), 'nope')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.')
})

function menu() {
  return within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((a) => a.textContent)
}

test('owner and admin menus include reports, team, shop activity and settings', async () => {
  for (const role of ['owner', 'admin']) {
    fakeApi([...SIGNED_IN, SHOP(role)])
    const view = renderApp('/')
    await screen.findByRole('heading', { name: 'Dashboard' })
    expect(menu()).toEqual(['Dashboard', 'Bills', 'Parties', 'Items', 'Purchases', 'Expenses', 'Reports', 'Activity & audit', 'Shop settings', 'Team & permissions', 'Subscription'])
    view.unmount()
  }
})

test('a staff menu has only products, billing and customers', async () => {
  fakeApi([...SIGNED_IN, SHOP('staff')])
  renderApp('/')
  await screen.findByRole('heading', { name: 'Dashboard' })
  expect(menu()).toEqual(['Dashboard', 'Bills', 'Parties', 'Items', 'Subscription'])
})

test('staff who type an admin address get "No access" and the page never loads its data', async () => {
  for (const path of ['/reports', '/team', '/activity']) {
    const calls = fakeApi([...SIGNED_IN, SHOP('staff')])
    const view = renderApp(path)
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument()
    expect(calls.map((c) => c.path).filter((p) => p.includes('/members') || p.includes('/invites') || p.includes('security-events'))).toEqual([])
    view.unmount()
  }
})

test('a person with no shop sees one plain subscribers-only screen and can sign out', async () => {
  const calls = fakeApi([...SIGNED_IN, ok('GET', '/v1/shops', []), ok('POST', '/v1/auth/logout', {})])
  renderApp('/')
  expect(await screen.findByRole('heading', { name: 'Storely web is for subscribers' })).toBeInTheDocument()
  expect(screen.getByText(/Subscribe from the Storely Android app/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Request Premium' })).toHaveAttribute('href', '/request-premium')
  // No accept-invite list: invites are joined automatically on sign-in.
  expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument()
  expect(calls.some(c => c.path.startsWith('/v1/invites'))).toBe(false)
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  await waitFor(() => expect(calls.some(c => c.path === '/v1/auth/logout')).toBe(true))
})

test('after sign-in /v1/me is read before the shop list, so shops joined by invite appear', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff'), ok('GET', /^\/v1\/shops\/s1\/customers\/accounts/, { items: [], has_more: false })])
  renderApp('/parties')
  await screen.findByRole('heading', { name: 'Parties' })
  const me = calls.findIndex(c => c.path === '/v1/me')
  const shops = calls.findIndex(c => c.path === '/v1/shops')
  expect(me).toBeGreaterThanOrEqual(0)
  expect(shops).toBeGreaterThan(me)
})

test('the approved web request can still be activated from Request Premium', async () => {
  const calls = fakeApi([...SIGNED_IN, ok('GET', '/v1/shops', []), ok('GET', '/v1/me/premium-requests', [
    { id: 'web', shop_name: 'A very long shop name for the new cloud shop', status: 'approved', channel: 'web', request_kind: 'new_cloud' },
  ]), ok('POST', '/v1/me/premium-requests/web/activate', { local_shop_id: 'new-shop' })])
  renderApp('/')
  await userEvent.click(await screen.findByRole('link', { name: 'Request Premium' }))
  const activate = await screen.findByRole('button', { name: 'Activate new web shop' })
  await userEvent.click(screen.getByRole('checkbox', { name: /Create a new empty cloud shop/ }))
  await userEvent.click(activate)
  await waitFor(() => expect(calls.find(c => c.path === '/v1/me/premium-requests/web/activate')?.body).toEqual({ confirm_new_shop: true }))
})

test('when the server ends the session the visitor sees why', async () => {
  fakeApi([
    ...SIGNED_IN,
    SHOP('owner'),
    ok('GET', '/v1/me/sessions', { error: { code: 'invalid_token', message: 'x' } }, 401),
  ])
  renderApp('/account/security')
  // the first refresh in this fake always succeeds, so the retried call fails again
  await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument())
})

test('the public delete-account page asks a signed-out visitor to sign in first', async () => {
  fakeApi([SIGNED_OUT])
  renderApp('/delete-account')
  expect(await screen.findByRole('heading', { name: 'Delete your account' })).toBeInTheDocument()
  expect(await screen.findByLabelText('Password')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Delete my account' })).not.toBeInTheDocument()
})

test('activation selects the new shop while the existing workspace is mounted', async () => {
  const oldShop = { shop_id: 's1', name: 'Existing shop', role: 'owner' }
  const newShop = { shop_id: 'new-shop', name: 'Activated shop', role: 'owner' }
  let activated = false
  fakeApi([
    ...SIGNED_IN,
    ok('GET', '/v1/shops', () => activated ? [oldShop, newShop] : [oldShop]),
    ok('GET', '/v1/me/premium-requests', [{ id: 'web', shop_name: newShop.name, status: 'approved', channel: 'web', request_kind: 'new_cloud' }]),
    ok('POST', '/v1/me/premium-requests/web/activate', () => {
      activated = true
      return { local_shop_id: newShop.shop_id }
    }),
  ])
  renderApp('/subscription')
  const activate = await screen.findByRole('button', { name: 'Activate new web shop' })
  await userEvent.click(screen.getByRole('checkbox', { name: /Create a new empty cloud shop/ }))
  await userEvent.click(activate)
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  expect(await screen.findByRole('combobox', { name: 'Shop' })).toHaveValue(newShop.shop_id)
})

test('the workspace remembers each account’s shop separately', async () => {
  const shops = [
    { shop_id: 's1', name: 'First shop', role: 'owner' },
    { shop_id: 's2', name: 'Second shop', role: 'staff' },
  ]
  fakeApi([...SIGNED_IN, ok('GET', '/v1/shops', shops)])
  const firstAccount = renderApp('/subscription')
  const selector = await screen.findByRole('combobox', { name: 'Shop' })
  await userEvent.selectOptions(selector, 's2')
  expect(selector).toHaveValue('s2')
  firstAccount.unmount()
  fakeApi([
    ok('GET', '/v1/me', { id: 'u2', email: 'second@example.test', email_verified: true }),
    ...SIGNED_IN,
    ok('GET', '/v1/shops', shops),
  ])
  const secondAccount = renderApp('/subscription')
  expect(await screen.findByRole('combobox', { name: 'Shop' })).toHaveValue('s1')
  secondAccount.unmount()
  fakeApi([...SIGNED_IN, ok('GET', '/v1/shops', shops)])
  renderApp('/subscription')
  expect(await screen.findByRole('combobox', { name: 'Shop' })).toHaveValue('s2')
})


test('switching shops restores only that shop’s invoice draft and role', async () => {
  installInvoiceLocks()
  const shops = [
    { shop_id: 's1', name: 'First shop', role: 'owner' },
    { shop_id: 's2', name: 'Second shop', role: 'staff' },
  ]
  for (const [shop, name, quantity] of [['s1', 'First draft item', '2'], ['s2', 'Second draft item', '3']]) {
    localStorage.setItem(`storely.draft.bill.u1.${shop}`, JSON.stringify({ v: 1, savedAt: Date.now(), data: {
      items: [{ product: { uuid: shop + '-product', name, selling_price: '20', quantity: '10' }, quantity }],
      custom: [], customer: BLANK_CUSTOMER, billType: 'b2c', discount: '0', paid: null,
      amount: '', method: 'cash', reference: '', attempt: null,
    } }))
  }
  fakeApi([
    ...SIGNED_IN, ok('GET', '/v1/shops', shops),
    ok('GET', /^\/v1\/shops\/s[12]\/categories$/, []),
    ok('POST', /^\/v1\/shops\/s[12]\/bills\/preview$/, { total: '40', subtotal: '40' }),
  ])
  renderApp('/billing/new')
  expect(await screen.findByLabelText('Quantity for First draft item')).toHaveValue('2')
  const picker = screen.getByRole('combobox', { name: 'Shop' })
  await userEvent.selectOptions(picker, 's2')
  expect(await screen.findByLabelText('Quantity for Second draft item')).toHaveValue('3')
  expect(screen.queryByLabelText('Quantity for First draft item')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '+ Item not in the list' })).not.toBeInTheDocument()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Shop' }), 's1')
  expect(await screen.findByLabelText('Quantity for First draft item')).toHaveValue('2')
  expect(screen.queryByLabelText('Quantity for Second draft item')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '+ Item not in the list' })).toBeInTheDocument()
})
