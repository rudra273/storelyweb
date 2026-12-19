import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readGoogleReturn, startGoogleSignIn } from '../../auth/google'
import { PAID_SHOP, fakeApi, ok, renderApp } from '../../test-utils'

const SIGNED_OUT = ok('POST', '/v1/auth/refresh', { error: { code: 'invalid_token', message: 'x' } }, 401)
const PENDING_KEY = 'storely.googleSignIn'

beforeEach(() => sessionStorage.clear())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

function returnTo(fragment: string, pending = { state: 'state-1', nonce: 'nonce-1234567890abcdef', from: '/' }) {
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending))
  window.history.replaceState(null, '', `/auth/google#${fragment}`)
}

test('the sign-in page offers Continue with Google', async () => {
  fakeApi([SIGNED_OUT])
  renderApp('/login')
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
})

const CONFIG = ok('GET', '/v1/auth/google/config', { client_id: 'web-client.apps.googleusercontent.com' })
const NONCE = ok('POST', '/v1/auth/google/nonce', { nonce: 'server-nonce-0123456789abcdef', expires_in: 600 })

test('starting Google sign-in sends the browser to Google with a fresh state and the server nonce', async () => {
  const calls = fakeApi([CONFIG, NONCE])
  const assign = vi.fn()
  vi.stubGlobal('location', { origin: 'https://app.example.com', assign })
  await startGoogleSignIn('/reports')
  expect(calls[0]?.headers.get('authorization')).toBeNull()
  const url = new URL(assign.mock.calls[0]![0] as string)
  expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
  expect(url.searchParams.get('client_id')).toBe('web-client.apps.googleusercontent.com')
  expect(url.searchParams.get('redirect_uri')).toBe('https://app.example.com/auth/google')
  expect(url.searchParams.get('response_type')).toBe('id_token')
  const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY)!)
  expect(pending.from).toBe('/reports')
  expect(url.searchParams.get('state')).toBe(pending.state)
  expect(url.searchParams.get('nonce')).toBe('server-nonce-0123456789abcdef')
  expect(pending.nonce).toBe('server-nonce-0123456789abcdef')
  expect(pending.state.length).toBeGreaterThanOrEqual(40)
  expect(url.searchParams.has('login_hint')).toBe(false)
  expect(pending.link).toBeUndefined()
  const nonceCall = calls.find((c) => c.path === '/v1/auth/google/nonce')!
  expect(nonceCall.method).toBe('POST')
  expect(nonceCall.headers.get('authorization')).toBeNull()
  // Nothing but state, nonce and the return path waits across the redirect.
  expect(Object.keys(pending).sort()).toEqual(['from', 'nonce', 'state'])
})

test('Google sign-in is refused when the server has it switched off', async () => {
  fakeApi([ok('GET', '/v1/auth/google/config', { client_id: null })])
  await expect(startGoogleSignIn()).rejects.toThrow('not available')
})

test('coming back from Google signs in with the token and nonce, then clears the address bar', async () => {
  returnTo('id_token=google.id.token&state=state-1')
  const calls = fakeApi([
    SIGNED_OUT,
    ...PAID_SHOP,
    ok('POST', '/v1/auth/google', { access_token: 't', token_type: 'bearer', expires_in: 900, mfa_required: false }),
    ok('GET', '/v1/me', { id: 'u1', email: 'a@b.c', full_name: 'Asha', email_verified: true }),
    ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }]),
  ])
  renderApp('/auth/google')
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  const google = calls.find((c) => c.path === '/v1/auth/google')!
  expect(google.body).toMatchObject({ id_token: 'google.id.token', nonce: 'nonce-1234567890abcdef', client: 'web' })
  expect(window.location.hash).toBe('')
  expect(sessionStorage.getItem(PENDING_KEY)).toBeNull()
})

test('a Google answer with the wrong state is refused without calling the server', async () => {
  returnTo('id_token=google.id.token&state=someone-else')
  const calls = fakeApi([SIGNED_OUT])
  renderApp('/auth/google')
  expect(await screen.findByText('This Google sign-in has expired. Start again.')).toBeInTheDocument()
  expect(calls.some((c) => c.path === '/v1/auth/google')).toBe(false)
  await userEvent.click(screen.getByRole('link', { name: 'Back to sign in' }))
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
})

test('a cancelled Google sign-in says so', () => {
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state: 's', nonce: 'n', from: '/' }))
  expect(readGoogleReturn('#error=access_denied&state=s')).toEqual({ ok: false, message: 'Google sign-in was cancelled.' })
})

test('two-step accounts get the code step after Google', async () => {
  returnTo('id_token=google.id.token&state=state-1')
  fakeApi([SIGNED_OUT, ok('POST', '/v1/auth/google', { mfa_required: true, mfa_token: 'chal-1', expires_in: 300, token_type: 'bearer' })])
  renderApp('/auth/google')
  expect(await screen.findByLabelText('Code')).toBeInTheDocument()
})

test('a busy server on return says so plainly', async () => {
  returnTo('id_token=google.id.token&state=state-1')
  fakeApi([SIGNED_OUT, { ...ok('POST', '/v1/auth/google', { detail: 'busy' }, 503), headers: { 'Retry-After': '3' } }])
  renderApp('/auth/google')
  expect(await screen.findByText('The server is busy. Try again in a moment.')).toBeInTheDocument()
})

const LINK_REQUIRED = ok('POST', '/v1/auth/google', { error: { code: 'link_required', message: 'Confirm this account first.', email: 'owner@shop.in' } }, 409)

test('an existing account Google cannot vouch for asks to continue with Google again for that email', async () => {
  returnTo('id_token=google.id.token&state=state-1', { state: 'state-1', nonce: 'nonce-1234567890abcdef', from: '/reports' })
  const calls = fakeApi([SIGNED_OUT, LINK_REQUIRED, CONFIG, NONCE])
  const assign = vi.fn()
  renderApp('/auth/google')
  expect(await screen.findByText(/already has a Storely account/)).toBeInTheDocument()
  expect(screen.getByText('owner@shop.in')).toBeInTheDocument()
  expect(calls.some((c) => c.path === '/v1/auth/email-code')).toBe(false)
  vi.stubGlobal('location', { origin: 'https://app.example.com', assign, pathname: '/auth/google', hash: '' })
  await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
  await vi.waitFor(() => expect(assign).toHaveBeenCalled())
  const url = new URL(assign.mock.calls[0]![0] as string)
  expect(url.searchParams.get('login_hint')).toBe('owner@shop.in')
  expect(url.searchParams.get('nonce')).toBe('server-nonce-0123456789abcdef')
  const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY)!)
  expect(pending).toMatchObject({ link: 'owner@shop.in', from: '/reports', nonce: 'server-nonce-0123456789abcdef' })
})

test('back from the second Google trip, the emailed code links the account and signs in', async () => {
  returnTo('id_token=fresh.id.token&state=state-2', { state: 'state-2', nonce: 'nonce-fresh-0123456789', from: '/', link: 'owner@shop.in' } as never)
  const calls = fakeApi([
    SIGNED_OUT,
    ...PAID_SHOP,
    ok('POST', '/v1/auth/email-code', { status: 'code_sent' }, 202),
    ok('POST', '/v1/auth/google', { access_token: 't', token_type: 'bearer', expires_in: 900, mfa_required: false }),
    ok('GET', '/v1/me', { id: 'u1', email: 'owner@shop.in', full_name: 'Asha', email_verified: true }),
    ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }]),
  ])
  renderApp('/auth/google')
  expect(await screen.findByText(/We sent a 6-digit code to/)).toBeInTheDocument()
  expect(calls.find((c) => c.path === '/v1/auth/email-code')!.body).toEqual({ email: 'owner@shop.in' })
  expect(calls.some((c) => c.path === '/v1/auth/google')).toBe(false)
  expect(window.location.hash).toBe('')
  await userEvent.type(screen.getByLabelText('6-digit code'), '135790')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  expect(calls.find((c) => c.path === '/v1/auth/google')!.body).toMatchObject({
    id_token: 'fresh.id.token', nonce: 'nonce-fresh-0123456789', email_code: '135790', client: 'web',
  })
  expect(sessionStorage.getItem(PENDING_KEY)).toBeNull()
})

async function failedLinkAttempt(answer: { status: number; body: unknown }) {
  returnTo('id_token=fresh.id.token&state=state-2', { state: 'state-2', nonce: 'nonce-fresh-0123456789', from: '/', link: 'owner@shop.in' } as never)
  const calls = fakeApi([SIGNED_OUT, ok('POST', '/v1/auth/email-code', { status: 'code_sent' }, 202), { ...ok('POST', '/v1/auth/google', answer.body, answer.status), headers: { 'Retry-After': '86400' } }])
  renderApp('/auth/google')
  await userEvent.type(await screen.findByLabelText('6-digit code'), '111111')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  return calls
}

test('a wrong link code sends the person back to Google, since the token is used up', async () => {
  const calls = await failedLinkAttempt({ status: 400, body: { error: { code: 'invalid_code', message: 'That code is wrong or has expired.' } } })
  expect(await screen.findByText('That code is wrong or has expired. Continue with Google to try again.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
  expect(calls.filter((c) => c.path === '/v1/auth/google')).toHaveLength(1)
})

test('too many wrong link codes says so without a countdown', async () => {
  await failedLinkAttempt({ status: 429, body: { detail: 'code_locked', error: { code: 'code_locked', message: 'x' } } })
  expect(await screen.findByText('Too many wrong codes. Try again later.')).toBeInTheDocument()
})

test('a spent Google token asks for a new trip', async () => {
  await failedLinkAttempt({ status: 401, body: { error: { code: 'invalid_google_token', message: 'x' } } })
  expect(await screen.findByText('This Google sign-in has expired. Continue with Google again.')).toBeInTheDocument()
})
