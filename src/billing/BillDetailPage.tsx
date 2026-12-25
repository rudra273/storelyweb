import { ActionMenu } from '../components/ui/workspace'
import { billAction, day, paymentMethod } from '../components/labels'
import { when } from '../components/format'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { api } from '../api/client'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toastContext'
import { Alert, Field, Loading } from '../components/ui/ui'
import { describeError, useAction } from '../components/useAction'
import { formatMoney } from '../lib/money'
import { gstinProblem, phoneProblem } from '../lib/validate'
import { ACTION, SALES } from '../lib/vocabulary'
import { can } from '../permissions'
import { useShop } from '../shops/context'
import { BillAction, type BillActionKind } from './BillActions'
import { documentKind, documentStatus } from './documentStatus'
import { InvoiceSheet } from './invoice/Invoice'
import { isThermal, PAPERS, paperGuidance, useInvoicePaper } from './invoice/paper'
import { canSharePdfFile, downloadInvoicePdf, shareInvoicePdf, type PdfChoice } from './invoice/pdf'
import { MAX_COPIES, MIN_COPIES, PAGE_DESIGNS, THERMAL_DESIGNS } from './invoice/designs'
import { type Paper } from './invoice/InvoiceDocument'
import { useBillingMutation, useBillingQuery, type BillDetail } from './queries'
import { ShareDialog } from './ShareDialog'
import { PaidStatusDialog, ProfitDialog } from './BillFollowUps'
import { billReminderLink } from './billReminder'

type BillWithNotes = BillDetail['bill'] & {
  notes?: string | null
  customer_gst_legal_name?: string | null
  customer_gst_trade_name?: string | null
  place_of_supply_state_code?: string | null
}

interface BillMetadataPatch {
  customer_name: string | null
  customer_phone: string | null
  customer_gstin: string | null
  customer_gst_legal_name: string | null
  customer_gst_trade_name: string | null
  customer_address: string | null
  place_of_supply_state_code: string | null
  notes: string | null
}

export function BillDetailPage() {
  const { id } = useParams()
  const { current } = useShop()
  const query = useBillingQuery<BillDetail>('bill', `bills/${encodeURIComponent(id ?? '')}`, !!id)
  return <>
    {query.isPending && <Loading />}
    {query.error && <Alert>{describeError(query.error)} <button className="link" onClick={() => void query.refetch()}>Retry</button></Alert>}
    {query.data && <Detail key={`${current?.shop_id}/${id}`} detail={query.data} />}
  </>
}

/** One bill: its numbers and state on top, the paper on the left, what can be done on the right. */
function Detail({ detail }: { detail: BillDetail }) {
  const { current } = useShop()
  const pdf = useAction()
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [action, setAction] = useState<BillActionKind | null>(null)
  const [editing, setEditing] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [paidStatus, setPaidStatus] = useState(false)
  const [showProfit, setShowProfit] = useState(false)
  const toast = useToast()
  const invoiceLinkState = location.state as { from?: string; printOptions?: unknown } | null
  const { settings, paper, saved, setPaper, options, savedOptions, oneOff, setOptions, resetOptions } = useInvoicePaper(invoiceLinkState?.printOptions)
  const thermal = isThermal(paper)
  const design = thermal ? options.thermalTemplate : options.pageTemplate
  const savedDesign = thermal ? savedOptions.thermalTemplate : savedOptions.pageTemplate
  // The server PDF gets the one-off design and copies only when they differ from the saved ones.
  const pdfChoice: PdfChoice = { template: design !== savedDesign ? design : undefined, copies: options.copies !== savedOptions.copies ? options.copies : undefined }
  const b = detail.bill as BillWithNotes
  const status = documentStatus(detail)
  const kind = documentKind(b)
  const isNote = b.document_type === 'credit_note'
  const live = !b.cancelled
  const canBill = can(current, 'billing.create')
  const canReturn = can(current, 'billing.return')
  const isPaid = b.payment_status === 'paid'
  function remind() {
    const link = billReminderLink(b, settings.data?.shop_name || current?.name || 'our shop', settings.data?.upi_id)
    if (!link) { toast('This bill has no phone number'); return }
    window.open(link, '_blank', 'noopener,noreferrer')
  }
  const created = detail.history.find(h => h.action === 'created')
  // The list filters live in its address; "back" returns to them.
  const back = invoiceLinkState?.from ?? '/billing'

  // "Print" on the saved-invoice screen lands here asking for the print dialog, once, when the paper is ready.
  const wantsPrint = params.get('print') === '1'
  const printed = useRef(false)
  useEffect(() => {
    if (!wantsPrint || !settings.data || printed.current) return
    printed.current = true
    // Skip it if the person has already left this bill.
    setTimeout(() => { if (document.querySelector('.invoice')) window.print() }, 400)
    void navigate(location.pathname, { replace: true, state: location.state })
  }, [wantsPrint, settings.data, navigate, location.pathname, location.state])

  return <div className="invoice-page">
    <header className="no-print invoice-bar">
      <Link className="back-link" to={back}>{SALES.bills}</Link>
      <div className="invoice-bar-main">
        <div>
          <h1>{b.bill_number}</h1>
          <p className="muted invoice-sub">{[b.customer_name, when(b.created_at), created?.actor ? `by ${created.actor}` : ''].filter(Boolean).join(' · ')}</p>
        </div>
        <span className={`status-chip status-${status.tone}`}>{status.label}</span>
      </div>
      {!isNote && <dl className="invoice-figures" role="group" aria-label="Amounts">
        <div><dt>Total</dt><dd>{formatMoney(b.total_amount)}</dd></div>
        {live && <><div><dt>Received</dt><dd>{formatMoney(b.paid_amount)}</dd></div>
        <div className={Number(b.balance_due) > 0 ? 'due' : undefined}><dt>Balance due</dt><dd>{formatMoney(b.balance_due)}</dd></div></>}
      </dl>}
      {isNote && <dl className="invoice-figures" role="group" aria-label="Amounts"><div><dt>Credit total</dt><dd>{formatMoney(String(Math.abs(Number(b.total_amount))))}</dd></div>{b.original_bill_uuid && <div><dt>Against bill</dt><dd><Link to={`/billing/${b.original_bill_uuid}`}>{b.original_bill_number}</Link></dd></div>}</dl>}
    </header>
    {b.cancelled && <div className="no-print"><Alert kind="info">Cancelled: {b.cancel_reason}. The number stays on record and nothing was deleted.</Alert></div>}

    <div className="invoice-workspace">
      <div className="paper-stage" aria-label={`${kind} preview`}><InvoiceSheet detail={detail} settings={settings} paper={paper} options={{ pageTemplate: options.pageTemplate, thermalTemplate: options.thermalTemplate, copies: options.copies }} /></div>
      <aside className="invoice-rail no-print" aria-label="Actions">
        <section className="card rail-card">
          <div className="rail-primary">
            <button type="button" className="primary" onClick={() => window.print()}>Print</button>
            <button type="button" disabled={pdf.busy} onClick={() => void pdf.run(() => downloadInvoicePdf(current?.shop_id ?? '', b.uuid, b.bill_number, paper, pdfChoice))}>{pdf.busy ? 'Preparing PDF…' : 'Download PDF'}</button>
            {canSharePdfFile() && <button type="button" disabled={pdf.busy} onClick={() => void pdf.run(() => shareInvoicePdf(current?.shop_id ?? '', b.uuid, b.bill_number, paper, pdfChoice))}>Share PDF</button>}
            <button type="button" onClick={() => setSharing(true)}>Share on WhatsApp</button>
          </div>
          {pdf.error && <Alert>{pdf.error}</Alert>}
          <p className="muted rail-note">The PDF is made when you ask and uses the invoice options below. Nothing is stored.</p>
          {live && <div className="rail-secondary">
            {canBill && !isNote && Number(b.balance_due) > 0 && <button type="button" className="primary" onClick={() => setAction('payment')}>Record payment</button>}
            {!isNote && (isPaid ? canReturn : canBill) && <button type="button" onClick={() => setPaidStatus(true)}>{isPaid ? 'Mark Unpaid' : 'Mark Paid'}</button>}
            {!isNote && Number(b.balance_due) > 0 && <button type="button" disabled={!b.customer_phone} title={b.customer_phone ? undefined : 'This bill has no phone number'} onClick={remind}>Remind</button>}
            {!isNote && detail.profit && <button type="button" onClick={() => setShowProfit(true)}>View Profit</button>}
            {!isNote && canReturn && <button type="button" onClick={() => setAction('return')}>Return items</button>}
            {!isNote && can(current, 'billing.edit') && <button type="button" onClick={() => setEditing(true)}>Edit details</button>}
          </div>}
          {live && canReturn && <ActionMenu><button type="button" className="danger-link" onClick={() => setAction('cancel')}>Cancel {kind.toLowerCase()}</button></ActionMenu>}
        </section>
        <section className="card rail-card invoice-options" aria-labelledby="invoice-options-title">
          <h2 id="invoice-options-title" className="rail-title">Invoice options</h2>
          <label>Paper size<select value={paper} onChange={e => setPaper(e.target.value as Paper)}>{PAPERS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
          <p className="muted rail-note">{paper === saved ? 'This is your shop’s saved paper.' : <>For this print or PDF only. Your saved paper stays <strong>{saved}</strong>.</>}</p>
          <p className="muted rail-note">{paperGuidance(paper)}</p>
          <label>Design<select value={design} onChange={e => setOptions(thermal ? { thermalTemplate: e.target.value } : { pageTemplate: e.target.value })}>
            {(thermal ? THERMAL_DESIGNS : PAGE_DESIGNS).map(d => <option key={d.id} value={d.id}>{d.name}{d.id === savedDesign ? ' (saved)' : ''}</option>)}
          </select></label>
          <div className="field rail-copies">
            <span className="field-label" id="invoice-copies-label">Copies</span>
            <div className="segmented" role="radiogroup" aria-labelledby="invoice-copies-label">
              {Array.from({ length: MAX_COPIES - MIN_COPIES + 1 }, (_, i) => MIN_COPIES + i).map(n => <label key={n} className={options.copies === n ? 'on' : undefined}><input type="radio" name="invoice-copies" checked={options.copies === n} onChange={() => setOptions({ copies: n })} />{n}</label>)}
            </div>
          </div>
          {oneOff
            ? <p className="muted rail-note">For this bill only. Your saved invoice settings don’t change. <button type="button" className="link" onClick={resetOptions}>Use saved settings</button></p>
            : <p className="muted rail-note">Saved design and copies. Change them here for this bill only.</p>}
          {can(current, 'shop.settings') && <Link to="/settings" className="rail-link">Change the saved paper and layout</Link>}
        </section>
      </aside>
    </div>

    <div className="no-print invoice-records">
      {b.notes && <section className="card"><h2>Notes</h2><p>{b.notes}</p></section>}
      <section className="card"><h2>Payments</h2>{detail.payments.length ? <ul className="plain">{detail.payments.map(p => <li className="row" key={p.uuid}><span>{day(p.received_at)} · {paymentMethod(p.payment_method)}<br /><small className="muted">{[p.payment_reference, p.notes].filter(Boolean).join(' · ')}</small></span><strong>{formatMoney(p.amount)}</strong></li>)}</ul> : <p className="muted">No payments recorded.</p>}</section>
      {!!detail.credit_notes.length && <section className="card"><h2>Credit notes</h2>{detail.credit_notes.map(n => <p key={n.uuid}><Link to={`/billing/${n.uuid}`}>{n.bill_number}</Link> · {formatMoney(String(Math.abs(Number(n.total_amount))))}</p>)}</section>}
      <section className="card"><h2>History</h2>{detail.history.length ? <ol className="timeline">{detail.history.map((h, i) => <li key={i}><strong>{billAction(h.action)}</strong>{h.actor ? <span className="muted"> · {h.actor}</span> : null}<small className="muted">{when(h.created_at)}{h.details ? ` · ${h.details}` : ''}</small></li>)}</ol> : <p className="muted">No activity yet.</p>}</section>
    </div>
    {action && <BillAction key={action} action={action} detail={detail} close={() => setAction(null)} />}
    {editing && <EditBillDetailsModal detail={detail} close={() => setEditing(false)} />}
    {sharing && <ShareDialog detail={detail} close={() => setSharing(false)} />}
    {paidStatus && <PaidStatusDialog bill={b} close={() => setPaidStatus(false)} />}
    {showProfit && detail.profit && <ProfitDialog detail={detail} close={() => setShowProfit(false)} />}
  </div>
}

function EditBillDetailsModal({ detail, close }: { detail: BillDetail; close: () => void }) {
  const b = detail.bill as BillWithNotes
  const shop = useShop().current?.shop_id ?? ''
  const client = useQueryClient()
  const toast = useToast()
  const [customerName, setCustomerName] = useState(b.customer_name ?? '')
  const [customerPhone, setCustomerPhone] = useState(b.customer_phone ?? '')
  const [customerGstin, setCustomerGstin] = useState(b.customer_gstin ?? '')
  const [customerLegalName, setCustomerLegalName] = useState(b.customer_gst_legal_name ?? '')
  const [customerTradeName, setCustomerTradeName] = useState(b.customer_gst_trade_name ?? '')
  const [customerAddress, setCustomerAddress] = useState(b.customer_address_snapshot ?? '')
  const [placeOfSupply, setPlaceOfSupply] = useState(b.place_of_supply_state_code ?? '')
  const [notes, setNotes] = useState(b.notes ?? '')
  const [errors, setErrors] = useState<{ phone?: string; gstin?: string; state?: string }>({})

  const mutation = useBillingMutation((base, body: BillMetadataPatch) =>
    api.patch<BillDetail>(`${base}/bills/${encodeURIComponent(b.uuid)}`, body),
  )

  async function submit(e: FormEvent) {
    e.preventDefault()
    const phoneErr = phoneProblem(customerPhone)
    const gstinErr = gstinProblem(customerGstin.trim())
    const trimmedState = placeOfSupply.trim()
    const stateErr = trimmedState && !/^\d{2}$/.test(trimmedState) ? 'Enter a 2-digit state code, like 27.' : undefined
    if (phoneErr || gstinErr || stateErr) {
      setErrors({ phone: phoneErr ?? undefined, gstin: gstinErr ?? undefined, state: stateErr })
      return
    }
    setErrors({})
    const payload: BillMetadataPatch = {
      customer_name: customerName.trim() || null,
      customer_phone: customerPhone.trim() || null,
      customer_gstin: customerGstin.trim().toUpperCase() || null,
      customer_gst_legal_name: customerLegalName.trim() || null,
      customer_gst_trade_name: customerTradeName.trim() || null,
      customer_address: customerAddress.trim() || null,
      place_of_supply_state_code: trimmedState || null,
      notes: notes.trim() || null,
    }
    const updated = await mutation.mutateAsync(payload)
    client.setQueryData(['bill', shop, `bills/${encodeURIComponent(b.uuid)}`], updated)
    toast('Invoice details updated')
    close()
  }

  return (
    <Modal title="Edit details" canClose={!mutation.isPending} onClose={close}>
      <form onSubmit={e => void submit(e)}>
        <fieldset disabled={mutation.isPending}>
          <Field label="Customer name" maxLength={120} value={customerName} onChange={e => setCustomerName(e.target.value)} />
          <Field label="Customer phone" type="tel" inputMode="tel" maxLength={20} value={customerPhone} error={errors.phone} onChange={e => { setCustomerPhone(e.target.value); if (errors.phone) setErrors({ ...errors, phone: undefined }) }} />
          <Field label="Customer GSTIN" maxLength={15} value={customerGstin} error={errors.gstin} onChange={e => { setCustomerGstin(e.target.value.toUpperCase()); if (errors.gstin) setErrors({ ...errors, gstin: undefined }) }} />
          <Field label="GST legal name" maxLength={150} value={customerLegalName} onChange={e => setCustomerLegalName(e.target.value)} />
          <Field label="GST trade name" maxLength={150} value={customerTradeName} onChange={e => setCustomerTradeName(e.target.value)} />
          <Field label="Place of supply state code" inputMode="numeric" maxLength={2} placeholder="27" value={placeOfSupply} error={errors.state} onChange={e => { setPlaceOfSupply(e.target.value.replace(/\D/g, '').slice(0, 2)); if (errors.state) setErrors({ ...errors, state: undefined }) }} />
          <label className="field-block">Customer address<textarea rows={2} maxLength={300} value={customerAddress} onChange={e => setCustomerAddress(e.target.value)} /></label>
          <label className="field-block">Notes<textarea rows={3} maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional bill notes" /></label>
        </fieldset>
        {mutation.error && <Alert>{describeError(mutation.error)}</Alert>}
        <div className="actions sticky-actions">
          <button type="submit" className="primary" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save details'}</button>
          <button type="button" disabled={mutation.isPending} onClick={close}>{ACTION.cancel}</button>
        </div>
      </form>
    </Modal>
  )
}
