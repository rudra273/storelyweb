import { Link } from 'react-router'
import { useAuth } from '../auth/context'
import { Alert } from '../components/ui/ui'
import { Button } from '../components/ui/workspace'
import { describeError } from '../components/useAction'
import { useShop } from '../shops/context'

/** The one screen for an account without a subscribed shop: Storely on the web is for subscribers. */
export function SubscribersOnly({ error, onRetry }: { error?: unknown; onRetry?: () => void }) {
  const { logout } = useAuth()
  const { shops, current, select } = useShop()
  return <main className="auth">
    <div className="auth-card">
      <h1>Storely web is for subscribers</h1>
      <p>Subscribe from the Storely Android app (Store → Cloud Backup &amp; Sync), or contact us to get web access for your shop.</p>
      {!!error && <Alert>{describeError(error)} {onRetry && <button type="button" className="link" onClick={onRetry}>Try again</button>}</Alert>}
      {shops.length > 1 && <label>Shop<select value={current?.shop_id ?? ''} onChange={e => select(e.target.value)}>
        {shops.map(s => <option key={s.shop_id} value={s.shop_id}>{s.name}</option>)}
      </select></label>}
      <p className="muted"><Link to="/request-premium">Request Premium</Link></p>
      <Button variant="primary" onClick={() => void logout()}>Sign out</Button>
    </div>
  </main>
}
