import { Link, Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/context'
import { can, type Capability } from '../permissions'
import { useShop } from '../shops/context'
import { Alert, Loading } from './ui/ui'
import { PageHeader } from './ui/workspace'

/** Everything inside needs a signed-in visitor. */
export function RequireAuth() {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <Loading label="Starting…" />
  if (status === 'anonymous') return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <Outlet />
}

/** Pages for signed-out visitors only (login, sign-up); signed-in visitors go home. */
export function PublicOnly() {
  const { status } = useAuth()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from
  const destination = from?.startsWith('/') && !from.startsWith('//') ? from : '/'
  if (status === 'loading') return <Loading label="Starting…" />
  if (status === 'authenticated') return <Navigate to={destination} replace />
  return <Outlet />
}

/** Everything inside needs a role or job that holds the capability. */
export function RequireCapability({ needs }: { needs: Capability }) {
  const { current } = useShop()
  if (!can(current, needs)) {
    return (
      <div>
        <PageHeader title="No access" />
        <Alert kind="info">This is not part of your work in this shop. The owner can allow it from Staff.</Alert>
        <p><Link className="button secondary" to="/">Back to dashboard</Link></p>
      </div>
    )
  }
  return <Outlet />
}
