import { can, type Access, type Capability } from './permissions'
import { billCopy } from './lib/billCopy'

/**
 * The one definition of where things live. The sidebar and the browser tab title
 * both read it, so a label can never differ between them.
 * Labels follow docs/naming.md (sentence case, one word per concept).
 */
export interface Destination {
  to: string
  label: string
  /** Hidden from people without this capability. The API enforces the same rule. */
  needs?: Capability
  /** Key into the icon set. */
  icon: string
  /** The route matches only exactly (the dashboard). */
  end?: boolean
}

export interface NavGroup {
  id: string
  label: string
  items: Destination[]
}

export const NEW_INVOICE: Destination = { to: '/billing/new', label: billCopy.createInvoice, needs: 'billing.create', icon: 'plus' }

export const NAV_GROUPS: NavGroup[] = [
  { id: 'overview', label: 'Overview', items: [
    { to: '/', label: billCopy.dashboard, icon: 'home', end: true },
    { to: '/assist', label: 'Storely AI', needs: 'products.view', icon: 'assist' },
  ] },
  { id: 'sales', label: 'Sales', items: [
    { to: '/billing', label: 'Bills', needs: 'billing.view', icon: 'invoice' },
    { to: '/parties', label: 'Parties', needs: 'customers.view', icon: 'customers' },
  ] },
  { id: 'stock', label: 'Stock', items: [
    { to: '/products', label: 'Items', needs: 'products.view', icon: 'products' },
    { to: '/purchases', label: 'Purchases', needs: 'purchases.manage', icon: 'purchases' },
  ] },
  { id: 'business', label: 'Business', items: [
    { to: '/expenses', label: 'Expenses', needs: 'expenses.view', icon: 'expenses' },
    { to: '/reports', label: 'Reports', needs: 'reports.view', icon: 'reports' },
    { to: '/activity', label: 'Activity & audit', needs: 'shop.events', icon: 'activity' },
  ] },
  { id: 'shop', label: 'Shop', items: [
    { to: '/settings', label: 'Shop settings', needs: 'shop.settings', icon: 'settings' },
    { to: '/team', label: 'Staff', needs: 'team.manage', icon: 'team' },
    { to: '/subscription', label: 'Subscription', icon: 'subscription' },
  ] },
]

export const ALL_DESTINATIONS: Destination[] = NAV_GROUPS.flatMap(g => g.items)

/** What this person may open. Without active access only the dashboard and Subscription remain.
 *  Storely AI is listed only while the server offers it. */
export function visibleGroups(who: Access | null | undefined, hasAccess: boolean, assist = false): NavGroup[] {
  return NAV_GROUPS
    .map(g => ({ ...g, items: g.items.filter(i => (assist || i.to !== '/assist') && (hasAccess || i.to === '/' || i.to === '/subscription') && (!i.needs || can(who, i.needs))) }))
    .filter(g => g.items.length > 0)
}

export interface RouteMeta {
  group: NavGroup | null
  item: Destination | null
  /** The group, the page and, for a new bill, the action. */
  crumbs: string[]
  title: string
}

function matches(item: Destination, pathname: string): boolean {
  return item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`)
}

export function routeMeta(pathname: string): RouteMeta {
  if (pathname.startsWith('/account')) return { group: null, item: null, crumbs: ['Your account'], title: 'Your account' }
  if (pathname === '/businesses/new') return { group: null, item: null, crumbs: ['Businesses', 'Add business'], title: 'Add business · Storely' }
  const group = NAV_GROUPS.find(g => g.items.some(i => matches(i, pathname))) ?? null
  const item = group?.items.find(i => matches(i, pathname)) ?? null
  const crumbs = [group?.label, item?.label].filter((x, i, all): x is string => !!x && all.indexOf(x) === i)
  if (pathname === NEW_INVOICE.to) crumbs.push(NEW_INVOICE.label)
  const last = crumbs[crumbs.length - 1] ?? 'Dashboard'
  return { group, item, crumbs: crumbs.length ? crumbs : ['Dashboard'], title: `${last} · Storely` }
}
