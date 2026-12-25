import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { describeError } from '../components/useAction'
import { useDebounced } from '../lib/useDebounced'
import { Person } from './Bits'
import type { Found } from './contract'
import { Icon } from './icons'
import { query, usePlatform } from './shared'

/** Finds a person or shop from any page. */
export function Search() {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const term = useDebounced(text.trim(), 250)
  const box = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  const [path, setPath] = useState(pathname)
  if (path !== pathname) { setPath(pathname); setText(''); setOpen(false) }
  const q = usePlatform<Found>(`/search${query({ q: term })}`, { enabled: open && term.length >= 2 })
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (e.target instanceof Node && !box.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  const found = q.data
  return <div className="pf-find" role="search" ref={box} onKeyDown={e => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('input')?.focus() } }}
    onBlur={e => { if (e.relatedTarget instanceof Node && !box.current?.contains(e.relatedTarget)) setOpen(false) }}>
    <Icon name="search" />
    <input type="search" aria-label="Find a person or shop" placeholder="Find a person or shop" autoComplete="off" maxLength={120} value={text} onFocus={() => setOpen(true)} onChange={e => { setText(e.target.value); setOpen(true) }} />
    {open && term.length >= 2 && <div className="pf-hits" aria-live="polite">
      {q.isError ? <p className="muted">{describeError(q.error)}</p> : !found ? <p className="muted">Searching…</p> : !found.users.length && !found.shops.length ? <p className="muted">Nothing found</p> : <ul className="plain">
        {found.users.map(u => <li key={u.user_id}><Person name={u.name || u.email} detail={u.email} to={`/platform/users/${encodeURIComponent(u.user_id)}`} /></li>)}
        {found.shops.map(s => <li key={s.shop_id}><Person square name={s.name} detail={`Shop · ${s.owner_email ?? 'no owner'}`} to={`/platform/shops/${encodeURIComponent(s.shop_id)}`} /></li>)}
      </ul>}
    </div>}
  </div>
}
