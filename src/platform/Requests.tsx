import { QueryState, Pager, Status } from './Bits'
import { useState, type FormEvent } from 'react'
import { request } from '../api/client'
import { Modal } from '../components/ui/Modal'
import { Alert, Card, Field } from '../components/ui/ui'
import { Button } from '../components/ui/workspace'
import { useAction } from '../components/useAction'
import { date, formatDate, localDate, PAGE, query, usePlatform, useRefreshPlatform, type Schemas } from './shared'

type PremiumRequest = Schemas['PlatformRequestOut']
// Agreed contract: approval goes to the requesting account (no approved_email) and reason is optional.
// Written against that contract until schema.d.ts is regenerated from the new openapi.json.
type ReviewBody = Omit<Schemas['ReviewIn'], 'approved_email' | 'reason'> & { reason?: string }
const STATES = [['pending', 'Waiting'], ['contacted', 'Contacted'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['activated', 'Premium on'], ['', 'All']] as const
export function PremiumRequests() {
  const [filter, setFilter] = useState('pending')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<PremiumRequest | null>(null)
  const [notice, setNotice] = useState('')
  const refresh = useRefreshPlatform()
  const q = usePlatform<PremiumRequest[]>(`/premium-requests${query({ status: filter, limit: PAGE, offset })}`)
  return <Card title="Requests"><p className="pf-sub">Approving turns Premium on at once for the person who asked, for all their shops.</p>
    {notice && <Alert kind="success">{notice}</Alert>}
    <label className="pf-inline">Status <select value={filter} onChange={e => { setFilter(e.target.value); setOffset(0) }}>{STATES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {q.data && !q.error && <>{q.data.length === 0 ? <p className="pf-none">{filter === 'pending' ? 'No requests waiting.' : 'No requests here.'}</p> : <ul className="pf-rows">{q.data.map(r => <li key={r.id}>
      <span className="grow"><strong>{r.shop_name}</strong><small>{r.contact_name} · <a href={`tel:${r.phone}`}>{r.phone}</a> · {date(r.created_at)}</small><small>{r.channel === 'web' ? 'Web' : 'Phone'} · {r.request_kind === 'new_cloud' ? 'new web shop' : 'existing business'} · {r.approved_email || r.requested_email || 'no account'}{r.starts_at && ` · ${formatDate(r.starts_at)} to ${formatDate(r.ends_at)}`}</small><small>Agreed to be contacted: {date(r.consent_at)}</small></span>
      <Status value={r.status} />{!['rejected','activated'].includes(r.status) && <Button variant={r.status === 'pending' ? 'primary' : 'secondary'} aria-label={`Review ${r.shop_name}`} onClick={() => setSelected(r)}>Review</Button>}</li>)}</ul>}
      <Pager offset={offset} setOffset={setOffset} more={q.data.length === PAGE} /></>}
    {selected && <Review key={selected.id} row={selected} onClose={() => setSelected(null)} onSaved={saved => { setSelected(null); setNotice(saved.status === 'activated' ? `Premium is on for the account of ${selected.shop_name}.` : `Saved: ${selected.shop_name} is ${saved.status}.`); void refresh() }} />}
  </Card>
}
function Review({ row, onClose, onSaved }: { row: PremiumRequest; onClose: () => void; onSaved: (saved: Schemas['RequestOut']) => void }) {
  const [status, setStatus] = useState<'contacted' | 'approved' | 'rejected'>(row.status === 'approved' ? 'approved' : 'contacted')
  const [start, setStart] = useState(() => localDate(row.starts_at ?? new Date().toISOString()))
  const [end, setEnd] = useState(() => localDate(row.ends_at ?? new Date(Date.now()+30*86400000).toISOString()))
  const [reason, setReason] = useState('')
  const { busy, error, run } = useAction()
  async function submit(e: FormEvent) {
    e.preventDefault()
    const note = reason.trim()
    const body: ReviewBody = { status, expected_revision: row.revision, ...(note ? { reason: note } : {}), ...(status === 'approved' ? { starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString() } : {}) }
    const saved = await run(() => request<Schemas['RequestOut']>('PUT', `/v1/platform/premium-requests/${row.id}`, { body }))
    if (saved) onSaved(saved)
  }
  return <Modal title={`Review ${row.shop_name}`} onClose={onClose} canClose={!busy}><form onSubmit={submit}>{error && <Alert>{error} Reload the queue before retrying a changed request. An account that already has Premium is changed from its page under Users.</Alert>}<p>{row.contact_name} · {row.phone}</p><label>Decision <select value={status} onChange={e => setStatus(e.target.value as typeof status)}><option value="contacted">Contacted</option><option value="approved">Approve</option><option value="rejected">Reject</option></select></label>
    {status === 'approved' && <><p>Premium goes to: <strong>{row.requested_email ?? row.approved_email ?? 'the requesting account'}</strong></p><Field label="Premium starts" type="datetime-local" required value={start} onChange={e => setStart(e.target.value)} /><Field label="Premium ends" type="datetime-local" min={start} required value={end} onChange={e => setEnd(e.target.value)} /><p>{row.request_kind === 'new_cloud' ? 'Premium turns on for this account as soon as you save. The account then creates its new empty shop from the web.' : 'Premium turns on for this account as soon as you save, for all its businesses. The business keeps its data; nothing is uploaded.'}</p></>}
    <Field label="Reason (optional)" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /><Button type="submit" variant="primary" disabled={busy || (status === 'approved' && (!start || !end || end <= start))}>{busy ? 'Saving…' : 'Save review'}</Button></form></Modal>
}
