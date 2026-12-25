import { useState } from 'react'
import { useParams } from 'react-router'
import { ApiError } from '../api/client'
import { Avatar } from '../components/ui/Avatar'
import { Alert, Card, Loading } from '../components/ui/ui'
import { Button } from '../components/ui/workspace'
import { BackLink, History, Info, Notes, Person, QueryState, Stat, Status, UserBadge } from './Bits'
import { Bars, DayDots, Meter } from './charts/Charts'
import type { ShopDetail } from './contract'
import { Icon } from './icons'
import { AGENTS, ago, count, formatDate, usePlatform, words } from './shared'
import { last30Days } from './days'
import { Subscription } from './Subscription'

export function PlatformShop() {
  const { id = '' } = useParams()
  const q = usePlatform<ShopDetail>(`/shops/${encodeURIComponent(id)}`)
  const missing = q.error instanceof ApiError && q.error.status === 404
  return <><BackLink to="/platform/shops">All shops</BackLink>
    {missing ? <Alert>No shop has this ID. It may have been deleted.</Alert> : q.isPending ? <Loading /> : <QueryState pending={false} error={q.error} retry={() => void q.refetch()} />}
    {q.data && !q.error && <ShopData key={q.data.shop_id} s={q.data} />}
  </>
}

function ShopData({ s }: { s: ShopDetail }) {
  const [editing, setEditing] = useState(false)
  const premium = s.effective_status === 'active'
  const uses = s.ai_30d.analyst + s.ai_30d.biller + s.ai_30d.stocker
  const days = last30Days()
  const counted = days.filter(d => s.recorded_from && d >= s.recorded_from).length
  return <>
    <header className="pf-head"><div className="pf-who"><Avatar square name={s.name} /><div><h1>{s.name}</h1><p className="muted">Joined {formatDate(s.created_at)} · last sync {ago(s.last_sync_at).toLowerCase()}</p><p className="muted pf-id">{s.shop_id}</p></div><Status value={premium ? 'premium' : s.effective_status} /></div>
      {s.owner_user_id ? <Button variant="primary" onClick={() => setEditing(true)}>{premium ? 'Change Premium' : 'Give Premium'}</Button> : <span className="muted">No owner account</span>}</header>
    <div className="pf-stats">
      <Stat label="Items" value={count(s.item_count)}>Synced</Stat>
      <Stat label="Bills" value={count(s.bill_count)}>{count(s.bills_30d)} in 30 days</Stat>
      <Stat label="Purchases" value={count(s.purchases_count)}>Synced</Stat>
      <Stat label="AI uses" value={count(uses)}>In 30 days{s.ai_30d.failed > 0 && ` · ${count(s.ai_30d.failed)} did not finish`}</Stat>
    </div>
    <div className="pf-half">
      <Card title="Plan">{s.limits ? <><Meter label="Items on Free" used={s.limits.items_used} max={s.limits.items_max} /><Meter label="Bills on Free" used={s.limits.bills_used} max={s.limits.bills_max} /></> : <dl className="pf-facts"><dt>Premium started</dt><dd>{formatDate(s.starts_at)}</dd><dt>Premium ends</dt><dd>{formatDate(s.ends_at)}</dd></dl>}</Card>
      <Card title="AI by helper, 30 days">{uses ? <Bars rows={AGENTS.map(a => ({ label: a.name, value: s.ai_30d[a.key] }))} /> : <p className="muted">Has not used Storely AI{counted < 30 ? ' since counting began' : ''}.</p>}</Card>
    </div>
    <div className="pf-half">
      <Card title="Days active"><DayDots days={days} active={s.active_days} recordedFrom={s.recorded_from} /></Card>
      <Card title="Devices">{s.devices.length ? <ul className="pf-rows">{s.devices.map((d, i) => <li key={i}><Icon name="app" /><span className="grow">{d.label || 'Phone'}</span><small>{d.retired ? 'Replaced' : ago(d.last_seen_at)}</small></li>)}</ul> : <p className="muted">No phone has synced this shop.</p>}</Card>
    </div>
    <Card title="People">{s.people.length ? <ul className="pf-rows">{s.people.map(p => <li key={p.user_id}><span className="grow"><Person name={p.name || 'No name'} to={`/platform/users/${encodeURIComponent(p.user_id)}`} detail={[words(p.role), ...p.jobs.map(words)].join(' · ')} /></span><UserBadge status={p.status} /></li>)}</ul> : <p className="muted">No one belongs to this shop.</p>}</Card>
    <Info>You see counts only. This shop’s bills, customers, prices and AI questions stay private.</Info>
    <div className="pf-half"><Notes notes={s.notes} target={{ shop_id: s.shop_id }} /><History items={s.history} more={`/platform/audit?shop_id=${encodeURIComponent(s.shop_id)}`} /></div>
    {editing && s.owner_user_id && <Subscription userId={s.owner_user_id} onClose={() => setEditing(false)} />}
  </>
}
