import { Link, Outlet } from 'react-router'
import { useAuth } from '../auth/context'
import { Alert, Loading } from '../components/ui/ui'
import { useShop } from './context'
import { AccessProvider } from '../subscriptions/AccessProvider'
import { useShopAccess } from '../subscriptions/context'
import { SubscribersOnly } from '../subscriptions/SubscribersOnly'

/** Signed in: the workspace opens only for a shop whose subscription includes web access. */
export function ShopGate() {
  const { shops, current, loading, error, refresh } = useShop()
  const { logout } = useAuth()
  if (loading) return <Loading />
  if (error) {
    return (
      <main className="auth">
        <div className="auth-card">
          <Alert>{error.message}</Alert>
          <button className="primary" onClick={() => void refresh()}>Try again</button>
          <p><Link to="/account/security">Account security</Link></p>
          <button className="link" onClick={() => void logout()}>Sign out</button>
        </div>
      </main>
    )
  }
  if (shops.length === 0) return <SubscribersOnly />
  return <AccessProvider key={`${current?.shop_id}:${current?.role}`}><Subscribed /></AccessProvider>
}

function Subscribed() {
  const access = useShopAccess()
  if (access.pending) return <Loading label="Opening your workspace…" />
  return access.active ? <Outlet /> : <SubscribersOnly error={access.error} onRetry={access.refresh} />
}
