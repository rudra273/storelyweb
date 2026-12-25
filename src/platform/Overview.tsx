import { Link } from 'react-router'
import { Card } from '../components/ui/ui'
import { PageHeader } from '../components/ui/workspace'
import { Change, QueryState, RangePicker, Stat } from './Bits'
import { FeatureBars, VersionBars } from './Breakdown'
import { ChartCard } from './charts/Charts'
import type { Dashboard } from './contract'
import { Icon, type IconName } from './icons'
import { AGENTS, buckets, count, countingNote, date, estimate, formatDay, plural, sum, usePlatform, useRange } from './shared'

export function PlatformOverview() {
  const { days, setDays } = useRange()
  const q = usePlatform<Dashboard>(`/dashboard?days=${days}`, { keep: true })
  const d = q.data
  return <><PageHeader title="Home" description={d ? `How Storely is doing. Full days up to ${formatDay(d.to, true)}.` : 'How Storely is doing.'} actions={<RangePicker days={days} setDays={setDays} />} />
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {d && !q.error && <HomeData d={d} days={days} loading={q.isPlaceholderData} />}
  </>
}

function HomeData({ d, days, loading }: { d: Dashboard; days: number; loading: boolean }) {
  const note = countingNote(d.recorded_from, d.from, days)
  const groups = buckets(d.daily)
  const labels = groups.map(g => g.label)
  const first = d.daily.length < 60 ? 'Day' : 'Week'
  return <div aria-busy={loading} className={loading ? 'pf-loading' : undefined}>
    <div className="pf-stats">
      <Stat label="Active people" value={count(d.active_people.current)}><Change {...d.active_people} days={days} note={note} /></Stat>
      <Stat label="Shops that made a bill" value={count(d.billing_shops.current)}><Change {...d.billing_shops} days={days} /></Stat>
      <Stat label="New accounts" value={count(d.new_accounts.current)}><Change {...d.new_accounts} days={days} /></Stat>
      <Stat label="Premium shops" value={count(d.premium_shops)}>{d.total_shops ? `${Math.round(d.premium_shops / d.total_shops * 100)}% of ${plural(d.total_shops, 'shop')}` : 'No shops yet'} · {plural(d.total_accounts, 'account')}</Stat>
    </div>
    <div className="pf-two">
      <ChartCard title="Active people each day" note={`Used the app or website and synced that day${note?.startsWith('Counting') ? `. ${note}` : ''}`} kind="line" labels={d.daily.map(x => formatDay(x.day))} series={[{ name: 'People', color: 'var(--pf-series)', values: d.daily.map(x => x.active_people) }]} empty={note ?? undefined} />
      <Attention d={d} />
    </div>
    <div className="pf-half">
      <ChartCard title="Storely AI uses" first={first} note={`${plural(d.ai.uses, 'use')}, estimated cost ${estimate(d.ai.cost, d.ai.cost_complete).replace('Unknown', 'unknown')}`} kind="bars" labels={labels} series={AGENTS.map(a => ({ name: a.name, color: a.color, values: groups.map(g => sum(g.rows, r => r.ai[a.key])) }))} />
      <ChartCard title="New accounts" first={first} note={`${plural(d.new_accounts.current, 'person', 'people')}, ${plural(d.new_shops.current, 'new shop')}`} kind="bars" labels={labels} series={[{ name: 'New accounts', color: 'var(--pf-series)', values: groups.map(g => sum(g.rows, r => r.new_accounts)) }]} />
    </div>
    <div className="pf-half"><FeatureBars features={d.features} total={d.total_shops} /><VersionBars versions={d.versions} days={days} /></div>
  </div>
}

function Attention({ d }: { d: Dashboard }) {
  const a = d.attention
  const items: { to: string; icon: IconName; title: string; note: string }[] = []
  if (!a.ai_enabled) items.push({ to: '/platform/ai', icon: 'ai', title: 'Storely AI is stopped', note: 'No shop can use it until you turn it on' })
  if (a.open_requests) items.push({ to: '/platform/premium', icon: 'premium', title: `${plural(a.open_requests, 'Premium request')} to answer`, note: `Oldest is from ${date(a.oldest_request_at)}` })
  if (a.premium_ending_7d) items.push({ to: '/platform/premium?ending=7', icon: 'money', title: `Premium ends this week for ${plural(a.premium_ending_7d, 'account')}`, note: 'Extend it or ask for the renewal' })
  if (a.errors_yesterday) items.push({ to: '/platform/health', icon: 'health', title: `${plural(a.errors_yesterday, 'server error')} yesterday`, note: 'See which part of the server failed' })
  if (a.ai_enabled && a.ai_limit_used_pct >= 80) items.push({ to: '/platform/ai?tab=limits', icon: 'ai', title: `AI has used ${Math.round(a.ai_limit_used_pct)}% of today’s limit`, note: 'It stops for everyone at 100%' })
  if (a.near_free_limit) items.push({ to: '/platform/shops?status=near_limit', icon: 'shops', title: `${plural(a.near_free_limit, 'Free shop')} close to the limit`, note: 'Good people to offer Premium' })
  return <Card title="Needs attention">{items.length ? <ul className="pf-todo">{items.map(i => <li key={i.title}><Link to={i.to}><span className="pf-tile"><Icon name={i.icon} /></span><span><strong>{i.title}</strong><small>{i.note}</small></span></Link></li>)}</ul> : <p className="muted">Nothing needs you right now.</p>}</Card>
}
