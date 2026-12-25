import fixture from './F01.json'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { answerConfirm, ACTIVE_ENTITLEMENT, fakeApi, ok, renderApp, SIGNED_IN } from '../test-utils'
import { installInvoiceLocks } from '../billing/checkout/invoiceLocksTestSupport'
import type { Access, Policy, Start, Turn } from './contract'

const root = '/v1/shops/s1/ai'
const shop = ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }])
const access: Access = {
  contract_version: 1, features: ['bill', 'help'], modes: ['text'], limits: { daily_trials: 1, max_turns: 10 },
  remaining: 1, reserved: 0, questions_left: 5, voice_left: 3, reset_at: '2099-01-01T18:30:00Z', reason: null,
}
const textRoute = { primary: 'gemini-3.5-flash-lite', fallback: 'gemini-helium' }
const models = [textRoute.primary, textRoute.fallback, 'gemini-4-hydrogen']
const policy: Policy = {
  enabled: false, version: 1, provider: 'gemini', daily_trials: 1, max_turns: 10, available: true,
  quotas: { free_questions: 5, premium_questions: 20, all_questions: 200, free_pool: 140, free_voice: 3, premium_voice: 10, all_voice: 30, free_seconds: 120, premium_seconds: 600, all_seconds: 3600, free_reads: 1, premium_reads: 20, all_reads: 200 },
  routes: {
    help: textRoute, bill: textRoute, complex_bill: textRoute, analysis: textRoute, scans: textRoute,
    voice: { primary: 'gemini-live-1', fallback: null }, search: { primary: 'gemini-embedding-2', fallback: null },
  },
  model_options: {
    help: models, bill: models, complex_bill: models, analysis: models, scans: models,
    voice: ['gemini-live-1', 'gemini-3.8-live'], search: ['gemini-embedding-2', 'gemini-embedding-001'],
  },
}
const developer = ok('GET', '/v1/platform/access', { platform_admin: true })
const overview = ok('GET', '/v1/platform/ai/overview', { tasks: 12, consumed: 3, reserved: 1, policy })
afterEach(() => vi.unstubAllGlobals())

test('read-only web offers typed help alone and retries the same lost question even at zero allowance', async () => {
  const spent = { ...access, remaining: 0 }
  let sent = false
  const calls = fakeApi([
    ok('GET', '/v1/shops/s1/entitlement', { ...ACTIVE_ENTITLEMENT, premium: false, plan: 'free', tier: 'free', web_write: false }),
    ...SIGNED_IN, shop, ok('GET', root + '/access', () => sent ? spent : access),
    ok('POST', root + '/questions', () => {
      if (!sent) { sent = true; throw new Error('lost response') }
      return { task_id: 't', answer: '<b>उत्तर</b>', allowance: spent, evidence: [] }
    }),
  ])
  renderApp('/assist')
  const question = await screen.findByLabelText('Your question')
  expect(question).toHaveAccessibleDescription(/Google Gemini.*private data/)
  fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'hi' } })
  expect(question).toHaveAccessibleDescription(/Google Gemini.*निजी जानकारी/)
  expect(screen.queryByText('Open bill')).toBeNull()
  fireEvent.change(question, { target: { value: 'बिल कैसे बनाएँ?' } })
  fireEvent.click(screen.getByText('Ask'))
  await screen.findByText(/0 of 1 free trials/)
  fireEvent.click(screen.getByText('Retry question'))
  expect(await screen.findByText('<b>उत्तर</b>')).toBeVisible()
  fireEvent.change(question, { target: { value: 'another question' } })
  expect(screen.getByText('Ask')).toBeDisabled()
  const questions = calls.filter(c => c.path.endsWith('/questions'))
  expect(questions).toHaveLength(2)
  expect(questions[0]?.body).toEqual(questions[1]?.body)
})

const mainMenu = () => within(screen.getByRole('navigation', { name: 'Main' }))

test('the menu lists Assist once the server offers it', async () => {
  const calls = fakeApi([...SIGNED_IN, shop, ok('GET', root + '/access', access)])
  renderApp('/')
  expect(await screen.findByRole('link', { name: 'Storely AI' })).toHaveAttribute('href', '/assist')
  expect(calls.filter(c => c.path === root + '/access')).toHaveLength(1)
})

test.each([
  ['AI is off', 200, { ...access, features: [], modes: [], reason: 'ai_unavailable' }],
  ['the server fails', 500, { error: { code: 'internal_error', message: 'Something went wrong.' } }],
])('the menu hides Assist when %s, and the page still opens by address', async (_, status, body) => {
  const calls = fakeApi([...SIGNED_IN, shop, ok('GET', root + '/access', body, status)])
  renderApp('/assist')
  expect(await screen.findByText(/Typed help is unavailable/)).toBeVisible()
  await waitFor(() => expect(calls.filter(c => c.path === root + '/access').length).toBeGreaterThan(1))
  expect(mainMenu().queryByRole('link', { name: 'Storely AI' })).toBeNull()
  expect(mainMenu().getByRole('link', { name: 'Items' })).toBeVisible()
})

test('platform gate denies a shop user before loading AI policy', async () => {
  const calls = fakeApi([...SIGNED_IN, ok('GET', '/v1/platform/access', {}, 403)])
  renderApp('/platform/ai')
  await screen.findByText('Developer access required')
  expect(calls.some(c => c.path.startsWith('/v1/platform/ai'))).toBe(false)
})

test('developer validates and explicitly publishes a versioned policy', async () => {
  const calls = fakeApi([...SIGNED_IN, developer, overview,
    ok('POST', '/v1/platform/ai/policy/validate', { ...policy, daily_trials: 2 }),
    ok('POST', '/v1/platform/ai/policy/publish', { ...policy, daily_trials: 2, version: 2 })])
  renderApp('/platform/ai?tab=limits')
  fireEvent.change(await screen.findByLabelText(/Daily trials/), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'Second trial' } })
  expect(screen.getByText(/Provider · Google Gemini · Configured/)).toBeVisible()
  expect(screen.queryByText('Confirm and publish')).toBeNull()
  fireEvent.click(screen.getByText('Validate changes'))
  fireEvent.click(await screen.findByText('Confirm and publish'))
  await screen.findByText(/Version 2 accepted/)
  expect(calls.find(c => c.path.endsWith('/publish'))?.body).toMatchObject({ expected_version: 1, daily_trials: 2, reason: 'Second trial' })
})

test('developer changes daily limits within bounds and sees usage by model', async () => {
  const quotas = { ...policy.quotas, premium_questions: 30, premium_seconds: 900, free_reads: 0, premium_reads: 0, all_reads: 0 }
  const calls = fakeApi([...SIGNED_IN, developer,
    ok('GET', '/v1/platform/ai/overview', { tasks: 1, consumed: 0, reserved: 0, policy, days: [
      { day: '2026-12-22', questions: 12, free_questions: 4, voice: 2, models: [
        { model: 'gemini-3.5-flash-lite', calls: 30, unmeasured: 6, input_tokens: 64000, output_tokens: 1500 }] },
      { day: '2026-12-21', questions: 0, free_questions: 0, voice: 0, models: [] }] }),
    ok('POST', '/v1/platform/ai/policy/validate', { ...policy, quotas }),
    ok('POST', '/v1/platform/ai/policy/publish', { ...policy, quotas, version: 2 })])
  renderApp('/platform/ai?tab=limits')
  expect(await screen.findByText(/12 of 200 questions/)).toHaveTextContent(/4 from Free shops.*2 of 30 voice turns/)
  expect(screen.getByText('30 (6 without tokens)')).toBeVisible()
  expect(screen.getByText('64,000')).toBeVisible()
  const share = screen.getByLabelText(/Free shops may use/)
  fireEvent.change(share, { target: { value: '201' } })
  expect(screen.getByText(/more questions than all shops/)).toBeVisible()
  expect(screen.getByText('Validate changes')).toBeDisabled()
  fireEvent.change(share, { target: { value: '140' } })
  fireEvent.change(screen.getByLabelText(/Questions per Premium/), { target: { value: '30' } })
  const seconds = screen.getByLabelText(/Biller mic seconds per Premium/)
  expect(seconds).toHaveValue(600)
  fireEvent.change(seconds, { target: { value: '36001' } })
  expect(screen.getByText(/enter a whole number from 0 to 36000/)).toBeVisible()
  expect(screen.getByText('Validate changes')).toBeDisabled()
  fireEvent.change(seconds, { target: { value: '900' } })
  for (const [label, most] of [['per Free owner', 20], ['per Premium owner and staff', 500], [', all shops together', 20000]] as const) {
    const reads = screen.getByLabelText('Stocker reads' + (label.startsWith(',') ? '' : ' ') + label)
    fireEvent.change(reads, { target: { value: String(most + 1) } })
    expect(screen.getByText(new RegExp('Stocker reads.*enter a whole number from 0 to ' + most + '\\.'))).toBeVisible()
    expect(screen.getByText('Validate changes')).toBeDisabled()
    // Zero turns Stocker off by itself.
    fireEvent.change(reads, { target: { value: '0' } })
  }
  fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'More for Premium' } })
  fireEvent.click(screen.getByText('Validate changes'))
  fireEvent.click(await screen.findByText('Confirm and publish'))
  await screen.findByText(/Version 2 accepted.*Premium 30.*Biller mic seconds: Free 120, Premium 900, all shops 3600.*Stocker reads: Free 0, Premium 0, all shops 0/)
  expect(calls.find(c => c.path.endsWith('/publish'))?.body).toMatchObject({ quotas })
})

test('typed checkout commits exact matches once, flags ambiguous items, retries lost ack and never posts a sale', async () => {
  installInvoiceLocks()
  let cart = ''
  let retries = 0
  let turnAttempts = 0
  const milk = { uuid: 'p1', name: 'Milk', selling_price: '50.00', unit_name: 'pack', quantity: '50', gst_percent: '0' }
  const calls = fakeApi([...SIGNED_IN, shop, ok('GET', root + '/access', access),
    ok('POST', root + '/sessions', (_: string, body: Start) => { cart = body.cart_id; return { session_id: 's', task_id: 't' } }),
    ok('POST', root + '/sessions/s/turns', (_: string, body: Turn) => {
      if (!turnAttempts++) throw new Error('lost turn')
      return { events: [{
      ...fixture.event, session_id: 's', task_id: 't', cart_id: cart,
      turn_id: body.turn_id, base_revision: body.base_revision,
    }] }
    }),
    ok('GET', /products\?q=milk/, { items: [milk], next_cursor: null }),
    ok('GET', /products\?q=rice/, { items: [{ name: 'Basmati rice' }, { name: 'Regular rice' }], next_cursor: null }),
    ok('GET', new RegExp('products[?]q=' + encodeURIComponent('चावल')), { items: [] }),
    ok('POST', root + '/sessions/s/events', () => {
      if (!retries++) throw new Error('lost response')
      return { events: [] }
    }),
  ])
  renderApp('/billing/new')
  fireEvent.click(await screen.findByText('Assist · Add items by text'))
  expect(screen.getByLabelText('Bill instruction')).toHaveAccessibleDescription(/Google Gemini.*private data/)
  fireEvent.change(screen.getByLabelText('Bill instruction'), { target: { value: fixture.turn.text } })
  fireEvent.click(screen.getByText('Update bill'))
  fireEvent.click(await screen.findByText('Retry instruction'))
  fireEvent.click(await screen.findByText('Retry confirmation'))
  const turns = calls.filter(c => c.path.endsWith('/s/turns'))
  expect(turns[0]?.body).toEqual(turns[1]?.body)
  expect(turns[0]?.body).toMatchObject({ previous_revision: '0', base_revision: '0' })
  await waitFor(() => expect(retries).toBe(2))
  const acks = calls.filter(c => c.path.endsWith('/s/events'))
  expect(acks[0]?.body).toEqual(acks[1]?.body)
  expect(acks[0]?.body).toMatchObject({ payload: { revision: '1', results: fixture.ack.payload.results } })
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/bills/preview'))).toBe(true))
  expect(calls.filter(c => c.path.endsWith('/bills') && c.method === 'POST')).toHaveLength(0)
})

test('emergency pause requires confirmation and ignores unrelated draft changes', async () => {
  const calls = fakeApi([...SIGNED_IN, developer,
    ok('GET', '/v1/platform/ai/overview', { tasks: 1, consumed: 0, reserved: 1, policy: { ...policy, enabled: true } }),
    ok('POST', '/v1/platform/ai/stop', { ...policy, version: 2 })])
  renderApp('/platform/ai?tab=limits')
  const stop = await screen.findByText('Stop AI for all shops')
  expect(stop).toBeDisabled()
  fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'Incident' } })
  fireEvent.click(stop)
  await answerConfirm(/Stop Storely AI/, 'Cancel')
  expect(calls.some(c => c.path.endsWith('/stop'))).toBe(false)
  fireEvent.click(stop)
  await answerConfirm(/Stop Storely AI/, 'Stop')
  await screen.findByText(/Version 2 accepted/)
  expect(calls.find(c => c.path.endsWith('/stop'))?.body).toEqual({ reason: 'Incident', expected_version: 1, request_key: expect.any(String) })
  expect(calls.some(c => c.path.includes('/policy/'))).toBe(false)
})

test('a conflict blocks publication and preserves the local draft for comparison', async () => {
  const calls = fakeApi([...SIGNED_IN, developer, overview,
    ok('POST', '/v1/platform/ai/policy/validate', { error: { code: 'conflict', message: 'Stale policy' } }, 409)])
  renderApp('/platform/ai?tab=limits')
  fireEvent.change(await screen.findByLabelText(/Daily trials/), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'Second trial' } })
  fireEvent.click(screen.getByText('Validate changes'))
  await screen.findByText('Use active policy')
  expect(screen.getByLabelText(/Daily trials/)).toHaveValue('2')
  expect(screen.getByText('Validate changes')).toBeDisabled()
  expect(calls.some(c => c.path.endsWith('/publish'))).toBe(false)
})

test('routing limits choices by task, clears duplicate fallback and requires validation after edits', async () => {
  const proposed = {
    ...policy.routes, help: { primary: 'gemini-helium', fallback: null },
    voice: { primary: 'gemini-live-1', fallback: 'gemini-3.8-live' },
  }
  const calls = fakeApi([...SIGNED_IN, developer, overview,
    ok('POST', '/v1/platform/ai/policy/validate', (_: string, body: { routes: Policy['routes'] }) => ({ ...policy, routes: body.routes })),
    ok('POST', '/v1/platform/ai/policy/publish', { ...policy, routes: proposed, version: 2 })])
  renderApp('/platform/ai?tab=limits')
  const primary = await screen.findByLabelText('Typed help primary model')
  const fallback = screen.getByLabelText('Typed help fallback model')
  expect(screen.getAllByText('Planned')).toHaveLength(3)
  expect(screen.getByLabelText('Catalog search fallback model')).toHaveDisplayValue('Local matching only')
  expect(screen.getByLabelText('Voice billing fallback model')).toHaveDisplayValue('Disabled')
  expect(within(primary).queryByText('gemini-live-1')).toBeNull()
  fireEvent.change(primary, { target: { value: 'gemini-helium' } })
  expect(fallback).toHaveValue('')
  expect(within(fallback).queryByText('gemini-helium')).toBeNull()
  fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'Update text and live models' } })
  fireEvent.click(screen.getByText('Validate changes'))
  await screen.findByText('Confirm and publish')
  fireEvent.change(screen.getByLabelText('Voice billing fallback model'), { target: { value: 'gemini-3.8-live' } })
  expect(screen.queryByText('Confirm and publish')).toBeNull()
  fireEvent.click(screen.getByText('Validate changes'))
  expect(await screen.findByLabelText('Proposed routes')).toHaveTextContent('Voice billing · gemini-live-1 → gemini-3.8-live')
  fireEvent.click(screen.getByText('Confirm and publish'))
  await screen.findByText(/Version 2 accepted/)
  expect(calls.find(c => c.path.endsWith('/publish'))?.body).toMatchObject({ routes: proposed, expected_version: 1 })
})

test('a missing model allowlist blocks publication and leaves the emergency pause available', async () => {
  fakeApi([...SIGNED_IN, developer, ok('GET', '/v1/platform/ai/overview', {
    tasks: 1, consumed: 0, reserved: 1, policy: { ...policy, enabled: true, model_options: {} },
  })])
  renderApp('/platform/ai?tab=limits')
  await screen.findByText(/Model routing is unavailable/)
  fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'Missing configuration' } })
  expect(screen.getByText('Validate changes')).toBeDisabled()
  expect(screen.getByText('Stop AI for all shops')).toBeEnabled()
})
