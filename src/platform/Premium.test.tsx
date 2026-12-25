import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeApi, ok, renderApp } from '../test-utils'
import { ADMIN, list, premium, stamp } from './testData'

afterEach(() => vi.unstubAllGlobals())
const request = { id: 'r1', local_shop_id: 'shop-12345678', shop_name: 'Asha Store', contact_name: 'Asha', phone: '+919876543210', consent_at: stamp, status: 'pending', revision: 2, created_at: stamp, updated_at: stamp, starts_at: null, ends_at: null, approved_email: null, channel: 'android', request_kind: 'existing_android', requested_email: 'asha@example.com' }
const payment = { id: 'p1', user_id: 'u-9', name: 'Asha Rao', email: 'asha@example.com', amount: '499.50', method: 'upi', paid_on: '2026-10-02', period_start: '2026-10-02', period_end: '2026-10-31', reference: 'T1', reason: 'October', created_at: stamp, voided_at: null, void_reason: null }
const page = (requests: unknown[] = [], paid: unknown[] = []) => [...ADMIN, ok('GET', /platform\/premium\?/, premium), ok('GET', /premium-requests\?/, requests), ok('GET', /platform\/payments\?/, list(paid))]

describe('Premium', () => {
  it('shows income, endings and requests', async () => {
    const calls = fakeApi(page([request]))
    renderApp('/platform/premium?ending=7')
    expect(await screen.findByText('₹1,497')).toBeInTheDocument()
    expect(screen.getByText(/₹499.50 last month/)).toBeInTheDocument()
    expect(screen.getByText('4 days left')).toBeInTheDocument()
    expect(await screen.findByText(/Phone · existing business · asha@example.com/)).toBeInTheDocument()
    expect(calls.some(c => c.path === '/v1/platform/premium?ending_days=7')).toBe(true)
  })
  it('approves for the person who asked, without a reason', async () => {
    const user = userEvent.setup()
    const calls = fakeApi([...page([request]), ok('PUT', '/v1/platform/premium-requests/r1', { ...request, status: 'activated' })])
    renderApp('/platform/premium')
    await user.click(await screen.findByRole('button', { name: 'Review Asha Store' }))
    const box = screen.getByRole('dialog')
    await user.selectOptions(within(box).getByLabelText('Decision'), 'approved')
    expect(within(box).getByText(/Premium goes to:/)).toHaveTextContent('Premium goes to: asha@example.com')
    await user.click(within(box).getByRole('button', { name: 'Save review' }))
    expect(await screen.findByText('Premium is on for the account of Asha Store.')).toBeInTheDocument()
    const body = calls.find(c => c.method === 'PUT')?.body as Record<string, unknown>
    expect(body).toMatchObject({ status: 'approved', expected_revision: 2 })
    expect(body).not.toHaveProperty('reason')
    expect(body).not.toHaveProperty('approved_email')
    expect(body.starts_at && body.ends_at).toBeTruthy()
  })
  it('sends the review reason when one is typed', async () => {
    const user = userEvent.setup()
    const calls = fakeApi([...page([{ ...request, channel: 'web', request_kind: 'new_cloud' }]), ok('PUT', '/v1/platform/premium-requests/r1', { ...request, status: 'rejected' })])
    renderApp('/platform/premium')
    expect(await screen.findByText(/Web · new web shop/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Review Asha Store' }))
    const box = screen.getByRole('dialog')
    await user.selectOptions(within(box).getByLabelText('Decision'), 'rejected')
    await user.type(within(box).getByLabelText('Reason (optional)'), '  Not reachable  ')
    await user.click(within(box).getByRole('button', { name: 'Save review' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ status: 'rejected', expected_revision: 2, reason: 'Not reachable' }))
  })
  it('says when nothing is waiting and shows other requests', async () => {
    const calls = fakeApi(page())
    renderApp('/platform/premium')
    expect(await screen.findByText('No requests waiting.')).toBeInTheDocument()
    expect(await screen.findByText('No payments recorded.')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'activated')
    await waitFor(() => expect(calls.some(c => c.path.includes('status=activated'))).toBe(true))
  })
  it('records a payment once: a repeat after a lost answer reuses the same key', async () => {
    const user = userEvent.setup()
    let tries = 0
    const calls = fakeApi([...page(), ok('GET', /platform\/search/, { users: [{ user_id: 'u-9', name: 'Asha Rao', email: 'asha@example.com' }], shops: [] }), ok('POST', '/v1/platform/payments', () => { if (!tries++) throw new Error('lost'); return payment })])
    renderApp('/platform/premium')
    await user.click(await screen.findByRole('button', { name: 'Record payment' }))
    await user.type(screen.getByLabelText('Who paid?'), 'asha')
    await user.click(await screen.findByRole('button', { name: /Asha Rao · asha@example.com/ }))
    const box = screen.getByRole('dialog', { name: 'Record payment from Asha Rao' })
    const save = within(box).getByRole('button', { name: 'Save payment' })
    await user.type(within(box).getByLabelText('Reason'), 'October')
    await user.type(within(box).getByLabelText('Amount (₹)'), '49x')
    expect(save).toBeDisabled()
    fireEvent.change(within(box).getByLabelText('Amount (₹)'), { target: { value: '499.50' } })
    await user.click(save)
    expect(await within(box).findByRole('alert')).toHaveTextContent('Cannot reach the server')
    await user.click(save)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const sent = calls.filter(c => c.method === 'POST' && c.path === '/v1/platform/payments').map(c => c.body as Record<string, unknown>)
    expect(sent).toHaveLength(2)
    expect(sent[0]).toMatchObject({ user_id: 'u-9', amount: '499.50', method: 'upi', reason: 'October' })
    expect(sent[0]).not.toHaveProperty('reference')
    expect(sent[1]!.idempotency_key).toBe(sent[0]!.idempotency_key)
  })
  it('cancels a payment entry with a reason and keeps cancelled ones in the list', async () => {
    const user = userEvent.setup()
    const calls = fakeApi([...page([], [payment, { ...payment, id: 'p2', amount: '99', voided_at: stamp, void_reason: 'Typed twice' }]), ok('POST', '/v1/platform/payments/p1/void', payment)])
    renderApp('/platform/premium')
    expect(await screen.findByText('Cancelled: Typed twice')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Cancel payment of ₹499.50/ }))
    const box = screen.getByRole('dialog')
    await user.type(within(box).getByLabelText('Reason'), 'Wrong person')
    await user.click(within(box).getByRole('button', { name: 'Cancel entry' }))
    await waitFor(() => expect(calls.find(c => c.path.endsWith('/void'))?.body).toEqual({ reason: 'Wrong person' }))
  })
})
