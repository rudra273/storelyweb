import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp, shopMenu } from '../../test-utils'

afterEach(() => vi.unstubAllGlobals())
const SHOPS = (...shops: { shop_id: string; name: string; role: string }[]) => ok('GET', '/v1/shops', shops)
const OWNER = SHOPS({ shop_id: 's1', name: 'Asha Stores', role: 'owner' })
const nav = () => screen.getByRole('navigation', { name: 'Main' })

test('destinations are grouped by task and New bill is one click from anywhere', async () => {
  fakeApi([...SIGNED_IN, OWNER])
  renderApp('/parties')
  await screen.findByRole('navigation', { name: 'Main' })
  for (const group of ['Sales', 'Stock', 'Business', 'Shop']) expect(within(nav()).getByRole('group', { name: group })).toBeInTheDocument()
  expect(screen.getAllByRole('link', { name: 'Create bill' })[0]).toHaveAttribute('href', '/billing/new')
  expect(within(nav()).getByRole('link', { name: 'Parties' })).toHaveAttribute('aria-current', 'page')
  expect(document.title).toBe('Parties · Storely')
})

test('every group is always open: section labels are plain labels, not toggles', async () => {
  fakeApi([...SIGNED_IN, OWNER])
  renderApp('/products')
  await screen.findByRole('navigation', { name: 'Main' })
  expect(within(nav()).queryByRole('button', { name: 'Business' })).not.toBeInTheDocument()
  expect(within(within(nav()).getByRole('group', { name: 'Business' })).getByRole('link', { name: 'Expenses' })).toHaveAttribute('href', '/expenses')
})

test('the sidebar can be made compact; every destination keeps its name', async () => {
  fakeApi([...SIGNED_IN, OWNER])
  renderApp('/')
  const toggle = await screen.findByRole('button', { name: 'Collapse sidebar' })
  await userEvent.click(toggle)
  expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-pressed', 'true')
  expect(localStorage.getItem('storely.sidebar.compact')).toBe('true')
  expect(within(nav()).getByRole('link', { name: 'Items' })).toHaveAttribute('title', 'Items')
})

test('the account menu holds profile, appearance and sign out, and closes on Escape', async () => {
  fakeApi([...SIGNED_IN, OWNER])
  renderApp('/')
  const account = await screen.findByRole('button', { name: /Asha|a@b\.c/ })
  expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  await userEvent.click(account)
  const menu = screen.getByRole('group', { name: 'Account menu' })
  expect(within(menu).getByRole('link', { name: 'Account settings' })).toHaveAttribute('href', '/account')
  expect(within(menu).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy')
  expect(within(menu).getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms')
  expect(within(menu).getByLabelText('Appearance')).toBeInTheDocument()
  expect(within(menu).getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('group', { name: 'Account menu' })).not.toBeInTheDocument())
})

test('two shops with one name can be told apart in the switcher', async () => {
  fakeApi([...SIGNED_IN, SHOPS({ shop_id: 'aaaa-1111', name: 'abcd', role: 'owner' }, { shop_id: 'bbbb-2222', name: 'abcd', role: 'owner' }, { shop_id: 'cccc-3333', name: 'Other', role: 'owner' })])
  renderApp('/')
  const toggle = await shopMenu('Shop: abcd · 1111')
  await userEvent.click(toggle)
  const panel = screen.getByRole('group', { name: 'Your shops' })
  expect(within(panel).getAllByRole('button')[0]).toHaveFocus()
  expect(within(panel).getAllByRole('button').map(o => o.textContent)).toEqual(['abcd · 1111', 'abcd · 2222', 'Other'])
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('group', { name: 'Your shops' })).not.toBeInTheDocument()
  expect(toggle).toHaveFocus()
})

test('the skip link leads to a main area that can take focus', async () => {
  fakeApi([...SIGNED_IN, OWNER])
  renderApp('/parties')
  const skip = await screen.findByRole('link', { name: 'Skip to content' })
  expect(skip).toHaveAttribute('href', '#main-content')
  expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
  expect(screen.getByRole('main')).toHaveAttribute('tabindex', '-1')
})
