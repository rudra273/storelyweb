import type { Role, Shop } from './api/types'

/** What an owner may let a staff member do, one tick each on the Staff page. In the order they are listed. */
export type Job = Shop['permissions'][number]
export const JOBS: readonly Job[] = ['billing', 'items', 'purchases', 'returns', 'expenses', 'reports']
/** What new staff may do, and all staff on a server from before jobs. */
export const USUAL_JOBS: readonly Job[] = ['billing']

/** A person in a shop: their role there and, for staff, the jobs the owner ticked. */
export interface Access { role: string; permissions?: readonly Job[] | null }

/**
 * What a person may see and do on the web. This only decides what the screens show; the
 * server enforces the same rules on every request, so hiding a menu item is convenience
 * and never the protection.
 */
export type Capability =
  | 'products.view'
  | 'products.edit'
  | 'products.bulk'
  | 'products.import'
  | 'products.export'
  | 'costs.view'
  | 'customers.view'
  | 'customers.edit'
  | 'suppliers.manage'
  | 'purchases.manage'
  | 'billing.view'
  | 'billing.create'
  | 'billing.return'
  | 'billing.edit'
  | 'billing.custom'
  | 'expenses.view'
  | 'expenses.manage'
  | 'reports.view'
  | 'reports.suppliers'
  | 'team.manage'
  | 'shop.settings'
  | 'shop.events'

type Has = (job: Job) => boolean
/** Cost prices, suppliers and profit belong to those who enter purchases or read reports. */
const seesCost = (has: Has) => has('purchases') || has('reports')

/** Which jobs open what for staff. What is not here stays with the owner and admins. */
const STAFF: Partial<Record<Capability, (has: Has) => boolean>> = {
  'products.view': () => true,
  'products.edit': has => has('items'),
  // These show or need the cost price.
  'products.bulk': has => has('items') && seesCost(has),
  'products.import': has => (has('items') || has('purchases')) && seesCost(has),
  'products.export': has => (has('items') || has('reports')) && seesCost(has),
  'costs.view': seesCost,
  'customers.view': () => true,
  'suppliers.manage': has => has('purchases'),
  'purchases.manage': has => has('purchases'),
  'billing.view': () => true,
  'billing.create': has => has('billing'),
  'billing.return': has => has('returns'),
  'expenses.view': has => has('expenses') || has('reports'),
  'expenses.manage': has => has('expenses'),
  'reports.view': has => has('reports'),
  // What is owed to suppliers is read from the purchases themselves.
  'reports.suppliers': has => has('reports') && has('purchases'),
}

export function isRole(value: string | null | undefined): value is Role {
  return value === 'owner' || value === 'admin' || value === 'staff'
}

/** Every job for an owner or admin; for staff what was ticked. */
export function jobsOf(who: Access | null | undefined): readonly Job[] {
  if (!who || !isRole(who.role)) return []
  if (who.role !== 'staff') return JOBS
  return who.permissions ? JOBS.filter(job => who.permissions!.includes(job)) : USUAL_JOBS
}

/** An unknown or missing role gets nothing. */
export function can(who: Access | null | undefined, capability: Capability): boolean {
  if (!who || !isRole(who.role)) return false
  if (who.role !== 'staff') return true
  const jobs = jobsOf(who)
  return STAFF[capability]?.(job => jobs.includes(job)) ?? false
}

/** Changes when the person's role or jobs do, so nothing kept for the old ones is shown for the new. */
export const accessKey = (who: Access | null | undefined): string => `${who?.role ?? ''}:${jobsOf(who).join()}`
