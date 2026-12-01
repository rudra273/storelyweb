import { Link, Outlet } from 'react-router'
import { useAuth } from '../../auth/context'
import { Button } from '../ui/workspace'
import { AppearanceControl } from '../../theme/AppearanceControl'
/** Account recovery/security remains reachable without a shop or entitlement. */
export function AccountLayout() {
  const { user, logout } = useAuth()
  return <div><header className="topbar"><Link className="brand" to="/"><img className="brand-mark" src="/storely-icon.png" alt="" />Storely</Link><div className="topbar-actions"><span>{user?.email}</span><AppearanceControl /><Button size="sm" onClick={() => void logout()}>Sign out</Button></div></header><main className="content"><Outlet /></main></div>
}
