import { Link } from 'react-router'
import { KpiSkeletons } from '../components/ui/states'
import { Empty } from '../components/ui/ui'
import { formatMoney } from '../lib/money'
import { useSuppliers } from '../products/queries'
import { NO_FILTERS, usePurchaseSummary } from '../purchases/queries'
import { Tile } from './ReportBits'
import { State } from './State'

/** Who you owe on purchases. Balances and what is late are the server's own figures, as of today. */
export function SupplierDuesPage() {
  const suppliers = useSuppliers()
  const summary = usePurchaseSummary(NO_FILTERS)
  const s = summary.data
  return <State query={suppliers} fallback={<KpiSkeletons count={2} />}>{all => {
    const rows = all.filter(x => Number(x.balance_due) > 0).sort((a, b) => Number(b.overdue_due) - Number(a.overdue_due) || Number(b.balance_due) - Number(a.balance_due))
    if (!rows.length) return <Empty art="done" title="You owe nobody">Every recorded purchase is paid.</Empty>
    return <>
      <div className="kpis">
        <Tile label="To pay" value={s ? formatMoney(s.payable) : null} tone="info" note={`${rows.length} supplier${rows.length === 1 ? '' : 's'}`} />
        <Tile label="Overdue" value={s ? formatMoney(s.overdue) : null} tone={s && Number(s.overdue) > 0 ? 'bad' : undefined} note={s ? `${s.overdue_purchases} purchase${s.overdue_purchases === 1 ? '' : 's'} past the due date` : undefined} to="/purchases?overdue=1" />
      </div>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Supplier</th><th className="num">Overdue</th><th className="num">To pay</th></tr></thead>
        <tbody>{rows.map(x => <tr key={x.uuid}>
          <td><Link to={`/parties/supplier/${x.uuid}`}>{x.name}</Link></td>
          <td className={Number(x.overdue_due) > 0 ? 'num bad' : 'num'}>{Number(x.overdue_due) > 0 ? formatMoney(x.overdue_due) : '—'}</td>
          <td className="num info">{formatMoney(x.balance_due)}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted">Counts purchases still to be paid, as of today. A balance from before you used Storely shows in the supplier’s own account.</p>
    </>
  }}</State>
}
