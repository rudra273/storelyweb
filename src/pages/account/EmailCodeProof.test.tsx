import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ACCOUNT_SESSION, fakeApi, ok, renderApp } from '../../test-utils'

const CODE_SENT = ok('POST', '/v1/me/reauth-code', { status: 'code_sent' }, 202)

afterEach(() => vi.unstubAllGlobals())

async function emailMeACode(user: ReturnType<typeof userEvent.setup>, code = '135790') {
  await user.click(await screen.findByRole('button', { name: 'Email me a code' }))
  await user.type(await screen.findByLabelText('Code from your email'), code)
}

test('deleting the account is confirmed with an emailed code, not a password', async () => {
  const user = userEvent.setup()
  const calls = fakeApi([...ACCOUNT_SESSION, CODE_SENT, ok('DELETE', '/v1/me', undefined, 204), ok('POST', '/v1/auth/logout', undefined, 204)])
  renderApp('/delete-account')
  expect(await screen.findByRole('button', { name: 'Email me a code' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument()
  await emailMeACode(user)
  await user.click(screen.getByLabelText('I understand this cannot be undone'))
  await user.click(screen.getByRole('button', { name: 'Delete my account' }))
  expect(await screen.findByText('Your account has been deleted.')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'DELETE' && c.path === '/v1/me')!.body).toEqual({ email_code: '135790', code: null, delete_owned_shops: false })
})

test('changing the email is confirmed with an emailed code', async () => {
  const user = userEvent.setup()
  const calls = fakeApi([...ACCOUNT_SESSION, CODE_SENT, ok('POST', '/v1/me/email', { status: 'code_sent' }, 202)])
  renderApp('/account')
  await user.type(await screen.findByLabelText('New email'), 'new@b.c')
  await emailMeACode(user)
  await user.click(screen.getByRole('button', { name: 'Send code to the new address' }))
  expect(await screen.findByText('A 6-digit code was sent to the new address.')).toBeInTheDocument()
  expect(calls.find((c) => c.path === '/v1/me/email')!.body).toEqual({ new_email: 'new@b.c', email_code: '135790' })
})

test('the security page has no password card, and turning off two-step uses an emailed code', async () => {
  const user = userEvent.setup()
  const calls = fakeApi([
    ...ACCOUNT_SESSION,
    CODE_SENT,
    ok('GET', '/v1/me/mfa', { enabled: true, recovery_codes_remaining: 8, available: true }),
    ok('GET', '/v1/me/sessions', []),
    ok('GET', '/v1/me/security-events', []),
    ok('POST', '/v1/me/mfa/disable', undefined, 204),
  ])
  renderApp('/account/security')
  await user.click(await screen.findByRole('button', { name: 'Turn off' }))
  expect(screen.queryByRole('heading', { name: 'Password' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  await emailMeACode(user)
  await user.type(screen.getByLabelText('Code from your app (or a recovery code)'), '654321')
  await user.click(screen.getByRole('button', { name: 'Turn off two-step sign-in' }))
  await vi.waitFor(() => expect(calls.some((c) => c.path === '/v1/me/mfa/disable')).toBe(true))
  expect(calls.find((c) => c.path === '/v1/me/mfa/disable')!.body).toEqual({ email_code: '135790', code: '654321' })
})
