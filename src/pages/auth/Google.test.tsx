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

test('starting Google sign-in sends the browser to Google with a fresh state and nonce', async () => {
  const calls = fakeApi([ok('GET', '/v1/auth/google/config', { client_id: 'web-client.apps.googleusercontent.com' })])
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
  expect(url.searchParams.get('nonce')).toBe(pending.nonce)
  expect(pending.nonce.length).toBeGreaterThanOrEqual(40)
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
