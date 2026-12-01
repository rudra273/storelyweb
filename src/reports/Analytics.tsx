import { Empty } from '../components/ui/ui'
import { KpiSkeletons } from '../components/ui/states'
import { formatMoney, formatQty } from '../lib/money'
import { BarChart, HBars, LineChart } from './charts'
import { DownloadBar, PeriodPicker, Tile } from './ReportBits'
import { useReport, useReportDownload, type Analytics as Data } from './queries'
import { State } from './State'
import { usePeriod } from './usePeriod'

/** The phone's Reports dashboard tiles: best and worst items, busy days, profit, commission. */
export function Analytics() {
  const period = usePeriod()
  const params = { from: period.from, to: period.to }
  const query = useReport<Data>('analytics', params, !period.invalid)
  const save = useReportDownload('analytics', params)
  return (
    <div>
      <PeriodPicker period={period} />
      {period.invalid ? <Empty title="Pick a start and an end date">The start must not be after the end.</Empty> : (
        <State query={query} fallback={<KpiSkeletons count={3} />}>
          {(a) => {
            const sold = a.top_by_revenue.length > 0
            return (
              <>
                <DownloadBar save={save} />
                <div className="kpis">
                  <Tile label="Gross Profit" value={formatMoney(a.gross_profit)} tone={Number(a.gross_profit) < 0 ? 'bad' : 'good'} />
                  <Tile label="Commission Paid" value={formatMoney(a.commission_paid)} />
                  <Tile label="Net Profit" value={formatMoney(a.net_profit)} tone={Number(a.net_profit) < 0 ? 'bad' : undefined} />
                </div>
                {!sold ? <Empty title="No sales in this period" /> : (
                  <>
                    {a.profit_trend.length > 0 && (
                      <section className="card wide">
                        <h2>Monthly Profit Trend</h2>
                        <LineChart title="Monthly Profit Trend" points={a.profit_trend.map((m) => ({ label: m.month, value: Number(m.profit) }))} />
                      </section>
                    )}
                    <section className="card wide">
                      <h2>Busy Day of Week (Revenue)</h2>
                      <BarChart title="Busy Day of Week (Revenue)" points={a.busy_days.map((d) => ({ label: d.day, value: Number(d.revenue) }))} />
                    </section>
                    <div className="grid-2">
                      <section className="card">
                        <h2>Top 10 Products by Revenue</h2>
                        <HBars rows={a.top_by_revenue.map((p) => ({ label: p.name, value: Number(p.revenue) }))} />
                      </section>
                      <section className="card">
                        <h2>Top 10 by Units Sold</h2>
                        <HBars format={formatQty} rows={a.top_by_units.map((p) => ({ label: p.name, value: Number(p.units) }))} />
                      </section>
                      <section className="card">
                        <h2>Top 10 — Highest Profit Items</h2>
                        <HBars rows={a.top_by_profit.map((p) => ({ label: p.name, value: Number(p.profit) }))} />
                      </section>
                      <section className="card">
                        <h2>Bottom 10 — Lowest Margin Items</h2>
                        <div className="table-wrap"><table className="table">
                          <thead><tr><th>Item</th><th className="num">Profit</th><th className="num">Margin</th></tr></thead>
                          <tbody>{a.low_margin.map((m) => <tr key={m.name}>
                            <td>{m.name}</td>
                            <td className="num">{formatMoney(m.profit)}</td>
                            <td className="num">{m.margin_percent == null ? <span className="muted">No cost price</span> : `${m.margin_percent}%`}</td>
                          </tr>)}</tbody>
                        </table></div>
                      </section>
                      {a.profit_by_category.length > 0 && (
                        <section className="card">
                          <h2>Profit by Category</h2>
                          <HBars rows={a.profit_by_category.map((c) => ({ label: c.category, value: Number(c.profit) }))} />
                        </section>
                      )}
                    </div>
                  </>
                )}
              </>
            )
          }}
        </State>
      )}
    </div>
  )
}
