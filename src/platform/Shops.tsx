import { QueryState, Pager, Status } from './Bits'
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, request } from '../api/client'
import { Modal } from '../components/ui/Modal'
import { Alert, Empty, Field, Loading } from '../components/ui/ui'
import { Button, PageHeader } from '../components/ui/workspace'
import { describeError, useAction } from '../components/useAction'
import { useDebounced } from '../lib/useDebounced'
import { date, localDate, PAGE, usePlatform, useRefreshPlatform, type Schemas } from './shared'

type Shop = Schemas['PlatformShopOut']
export function PlatformShops() {
  const [search, setSearch] = useState('')
  const term = useDebounced(search, 250)
  const [status, setStatus] = useState('all')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<Shop | null>(null)
  const refresh = useRefreshPlatform()
  const q = usePlatform<Schemas['PlatformShopsOut']>(`/shops?${new URLSearchParams({ search: term, status, offset: String(offset), limit: String(PAGE) })}`)
  return <><PageHeader title="Shops" description="Registered shops and their owners. Premium is on the owner’s account and covers all their businesses." actions={<Button onClick={() => void q.refetch()}>Refresh</Button>} /><div className="platform-filters"><Field label="Search shop name, ID or owner email" value={search} onChange={e => { setSearch(e.target.value); setOffset(0) }} maxLength={120} /><label>Subscription <select value={status} onChange={e => { setStatus(e.target.value); setOffset(0) }}>{['all','free','active','scheduled','expired','suspended'].map(s => <option key={s}>{s}</option>)}</select></label></div>
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {q.data && !q.error && <><p className="muted">{q.data.total} shops match</p>{q.data.items.length === 0 ? <Empty title="No matching shops" /> : <div className="table-wrap"><table className="table"><thead><tr><th>Shop</th><th>Owner</th><th>Owner’s subscription</th><th>Premium interval</th><th>Cloud activity</th><th>Manage</th></tr></thead><tbody>{q.data.items.map(s => <tr key={s.shop_id}><td><strong>{s.name}</strong><small>{s.shop_id}</small><small>Registered {date(s.created_at)}</small></td><td>{s.owner_email ?? 'No owner'}</td><td><Status value={s.effective_status} /><small>Revision {s.revision}</small></td><td>{date(s.starts_at)}<small>to {date(s.ends_at)}</small></td><td>{s.device_count} devices<small>Last sync: {date(s.last_sync_at)}</small></td><td>{s.owner_user_id ? <Button onClick={() => setSelected(s)}>Manage {s.name}</Button> : <small>No owner account</small>}<small><Link to={`/platform/history?shop_id=${encodeURIComponent(s.shop_id)}`}>Shop history</Link></small>{s.owner_user_id && <small><Link to={`/platform/history?account_id=${encodeURIComponent(s.owner_user_id)}`}>Account history</Link></small>}</td></tr>)}</tbody></table></div>}<Pager offset={offset} setOffset={setOffset} more={offset+PAGE < q.data.total} /></>}
    {selected?.owner_user_id && <Subscription key={selected.shop_id} userId={selected.owner_user_id} onClose={() => setSelected(null)} onSaved={() => { setSelected(null); void refresh() }} />}
  </>
}
type Account = Schemas['AccountSubscriptionOut']
/** Premium is on the owner's account: load it fresh (its revision guards the change), then edit it. */
function Subscription({ userId, onClose, onSaved }: { userId: string; onClose: () => void; onSaved: () => void }) {
  const q = useQuery({ queryKey: ['platform', 'account-subscription', userId], queryFn: () => api.get<Account>(`/v1/platform/accounts/${encodeURIComponent(userId)}/subscription`), retry: false, staleTime: 0 })
  if (!q.data) return <Modal title="Account subscription" onClose={onClose}>{q.error ? <><Alert>{describeError(q.error)}</Alert><Button onClick={() => void q.refetch()}>Retry</Button></> : <Loading />}</Modal>
  return <AccountForm key={q.data.revision} row={q.data} onClose={onClose} onSaved={onSaved} />
}
function AccountForm({ row, onClose, onSaved }: { row: Account; onClose: () => void; onSaved: () => void }) {
  const [action, setAction] = useState('extend')
  const [start, setStart] = useState(() => localDate(row.starts_at ?? new Date().toISOString()))
  const [end, setEnd] = useState(() => localDate(row.ends_at ?? new Date(Date.now()+30*86400000).toISOString()))
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const { busy, error, run } = useAction()
  const status = action === 'free' ? 'free' : action === 'suspend' ? 'suspended' : action === 'expire' ? 'expired' : 'active'
  const isFree = status === 'free'
  async function submit(e: FormEvent) {
    e.preventDefault()
    const body: Schemas['SubscriptionChange'] = {
      status,
      starts_at: isFree ? null : new Date(start).toISOString(),
      ends_at: isFree ? null : new Date(end).toISOString(),
      expected_revision: row.revision,
      reason: reason.trim(),
    }
    const saved = await run(() => request<Account>('PUT', `/v1/platform/accounts/${encodeURIComponent(row.user_id)}/subscription`, { body }))
    if (saved) onSaved()
  }
  return <Modal title={`Subscription: ${row.email}`} onClose={onClose} canClose={!busy}><form onSubmit={submit}>{error && <Alert>{error} Reload the shop list before retrying a changed subscription.</Alert>}<p>This is the owner’s account. It applies to all their businesses ({row.owned_businesses} of {row.business_limit}).</p><p>Current status: <Status value={row.effective_status} /> · revision {row.revision}</p><label>Action <select value={action} onChange={e => { setAction(e.target.value); setConfirmed(false) }}><option value="extend">Grant / renew / extend</option><option value="resume">Resume</option><option value="free" disabled={row.plan === 'free'}>Move to Free</option><option value="suspend" disabled={row.plan === 'free'}>Suspend</option><option value="expire" disabled={row.plan === 'free'}>Expire now</option></select></label>{!isFree && <><Field label="Premium starts" type="datetime-local" required value={start} onChange={e => { setStart(e.target.value); setConfirmed(false) }} /><Field label="Premium ends" type="datetime-local" required min={start} value={end} onChange={e => { setEnd(e.target.value); setConfirmed(false) }} /></>}<Field label="Reason" required maxLength={500} value={reason} onChange={e => { setReason(e.target.value); setConfirmed(false) }} /><p>Save sets this exact interval and status for every business this account owns. Expire and Free drop the account to the Free plan (cloud sync continues and web becomes read-only). Suspend stops cloud access immediately. Local phone records are retained.</p><label className="check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />I confirm this subscription change for {row.email}.</label><Button type="submit" variant={status === 'active' ? 'primary' : 'danger'} disabled={busy || !confirmed || !reason.trim() || (!isFree && (!start || !end || end <= start))}>{busy ? 'Saving…' : 'Save subscription'}</Button></form></Modal>
}
