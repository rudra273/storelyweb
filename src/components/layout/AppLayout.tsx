import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useConfirmLeave } from '../../lib/dirty'
import { usePersisted } from '../../lib/usePersisted'
import { NEW_INVOICE, routeMeta, visibleGroups, type NavGroup } from '../../navigation'
import { billingLanguage } from '../../lib/billCopy'
import { can } from '../../permissions'
import { useShop } from '../../shops/context'
import { shopLabel } from '../../shops/label'
import { AddBusinessAction } from '../../shops/Businesses'
import { useShopAccess } from '../../subscriptions/context'
import { ReadOnlyBanner, UpgradeNudge } from '../../subscriptions/FreePlan'
import { useAssistMenu } from '../../assist/access'
import { OfflineBanner } from '../ui/states'
import { WorkspaceThemeBinding } from '../../theme/WorkspaceThemeBinding'
import { AccountMenu } from './AccountMenu'
import { NavIcon } from './NavIcon'

const isFlag = (v: unknown): v is boolean => typeof v === 'boolean'

export function AppLayout() {
  const { shops, current, role, select } = useShop()
  const { active, pending, readOnly } = useShopAccess()
  const confirmLeave = useConfirmLeave()
  const { pathname } = useLocation()
  const meta = routeMeta(pathname)
  const groups = visibleGroups(role, active || pending, useAssistMenu())
  const [compact, setCompact] = usePersisted('storely.sidebar.compact', false, isFlag)
  const [open, setOpen] = useState(false)
  // Choosing a destination closes the drawer.
  const [shownAt, setShownAt] = useState(pathname)
  if (shownAt !== pathname) { setShownAt(pathname); setOpen(false) }
  const toggle = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLDivElement>(null)

  useEffect(() => { document.title = meta.title }, [meta.title])
  useEffect(() => {
    if (!open) return
    drawer.current?.querySelector<HTMLElement>('a, button, select')?.focus()
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); toggle.current?.focus() } }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [open])

  const switchShop = (id: string) => {
    if (confirmLeave('Switch shop? Changes you have not saved in this shop will be lost.')) select(id)
  }
  const currentLabel = current ? shopLabel(current, shops) : ''
  // Businesses of different owners (or a lapsed Premium) can differ in plan: say which is which.
  const mixedPlans = new Set(shops.map(s => s.plan)).size > 1
  const optionLabel = (s: typeof shops[number]) => mixedPlans ? `${shopLabel(s, shops)} · ${s.plan === 'premium' ? 'Premium' : 'Free'}` : shopLabel(s, shops)

  return (
    <div className="shell" data-compact={compact}><WorkspaceThemeBinding /><a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="sidebar" data-open={open}>
        <div className="sidebar-top">
          <span className="brand"><img className="brand-mark" src="/storely-icon.png" alt="" /><span className="brand-word">Storely</span></span>
          <button className="compact-toggle" aria-pressed={compact} aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCompact(!compact)} title={compact ? 'Expand sidebar' : 'Collapse sidebar'}>
            <NavIcon name={compact ? 'expand' : 'collapse'} />
          </button>
          <button ref={toggle} className="menu-toggle" aria-expanded={open} aria-controls="workspace-navigation" onClick={() => setOpen(!open)}>
            {open ? 'Close' : 'Menu'}
          </button>
        </div>
        <div className="sidebar-body" id="workspace-navigation" ref={drawer}>
          <div className="shop-context">
            {shops.length > 1 ? (
              <label className="shop-switch">
                <span className="sr-only">Shop</span>
                <select aria-label="Shop" value={current?.shop_id ?? ''} title={currentLabel} onChange={e => switchShop(e.target.value)}>
                  {shops.map(s => <option key={s.shop_id} value={s.shop_id}>{optionLabel(s)}</option>)}
                </select>
              </label>
            ) : (
              <p className="shop-name" title={currentLabel}>{current?.name}</p>
            )}
            <AddBusinessAction />
          </div>
          {(active || pending) && !readOnly && can(role, NEW_INVOICE.needs!) && (
            <Link className="ui-button accent new-invoice" to={NEW_INVOICE.to} title={NEW_INVOICE.label} lang={billingLanguage}>
              <NavIcon name={NEW_INVOICE.icon} /><span className="nav-text">{NEW_INVOICE.label}</span>
            </Link>
          )}
          <nav aria-label="Main" className="main-nav">
            {groups.map(group => <NavSection key={group.id} group={group} />)}
          </nav>
        </div>
      </aside>
      {open && <div className="drawer-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="workspace"><OfflineBanner /><ReadOnlyBanner /><UpgradeNudge />
        <header className="topbar">
          <nav className="breadcrumb" aria-label="Breadcrumb"><ol>{meta.crumbs.map((c, i) => <li key={c}>{i === meta.crumbs.length - 1 ? <span aria-current="page">{c}</span> : c}</li>)}</ol></nav>
          <div className="topbar-actions"><AccountMenu /></div>
        </header>
        <main className="content" id="main-content" tabIndex={-1}><Outlet key={current?.shop_id} /></main>
      </div>
    </div>
  )
}

function NavSection({ group }: { group: NavGroup }) {
  const id = `nav-group-${group.id}`
  // The dashboard stands alone, so it needs no heading.
  const single = group.id === 'overview'
  return <div className="nav-group" role="group" aria-labelledby={single ? undefined : id} aria-label={single ? group.label : undefined}>
    {!single && <p className="nav-group-label" id={id}>{group.label}</p>}
    {group.items.map(item => <NavLink key={item.to} to={item.to} end={item.end || item.to === '/billing'} title={item.label}>
      <NavIcon name={item.icon} /><span className="nav-text">{item.label}</span>
    </NavLink>)}
  </div>
}
