import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { Job } from '../../permissions'
import { SIGNED_IN, answerConfirm, fakeApi, ok, renderApp, type Route } from '../../test-utils'

afterEach(() => vi.unstubAllGlobals())
const ALL: Job[] = ['billing', 'items', 'purchases', 'returns', 'expenses', 'reports']
const member = (user_id: string, full_name: string | null, role: string, permissions: Job[] = ALL) => ({ user_id, email: `${user_id}@gmail.com`, full_name, role, permissions, created_at: '2026-10-04T06:00:00Z' })
const PEOPLE = [member('u1', 'Asha', 'owner'), member('meena', 'Meena Shah', 'admin'), member('imran', 'Imran Khan', 'staff', ['billing', 'items'])]
const INVITE = { id: 'i1', email: 'ravi@gmail.com', role: 'staff', permissions: ['billing'], created_at: '2026-12-20T06:00:00Z' }
const base = '/v1/shops/s1'
function setup({ role = 'owner', people = PEOPLE, invites = [INVITE] as object[], routes = [] as Route[] } = {}) {
  const calls = fakeApi([...routes, ...SIGNED_IN, ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role, permissions: ALL }]), ok('GET', `${base}/members`, people), ok('GET', `${base}/invites`, invites)])
  renderApp('/team')
  return calls
}
const open = async (name: RegExp) => userEvent.click(await screen.findByRole('button', { name }))
const sent = (calls: ReturnType<typeof fakeApi>, method: string) => calls.filter(c => c.method === method && c.path.startsWith(base)).map(c => [c.path, c.body])

test('people are listed by role, with those still to join', async () => {
  setup()
  expect(await screen.findByText('3 people')).toBeVisible()
  expect(await screen.findByText('1 more waiting to join')).toBeVisible()
  expect(screen.getByText('Asha (you)')).toBeVisible()
  // The owner's own row does not open.
  expect(screen.queryByRole('button', { name: /Asha \(you\)/ })).toBeNull()
  expect(screen.getByRole('button', { name: /Meena Shah/ })).toBeVisible()
  expect(screen.getByText(/^Staff · sent/)).toBeVisible()
})

test('the owner ticks jobs and saves them', async () => {
  const calls = setup({ routes: [ok('PATCH', `${base}/members/imran`, { status: 'ok' })] })
  await open(/Imran Khan/)
  const panel = screen.getByRole('complementary', { name: 'Imran Khan' })
  expect(within(panel).getByRole('checkbox', { name: 'Billing' })).toBeChecked()
  expect(within(panel).getByRole('checkbox', { name: 'Reports' })).not.toBeChecked()
  expect(within(panel).queryByRole('button', { name: 'Save' })).toBeNull()
  await userEvent.click(within(panel).getByRole('checkbox', { name: 'Reports' }))
  await userEvent.click(within(panel).getByRole('checkbox', { name: 'Items and stock' }))
  await userEvent.click(within(panel).getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved what Imran Khan can do')).toBeVisible()
  expect(sent(calls, 'PATCH')).toEqual([[`${base}/members/imran`, { permissions: ['billing', 'reports'] }]])
})

test('Allow all ticks everything and Undo puts it back', async () => {
  const calls = setup()
  await open(/Imran Khan/)
  await userEvent.click(screen.getByRole('button', { name: 'Allow all' }))
  for (const box of screen.getAllByRole('checkbox')) expect(box).toBeChecked()
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(screen.getByRole('checkbox', { name: 'Reports' })).not.toBeChecked()
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  expect(sent(calls, 'PATCH')).toEqual([])
})

test('a failed save keeps the ticks and says why', async () => {
  setup({ routes: [ok('PATCH', `${base}/members/imran`, { error: { code: 'member_locked', message: 'Please try later' } }, 409)] })
  await open(/Imran Khan/)
  await userEvent.click(screen.getByRole('checkbox', { name: 'Reports' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Please try later')
  expect(screen.getByRole('checkbox', { name: 'Reports' })).toBeChecked()
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
})

test('opening someone else asks before dropping ticks that are not saved', async () => {
  setup()
  await open(/Imran Khan/)
  await userEvent.click(screen.getByRole('checkbox', { name: 'Reports' }))
  await open(/Meena Shah/)
  await answerConfirm('Discard changes?', 'Keep editing')
  expect(screen.getByRole('checkbox', { name: 'Reports' })).toBeChecked()
  await open(/Meena Shah/)
  await answerConfirm('Discard changes?', 'Discard')
  expect(await screen.findByRole('complementary', { name: 'Meena Shah' })).toBeVisible()
})

test('roles and removal ask first', async () => {
  const calls = setup({ routes: [ok('PATCH', /members/, { status: 'ok' }), ok('DELETE', `${base}/members/imran`, undefined, 204)] })
  await open(/Imran Khan/)
  await userEvent.click(screen.getByRole('button', { name: 'Make admin' }))
  await answerConfirm('Make Imran Khan an admin?', 'Make admin')
  expect(await screen.findByText('Imran Khan is now Admin')).toBeVisible()
  await open(/Meena Shah/)
  await userEvent.click(screen.getByRole('button', { name: 'Make staff' }))
  expect(await answerConfirm('Make Meena Shah staff?', 'Make staff')).toContain('They can then only make bills')
  await waitFor(() => expect(sent(calls, 'PATCH')).toEqual([[`${base}/members/imran`, { role: 'admin' }], [`${base}/members/meena`, { role: 'staff', permissions: ['billing'] }]]))
  await open(/Imran Khan/)
  await userEvent.click(screen.getByRole('button', { name: 'Remove from shop' }))
  await answerConfirm('Remove Imran Khan?', 'Cancel')
  expect(sent(calls, 'DELETE')).toEqual([])
  await userEvent.click(screen.getByRole('button', { name: 'Remove from shop' }))
  await answerConfirm('Remove Imran Khan?', 'Remove from shop')
  expect(await screen.findByText('Imran Khan removed')).toBeVisible()
  expect(screen.queryByRole('complementary', { name: 'Imran Khan' })).toBeNull()
})

test('the owner invites staff with the jobs ticked', async () => {
  const calls = setup({ routes: [ok('POST', `${base}/invites`, INVITE, 201)] })
  await userEvent.click(await screen.findByRole('button', { name: 'Add staff' }))
  const dialog = screen.getByRole('dialog', { name: 'Add staff' })
  await userEvent.type(within(dialog).getByLabelText('Gmail address'), 'sunil')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }))
  expect(within(dialog).getByText('Enter a full email address, such as name@gmail.com')).toBeVisible()
  await userEvent.type(within(dialog).getByLabelText('Gmail address'), '@Gmail.com')
  await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Returns' }))
  await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }))
  expect(await screen.findByText('Invitation saved for sunil@gmail.com')).toBeVisible()
  expect(sent(calls, 'POST')).toEqual([[`${base}/invites`, { email: 'sunil@gmail.com', role: 'staff', permissions: ['billing', 'returns'] }]])
})

test('an invitation is cancelled only after asking', async () => {
  const calls = setup({ routes: [ok('DELETE', `${base}/invites/i1`, undefined, 204)] })
  await open(/Cancel the invitation for ravi/)
  await answerConfirm('Cancel this invite?', 'Keep invite')
  expect(sent(calls, 'DELETE')).toEqual([])
  await open(/Cancel the invitation for ravi/)
  await answerConfirm('Cancel this invite?', 'Cancel invite')
  expect(await screen.findByText('Invitation cancelled')).toBeVisible()
})

test('an admin sees what staff do, may remove them and invites for billing only', async () => {
  const calls = setup({ role: 'admin', people: [member('boss', 'Boss', 'owner'), member('u1', 'Asha', 'admin'), PEOPLE[1]!, PEOPLE[2]!], routes: [ok('POST', `${base}/invites`, INVITE, 201)] })
  await open(/Imran Khan/)
  for (const box of screen.getAllByRole('checkbox')) expect(box).toBeDisabled()
  expect(screen.getByText(/Only the owner can allow more/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Allow all' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Make admin' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Remove from shop' })).toBeEnabled()
  // Other admins belong to the owner.
  expect(screen.queryByRole('button', { name: /Meena Shah/ })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Add staff' }))
  const dialog = screen.getByRole('dialog', { name: 'Add staff' })
  expect(within(dialog).getAllByRole('checkbox')).toHaveLength(1)
  await userEvent.type(within(dialog).getByLabelText('Gmail address'), 'sunil@gmail.com')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }))
  await waitFor(() => expect(sent(calls, 'POST')).toEqual([[`${base}/invites`, { email: 'sunil@gmail.com', role: 'staff' }]]))
})

test('Who can do what shows every person against every job and opens them', async () => {
  setup()
  await userEvent.click(await screen.findByRole('radio', { name: 'Who can do what' }))
  const row = await screen.findByRole('row', { name: /Imran Khan/ })
  expect(within(row).getAllByRole('cell').map(c => c.textContent)).toEqual(['Yes', 'Yes', '–No', '–No', '–No', '–No'])
  expect(within(screen.getByRole('row', { name: /Meena Shah/ })).getAllByText('Yes')).toHaveLength(6)
  await userEvent.click(within(row).getByRole('button', { name: /Imran Khan/ }))
  expect(screen.getByRole('complementary', { name: 'Imran Khan' })).toBeVisible()
})

test('a shop with no staff says what to do', async () => {
  setup({ people: [PEOPLE[0]!], invites: [] })
  expect(await screen.findByText('No staff yet. Add the people who make bills in your shop.')).toBeVisible()
  expect(screen.getByText('1 person')).toBeVisible()
})

test('people and invitations fail and retry apart from each other', async () => {
  const calls = setup({ routes: [ok('GET', `${base}/invites`, { error: { message: 'Unavailable' } }, 500)] })
  const retry = await screen.findByRole('button', { name: 'Retry invitations' })
  expect(screen.getByRole('button', { name: /Imran Khan/ })).toBeVisible()
  const before = calls.filter(c => c.path === `${base}/invites`).length
  await userEvent.click(retry)
  await waitFor(() => expect(calls.filter(c => c.path === `${base}/invites`).length).toBeGreaterThan(before))
})

test('a save that ends after someone else is opened keeps the ticks made for them', async () => {
  const people = [...PEOPLE, member('ravi', 'Ravi Das', 'staff', ['billing'])]
  setup({ people, routes: [ok('PATCH', `${base}/members/imran`, { status: 'ok' })] })
  await open(/Imran Khan/)
  await userEvent.click(screen.getByRole('checkbox', { name: 'Reports' }))
  const answer = globalThis.fetch
  let finish = () => {}
  const held = new Promise<void>(resolve => { finish = resolve })
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => { if (init.method === 'PATCH') await held; return answer(path, init) })
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await open(/Ravi Das/)
  await answerConfirm('Discard changes?', 'Discard')
  const panel = await screen.findByRole('complementary', { name: 'Ravi Das' })
  await userEvent.click(within(panel).getByRole('checkbox', { name: 'Expenses' }))
  finish()
  expect(await screen.findByText('Saved what Imran Khan can do')).toBeVisible()
  await new Promise(resolve => setTimeout(resolve, 50))
  expect(within(panel).getByRole('checkbox', { name: 'Expenses' })).toBeChecked()
  expect(within(panel).getByRole('button', { name: 'Save' })).toBeEnabled()
})
