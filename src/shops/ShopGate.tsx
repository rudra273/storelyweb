import { accessKey } from '../permissions'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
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
  const client = useQueryClient()
  const shop = current?.shop_id
  const access = accessKey(current)
  const last = useRef({ shop, access })
  useEffect(() => {
    const before = last.current
    last.current = { shop, access }
    // The same shop with other jobs: what was read before may now hold more or less than they may see.
    if (shop && before.shop === shop && before.access !== access) void client.invalidateQueries({ predicate: q => q.queryKey[0] !== 'shops' && q.queryKey.includes(shop) })
  }, [client, shop, access])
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
  return <AccessProvider key={`${current?.shop_id}:${access}`}><Subscribed /></AccessProvider>
}

function Subscribed() {
  const access = useShopAccess()
  if (access.pending) return <Loading label="Opening your workspace…" />
  return access.active ? <Outlet /> : <SubscribersOnly error={access.error} onRetry={access.refresh} />
}
