import { Link } from 'react-router'
import { useBillingQuery, type BillPage } from '../../billing/queries'
import { paymentStatus } from '../../components/labels'
import { ErrorState } from '../../components/ui/states'
import { Empty, Loading } from '../../components/ui/ui'
import { Avatar } from '../../components/ui/Avatar'
import { Badge } from '../../components/ui/workspace'
import { formatMoney } from '../../lib/money'

const when = (at: string) => new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function LatestBills() {
  const query = useBillingQuery<BillPage>('bills', 'bills?limit=5')
  return <section aria-labelledby="latest-bills">
    <div className="section-heading"><h2 id="latest-bills">Latest bills</h2><Link to="/billing">View all</Link></div>
    {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} retryLabel="Retry bills" />
      : !query.data ? <Loading label="Loading bills…" />
        : !query.data.items.length ? <Empty art="bills" title="No bills yet">Your newest bills show here.</Empty>
          : <ul className="plain row-list">{query.data.items.map(bill => {
            const name = bill.customer_name || 'Walk-in customer'
            const status = bill.document_type === 'credit_note' ? { tone: 'neutral' as const, label: 'Credit note' }
              : { tone: bill.payment_status === 'paid' ? 'success' as const : bill.payment_status === 'partial' ? 'warning' as const : 'danger' as const, label: paymentStatus(bill.payment_status) }
            return <li key={bill.uuid}><Link to={`/billing/${encodeURIComponent(bill.uuid)}`} state={{ from: '/' }}>
              <Avatar name={name} />
              <span className="row-who"><strong>{name}</strong><small>{bill.bill_number.replace(/^SHOP-LOCAL-local-/, 'INV-')} · {when(bill.created_at)}</small></span>
              <span className="row-amount"><strong>{formatMoney(bill.total_amount)}</strong><Badge tone={status.tone}>{status.label}</Badge></span>
            </Link></li>
          })}</ul>}
  </section>
}
