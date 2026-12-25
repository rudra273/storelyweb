import { useShop } from '../shops/context'
import { can } from '../permissions'
import { Fragment, useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { byDay, paymentStatus } from '../components/labels'
import { Avatar } from '../components/ui/Avatar'
import { Chips, FilterMenu } from '../components/ui/filters'
import { ErrorState } from '../components/ui/states'
import { Empty, Field, Loading } from '../components/ui/ui'
import { PageHeader } from '../components/ui/workspace'
import { formatMoney } from '../lib/money'
import { useDebounced } from '../lib/useDebounced'
import { SALES } from '../lib/vocabulary'
import { useBillingQuery, type BillPage } from './queries'

const time = (at: string) => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

export function BillsPage() {
  // Filters live in the address, so Back from a bill returns to the same list.
  const [url, setUrl] = useSearchParams()
  const location = useLocation()
  const [search, setSearch] = useState(url.get('q') ?? '')
  const q = useDebounced(search, 250)
  const status = url.get('status') ?? ''
  const kind = url.get('kind') ?? ''
  const from = url.get('from') ?? ''
  const to = url.get('to') ?? ''
  const cancelled = url.get('voided') === '1'
  const unassigned = url.get('unassigned_credit') === '1'
  const page = Math.max(0, Number(url.get('page')) || 0)
  const change = (patch: Record<string, string>) => setUrl(prev => {
    const next = new URLSearchParams(prev)
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k)
    if (!('page' in patch)) next.delete('page')
    return next
  }, { replace: true })
  const setPage = (n: number) => change({ page: n ? String(n) : '' })
  // The address keeps the search too, a moment after typing stops.
  const urlQ = url.get('q') ?? ''
  useEffect(() => { if (urlQ !== q) change({ q }) }, [q]) // eslint-disable-line react-hooks/exhaustive-deps
  const params = new URLSearchParams({ limit: '25', cursor: String(page * 25), cancelled: String(cancelled) })
  if (unassigned) params.set('unassigned_credit', 'true')
  for (const [k, v] of Object.entries({ q, status, kind, from, to })) if (v) params.set(k, v)

  const query = useBillingQuery<BillPage>('bills', `bills?${params}`)
  const filtered = !!(search || status || kind || from || to || cancelled || unassigned)
  const newBill = can(useShop().current, 'billing.create') && <Link className="primary button" to="/billing/new">{SALES.newBill}</Link>
  return <div className="billing-page">
    <PageHeader title="Bills" actions={newBill} />
    <div className="list-filters" role="search" aria-label="Filter bills">
      <input type="search" aria-label="Search bills" placeholder="Bill number, name or phone" maxLength={100} value={search} onChange={e => setSearch(e.target.value)} />
      <Chips label="Show" value={cancelled ? 'cancelled' : status} options={[['', 'All'], ['unpaid', 'Unpaid'], ['partial', 'Part paid'], ['cancelled', 'Cancelled']]} onChange={v => change(v === 'cancelled' ? { voided: '1', status: '', unassigned_credit: '' } : { status: v, voided: '', unassigned_credit: '' })} />
      <FilterMenu label="Dates" active={!!(from || to)}>
        <Field label="From" type="date" max={to || undefined} value={from} onChange={e => change({ from: e.target.value })} />
        <Field label="To" type="date" min={from} value={to} onChange={e => change({ to: e.target.value })} />
      </FilterMenu>
      <FilterMenu label="More filters" active={!!kind || unassigned || status === 'paid' || (cancelled && !!status)}>
        <label>Payment status<select value={status} onChange={e => change({ status: e.target.value })}><option value="">All statuses</option><option value="paid">Paid</option><option value="partial">{paymentStatus('partial')}</option><option value="unpaid">Unpaid</option></select></label>
        <label>Document<select value={kind} onChange={e => change({ kind: e.target.value })}><option value="">All documents</option><option value="invoice">Bills</option><option value="credit_note">Credit notes</option></select></label>
        <label className="check"><input type="checkbox" checked={unassigned} onChange={e => change(e.target.checked ? { unassigned_credit: '1', voided: '', status: '', kind: '' } : { unassigned_credit: '' })} />Unassigned balances</label>
      </FilterMenu>
      {filtered && <button className="link" onClick={() => { setSearch(''); setUrl({}, { replace: true }) }}>Clear filters</button>}
    </div>
    {query.isPending && <Loading label="Loading bills…" />}
    {query.error && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
    {query.data && <>
      {query.data.items.length ? byDay(query.data.items, b => b.created_at).map(([title, bills]) => <Fragment key={title}>
        <h2 className="row-heading">{title}</h2>
        <ul className="plain row-list">{bills.map(b => {
          const name = b.customer_name || 'Walk-in customer'
          const note = b.document_type === 'credit_note'
          return <li key={b.uuid} className={b.cancelled ? 'struck' : undefined}><Link to={`/billing/${b.uuid}`} state={{ from: location.pathname + location.search }}>
            <Avatar name={name} />
            <span className="row-who"><strong>{name}</strong><small>{b.bill_number} · {time(b.created_at)}</small></span>
            <span className="row-amount"><strong>{formatMoney(b.total_amount)}</strong>
              <span className={`payment-badge ${b.cancelled ? 'cancelled' : note ? 'credit' : b.payment_status}`}>{b.cancelled ? 'Cancelled' : note ? 'Credit note' : b.payment_status === 'partial' ? `${formatMoney(b.balance_due)} left` : paymentStatus(b.payment_status)}</span></span>
          </Link></li>
        })}</ul>
      </Fragment>) : filtered || page > 0
        ? <Empty art="search" title="No bills found">Change or clear the filters.</Empty>
        : <Empty art="bills" title="No bills yet">Bills you make show here, with who has paid and who has not.<div className="actions empty-actions">{newBill}</div></Empty>}
      {(page > 0 || query.data.next_cursor) ? <div className="pager"><span className="muted">{query.data.total} documents</span><button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><button disabled={!query.data.next_cursor} onClick={() => setPage(page + 1)}>Next</button></div> : null}
    </>}
  </div>
}
