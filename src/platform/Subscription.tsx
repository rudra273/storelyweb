import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, request } from '../api/client'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toastContext'
import { Alert, Field, Loading } from '../components/ui/ui'
import { Button } from '../components/ui/workspace'
import { describeError, useAction } from '../components/useAction'
import { Status } from './Bits'
import type { Schemas } from './contract'
import { localDate, useRefreshPlatform } from './shared'

type Account = Schemas['AccountSubscriptionOut']
/** Premium is on the owner's account: load it fresh (its revision guards the change), then edit it. */
export function Subscription({ userId, onClose }: { userId: string; onClose: () => void }) {
  const refresh = useRefreshPlatform()
  const toast = useToast()
  const q = useQuery({ queryKey: ['platform', 'account-subscription', userId], queryFn: () => api.get<Account>(`/v1/platform/accounts/${encodeURIComponent(userId)}/subscription`), retry: false, staleTime: 0 })
  if (!q.data) return <Modal title="Account subscription" onClose={onClose}>{q.error ? <><Alert>{describeError(q.error)}</Alert><Button onClick={() => void q.refetch()}>Retry</Button></> : <Loading />}</Modal>
  return <AccountForm key={q.data.revision} row={q.data} onClose={onClose} onSaved={() => { toast('Premium saved'); onClose(); void refresh() }} />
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
  return <Modal title={`Subscription: ${row.email}`} onClose={onClose} canClose={!busy}><form onSubmit={submit}>{error && <Alert>{error} Close this and open it again before retrying a changed subscription.</Alert>}<p>This is the owner’s account. It applies to all their businesses ({row.owned_businesses} of {row.business_limit}).</p><p>Current status: <Status value={row.effective_status} /> · revision {row.revision}</p><label>Action <select value={action} onChange={e => { setAction(e.target.value); setConfirmed(false) }}><option value="extend">Grant / renew / extend</option><option value="resume">Resume</option><option value="free" disabled={row.plan === 'free'}>Move to Free</option><option value="suspend" disabled={row.plan === 'free'}>Suspend</option><option value="expire" disabled={row.plan === 'free'}>Expire now</option></select></label>{!isFree && <><Field label="Premium starts" type="datetime-local" required value={start} onChange={e => { setStart(e.target.value); setConfirmed(false) }} /><Field label="Premium ends" type="datetime-local" required min={start} value={end} onChange={e => { setEnd(e.target.value); setConfirmed(false) }} /></>}<Field label="Reason" required maxLength={500} value={reason} onChange={e => { setReason(e.target.value); setConfirmed(false) }} /><p>Save sets this exact interval and status for every business this account owns. Expire and Free drop the account to the Free plan (cloud sync continues and web becomes read-only). Suspend stops cloud access immediately. Local phone records are retained.</p><label className="check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />I confirm this subscription change for {row.email}.</label><Button type="submit" variant={status === 'active' ? 'primary' : 'danger'} disabled={busy || !confirmed || !reason.trim() || (!isFree && (!start || !end || end <= start))}>{busy ? 'Saving…' : 'Save subscription'}</Button></form></Modal>
}
