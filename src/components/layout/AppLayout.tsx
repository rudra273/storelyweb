import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { usePersisted } from '../../lib/usePersisted'
import { NEW_INVOICE, routeMeta, visibleGroups, type NavGroup } from '../../navigation'
import { billingLanguage } from '../../lib/billCopy'
import { can } from '../../permissions'
import { useShop } from '../../shops/context'
import { ShopMenu } from '../../shops/ShopMenu'
import { WorkspaceSearch } from '../../pages/dashboard/WorkspaceSearch'
import { useShopAccess } from '../../subscriptions/context'
import { ReadOnlyBanner, UpgradeNudge } from '../../subscriptions/FreePlan'
import { useAssistOffers } from '../../assist/access'
import { OfflineBanner } from '../ui/states'
import { WorkspaceThemeBinding } from '../../theme/WorkspaceThemeBinding'
import { AccountMenu } from './AccountMenu'
import { NavIcon } from './NavIcon'
import { AiMark } from '../../assist/AiMark'

const isFlag = (v: unknown): v is boolean => typeof v === 'boolean'

export function AppLayout() {
  const { current } = useShop()
  const { active, pending, readOnly } = useShopAccess()
  const { pathname } = useLocation()
  const meta = routeMeta(pathname)
  const groups = visibleGroups(current, active || pending, useAssistOffers().listed)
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
          <ShopMenu />
          {(active || pending) && !readOnly && can(current, NEW_INVOICE.needs!) && (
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
          {active || pending ? <WorkspaceSearch /> : <span />}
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
      {item.icon === 'assist' ? <AiMark size={18} /> : <NavIcon name={item.icon} />}<span className="nav-text">{item.label}</span>
    </NavLink>)}
  </div>
}
