import { Link } from 'react-router'
import { useAuth } from '../auth/context'
import { Alert } from '../components/ui/ui'
import { Button } from '../components/ui/workspace'
import { describeError } from '../components/useAction'
import { useShop } from '../shops/context'

export const NO_SHOP_TITLE = 'Create your shop in the Storely app'
export const NO_ACCESS_TITLE = 'This shop is not available on the web'

/**
 * Shown instead of the workspace when there is nothing to open: the account has no shop
 * yet (shops are created in the Android app and sync for free), or the server says this
 * shop has no web access (suspended), or access could not be checked.
 */
export function SubscribersOnly({ error, onRetry }: { error?: unknown; onRetry?: () => void }) {
  const { user, logout } = useAuth()
  const { shops, current, select } = useShop()
  const noShop = shops.length === 0
  return <main className="auth">
    <div className="auth-card">
      <h1>{noShop ? NO_SHOP_TITLE : NO_ACCESS_TITLE}</h1>
      {noShop ? <>
        <p>Storely starts on your Android phone. Open the Storely app, sign in with the same account{user?.email ? <> (<strong>{user.email}</strong>)</> : null}, and create your shop.</p>
        <p>Cloud sync is free, so the shop opens here once your phone has synced. Then refresh this page.</p>
        <p className="muted">Want a shop on the web only, without the phone? <Link to="/request-premium">Request Premium</Link></p>
      </> : <p>Web access for this shop is turned off. Your data on the phone is safe. Contact the Storely team to turn it back on.</p>}
      {!!error && <Alert>{describeError(error)} {onRetry && <button type="button" className="link" onClick={onRetry}>Try again</button>}</Alert>}
      {shops.length > 1 && <label>Shop<select value={current?.shop_id ?? ''} onChange={e => select(e.target.value)}>
        {shops.map(s => <option key={s.shop_id} value={s.shop_id}>{s.name}</option>)}
      </select></label>}
      <Button variant="primary" onClick={() => void logout()}>Sign out</Button>
    </div>
  </main>
}
