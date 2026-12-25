import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { useConfirmLeave } from '../lib/dirty'
import { NavIcon } from '../components/layout/NavIcon'
import { AddBusinessAction } from './Businesses'
import { businessAllowance, useAccount } from './account'
import { useShop } from './context'
import { shopLabel } from './label'

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0] ?? '').join('').toUpperCase()

/** The shop you are in, the others you can open, and Add business: one menu at the top of the sidebar. */
export function ShopMenu() {
  const { shops, current, select } = useShop()
  const confirmLeave = useConfirmLeave()
  const { pathname } = useLocation()
  // People who only work in someone else's shop do not own a business to add to.
  const ownsOne = businessAllowance(useAccount().data).owned > 0
  const [open, setOpen] = useState(false)
  const [shownAt, setShownAt] = useState(pathname)
  if (shownAt !== pathname) { setShownAt(pathname); setOpen(false) }
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLElement>('.shop-panel :is(a, button)')?.focus()
    const outside = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    // Before the small-window drawer hears it, so Escape closes one thing at a time.
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); toggle.current?.focus() } }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', escape, true)
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape, true) }
  }, [open])

  const label = current ? shopLabel(current, shops) : ''
  const face = <><span className="shop-initials" aria-hidden="true">{initials(current?.name ?? '')}</span><span className="shop-name">{label}</span></>
  if (shops.length < 2 && !ownsOne) return <div className="shop-menu"><p className="shop-toggle" title={label}>{face}</p></div>

  // Businesses of different owners (or a lapsed Premium) can differ in plan: say which is which.
  const mixedPlans = new Set(shops.map(s => s.plan)).size > 1
  const pick = (id: string) => {
    if (id !== current?.shop_id && !confirmLeave('Switch shop? Changes you have not saved in this shop will be lost.')) return
    setOpen(false)
    toggle.current?.focus()
    if (id !== current?.shop_id) select(id)
  }
  return <div className="shop-menu" ref={root}>
    <button ref={toggle} type="button" className="shop-toggle" aria-label={`Shop: ${label}`} aria-expanded={open} title={label} onClick={() => setOpen(!open)}>{face}<NavIcon name="chevron" /></button>
    {open && <div className="shop-panel" role="group" aria-label="Your shops">
      <ul className="plain">{shops.map(s => <li key={s.shop_id}>
        <button type="button" aria-current={s.shop_id === current?.shop_id || undefined} onClick={() => pick(s.shop_id)}>
          <span>{shopLabel(s, shops)}{mixedPlans && ` · ${s.plan === 'premium' ? 'Premium' : 'Free'}`}</span>
          {s.shop_id === current?.shop_id && <NavIcon name="check" />}
        </button>
      </li>)}</ul>
      <AddBusinessAction />
    </div>}
  </div>
}
