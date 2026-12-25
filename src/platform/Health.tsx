import { Card } from '../components/ui/ui'
import { Button, PageHeader } from '../components/ui/workspace'
import { QueryState, RangePicker, Stat } from './Bits'
import { ChartCard } from './charts/Charts'
import type { Health } from './contract'
import { ago, buckets, count, date, sum, usePlatform, useRange } from './shared'

const size = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`

export function PlatformHealth() {
  const { days, setDays } = useRange()
  const q = usePlatform<Health>(`/health?days=${days}`, { keep: true })
  const d = q.data
  return <><PageHeader title="Health" description="Problems on the server, and how full it is." actions={<><RangePicker days={days} setDays={setDays} /><Button onClick={() => void q.refetch()}>Refresh</Button></>} />
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {d && !q.error && <HealthData d={d} days={days} loading={q.isPlaceholderData} />}</>
}

function HealthData({ d, days, loading }: { d: Health; days: number; loading: boolean }) {
  const errors = buckets(d.errors_daily), email = buckets(d.email_daily)
  const failed = sum(d.email_daily, x => x.failed), sent = sum(d.email_daily, x => x.sent)
  const first = d.errors_daily.length < 60 ? 'Day' : 'Week'
  return <div aria-busy={loading} className={loading ? 'pf-loading' : undefined}>
    <div className="pf-stats">
      <Stat label="Server errors" value={count(sum(d.errors_daily, x => x.server_errors))}>In {days} days</Stat>
      <Stat label="Refused sync rows" value={count(sum(d.errors_daily, x => x.sync_refused))}>Changes a phone sent that the server did not accept</Stat>
      <Stat label="Emails that failed" value={count(failed)}>Of {count(sent + failed)} sign-in and account emails</Stat>
      <Stat label="Jobs that failed" value={count(d.jobs.failed)}>{count(d.jobs.waiting)} waiting{d.jobs.oldest_waiting_at && `, oldest from ${ago(d.jobs.oldest_waiting_at).toLowerCase()}`}</Stat>
    </div>
    <div className="pf-half">
      <ChartCard title="Server errors" first={first} note="Requests the server could not finish" kind="bars" labels={errors.map(g => g.label)} series={[{ name: 'Errors', color: 'var(--danger)', values: errors.map(g => sum(g.rows, r => r.server_errors)) }]} empty="No server errors in this period." />
      <ChartCard title="Refused sync rows" first={first} note="A sudden rise can mean a problem in a new app version" kind="bars" labels={errors.map(g => g.label)} series={[{ name: 'Refused', color: 'var(--pf-series)', values: errors.map(g => sum(g.rows, r => r.sync_refused)) }]} empty="No refused changes in this period." />
    </div>
    <div className="pf-half">
      <Card title="Where it failed">{d.top_routes.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Part of the server</th><th>Problem</th><th className="num">Times</th></tr></thead><tbody>{d.top_routes.map(r => <tr key={r.route + r.status}><td><code>{r.route}</code></td><td>{r.status ? `Error ${r.status}` : 'Sync refused'}</td><td className="num">{count(r.calls)}</td></tr>)}</tbody></table></div> : <p className="pf-none">Nothing failed in this period.</p>}</Card>
      <ChartCard title="Emails" first={first} kind="bars" labels={email.map(g => g.label)} series={[{ name: 'Sent', color: 'var(--pf-series)', values: email.map(g => sum(g.rows, r => r.sent)) }, { name: 'Failed', color: 'var(--danger)', values: email.map(g => sum(g.rows, r => r.failed)) }]} empty="No emails in this period." />
    </div>
    <Card title="Database"><dl className="pf-facts"><dt>Size</dt><dd>{size(d.database.size_bytes)}</dd><dt>Open connections</dt><dd>{count(d.database.connections)}</dd><dt>PostgreSQL version</dt><dd>{d.database.version}</dd><dt>Storely database version</dt><dd>{d.database.migration}</dd>{d.jobs.oldest_waiting_at && <><dt>Oldest waiting job</dt><dd>{date(d.jobs.oldest_waiting_at)}</dd></>}</dl></Card>
  </div>
}
