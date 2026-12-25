import './platform.css'
import { useQuery } from '@tanstack/react-query'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useEffect, useRef } from 'react'
import { api } from '../api/client'
import { useAuth } from '../auth/context'
import { Alert, Loading } from '../components/ui/ui'
import { Button } from '../components/ui/workspace'
import { describeError } from '../components/useAction'
import { AppearanceControl } from '../theme/AppearanceControl'
import type { Dashboard } from './contract'
import { Icon, type IconName } from './icons'
import { Search } from './Search'
import { count, plural, usePlatform } from './shared'

const MENU: [to: string, label: string, icon: IconName][] = [
  ['/platform', 'Home', 'home'], ['/platform/users', 'Users', 'users'], ['/platform/shops', 'Shops', 'shops'], ['/platform/premium', 'Premium', 'premium'],
  ['/platform/usage', 'Usage', 'usage'], ['/platform/ai', 'Storely AI', 'ai'], ['/platform/health', 'Health', 'health'], ['/platform/app', 'App control', 'app'], ['/platform/audit', 'Audit', 'audit'],
]
const useAccess = () => useQuery({ queryKey: ['platform', 'access'], queryFn: () => api.get('/v1/platform/access'), retry: false, staleTime: 0, refetchOnMount: 'always' })

export function PlatformLayout() {
  const { user, logout } = useAuth()
  const access = useAccess()
  const allowed = access.isSuccess
  const waiting = usePlatform<Dashboard>('/dashboard?days=30', { enabled: allowed }).data?.attention.open_requests ?? 0
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)
  // A new page starts at the top with the focus on it, so keyboard and screen reader users follow along.
  useEffect(() => {
    if (first.current) { first.current = false; return }
    window.scrollTo?.(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [pathname])
  return <div className="pf">
    <a className="skip-link" href="#platform-main">Skip to content</a>
    <div className="pf-side">
      <Link className="brand" to="/platform"><img className="brand-mark" src="/storely-icon.png" alt="" /><span>Storely<small>Admin</small></span></Link>
      <nav aria-label="Admin">
        {allowed && MENU.map(([to, label, icon]) => <NavLink key={to} to={to} end={to === '/platform'}><Icon name={icon} />{label}{icon === 'premium' && waiting > 0 && <><span className="sr-only">{`, ${plural(waiting, 'request')} waiting`}</span><span className="pf-count" aria-hidden="true">{count(waiting)}</span></>}</NavLink>)}
      </nav>
      <div className="pf-foot">
        <NavLink to="/platform/account/security"><Icon name="lock" />Account security</NavLink>
        <button type="button" onClick={() => void logout()}><Icon name="exit" />Sign out</button>
        <AppearanceControl />
        <small className="muted">{user?.email}</small>
      </div>
    </div>
    <main id="platform-main" className="platform-main" ref={main} tabIndex={-1}>{allowed && <Search />}<Outlet /></main>
  </div>
}

export function PlatformGate() {
  const access = useAccess()
  if (access.isPending) return <Loading label="Checking developer access…" />
  if (access.isError) return <><h1>Developer access required</h1><Alert>{describeError(access.error)}</Alert><p>A shop owner or staff role does not grant developer access. An operator must provision your verified account. Enable two-factor authentication, then sign out and sign in again.</p><Link to="/platform/account/security">Account security</Link> <Button onClick={() => void access.refetch()}>Check again</Button></>
  return <Outlet />
}
