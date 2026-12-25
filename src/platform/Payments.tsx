import { useState } from 'react'
import { api } from '../api/client'
import { Card, Field } from '../components/ui/ui'
import { Badge, Button } from '../components/ui/workspace'
import { useDebounced } from '../lib/useDebounced'
import { useRetryKey } from '../lib/retryKey'
import { Pager, QueryState, ReasonDialog } from './Bits'
import type { Found, Page, Payment, PaymentIn, PaymentMethod } from './contract'
import { addDays, formatDay, PAGE, query, paid, rupees, todayIst, usePlatform } from './shared'

export interface Payer { user_id: string; name: string | null; email: string }
const METHODS: Record<PaymentMethod, string> = { upi: 'UPI', bank: 'Bank transfer', cash: 'Cash', card: 'Card', other: 'Other' }

export function PaymentList({ userId }: { userId?: string }) {
  const [offset, setOffset] = useState(0)
  const [removing, setRemoving] = useState<Payment | null>(null)
  const q = usePlatform<Page<Payment>>(`/payments${query({ user_id: userId, limit: PAGE, offset })}`, { keep: true })
  return <Card title="Payments"><p className="pf-sub">Payments you typed in here. Recording one does not change Premium by itself.</p>
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {q.data && !q.error && (q.data.items.length === 0 ? <p className="pf-none">No payments recorded.</p> : <><ul className="pf-rows">{q.data.items.map(p => <li key={p.id} className={p.voided_at ? 'pf-void' : undefined}>
      <span className="grow"><strong>{paid(p.amount)}</strong>{!userId && <> · {p.name || p.email || 'Deleted account'}</>}<small>{METHODS[p.method]}{p.reference && ` · ${p.reference}`} · paid {formatDay(p.paid_on, true)} · for {formatDay(p.period_start, true)} to {formatDay(p.period_end, true)}</small>{p.voided_at && <small>Cancelled: {p.void_reason}</small>}</span>
      {p.voided_at ? <Badge>Cancelled</Badge> : <Button size="sm" aria-label={`Cancel payment of ${paid(p.amount)} on ${formatDay(p.paid_on, true)}`} onClick={() => setRemoving(p)}>Cancel entry</Button>}</li>)}</ul>
      <Pager offset={offset} setOffset={setOffset} more={offset + PAGE < q.data.total} /></>)}
    {removing && <ReasonDialog title="Cancel this payment entry?" body={`${rupees(removing.amount)} stays in the list, marked cancelled, and no longer counts as income. No money is refunded.`} action="Cancel entry" danger done="Payment entry cancelled" onClose={() => setRemoving(null)} save={reason => api.post(`/v1/platform/payments/${encodeURIComponent(removing.id)}/void`, { reason })} />}
  </Card>
}

export function PaymentForm({ person, onClose }: { person: Payer | null; onClose: () => void }) {
  const today = todayIst()
  const [payer, setPayer] = useState(person)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('upi')
  const [paidOn, setPaidOn] = useState(today)
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(addDays(today, 29))
  const [reference, setReference] = useState('')
  const retryKey = useRetryKey()
  const valid = payer && /^\d{1,9}(\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0 && paidOn && paidOn <= today && start && end && end >= start
  return <ReasonDialog title={payer ? `Record payment from ${payer.name || payer.email}` : 'Record payment'} body="This only writes down money you already received. Change Premium separately." action="Save payment" done="Payment saved" blocked={!valid} onClose={onClose}
    save={reason => {
      const body: Omit<PaymentIn, 'idempotency_key'> = { user_id: payer!.user_id, amount: amount.trim(), method, paid_on: paidOn, period_start: start, period_end: end, ...(reference.trim() ? { reference: reference.trim() } : {}), reason }
      return api.post('/v1/platform/payments', { ...body, idempotency_key: retryKey(body) })
    }}>
    {!person && <PersonPicker payer={payer} pick={setPayer} />}
    <div className="form-grid">
      <Field label="Amount (₹)" inputMode="decimal" required value={amount} onChange={e => setAmount(e.target.value)} error={amount && !/^\d{1,9}(\.\d{1,2})?$/.test(amount.trim()) ? 'Enter an amount like 499 or 499.50.' : undefined} />
      <label>Paid by<select value={method} onChange={e => setMethod(e.target.value as PaymentMethod)}>{Object.entries(METHODS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <Field label="Paid on" type="date" required max={today} value={paidOn} onChange={e => setPaidOn(e.target.value)} />
      <Field label="Reference (optional)" maxLength={100} value={reference} onChange={e => setReference(e.target.value)} />
      <Field label="Premium from" type="date" required value={start} onChange={e => setStart(e.target.value)} />
      <Field label="Premium to" type="date" required min={start} value={end} onChange={e => setEnd(e.target.value)} />
    </div>
  </ReasonDialog>
}

function PersonPicker({ payer, pick }: { payer: Payer | null; pick: (p: Payer | null) => void }) {
  const [text, setText] = useState('')
  const term = useDebounced(text.trim(), 250)
  const q = usePlatform<Found>(`/search${query({ q: term })}`, { enabled: !payer && term.length >= 2 })
  if (payer) return <p>From <strong>{payer.name || payer.email}</strong> <Button size="sm" onClick={() => pick(null)}>Change</Button></p>
  return <div><Field label="Who paid?" type="search" placeholder="Name or email" autoComplete="off" value={text} onChange={e => setText(e.target.value)} />
    {term.length >= 2 && (q.isError ? <QueryState pending={false} error={q.error} retry={() => void q.refetch()} /> : !q.data ? <p className="muted">Searching…</p> : q.data.users.length ? <ul className="plain pf-pick">{q.data.users.map(u => <li key={u.user_id}><Button onClick={() => pick(u)}>{u.name || u.email}{u.name && ` · ${u.email}`}</Button></li>)}</ul> : <p className="muted">Nobody found.</p>)}</div>
}
