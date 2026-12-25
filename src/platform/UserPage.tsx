import { useState } from 'react'
import { useParams } from 'react-router'
import { api, ApiError } from '../api/client'
import { Avatar } from '../components/ui/Avatar'
import { Alert, Card, Loading } from '../components/ui/ui'
import { Badge, Button } from '../components/ui/workspace'
import { BackLink, History, Notes, Person, PlanBadge, QueryState, ReasonDialog, UserBadge } from './Bits'
import { DayDots } from './charts/Charts'
import type { UserDetail } from './contract'
import { Icon } from './icons'
import { PaymentForm, PaymentList } from './Payments'
import { ago, date, formatDate, usePlatform, words } from './shared'
import { last30Days } from './days'
import { Subscription } from './Subscription'

type Action = 'block' | 'unblock' | 'sign-out'
const ASK: Record<Action, { title: (name: string) => string; body: string; action: string; done: string; danger: boolean }> = {
  block: { title: n => `Block ${n}?`, body: 'They are signed out everywhere and cannot sign in. Their shop data is kept, and you can unblock them later. Staff of their shops can still work.', action: 'Block', done: 'Blocked', danger: true },
  unblock: { title: n => `Unblock ${n}?`, body: 'They can sign in again. Their old sign-ins stay ended.', action: 'Unblock', done: 'They can sign in again', danger: false },
  'sign-out': { title: n => `Sign out ${n} everywhere?`, body: 'They need to sign in again on every device. Work not yet synced stays on their phone.', action: 'Sign out', done: 'Signed out everywhere', danger: true },
}

export function PlatformUser() {
  const { id = '' } = useParams()
  const q = usePlatform<UserDetail>(`/users/${encodeURIComponent(id)}`)
  const missing = q.error instanceof ApiError && q.error.status === 404
  return <><BackLink to="/platform/users">All users</BackLink>
    {missing ? <Alert>No account has this ID. It may have been deleted.</Alert> : q.isPending ? <Loading /> : <QueryState pending={false} error={q.error} retry={() => void q.refetch()} />}
    {q.data && !q.error && <UserData key={q.data.user_id} u={q.data} />}
  </>
}

function UserData({ u }: { u: UserDetail }) {
  const [asking, setAsking] = useState<Action | null>(null)
  const [editing, setEditing] = useState<'plan' | 'payment' | null>(null)
  const name = u.name || u.email
  const path = `/v1/platform/users/${encodeURIComponent(u.user_id)}/`
  return <>
    <header className="pf-head"><div className="pf-who"><Avatar name={name} /><div><h1>{name}</h1><p className="muted">{u.email}{!u.email_verified && ' (not verified)'} · joined {formatDate(u.created_at)} · signs in with {u.sign_in.map(words).join(' or ') || 'nothing yet'}</p></div><UserBadge status={u.status} />{u.is_developer && <Badge tone="info">Developer</Badge>}</div>
      <div className="actions"><Button disabled={!u.devices.length} onClick={() => setAsking('sign-out')}>Sign out everywhere</Button>
        {u.blocked ? <Button variant="primary" onClick={() => setAsking('unblock')}>Unblock</Button> : !u.is_developer && <Button variant="danger" onClick={() => setAsking('block')}><Icon name="lock" />Block</Button>}</div></header>
    {u.blocked && <Alert>Blocked on {formatDate(u.blocked.at)}: {u.blocked.reason ?? 'no reason saved'}. They cannot sign in. Their shop data is kept.</Alert>}
    <div className="pf-half">
      <Card title="Shops">{u.shops.length ? <ul className="pf-rows">{u.shops.map(s => <li key={s.shop_id}><span className="grow"><Person square name={s.name} to={`/platform/shops/${encodeURIComponent(s.shop_id)}`} detail={[words(s.role), ...s.jobs.map(words)].join(' · ')} /></span><PlanBadge premium={s.plan === 'premium'} /></li>)}</ul> : <p className="muted">Signed in, but has not made a shop yet.</p>}</Card>
      <Card title="Devices signed in">{u.devices.length ? <ul className="pf-rows">{u.devices.map(d => <li key={d.id}><Icon name={d.kind === 'android' ? 'app' : 'usage'} /><span className="grow"><strong>{d.label || (d.kind === 'android' ? 'Android phone' : 'Web browser')}</strong><small>{d.kind === 'android' ? `Storely app${d.app_version ? ` ${d.app_version}` : ''}` : 'Website'} · {ago(d.last_used_at)}</small></span></li>)}</ul> : <p className="muted">Not signed in on any device.</p>}</Card>
    </div>
    <div className="pf-half">
      <Card title="Days active"><DayDots days={last30Days()} active={u.active_days} recordedFrom={u.recorded_from} /></Card>
      <Card title="Premium"><p><PlanBadge premium={u.premium} /> {u.premium ? 'Premium covers every shop they own.' : 'Their shops are on the Free plan.'}</p><div className="actions"><Button onClick={() => setEditing('plan')}>{u.premium ? 'Change Premium' : 'Give Premium'}</Button><Button onClick={() => setEditing('payment')}>Record payment</Button></div></Card>
    </div>
    <PaymentList userId={u.user_id} />
    <div className="pf-half">
      <Card title="Sign-in history">{u.security_events.length ? <ul className="pf-rows">{u.security_events.map((e, i) => <li key={i}><span className="grow">{words(e.event)}</span><small>{date(e.created_at)}</small></li>)}</ul> : <p className="muted">Nothing recorded yet.</p>}</Card>
      <History items={u.history} more={`/platform/audit?account_id=${encodeURIComponent(u.user_id)}`} />
    </div>
    <Notes notes={u.notes} target={{ user_id: u.user_id }} />
    {asking && <ReasonDialog {...ASK[asking]} title={ASK[asking].title(name)} onClose={() => setAsking(null)} save={reason => api.post(path + asking, { reason })} />}
    {editing === 'plan' && <Subscription userId={u.user_id} onClose={() => setEditing(null)} />}
    {editing === 'payment' && <PaymentForm person={{ user_id: u.user_id, name: u.name, email: u.email }} onClose={() => setEditing(null)} />}
  </>
}
