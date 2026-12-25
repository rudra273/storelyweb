import { Card } from '../components/ui/ui'
import { PageHeader } from '../components/ui/workspace'
import { Info, QueryState, RangePicker, Stat } from './Bits'
import { FeatureBars, VersionBars } from './Breakdown'
import { Bars, ChartCard } from './charts/Charts'
import type { UsageReport } from './contract'
import { count, countingNote, formatDay, people, usePlatform, useRange } from './shared'

export function PlatformUsage() {
  const { days, setDays } = useRange()
  const q = usePlatform<UsageReport>(`/usage?days=${days}`, { keep: true })
  return <><PageHeader title="Usage" description="Who comes back, and what they use." actions={<RangePicker days={days} setDays={setDays} />} />
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {q.data && !q.error && <UsageData d={q.data} days={days} loading={q.isPlaceholderData} />}</>
}

function UsageData({ d, days, loading }: { d: UsageReport; days: number; loading: boolean }) {
  const from = d.daily[0]?.day
  const note = from ? countingNote(d.recorded_from, from, 0) : null
  const latest = d.daily[d.daily.length - 1]
  const setup = d.setup.new_accounts ? Math.round(d.setup.made_first_bill_7d / d.setup.new_accounts * 100) : null
  const labels = d.daily.map(x => formatDay(x.day))
  const share = (part: number | null, all: number) => part === null ? 'Too early' : all ? `${count(part)} · ${Math.round(part / all * 100)}%` : '—'
  return <div aria-busy={loading} className={loading ? 'pf-loading' : undefined}>
    {note && <Info>{note}. {d.recorded_from ? 'Earlier days show as 0 because they were not counted, not because nobody came.' : 'Numbers appear after the first full day.'}</Info>}
    <div className="pf-stats">
      <Stat label="People in a day" value={latest ? count(latest.people) : '—'}>{latest ? `On ${formatDay(latest.day)}` : 'No full day yet'}</Stat>
      <Stat label="People in a week" value={count(d.weekly_people)}>Last 7 full days</Stat>
      <Stat label="People in a month" value={count(d.monthly_people)}>Last 30 full days</Stat>
      <Stat label="Set up their shop" value={setup === null ? '—' : `${setup}%`}>{setup === null ? 'No new accounts in this period' : `${count(d.setup.made_first_bill_7d)} of ${count(d.setup.new_accounts)} new accounts synced a bill within 7 days`}</Stat>
    </div>
    <div className="pf-half">
      <ChartCard title="People each day" kind="line" labels={labels} series={[{ name: 'People', color: 'var(--pf-series)', values: d.daily.map(x => x.people) }]} />
      <ChartCard title="Shops used each day" note="Shops where someone used the app or website" kind="line" labels={labels} series={[{ name: 'Shops', color: 'var(--pf-series)', values: d.daily.map(x => x.shops) }]} />
    </div>
    <div className="pf-half">
      <Card title="App or website"><p className="pf-sub">Busiest day in this period. Some people use both.</p><Bars rows={[{ label: 'Android app', value: Math.max(0, ...d.daily.map(x => x.android)) }, { label: 'Website', value: Math.max(0, ...d.daily.map(x => x.web)) }]} /></Card>
      <VersionBars versions={d.versions} days={days} />
    </div>
    <Card title="Do new people come back?"><p className="pf-sub">New accounts by the week they joined, and how many used Storely again later.</p>
      {d.retention.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Week starting</th><th className="num">New people</th><th className="num">Back after 7 days</th><th className="num">Back after 30 days</th></tr></thead><tbody>{d.retention.map(r => <tr key={r.week_start}><td>{formatDay(r.week_start, true)}</td><td className="num">{count(r.new_people)}</td><td className="num">{share(r.returned_7d, r.new_people)}</td><td className="num">{share(r.returned_30d, r.new_people)}</td></tr>)}</tbody></table></div> : <p className="pf-none">This needs at least one full week of counting.</p>}</Card>
    <FeatureBars features={d.features} total={Math.max(1, ...d.features.map(f => f.shops))} />
    <p className="muted">Only use that reached the server is counted. {people(d.monthly_people)} in a month does not include people who only work offline.</p>
  </div>
}
