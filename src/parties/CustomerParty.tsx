import { useConfirm } from '../components/ui/confirmContext'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError, api, request } from '../api/client'
import type { components } from '../api/schema'
import { day, paymentMethod, paymentStatus } from '../components/labels'
import { Modal } from '../components/ui/Modal'
import { Kpi } from '../components/ui/Kpi'
import { useToast } from '../components/ui/toastContext'
import { Alert, Field, Loading } from '../components/ui/ui'
import { describeError, useAction } from '../components/useAction'
import { Button, PageHeader } from '../components/ui/workspace'
import { downloadFile } from '../lib/download'
import { formatMoney, isAmount } from '../lib/money'
import { useDebounced } from '../lib/useDebounced'
import { amountProblem, phoneLabel } from '../lib/validate'
import { can } from '../permissions'
import { useShop } from '../shops/context'
import { useDirtyClose, useIsDirty } from '../lib/dirty'
import { PartyForm } from './PartyForm'
import { reminderMessage, whatsAppLink } from './duesReminder'
import { balanceTone, detailLines, statementFileName, useItemPrices, useItemSettings, usePartySettings, useRefreshParties, type ItemPrice } from './queries'
import { useBillingQuery, type InvoiceSettings } from '../billing/queries'
import type { ProductPage } from '../products/queries'
import './parties.css'

type S = components['schemas']
type Row = S['CustomerRow']
type Detail = S['CustomerDetail']
const HISTORY_PAGE = 200

/** One customer: details, balance, actions, bills and payments, and their own item prices. */
export function CustomerParty({ id }: { id: string }) {
  const { current } = useShop()
  const shop = current?.shop_id ?? ''
  const base = `/v1/shops/${shop}`
  const canEdit = can(current, 'customers.edit')
  const navigate = useNavigate()
  const toast = useToast()
  const path = `${base}/customers/${encodeURIComponent(id)}`
  const [billPage, setBillPage] = useState(0)
  const [paymentPage, setPaymentPage] = useState(0)
  const params = new URLSearchParams()
  if (billPage) params.set('bills_offset', String(billPage * HISTORY_PAGE))
  if (paymentPage) params.set('payments_offset', String(paymentPage * HISTORY_PAGE))
  const detailKey = ['customers', shop, 'detail', id]
  const query = useQuery({
    queryKey: [...detailKey, billPage, paymentPage],
    queryFn: () => api.get<Detail>(params.size ? `${path}?${params}` : path),
    enabled: !!shop,
    placeholderData: keepPreviousData,
  })
  const settings = usePartySettings()
  const itemSettings = useItemSettings()
  const invoice = useBillingQuery<InvoiceSettings>('invoice-settings', 'invoice-settings')
  const [editing, setEditing] = useState(false)
  const [paying, setPaying] = useState(false)
  const download = useAction()
  const remove = useAction()
  const refresh = useRefreshParties()
  const client = useQueryClient()
  const update = (d: Detail) => {
    setBillPage(0)
    setPaymentPage(0)
    void client.invalidateQueries({ queryKey: detailKey, refetchType: 'none' })
    client.setQueryData([...detailKey, 0, 0], d)
    void client.invalidateQueries({ queryKey: [...detailKey, 'ledger'] })
    void client.invalidateQueries({ queryKey: ['customers', shop, 'accounts'] })
  }
  const confirm = useConfirm()
  async function deleteParty(name: string) {
    if (!await confirm({ title: 'Delete this party?', body: `“${name}” is removed from your parties. Bills and purchases already made keep their details.`, action: 'Delete' })) return
    const done = await remove.run(async () => { await api.delete(path); return true })
    if (done) {
      await refresh()
      toast('Party deleted')
      void navigate('/parties')
    }
  }
  function remind(c: Row, bills: Detail['bills']) {
    const unpaid = bills.filter(b => !b.cancelled && b.document_type !== 'credit_note' && Number(b.balance_due) > 0)
    // The server looks at every bill; the page on screen may not hold the oldest one.
    const oldest = c.oldest_due_at ?? unpaid.map(b => b.created_at).sort()[0] ?? null
    const link = whatsAppLink(c.phone, reminderMessage({ customerName: c.name, shopName: invoice.data?.shop_name || current?.name || 'our shop', due: c.due, billCount: c.due_bills, oldest, upiId: invoice.data?.upi_id }))
    if (!link) { toast('Add a mobile number to send a reminder'); return }
    window.open(link, '_blank', 'noopener,noreferrer')
  }
  return <div className="customers-page party-detail">
    <p className="crumbs"><Link to="/parties">Parties</Link></p>
    {query.isPending && <Loading />}
    {query.error && <Alert>{describeError(query.error)} <button className="link" onClick={() => void query.refetch()}>Retry</button>
      {!!(billPage || paymentPage) && <button className="link" onClick={() => { setBillPage(0); setPaymentPage(0) }}>Back to first pages</button>}
    </Alert>}
    {query.data && (() => {
      const { customer: c, bills, payments, bills_has_more, payments_has_more } = query.data
      const owes = Number(c.due) > 0
      const tone = balanceTone(c.balance)
      const lines = detailLines(c, settings.data, formatMoney, phoneLabel)
      return <>
        <PageHeader title={c.name} description={['Customer', c.category].filter(Boolean).join(' · ')} actions={<>
          {can(current, 'billing.create') && owes && <Button variant="primary" onClick={() => setPaying(true)}>Payment in</Button>}
          <Button onClick={() => remind(c, bills)}>Remind</Button>
          <Button disabled={download.busy} onClick={() => void download.run(() => downloadFile(`${path}/statement.pdf`, statementFileName(c.name)))}>{download.busy ? 'Downloading…' : 'Statement'}</Button>
          {canEdit && <Button onClick={() => setEditing(true)}>Edit</Button>}
          {canEdit && <Button variant="danger" disabled={remove.busy} onClick={() => void deleteParty(c.name)}>Delete</Button>}
        </>} />
        {lines.length > 0 && <ul className="party-lines">{lines.map(l => <li key={l}>{l}</li>)}</ul>}
        {download.error && <Alert>{download.error}</Alert>}
        {remove.error && <Alert>{remove.error}</Alert>}
        <div className="kpis">
          <Kpi label={tone.label} value={formatMoney(Math.abs(Number(c.balance)).toFixed(2))} tone={tone.tone} note={Number(c.opening_balance) !== 0 ? `Includes opening balance ${formatMoney(Math.abs(Number(c.opening_balance)).toFixed(2))}` : undefined} />
          <Kpi label="Due on bills" value={formatMoney(c.due)} note={`${c.due_bills} ${c.due_bills === 1 ? 'bill' : 'bills'}`} />
          <Kpi label="Net billed" value={formatMoney(c.total_purchase_amount)} note={`${c.bill_count} ${c.bill_count === 1 ? 'bill' : 'bills'}${c.last_purchase_at ? ` · last ${day(c.last_purchase_at)}` : ''}`} />
        </div>
        {itemSettings.data?.party_wise_price && <ItemPrices customer={c} canEdit={canEdit} />}
        <div className="customer-grid">
          <section className="card" aria-busy={query.isPlaceholderData}><h2>Bills</h2>
            {bills.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Bill</th><th>Status</th><th>Total</th><th>Due</th></tr></thead><tbody>
              {bills.map(b => {
                const credit = b.document_type === 'credit_note'
                const status = b.cancelled ? 'Cancelled' : credit ? 'Credit note' : paymentStatus(b.payment_status ?? 'unpaid')
                return <tr key={b.uuid}>
                  <td><Link to={`/billing/${b.uuid}`}>{b.bill_number}</Link><br /><small className="muted">{day(b.created_at)}</small></td>
                  <td><span className={`payment-badge ${b.cancelled ? 'cancelled' : credit ? 'credit' : b.payment_status ?? ''}`}>{status}</span></td>
                  <td>{formatMoney(b.total_amount)}</td><td>{b.cancelled || credit ? '—' : formatMoney(b.balance_due)}</td>
                </tr>
              })}
            </tbody></table></div> : <p className="muted">No transactions yet</p>}
            <HistoryPager label="bills" page={billPage} more={bills_has_more} loading={query.isPlaceholderData} setPage={setBillPage} />
          </section>
          <section className="card" aria-busy={query.isPlaceholderData}><h2>Payments</h2>
            {payments.length ? <ul className="plain">{payments.map(p => <li className="row" key={p.uuid}><span>{day(p.received_at)} · {paymentMethod(p.payment_method)}<br /><small className="muted"><Link to={`/billing/${p.bill_uuid}`}>{p.bill_number}</Link>{p.payment_reference && ` · ${p.payment_reference}`}</small></span><strong>{formatMoney(p.amount)}</strong></li>)}</ul> : <p className="muted">No payments yet.</p>}
            <HistoryPager label="payments" page={paymentPage} more={payments_has_more} loading={query.isPlaceholderData} setPage={setPaymentPage} />
          </section>
        </div>
        <Statement path={path} detailKey={detailKey} csv={() => void download.run(() => downloadFile(`${path}/statement.csv`, 'customer-statement.csv'))} busy={download.busy} />
        {editing && <PartyForm type="customer" party={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void client.invalidateQueries({ queryKey: detailKey }) }} />}
        {paying && <SettleDialog customer={c} close={() => setPaying(false)} saved={d => {
          update(d)
          for (const key of ['bills', 'bill', 'report']) void client.invalidateQueries({ queryKey: [key, shop] })
        }} />}
      </>
    })()}
  </div>
}

/** A customer's own item prices: their bills use them in place of the normal selling price. */
function ItemPrices({ customer, canEdit }: { customer: Row; canEdit: boolean }) {
  const shop = useShop().current?.shop_id ?? ''
  const prices = useItemPrices(customer.uuid)
  const client = useQueryClient()
  const action = useAction()
  const [editing, setEditing] = useState<ItemPrice | 'new' | null>(null)
  const removePrice = async (p: ItemPrice) => {
    const done = await action.run(async () => { await api.delete(`/v1/shops/${shop}/customers/${customer.uuid}/item-prices/${p.product_uuid}`); return true })
    if (done) void client.invalidateQueries({ queryKey: ['item-prices', shop, customer.uuid] })
  }
  return <section className="card" aria-labelledby="party-item-prices">
    <div className="section-heading"><h2 id="party-item-prices">Item prices</h2>{canEdit && <Button size="sm" onClick={() => setEditing('new')}>Add item price</Button>}</div>
    {prices.isPending && <Loading label="Loading item prices…" />}
    {prices.error && <Alert>{describeError(prices.error)} <button className="link" onClick={() => void prices.refetch()}>Retry</button></Alert>}
    {action.error && <Alert>{action.error}</Alert>}
    {prices.data && (prices.data.length === 0
      ? <p className="muted">No special prices yet. Add the items this customer gets at their own price. Bills for them use it automatically.</p>
      : <div className="table-wrap"><table className="table">
        <thead><tr><th>Item</th><th className="num">Normal price</th><th className="num">Their price</th>{canEdit && <th><span className="sr-only">Actions</span></th>}</tr></thead>
        <tbody>{prices.data.map(p => <tr key={p.uuid}>
          <td>{p.product_name}</td>
          <td className="num">{formatMoney(p.regular_price)}</td>
          <td className="num"><strong>{formatMoney(p.price)}</strong></td>
          {canEdit && <td className="row-actions">
            <button className="link" aria-label={`Edit price of ${p.product_name}`} onClick={() => setEditing(p)}>Edit</button>
            <button className="link danger" aria-label={`Remove price of ${p.product_name}`} disabled={action.busy} onClick={() => void removePrice(p)}>Remove</button>
          </td>}
        </tr>)}</tbody>
      </table></div>)}
    {editing && <ItemPriceDialog customer={customer} current={editing === 'new' ? null : editing} taken={prices.data?.map(p => p.product_uuid) ?? []} onClose={() => setEditing(null)} />}
  </section>
}

function ItemPriceDialog({ customer, current, taken, onClose }: { customer: Row; current: ItemPrice | null; taken: string[]; onClose: () => void }) {
  const shop = useShop().current?.shop_id ?? ''
  const client = useQueryClient()
  const action = useAction()
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 250)
  const [product, setProduct] = useState<{ uuid: string; name: string; regular: string | null } | null>(current ? { uuid: current.product_uuid, name: current.product_name, regular: current.regular_price } : null)
  const [price, setPrice] = useState(current ? String(Number(current.price)) : '')
  const [problem, setProblem] = useState<string | null>(null)
  const found = useQuery({
    queryKey: ['products', shop, 'item-price-pick', q],
    queryFn: ({ signal }) => api.get<ProductPage>(`/v1/shops/${shop}/products?${new URLSearchParams({ q, limit: '20', sort: 'name', direction: 'asc' })}`, { signal }),
    enabled: !!shop && !product,
  })
  const choices = found.data?.items.filter(p => !taken.includes(p.uuid)) ?? []
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!product) { setProblem('Pick an item.'); return }
    if (!isAmount(price)) { setProblem('Enter a price, like 95 or 95.50.'); return }
    const done = await action.run(() => api.put(`/v1/shops/${shop}/customers/${customer.uuid}/item-prices/${product.uuid}`, { price: price.trim() }))
    if (done) {
      void client.invalidateQueries({ queryKey: ['item-prices', shop, customer.uuid] })
      onClose()
    }
  }
  return <Modal title={`Prices for ${customer.name}`} onClose={onClose} canClose={!action.busy}>
    <form onSubmit={submit} noValidate><fieldset disabled={action.busy}>
      {product
        ? <p><strong>{product.name}</strong>{product.regular != null && <span className="muted"> · Normal price {formatMoney(product.regular)}</span>}{!current && <> <button type="button" className="link" onClick={() => setProduct(null)}>Change</button></>}</p>
        : <>
          <Field label="Search items" type="search" autoFocus value={search} onChange={e => setSearch(e.target.value)} />
          {found.isFetching && <Loading label="Finding items…" />}
          {found.error && <Alert>{describeError(found.error)}</Alert>}
          {found.data && (choices.length === 0 ? <p className="muted">No matching items</p> : <ul className="plain">{choices.map(p => <li key={p.uuid}><button type="button" className="link" onClick={() => { setProduct({ uuid: p.uuid, name: p.name, regular: p.selling_price }); setPrice(p.selling_price ? String(Number(p.selling_price)) : ''); setProblem(null) }}>{p.name}{p.selling_price && ` · ${formatMoney(p.selling_price)}`}</button></li>)}</ul>)}
        </>}
      {product && <Field label="Price (₹)" required inputMode="decimal" autoFocus value={price} onChange={e => { setPrice(e.target.value); setProblem(null) }} />}
    </fieldset>
    {(problem || action.error) && <Alert>{problem ?? action.error}</Alert>}
    <div className="actions"><Button disabled={action.busy} onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={action.busy || !product}>{action.busy ? 'Saving…' : 'Save price'}</Button></div>
    </form>
  </Modal>
}

/** The phone's party Statement: opening balance first, then sales, payments and returns, with the balance after each. */
function Statement({ path, detailKey, csv, busy }: { path: string; detailKey: string[]; csv: () => void; busy: boolean }) {
  const ledger = useQuery({ queryKey: [...detailKey, 'ledger'], queryFn: ({ signal }) => api.get<S['CustomerLedger']>(`${path}/ledger`, { signal }) })
  const entries = ledger.data?.entries ?? []
  return <section className="card" aria-labelledby="party-statement">
    <div className="section-heading"><h2 id="party-statement">Statement</h2>{entries.length > 0 && <Button size="sm" disabled={busy} onClick={csv}>Download statement (CSV)</Button>}</div>
    {ledger.isPending && <Loading label="Loading statement…" />}
    {ledger.error && <Alert>{describeError(ledger.error)} <button className="link" onClick={() => void ledger.refetch()}>Retry</button></Alert>}
    {ledger.data && (entries.length === 0 ? <p className="muted">No transactions yet</p> : <div className="table-wrap"><table className="table">
      <thead><tr><th>Date</th><th>Entry</th><th className="num">Amount</th><th className="num">Balance</th></tr></thead>
      <tbody>{[...entries].reverse().map(e => <tr key={`${e.kind}:${e.uuid}`}>
        <td className="nowrap">{day(e.date)}</td>
        <td>{e.title}{e.reference && <><br /><small className="muted">{e.bill_uuid ? <Link to={`/billing/${e.bill_uuid}`}>{e.reference}</Link> : e.reference}</small></>}</td>
        <td className="num">{Number(e.amount) >= 0 ? '+' : '−'}{formatMoney(Math.abs(Number(e.amount)).toFixed(2))}</td>
        <td className="num">{formatMoney(e.balance)}</td>
      </tr>)}</tbody>
      <tfoot><tr><th scope="row" colSpan={3}>Balance</th><td className="num"><strong>{formatMoney(ledger.data.balance)}</strong></td></tr></tfoot>
    </table></div>)}
  </section>
}

function HistoryPager({ label, page, more, loading, setPage }: { label: string; page: number; more?: boolean; loading: boolean; setPage: (page: number) => void }) {
  if (!page && !more) return null
  return <nav className="pager" aria-label={`${label} pages`}>
    <button disabled={loading || !page} onClick={() => setPage(page - 1)}>Newer {label}</button>
    <span className="muted">Page {page + 1}</span>
    <button disabled={loading || !more} onClick={() => setPage(page + 1)}>Older {label}</button>
  </nav>
}


const METHODS = ['cash', 'upi', 'card', 'bank', 'online'] as const

function SettleDialog({ customer, close, saved }: { customer: Row; close: () => void; saved: (d: Detail) => void }) {
  const base = `/v1/shops/${useShop().current?.shop_id ?? ''}`
  const toast = useToast()
  const path = `${base}/customers/${encodeURIComponent(customer.uuid)}/payments`
  const [amount, setAmount] = useState(customer.due)
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash')
  const [reference, setReference] = useState('')
  const leave = useDirtyClose(useIsDirty([amount, method, reference]), close)
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState<S['CustomerPaymentPreview'] | null>(null)
  // Kept after an unclear failure so a retry cannot record the payment twice.
  const [attempt, setAttempt] = useState<{ body: S['SettleIn']; key: string } | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const found = attempt ? null : amountProblem(amount)
    setProblem(found)
    if (found || busy) return
    setBusy(true)
    setError(null)
    try {
      if (!attempt && !review) {
        setReview(await api.post<S['CustomerPaymentPreview']>(`${path}/preview`, { amount: amount.trim() }))
        return
      }
      const next = attempt ?? {
        body: { amount: amount.trim(), method, reference: reference.trim() || null, review_key: review?.review_key },
        key: crypto.randomUUID(),
      }
      setAttempt(next)
      const result = await request<Detail>('POST', path, { body: next.body, idempotencyKey: next.key })
      toast(`${formatMoney(String(next.body.amount))} received from ${customer.name}`)
      saved(result)
      close()
    } catch (err) {
      setError(err)
      // A clear refusal changed nothing: let the cashier fix the details.
      if (err instanceof ApiError && (err.status === 422 || (err.status === 409 && err.code !== 'idempotency_conflict'))) {
        setAttempt(null)
        setReview(null)
      }
    } finally { setBusy(false) }
  }
  return <Modal title={`Payment from ${customer.name}`} onClose={leave} canClose={!busy && !attempt}>
    <form onSubmit={submit} noValidate><fieldset disabled={busy || !!attempt}>
      <p>{customer.name} owes <strong>{formatMoney(customer.due)}</strong> on {customer.due_bills} {customer.due_bills === 1 ? 'bill' : 'bills'}. The payment is put against the oldest bill first.</p>
      <Field label="Amount received (₹)" required type="text" inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setReview(null); setProblem(null); setError(null) }} error={problem ?? undefined} />
      <label>Paid by<select value={method} onChange={e => setMethod(e.target.value as typeof method)}>{METHODS.map(m => <option key={m} value={m}>{paymentMethod(m)}</option>)}</select></label>
      <Field label="Reference" maxLength={100} placeholder="UPI or cheque number" value={reference} onChange={e => setReference(e.target.value)} />
    </fieldset>
    {review && <section aria-label="Payment allocation">
      <h3>Payment allocation</h3>
      <p>Account balance <strong>{formatMoney(review.due_before)}</strong> before and <strong>{formatMoney(review.due_after)}</strong> after payment.</p>
      <div className="table-wrap"><table className="table"><thead><tr><th>Bill</th><th>Apply</th><th>Still due</th></tr></thead>
        <tbody>{review.allocations.map(row => <tr key={row.bill_uuid}><td>{row.bill_number}</td><td>{formatMoney(row.amount)}</td><td>{formatMoney(row.due_after)}</td></tr>)}</tbody>
      </table></div>
    </section>}
    {!!error && <Alert>{describeError(error)} {attempt ? 'Details are locked. Retry to safely confirm the same payment.' : ''}</Alert>}
    <div className="actions"><button className="primary" disabled={busy}>{busy ? attempt ? 'Saving…' : 'Reviewing…' : attempt ? 'Retry payment' : review ? 'Confirm payment' : 'Review payment'}</button><button type="button" onClick={leave} disabled={busy || !!attempt}>Cancel</button></div>
    </form>
  </Modal>
}
