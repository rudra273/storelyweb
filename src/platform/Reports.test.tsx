import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, ok, renderApp } from '../test-utils'
import { ADMIN, aiUsage, appControl, auditItem, health, list, usage } from './testData'

afterEach(() => vi.unstubAllGlobals())
const policy = { enabled: true, version: 7, provider: 'gemini', daily_trials: 1, max_turns: 10, available: true, quotas: {}, routes: {}, model_options: {} }
const overview = ok('GET', '/v1/platform/ai/overview', { tasks: 1, consumed: 0, reserved: 0, policy })
const stat = async (name: string) => (await screen.findAllByRole('heading', { name }))[0]!.closest('div')!
async function answer(title: string, button: string, reason = 'Because') {
  const box = await screen.findByRole('dialog', { name: title })
  await userEvent.type(within(box).getByLabelText('Reason'), reason)
  await userEvent.click(within(box).getByRole('button', { name: button }))
  return box
}

describe('Usage', () => {
  it('explains days that were not counted and weeks that are too recent', async () => {
    fakeApi([...ADMIN, ok('GET', '/v1/platform/usage?days=30', usage)])
    renderApp('/platform/usage')
    expect(await screen.findByText(/Counting since 20 Oct 2026/)).toHaveTextContent('not because nobody came')
    expect(await stat('Set up their shop')).toHaveTextContent('65%13 of 20 new accounts')
    expect(screen.getByRole('row', { name: '19 Oct 2026 4 2 · 50% Too early' })).toBeInTheDocument()
  })
  it('is calm before anything was counted', async () => {
    fakeApi([...ADMIN, ok('GET', '/v1/platform/usage?days=30', { ...usage, recorded_from: null, daily: usage.daily.map(d => ({ ...d, people: 0, android: 0, web: 0, shops: 0 })), retention: [], versions: [], setup: { new_accounts: 0, made_first_bill_7d: 0 } })])
    renderApp('/platform/usage')
    expect(await screen.findByText(/Counting has not started/)).toBeInTheDocument()
    expect(screen.getByText('Nobody counted yet.')).toBeInTheDocument()
    expect(await stat('Set up their shop')).toHaveTextContent('—')
  })
})

describe('Health', () => {
  it('adds up problems and names where they happened', async () => {
    fakeApi([...ADMIN, ok('GET', '/v1/platform/health?days=7', health)])
    renderApp('/platform/health?days=7')
    expect(await stat('Server errors')).toHaveTextContent('5In 7 days')
    expect(await stat('Emails that failed')).toHaveTextContent('7Of 77')
    expect(screen.getByText('/v1/shops/{shop_id}/sync')).toBeInTheDocument()
    expect(screen.getByText('50 MB')).toBeInTheDocument()
    expect(screen.getByText('No refused changes in this period.')).toBeInTheDocument()
  })
})

describe('Storely AI', () => {
  const page = [...ADMIN, overview, ok('GET', /ai\/usage\?/, aiUsage)]
  it('shows uses, a cost that is only partly known, and Unknown for a model without tokens', async () => {
    fakeApi(page)
    renderApp('/platform/ai')
    expect(await stat('AI uses')).toHaveTextContent('120▲ 20% more from the 30 days before')
    expect(await stat('Estimated cost')).toHaveTextContent('At least ₹12.40Some prices or token counts are missing')
    expect(screen.getByText(/Spent today: at least ₹4.10/)).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /gemini-3.8-live/ })).getByText('Unknown')).toBeInTheDocument()
    expect(screen.getByRole('meter', { name: 'Voice minutes' })).toHaveAttribute('aria-valuetext', '1 of 60')
    expect(screen.queryByText('₹0')).not.toBeInTheDocument()
  })
  it('says Unknown, not zero, when nothing about the cost is known', async () => {
    fakeApi([...ADMIN, overview, ok('GET', /ai\/usage\?/, { ...aiUsage, cost: '0.00', budget: { ...aiUsage.budget, spent_today: '0.00' } })])
    renderApp('/platform/ai')
    expect(await stat('Estimated cost')).toHaveTextContent('Unknown')
    expect(screen.getByText(/Spent today: Unknown/)).toBeInTheDocument()
  })
  it('stops AI for everyone with a reason', async () => {
    const calls = fakeApi([...page, ok('POST', '/v1/platform/ai/stop', policy)])
    renderApp('/platform/ai')
    await userEvent.click(await screen.findByRole('button', { name: 'Stop AI' }))
    await answer('Stop Storely AI for all shops?', 'Stop AI')
    await waitFor(() => expect(calls.find(c => c.path.endsWith('/ai/stop'))?.body).toEqual({ expected_version: 7, request_key: expect.any(String), reason: 'Because' }))
  })
  it('turns AI on again with the same settings', async () => {
    const calls = fakeApi([...ADMIN, ok('GET', '/v1/platform/ai/overview', { tasks: 0, consumed: 0, reserved: 0, policy: { ...policy, enabled: false } }), ok('GET', /ai\/usage\?/, aiUsage), ok('POST', '/v1/platform/ai/policy/publish', policy)])
    renderApp('/platform/ai')
    await userEvent.click(await screen.findByRole('button', { name: 'Turn AI on' }))
    await answer('Turn Storely AI on?', 'Turn on')
    await waitFor(() => expect(calls.find(c => c.path.endsWith('/publish'))?.body).toMatchObject({ enabled: true, expected_version: 7, max_turns: 10 }))
  })
  it('sets and removes the daily money limit', async () => {
    const calls = fakeApi([...page, ok('PUT', '/v1/platform/ai/budget', {})])
    renderApp('/platform/ai')
    await userEvent.click(await screen.findByRole('button', { name: 'Set a money limit' }))
    const field = screen.getByLabelText('Limit for one day (₹)')
    fireEvent.change(field, { target: { value: '0' } })
    expect(screen.getByText('Enter an amount above 0, like 500.')).toBeInTheDocument()
    fireEvent.change(field, { target: { value: '500' } })
    await answer('Daily money limit for AI', 'Save limit')
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ daily_limit: '500', reason: 'Because', expected_revision: 2 }))
  })
  it('asks for both prices of a model and leaves out models without one', async () => {
    const calls = fakeApi([...page, ok('GET', '/v1/platform/ai/prices', { prices: [{ model: 'gemini-3.5-flash-lite', input_per_million: '8.50', output_per_million: '34' }], revision: 5 }), ok('PUT', '/v1/platform/ai/prices', {})])
    renderApp('/platform/ai')
    await userEvent.click(await screen.findByRole('button', { name: 'Edit prices' }))
    const live = await screen.findByLabelText('gemini-3.8-live, tokens in')
    fireEvent.change(live, { target: { value: '20' } })
    expect(screen.getByText(/Enter both prices/)).toBeInTheDocument()
    fireEvent.change(live, { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('gemini-3.5-flash-lite, tokens in'), { target: { value: '9' } })
    await answer('AI prices', 'Save prices')
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ prices: [{ model: 'gemini-3.5-flash-lite', input_per_million: '9', output_per_million: '34' }], reason: 'Because', expected_revision: 5 }))
  })
  it('lists shops by use', async () => {
    fakeApi([...page, ok('GET', /ai\/shops\?/, list([{ shop_id: 's-1', name: 'Asha Store', plan: 'premium', analyst: 1, biller: 5, stocker: 0, failed: 1, total: 6 }]))])
    renderApp('/platform/ai?tab=shops')
    expect(await screen.findByRole('row', { name: /Asha Store Premium 1 5 0 1 6/ })).toBeInTheDocument()
  })
  it('brings back the previous settings', async () => {
    const full = { ...policy, quotas: { free_questions: 5, premium_questions: 20, all_questions: 200, free_pool: 140, free_voice: 3, premium_voice: 10, all_voice: 30, free_seconds: 120, premium_seconds: 600, all_seconds: 3600, free_reads: 1, premium_reads: 20, all_reads: 200 } }
    const calls = fakeApi([...ADMIN, ok('GET', '/v1/platform/ai/overview', { tasks: 0, consumed: 0, reserved: 0, policy: full }), ok('POST', '/v1/platform/ai/rollback', full)])
    renderApp('/platform/ai?tab=limits')
    await userEvent.click(await screen.findByRole('button', { name: 'Bring back previous settings' }))
    await answer('Bring back the previous settings?', 'Bring back')
    await waitFor(() => expect(calls.find(c => c.path.endsWith('/rollback'))?.body).toEqual({ expected_version: 7, request_key: expect.any(String), reason: 'Because' }))
  })
})

describe('App control', () => {
  it('previews, checks and publishes an update message', async () => {
    const user = userEvent.setup()
    const calls = fakeApi([...ADMIN, ok('GET', '/v1/platform/app-control', appControl), ok('PUT', '/v1/platform/app-control', appControl)])
    renderApp('/platform/app')
    const publish = await screen.findByRole('button', { name: 'Publish' })
    expect(publish).toBeDisabled()
    await user.click(screen.getByRole('radio', { name: 'Must update' }))
    expect(screen.getByRole('alert')).toHaveTextContent('oldest version you still allow')
    fireEvent.change(screen.getByLabelText('Oldest version allowed'), { target: { value: '1.1' } })
    expect(screen.getByRole('alert')).toHaveTextContent('versions like 1.1.0')
    fireEvent.change(screen.getByLabelText('Oldest version allowed'), { target: { value: '1.1.0' } })
    expect(screen.getByRole('img', { name: /Phone preview/ })).toHaveTextContent('Please update Storely')
    await user.click(publish)
    await answer('Publish to the app?', 'Publish')
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ latest_version: '1.1.0', min_version: '1.1.0', mode: 'must', message_en: 'New things are ready.', message_hi: '', notice_en: '', notice_hi: '', maintenance: false, reason: 'Because', expected_revision: 4 }))
  })
})

describe('Audit', () => {
  it('shows every change with before and after, and filters it', async () => {
    const calls = fakeApi([...ADMIN, ok('GET', /platform\/audit/, (path: string) => path.includes('shop_id') ? list([], { actions: [] }) : list([auditItem, { ...auditItem, id: 'p2', actor_email: null, action: 'ai_stopped', target: null, changes: [] }], { actions: ['ai_stopped', 'subscription_changed'] }))])
    renderApp('/platform/audit')
    const first = (await screen.findByRole('link', { name: 'asha@example.com' })).closest('tr')!
    expect(first).toHaveTextContent('Status: expired → active')
    expect(screen.getByText('All of Storely')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('What'), 'AI stopped')
    await waitFor(() => expect(calls.some(c => c.path.includes('action=ai_stopped'))).toBe(true))
    fireEvent.change(screen.getByLabelText('Shop ID'), { target: { value: 's-1' } })
    expect(await screen.findByText('No changes found')).toBeInTheDocument()
    expect(calls.every(c => c.method === 'GET' || c.path === '/v1/auth/refresh')).toBe(true)
  })
})
