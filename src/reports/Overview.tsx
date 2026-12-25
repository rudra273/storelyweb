import { useShop } from '../shops/context'
import { can } from '../permissions'
import { Link, useSearchParams } from 'react-router'
import { Empty } from '../components/ui/ui'
import { Drawing } from '../components/ui/pictures'
import { KpiSkeletons } from '../components/ui/states'
import { formatMoney, formatQty } from '../lib/money'
import { NO_FILTERS, usePurchaseSummary } from '../purchases/queries'
import { BarChart, HBars } from './charts'
import { DownloadBar, PeriodPicker, Tile } from './ReportBits'
import { useReport, useReportDownload, type Ageing, type Kpis, type ProfitLoss } from './queries'
import { overdueAgeing } from './overdue'
import { today } from './periods'
import { keepPeriod, REPORTS } from './reportList'
import { State } from './State'
import { usePeriod } from './usePeriod'

const bills = (n: number) => `${n} bill${n === 1 ? '' : 's'}`
/** A loss is said in words and colour, so its amount is written without a minus. */
const positive = (value: string) => formatMoney(value.replace('-', ''))

export function Overview() {
  const period = usePeriod()
  const search = keepPeriod(useSearchParams()[0])
  const params = { from: period.from, to: period.to }
  const query = useReport<Kpis>('kpis', params, !period.invalid)
  const save = useReportDownload('kpis', params)
  // Smaller figures from their own reports; the page does not wait for them.
  const net = useReport<ProfitLoss>('profit-loss', params, !period.invalid)
  const ageing = useReport<Ageing>('receivables-ageing', { as_of: today() })
  const seeOwed = can(useShop().current, 'reports.suppliers')
  const owed = usePurchaseSummary(NO_FILTERS, seeOwed)
  const old = ageing.data && overdueAgeing(ageing.data).total
  return (
    <div>
      <PeriodPicker period={period} />
      {period.invalid ? <Empty title="Pick a start and an end date">The start must not be after the end.</Empty> : (
        <State query={query} fallback={<KpiSkeletons count={4} />}>
          {(k) => { const loss = Number(k.gross_profit) < 0; return (
            <>
              <DownloadBar save={save} />
              <div className="report-top">
                <section className="hero report-sales" aria-label="Sales"><div className="hero-top">
                  <div>
                    <h2>Sales</h2>
                    <Link className="hero-amount" to={`/billing?from=${period.from}&to=${period.to}`}>{formatMoney(k.revenue)}</Link>
                    <p className="hero-note"><span>{bills(k.invoices)}, net of returns</span>{k.comparisons?.revenue && <span className="hero-change">{k.comparisons.revenue.text}</span>}</p>
                  </div>
                  <DayBars daily={k.daily} />
                </div></section>
                <Tile label={loss ? 'Loss' : 'Profit'} value={positive(k.gross_profit)} tone={loss ? 'bad' : 'good'} comparison={k.comparisons ? k.comparisons.gross_profit ?? null : undefined}
                  note={net.data ? `After expenses: ${Number(net.data.net_profit) < 0 ? 'loss ' : ''}${positive(net.data.net_profit)}` : net.error ? 'After expenses: could not be loaded' : `${k.gross_margin_percent}% margin`} noteTone={net.data && Number(net.data.net_profit) < 0 ? 'bad' : undefined} to={`/reports/profit-loss${search}`} />
                <Tile label="Money received" value={formatMoney(k.collected)} comparison={k.comparisons ? k.comparisons.collected ?? null : undefined} to={`/billing?status=paid&from=${period.from}&to=${period.to}`} />
              </div>
              <div className="kpis">
                <Tile label="To collect" value={formatMoney(k.unpaid_total)} tone={k.unpaid_count ? 'bad' : undefined} note={old && Number(old) > 0 ? `${formatMoney(old)} older than 30 days` : `${k.unpaid_count} unpaid bill${k.unpaid_count === 1 ? '' : 's'}, all time`} noteTone={old && Number(old) > 0 ? 'bad' : undefined} to="/reports/receivables" />
                {seeOwed && <Tile label="To pay" value={owed.data ? formatMoney(owed.data.payable) : null} tone={owed.data && Number(owed.data.payable) > 0 ? 'info' : undefined} note={owed.data ? `${owed.data.suppliers_owed} supplier${owed.data.suppliers_owed === 1 ? '' : 's'}` : owed.error ? 'Could not be loaded' : undefined} noteTone={owed.error && !owed.data ? 'bad' : undefined} to="/reports/supplier-dues" />}
                <Tile label="Low stock items" value={formatQty(String(k.low_stock_count))} note={k.out_of_stock_count ? `${k.out_of_stock_count} sold out` : 'None sold out'} noteTone={k.out_of_stock_count ? 'bad' : undefined} to="/products?low=1" />
                <Tile label="Average bill" value={formatMoney(k.average_order_value)} note={bills(k.invoices)} />
              </div>
              {!!k.uncosted_item_count && <p className="muted">{k.uncosted_item_count} sold item{k.uncosted_item_count === 1 ? ' has' : 's have'} no cost price, so {k.uncosted_item_count === 1 ? 'it is' : 'they are'} left out of profit.</p>}
              <AllReports />
              {k.daily.length === 0 ? (
                <Empty title="No sales in this period" />
              ) : (
                <section className="card wide">
                  <h2>Sales by day</h2>
                  <BarChart title="Sales by day" points={k.daily.map((d) => ({ label: d.day, value: Number(d.revenue) }))} />
                </section>
              )}
              <div className="grid-2">
                {k.by_payment_method.length > 0 && (
                  <section className="card">
                    <h2>Money received, by method</h2>
                    <HBars rows={k.by_payment_method.map((m) => ({ label: m.method, value: Number(m.total) }))} />
                  </section>
                )}
                {k.by_category.length > 0 && (
                  <section className="card">
                    <h2>Sales by category</h2>
                    <HBars rows={k.by_category.map((c) => ({ label: c.category, value: Number(c.revenue) }))} />
                  </section>
                )}
                {(k.expenses_by_category?.length ?? 0) > 0 && (
                  <section className="card">
                    <h2><Link to={`/expenses?start=${period.from}&end=${period.to}`}>Expenses by category</Link></h2>
                    <HBars rows={k.expenses_by_category!.map((e) => ({ label: e.category, value: Number(e.amount) }))} />
                  </section>
                )}
                {k.top_by_revenue.length > 0 && (
                  <section className="card">
                    <h2>Best sellers by value</h2>
                    <HBars rows={k.top_by_revenue.map((p) => ({ label: p.name, value: Number(p.revenue) }))} />
                  </section>
                )}
                {k.top_by_units.length > 0 && (
                  <section className="card">
                    <h2>Best sellers by quantity</h2>
                    <HBars format={formatQty} rows={k.top_by_units.map((p) => ({ label: p.name, value: Number(p.units) }))} />
                  </section>
                )}
              </div>
            </>
          ) }}
        </State>
      )}
      {(period.invalid || !query.data) && <AllReports />}
    </div>
  )
}

/** The shape of the period at a glance; the full chart with every value is further down the page. */
function DayBars({ daily }: { daily: Kpis['daily'] }) {
  if (daily.length < 2 || daily.length > 31) return null
  const top = Math.max(...daily.map(d => Number(d.revenue)), 1)
  return <div className="hero-bars" aria-hidden="true">{daily.map(d => <i key={d.day} style={{ height: `${Math.max(6, Number(d.revenue) / top * 100)}%` }} />)}</div>
}

function AllReports() {
  const search = keepPeriod(useSearchParams()[0])
  const { current } = useShop()
  return <nav className="no-print" aria-labelledby="all-reports">
    <h2 id="all-reports" className="row-heading">All reports</h2>
    <ul className="plain report-cards">{REPORTS.filter(r => !r.needs || can(current, r.needs)).map(r => <li key={r.to}><Link to={{ pathname: r.to, search }}>
      <Drawing kind="line" name={r.art} width={40} height={40} />
      <span><strong>{r.label}</strong><small>{r.about}</small></span>
    </Link></li>)}</ul>
  </nav>
}
