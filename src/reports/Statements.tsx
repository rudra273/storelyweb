import { Link, useLocation, useSearchParams } from 'react-router'
import { paymentMethod } from '../components/labels'
import { Empty } from '../components/ui/ui'
import { formatMoney } from '../lib/money'
import { DownloadBar, PeriodPicker, Tile } from './ReportBits'
import { today } from './periods'
import { useReport, useReportDownload, type Ageing, type DayBook, type ProfitLoss } from './queries'
import { overdueAgeing } from './overdue'
import { State } from './State'
import { usePeriod } from './usePeriod'

function useDay(key: string): [string, (day: string) => void] {
  const [params, setParams] = useSearchParams()
  const value = params.get(key)
  const day = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : today()
  return [day, (next) => { const q = new URLSearchParams(params); q.set(key, next); setParams(q, { replace: true }) }]
}

export function DayBookPage() {
  const [day, setDay] = useDay('day')
  const location = useLocation()
  const here = location.pathname + location.search
  const query = useReport<DayBook>('day-book', { day })
  const save = useReportDownload('day-book', { day })
  return (
    <div>
      <div className="period no-print">
        <div className="field">
          <label htmlFor="day">Day</label>
          <input id="day" type="date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} />
        </div>
      </div>
      <State query={query}>
        {(b) => (
          <>
            <DownloadBar save={save} />
            <div className="kpis">
              <Tile label="Sales" value={formatMoney(b.sales)} to={`/billing?from=${day}&to=${day}`} />
              <Tile label="Money received" value={formatMoney(b.collected)} />
              <Tile label="Expenses" value={formatMoney(b.total_expenses)} to={`/expenses?start=${day}&end=${day}`} />
              {b.supplier_money_included && <Tile label="Paid to suppliers" value={formatMoney(b.paid_to_suppliers)} note={Number(b.supplier_refunds) > 0 ? `${formatMoney(b.supplier_refunds)} refunded by suppliers` : undefined} />}
              <Tile label="Cash drawer change" value={formatMoney(b.net_cash)} tone={Number(b.net_cash) < 0 ? 'bad' : undefined} note={`cash received, less cash expenses${b.supplier_money_included ? ' and cash paid to suppliers' : ''} · net movement, not opening or counted closing cash`} />
            </div>
            <h2>Bills</h2>
            {b.bills.length === 0 ? <Empty title="No bills on this day" /> : (
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Number</th><th>Customer</th><th>Total</th><th>Paid</th><th>Due</th></tr></thead>
                <tbody>
                  {b.bills.map((x) => (
                    <tr key={x.uuid}>
                      <td><Link to={`/billing/${x.uuid}`} state={{ from: here }}>{x.bill_number}</Link>{x.document_type === 'credit_note' && <> <span className="badge warn">return</span></>}</td>
                      <td>{x.customer_name}</td><td>{formatMoney(x.total_amount)}</td><td>{formatMoney(x.paid_amount)}</td><td>{formatMoney(x.balance_due)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
            <div className="grid-2">
              <section className="card">
                <h2>Money received</h2>
                {b.payments_by_method.length === 0 ? <p className="muted">None.</p> : (
                  <table className="table"><tbody>{b.payments_by_method.map((p) => <tr key={p.method}><td>{p.method}</td><td>{formatMoney(p.amount)}</td></tr>)}</tbody></table>
                )}
              </section>
              <section className="card">
                <h2>Expenses</h2>
                {b.expenses.length === 0 ? <p className="muted">None.</p> : (
                  <table className="table"><tbody>{b.expenses.map((e) => <tr key={e.uuid}><td><Link to={`/expenses?start=${day}&end=${day}&category=${encodeURIComponent(e.category)}`}>{e.category}</Link><br /><small className="muted">{paymentMethod(e.payment_method)}</small></td><td>{formatMoney(e.amount)}</td></tr>)}</tbody></table>
                )}
              </section>
              {b.supplier_money_included && b.supplier_money.length > 0 && <section className="card">
                <h2>Suppliers</h2>
                <table className="table"><tbody>{b.supplier_money.map((m) => <tr key={m.uuid}><td>{m.supplier_name || 'Supplier'}<br /><small className="muted">{[m.kind === 'refund' ? 'Refund from supplier' : 'Paid to supplier', paymentMethod(m.payment_method), m.reference].filter(Boolean).join(' · ')}</small></td><td>{formatMoney(m.amount)}</td></tr>)}</tbody></table>
              </section>}
            </div>
            {!b.supplier_money_included && <p className="muted">Money paid to suppliers is not counted here, because your work does not include purchases.</p>}
          </>
        )}
      </State>
    </div>
  )
}

export function ProfitLossPage() {
  const period = usePeriod()
  const params = { from: period.from, to: period.to }
  const query = useReport<ProfitLoss>('profit-loss', params, !period.invalid)
  const save = useReportDownload('profit-loss', params)
  return (
    <div>
      <PeriodPicker period={period} />
      {period.invalid ? <Empty title="Pick a start and an end date" /> : (
        <State query={query}>
          {(p) => (
            <>
              <DownloadBar save={save} />
              <div className="table-wrap"><table className="table statement">
                <tbody>
                  <tr><td><Link to={`/billing?from=${period.from}&to=${period.to}`}>Sales (without GST)</Link></td><td>{formatMoney(p.sales)}</td></tr>
                  <tr><td>Cost of goods sold</td><td>{formatMoney(p.cost_of_goods)}</td></tr>
                  {Number(p.sales_without_cost) > 0 && <tr><td>Sales of products with no cost price (left out of profit)</td><td>{formatMoney(p.sales_without_cost)}</td></tr>}
                  <tr className="total"><td>Gross profit</td><td>{formatMoney(p.gross_profit)}</td></tr>
                  {p.expenses_by_category.map((e) => <tr key={e.category}><td className="indent"><Link to={`/expenses?start=${period.from}&end=${period.to}&category=${encodeURIComponent(e.category)}`}>{e.category}</Link></td><td>{formatMoney(e.amount)}</td></tr>)}
                  <tr><td><Link to={`/expenses?start=${period.from}&end=${period.to}`}>Total expenses</Link></td><td>{formatMoney(p.expenses)}</td></tr>
                  {Number(p.net_profit) < 0
                    ? <tr className="total"><td>Net loss</td><td className="bad">{formatMoney(p.net_profit.replace('-', ''))}</td></tr>
                    : <tr className="total"><td>Net profit</td><td>{formatMoney(p.net_profit)}</td></tr>}
                </tbody>
              </table></div>
              <p className="muted">GST collected in this period, which is not income: {formatMoney(p.gst_collected)}. Sales and cost are after returns.{!p.gst_registered && ' Your shop is not GST-registered, so cost of goods includes the GST paid when buying stock (see Stock value for the rate per product).'}</p>
            </>
          )}
        </State>
      )}
    </div>
  )
}

export function ReceivablesPage() {
  const [asOf, setAsOf] = useDay('as_of')
  const [params, setParams] = useSearchParams()
  const overdueOnly = params.get('overdue') === '1'
  const location = useLocation()
  const here = location.pathname + location.search
  const query = useReport<Ageing>('receivables-ageing', { as_of: asOf })
  const save = useReportDownload('receivables-ageing', { as_of: asOf })
  return (
    <div>
      <div className="period no-print">
        <div className="field">
          <label htmlFor="asof">As of</label>
          <input id="asof" type="date" value={asOf} max={today()} onChange={(e) => e.target.value && setAsOf(e.target.value)} />
        </div>
      </div>
      <label className="check no-print"><input type="checkbox" checked={overdueOnly} onChange={event => { const next = new URLSearchParams(params); if (event.target.checked) next.set('overdue', '1'); else next.delete('overdue'); setParams(next, { replace: true }) }} />Over 30 days only</label>
      <State query={query}>
        {(source) => { const a = overdueOnly ? overdueAgeing(source) : source; return (
          <>
            {!overdueOnly && <DownloadBar save={save} />}
            {overdueOnly && <p className="muted">Showing balances over 30 days only. Clear the filter to view or download the full report.</p>}
            {a.customers.length === 0 ? <Empty title={overdueOnly ? "No balances over 30 days" : "Nobody owes you anything"}>{overdueOnly ? "Newer balances are available in the full report." : "All bills are paid up."}</Empty> : (
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Customer</th>{a.bucket_labels.map((l) => <th key={l}>{l}</th>)}<th>Total</th></tr></thead>
                <tbody>
                  {a.customers.map((c) => (
                    <tr key={`${c.customer_name}-${c.customer_phone}`}>
                      <td><Link to={c.customer_uuid ? `/customers/${c.customer_uuid}` : `/billing?unassigned_credit=1&q=${encodeURIComponent(c.customer_name)}`} state={{ from: here }}>{c.customer_name}</Link>{c.customer_phone && <><br /><small className="muted">{c.customer_phone}</small></>}</td>
                      {c.buckets.map((v, i) => <td key={a.bucket_labels[i]}>{Number(v) ? formatMoney(v) : '—'}</td>)}
                      <td><strong>{formatMoney(c.total)}</strong></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><th>Total</th>{a.bucket_totals.map((v, i) => <th key={a.bucket_labels[i]}>{formatMoney(v)}</th>)}<th>{formatMoney(a.total)}</th></tr></tfoot>
              </table></div>
            )}
          </>
        ) }}
      </State>
    </div>
  )
}
