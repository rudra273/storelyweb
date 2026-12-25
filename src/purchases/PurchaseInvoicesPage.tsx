import { Fragment, useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { byMonth, day, paymentStatus } from '../components/labels'
import { Avatar } from '../components/ui/Avatar'
import { Chips, FilterMenu, SelectChip } from '../components/ui/filters'
import { Alert, Empty, Field, Loading } from '../components/ui/ui'
import { ErrorState } from '../components/ui/states'
import { Button, PageHeader } from '../components/ui/workspace'
import { useDebounced } from '../lib/useDebounced'
import { can } from '../permissions'
import { useSuppliers } from '../products/queries'
import { useShop } from '../shops/context'
import { todayInShop } from './composer/draft'
import { receiptMoney } from './composer/money'
import { RECEIPT_PAGE_SIZE, useReceipts, usePurchaseSummary, type ReceiptFilters } from './queries'
import { PayFirst } from './PayFirst'
import './purchases.css'

const STATUSES = [['', 'Payment'], ['open', 'To pay (unpaid or partial)'], ['unpaid', 'Unpaid'], ['partial', 'Partial'], ['paid', 'Paid'], ['not_recorded', 'Payment not recorded'], ['reversed', 'Reversed purchases']] as const

/** Stock received from suppliers: what came in, from whom, and what is still owed. Filters live in the address so Back keeps them. */
export function PurchaseInvoicesPage() {
  const { current } = useShop()
  const canRecord = can(current, 'purchases.manage')
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get('q') ?? '')
  const q = useDebounced(search, 250)
  const filters: ReceiptFilters = { supplier: params.get('supplier') ?? '', q, status: params.get('status') ?? '', overdue: params.get('overdue') === '1', from: params.get('from') ?? '', to: params.get('to') ?? '' }
  const page = Math.max(0, Number(params.get('page')) || 0)
  const change = (patch: Record<string, string>) => setParams(previous => {
    const next = new URLSearchParams(previous)
    for (const [key, value] of Object.entries(patch)) if (value) next.set(key, value); else next.delete(key)
    if (!('page' in patch)) next.delete('page')
    return next
  }, { replace: true })
  const urlQ = params.get('q') ?? ''
  useEffect(() => { if (urlQ !== q) change({ q }) }, [q]) // eslint-disable-line react-hooks/exhaustive-deps
  const suppliers = useSuppliers()
  const receipts = useReceipts(filters, page)
  const summary = usePurchaseSummary(filters)
  const rows = receipts.data ?? []
  const filtered = !!(filters.supplier || filters.q || filters.status || filters.overdue || filters.from || filters.to)
  const today = todayInShop()
  const s = summary.data
  const here = location.pathname + location.search

  const quick = filters.overdue ? 'overdue' : filters.status === 'open' || filters.status === 'reversed' ? filters.status : filters.status ? 'other' : ''

  return <div className="purchases-page">
    <PageHeader title="Purchases" actions={canRecord && <Link className="button primary" to="/purchases/new">New purchase</Link>} />
    {page === 0 && <PayFirst canPay={canRecord} summary={s} suppliers={suppliers.data} only={filters.supplier} dated={!!(filters.from || filters.to)} />}
    {summary.error && <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />}
    {s && s.unrecorded_purchases > 0 && <Alert kind="info">{s.unrecorded_purchases} purchase{s.unrecorded_purchases === 1 ? ' has' : 's have'} no payment terms recorded ({receiptMoney(s.unrecorded_stock_cost)} of stock). {s.unrecorded_purchases === 1 ? 'It is' : 'They are'} not counted in what you owe. <button className="link" onClick={() => change({ status: 'not_recorded', overdue: '' })}>Show {s.unrecorded_purchases === 1 ? 'it' : 'them'}</button></Alert>}
    <div className="list-filters" role="search" aria-label="Filter purchases">
      <input type="search" aria-label="Search purchases" maxLength={100} placeholder="Supplier or bill number" value={search} onChange={e => setSearch(e.target.value)} />
      <Chips label="Show" value={quick} options={[['', 'All'], ['open', 'To pay'], ['overdue', 'Overdue'], ['reversed', 'Reversed']]} onChange={v => change(v === 'overdue' ? { status: '', overdue: '1' } : { status: v, overdue: '' })} />
      <SelectChip label="Supplier" value={filters.supplier} options={[['', 'Supplier'], ...(suppliers.data ?? []).map(x => [x.uuid, x.name] as const)]} onChange={supplier => change({ supplier })} />
      <FilterMenu label="Dates" active={!!(filters.from || filters.to)}>
        <Field label="From" type="date" max={filters.to || undefined} value={filters.from} onChange={e => change({ from: e.target.value })} />
        <Field label="To" type="date" min={filters.from || undefined} value={filters.to} onChange={e => change({ to: e.target.value })} />
      </FilterMenu>
      <SelectChip label="Payment" value={filters.status} options={STATUSES} onChange={status => change({ status, overdue: '' })} />
      {filtered && <button className="link" onClick={() => { setSearch(''); setParams({}, { replace: true }) }}>Clear filters</button>}
    </div>
    {receipts.isPending && <Loading label="Loading purchases…" />}
    {receipts.error && <ErrorState error={receipts.error} onRetry={() => void receipts.refetch()} />}
    {receipts.data && rows.length === 0 && (page > 0
      ? <Empty title="No purchases on this page"><Button onClick={() => change({ page: page > 1 ? String(page - 1) : '' })}>Previous page</Button></Empty>
      : filtered
        ? <Empty art="search" title="No purchases match">Change or clear the filters.</Empty>
        : <Empty art="purchases" title="No purchases yet">Enter a supplier bill to add its stock and keep track of what you owe.{canRecord && <div className="actions empty-actions"><Link className="button primary" to="/purchases/new">New purchase</Link></div>}</Empty>)}
    {byMonth(rows, r => r.purchase_date).map(([month, list]) => <Fragment key={month}>
      <h2 className="row-heading">{month}</h2>
      <ul className="plain row-list">{list.map(r => {
        const owes = Number(r.balance_due ?? '0') > 0
        const late = !!r.due_date && !r.reversed_at && r.due_date < today && owes
        const name = r.supplier_name ?? 'No supplier'
        return <li key={r.uuid} className={r.reversed_at ? 'struck' : undefined}><Link to={`/purchases/${r.uuid}`} state={{ from: here }}>
          <Avatar name={name} />
          <span className="row-who"><strong>{name}</strong><small>{day(r.purchase_date)}{r.invoice_number ? ` · Bill ${r.invoice_number}` : ''}{owes && !r.reversed_at && r.due_date ? ` · Due ${day(r.due_date)}` : ''}</small></span>
          {late && <span className="payment-badge unpaid">Overdue</span>}
          <span className="row-amount">
            <strong>{receiptMoney(r.total ?? r.subtotal)}</strong>
            {r.reversed_at ? <span className="payment-badge reversed">Reversed</span>
              : r.total == null ? <small title="Payment terms were not recorded">Stock cost only</small>
                : r.payment_status === 'partial' ? <span className="payment-badge partial">{receiptMoney(r.balance_due ?? '0')} left</span>
                  : <span className={`payment-badge ${r.payment_status}`}>{paymentStatus(r.payment_status)}</span>}
          </span>
        </Link></li>
      })}</ul>
    </Fragment>)}
    {(page > 0 || rows.length === RECEIPT_PAGE_SIZE) && <div className="pager">
      <span className="muted">Page {page + 1}</span>
      <Button disabled={page === 0 || receipts.isFetching} onClick={() => change({ page: page > 1 ? String(page - 1) : '' })}>Previous</Button>
      <Button disabled={rows.length !== RECEIPT_PAGE_SIZE || receipts.isFetching} onClick={() => change({ page: String(page + 1) })}>Next</Button>
    </div>}
    <p className="muted report-note">Purchases recorded before this screen existed remain in Reports → Purchases.</p>
  </div>
}
