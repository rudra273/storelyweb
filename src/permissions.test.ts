import { expect, test } from 'vitest'
import { visibleGroups } from './navigation'
import { accessKey, can, JOBS, jobsOf, type Capability, type Job } from './permissions'

const ALL: Capability[] = [
  'products.view', 'products.edit', 'products.bulk', 'products.import', 'products.export', 'costs.view', 'customers.view', 'customers.edit',
  'suppliers.manage', 'purchases.manage', 'billing.view', 'billing.create', 'billing.return', 'billing.edit', 'billing.custom',
  'expenses.view', 'expenses.manage', 'reports.view', 'reports.suppliers', 'team.manage', 'shop.settings', 'shop.events',
]
const LOOK: Capability[] = ['products.view', 'customers.view', 'billing.view']
const staff = (...permissions: Job[]) => ({ role: 'staff', permissions })
/** What these jobs add to looking things up. */
const adds = (...jobs: Job[]) => ALL.filter(c => can(staff(...jobs), c) && !LOOK.includes(c))

test('each job opens its own part, and nothing more', () => {
  expect(ALL.filter(c => can(staff(), c))).toEqual(LOOK)
  expect(adds('billing')).toEqual(['billing.create'])
  expect(adds('items')).toEqual(['products.edit'])
  expect(adds('purchases')).toEqual(['products.import', 'costs.view', 'suppliers.manage', 'purchases.manage'])
  expect(adds('returns')).toEqual(['billing.return'])
  expect(adds('expenses')).toEqual(['expenses.view', 'expenses.manage'])
  expect(adds('reports')).toEqual(['products.export', 'costs.view', 'expenses.view', 'reports.view'])
})

test('work that needs the cost price takes Items and a job that sees costs', () => {
  expect(adds('items', 'reports')).toContain('products.bulk')
  expect(adds('items', 'purchases')).toEqual(expect.arrayContaining(['products.bulk', 'products.import', 'products.export']))
  expect(adds('purchases', 'reports')).toContain('reports.suppliers')
})

test('staff with every job still cannot do what belongs to the owner and admins', () => {
  expect(ALL.filter(c => !can(staff(...JOBS), c))).toEqual(['customers.edit', 'billing.edit', 'billing.custom', 'team.manage', 'shop.settings', 'shop.events'])
})

test('staff of a server from before jobs can bill', () => {
  expect(jobsOf({ role: 'staff' })).toEqual(['billing'])
  expect(jobsOf({ role: 'staff', permissions: [] })).toEqual([])
})

test('owner and admin have the same screens', () => {
  for (const role of ['owner', 'admin']) expect(ALL.filter(c => can({ role, permissions: [] }, c))).toEqual(ALL)
})

test('an unknown, empty or tampered role gets nothing', () => {
  for (const role of ['', 'superuser', 'OWNER', 'owner ']) expect(ALL.filter(c => can({ role, permissions: [...JOBS] }, c))).toEqual([])
  for (const who of [null, undefined]) expect(ALL.filter(c => can(who, c))).toEqual([])
})

test('a change of jobs changes the key that kept data hangs on', () => {
  expect(accessKey(staff('billing'))).not.toBe(accessKey(staff('billing', 'reports')))
  expect(accessKey(staff('reports', 'billing'))).toBe(accessKey(staff('billing', 'reports')))
})

test('the menu follows the jobs', () => {
  const labels = (...jobs: Job[]) => visibleGroups(staff(...jobs), true).flatMap(g => g.items.map(i => i.label))
  expect(labels('billing')).toEqual(['Dashboard', 'Bills', 'Parties', 'Items', 'Subscription'])
  expect(labels('purchases')).toEqual(['Dashboard', 'Bills', 'Parties', 'Items', 'Purchases', 'Subscription'])
  expect(labels('reports')).toEqual(['Dashboard', 'Bills', 'Parties', 'Items', 'Expenses', 'Reports', 'Subscription'])
})

test('owners see every group, and a shop without access only the dashboard and subscription', () => {
  const owner = { role: 'owner' }
  expect(visibleGroups(owner, true).map(g => g.label)).toEqual(['Overview', 'Sales', 'Stock', 'Business', 'Shop'])
  expect(visibleGroups(owner, false).flatMap(g => g.items.map(i => i.label))).toEqual(['Dashboard', 'Subscription'])
  expect(visibleGroups(owner, false, true).flatMap(g => g.items.map(i => i.label))).not.toContain('Storely AI')
  expect(visibleGroups(null, true).flatMap(g => g.items.map(i => i.label))).toEqual(['Dashboard', 'Subscription'])
})
