import { useRef, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toastContext'
import { Alert, Field } from '../components/ui/ui'
import { Button } from '../components/ui/workspace'
import { describeError, useAction } from '../components/useAction'
import { formatQty } from '../lib/money'
import { useDebounced } from '../lib/useDebounced'
import { PURCHASE } from '../lib/vocabulary'
import type { Receipt } from './composer/contracts'
import { todayInShop, validDate } from './composer/draft'
import { lessMoney, receiptMoney } from './composer/money'
import { useCreatePurchaseReturn, useReturnPreview, type PurchaseReturnInput, type PurchaseReturnPreviewInput } from './queries'
import './purchases.css'

type RefundMethod = NonNullable<PurchaseReturnInput['refund_method']>
const METHODS: ReadonlyArray<readonly [RefundMethod, string]> = [
  ['cash', 'Cash'],
  ['upi', 'UPI'],
  ['card', 'Card'],
  ['bank_transfer', 'Bank transfer'],
  ['online', 'Online'],
]
const QTY_RE = /^\d{1,12}(\.\d{1,4})?$/
const MONEY_RE = /^\d{1,12}(\.\d{1,2})?$/

/** Parse a non-negative decimal string with up to 4 fractional digits into scaled BigInt (x 10,000). */
function toScaled4(text: string): bigint | null {
  const trimmed = text.trim()
  if (!QTY_RE.test(trimmed)) return null
  const [whole = '0', frac = ''] = trimmed.split('.')
  return BigInt(whole) * 10000n + BigInt(frac.padEnd(4, '0').slice(0, 4))
}

/**
 * Record a partial or full purchase return (debit note) against a posted purchase.
 * Every amount shown is the server's own preview of the return; nothing is worked out here.
 */
export function PurchaseReturnDialog({ receipt, onClose }: { receipt: Receipt; onClose: () => void }) {
  const createReturn = useCreatePurchaseReturn(receipt.uuid)
  const toast = useToast()
  const { busy, error, run, setError } = useAction()
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(receipt.items.map(i => [i.uuid, ''])),
  )
  const [returnDate, setReturnDate] = useState(todayInShop())
  const [taxAmount, setTaxAmount] = useState('')
  const [reason, setReason] = useState('')
  const [refundMethod, setRefundMethod] = useState<RefundMethod | ''>('')
  const [touched, setTouched] = useState(false)
  const requestKeyRef = useRef<string | null>(null)

  function resetKey() {
    requestKeyRef.current = null
  }

  const lines = receipt.items.map(item => {
    const raw = (quantities[item.uuid] ?? '').trim()
    const returned = item.returned_quantity ?? '0'
    const returnable = item.returnable_quantity ?? item.quantity
    const returnable4 = toScaled4(returnable) ?? 0n
    let qty4 = 0n
    let lineError: string | null = null
    if (raw !== '') {
      const parsed = toScaled4(raw)
      if (parsed === null) lineError = 'Enter a valid quantity (up to 4 decimal places).'
      else if (parsed > returnable4) lineError = `Cannot exceed returnable quantity (${formatQty(returnable)}).`
      else qty4 = parsed
    }
    return { item, raw, returned, returnable, returnable4, qty4, lineError }
  })

  const selectedLines = lines.filter(l => l.qty4 > 0n)
  const hasLineErrors = lines.some(l => l.lineError !== null)
  const taxTrimmed = taxAmount.trim()
  const taxBad = taxTrimmed !== '' && !MONEY_RE.test(taxTrimmed)
  const noItemsSelected = selectedLines.length === 0
  const dateBad = !validDate(returnDate)

  const figures: PurchaseReturnPreviewInput = {
    return_date: returnDate,
    // Left out, the server works out the GST of the goods returned.
    ...(taxTrimmed === '' ? {} : { tax_amount: taxTrimmed }),
    items: selectedLines.map(l => ({ purchase_item_uuid: l.item.uuid, quantity: l.raw })),
  }
  const previewBody = noItemsSelected || hasLineErrors || taxBad || dateBad ? null : JSON.stringify(figures)
  const settledBody = useDebounced(previewBody, 250)
  const review = useReturnPreview(receipt.uuid, settledBody)
  const preview = previewBody !== null && settledBody === previewBody && !review.isFetching && !review.error ? review.data : undefined

  const notRecorded = receipt.payment_status === 'not_recorded'
  const needsRefundMethod = !!preview && Number(preview.refund_amount) > 0
  const reasonShort = reason.trim().length < 3
  const missingRefundMethod = needsRefundMethod && refundMethod === ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    setTouched(true)
    if (busy) return
    if (noItemsSelected) { setError('Enter a return quantity for at least one item.'); return }
    if (hasLineErrors || taxBad || dateBad || !preview || reasonShort || missingRefundMethod) return

    const requestKey = requestKeyRef.current ?? crypto.randomUUID()
    requestKeyRef.current = requestKey

    const payload: PurchaseReturnInput = {
      request_key: requestKey,
      ...figures,
      return_date: returnDate,
      reason: reason.trim(),
      refund_method: needsRefundMethod ? (refundMethod as RefundMethod) : null,
    }

    const done = await run(async () => {
      try { await createReturn.mutateAsync(payload) }
      catch (failure) {
        // A refusal can mean the purchase changed meanwhile. An unclear result keeps the preview, so the same return can be sent again.
        if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && failure.status !== 408) void review.refetch()
        throw failure
      }
      return true
    })
    if (done) {
      toast('Purchase return recorded')
      onClose()
    }
  }

  return <Modal title="Return items (Debit note)" onClose={onClose} canClose={!busy} wide>
    <form onSubmit={submit} noValidate aria-busy={busy}>
      <p>Select the quantities being returned to <strong>{receipt.supplier_name ?? 'the supplier'}</strong>. Returned stock is removed immediately.</p>
      <fieldset disabled={busy} className="pw-fieldset">
        <div className="table-wrap">
          <table className="table return-lines">
            <thead>
              <tr>
                <th>Product</th>
                <th className="num">Purchased</th>
                <th className="num">Already returned</th>
                <th className="num">Return qty</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(({ item, raw, returned, returnable, returnable4, qty4, lineError }) => (
                <tr key={item.uuid}>
                  <td>
                    {item.product_name}
                    <small className="stacked-note muted">{receiptMoney(item.unit_cost)} / {item.unit_name ?? 'unit'}</small>
                  </td>
                  <td className="num nowrap">{formatQty(item.quantity)} {item.unit_name}</td>
                  <td className="num nowrap">{formatQty(returned)} {item.unit_name}</td>
                  <td className="num">
                    <input
                      aria-label={`Return quantity for ${item.product_name}`}
                      inputMode="decimal"
                      placeholder={`Max ${formatQty(returnable)}`}
                      disabled={returnable4 <= 0n}
                      value={raw}
                      aria-invalid={lineError ? true : undefined}
                      onChange={e => {
                        resetKey()
                        setError(null)
                        setQuantities(prev => ({ ...prev, [item.uuid]: e.target.value }))
                      }}
                    />
                    {lineError && <small className="field-error stacked-note" role="alert">{lineError}</small>}
                  </td>
                  <td className="num nowrap">{qty4 > 0n ? receiptMoney(preview?.items.find(i => i.purchase_item_uuid === item.uuid)?.amount ?? '') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pw-fields return-meta">
          <Field
            label="Return date"
            type="date"
            min={receipt.purchase_date}
            max={todayInShop()}
            value={returnDate}
            required
            error={dateBad ? 'Choose a return date.' : undefined}
            onChange={e => { resetKey(); setReturnDate(e.target.value) }}
          />
          <Field
            label="GST (₹)"
            inputMode="decimal"
            value={taxAmount}
            aria-invalid={taxBad ? true : undefined}
            hint={taxTrimmed === '' && preview ? `Blank uses the GST of these items: ${receiptMoney(preview.tax_amount)}` : 'Blank uses the GST of the items returned.'}
            onChange={e => { resetKey(); setTaxAmount(e.target.value) }}
          />
          {needsRefundMethod && (
            <div className="field">
              <label htmlFor="return-refund-method" className="required-label">Refund method</label>
              <select
                id="return-refund-method"
                value={refundMethod}
                required
                aria-invalid={touched && missingRefundMethod ? true : undefined}
                onChange={e => { resetKey(); setRefundMethod(e.target.value as RefundMethod | '') }}
              >
                <option value="">Select refund method</option>
                {METHODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              {touched && missingRefundMethod && <small className="field-error" role="alert">Select how the supplier refunded the excess amount.</small>}
            </div>
          )}
        </div>
        {taxBad && <small className="field-error" role="alert">Enter a valid GST amount (up to 2 decimal places).</small>}

        <div className="field">
          <label htmlFor="return-reason" className="required-label">Reason for return</label>
          <textarea
            id="return-reason"
            rows={2}
            maxLength={300}
            value={reason}
            aria-invalid={touched && reasonShort ? true : undefined}
            onChange={e => { resetKey(); setReason(e.target.value) }}
          />
          {touched && reasonShort && <small className="field-error" role="alert">Give a reason of at least 3 characters. It stays on the debit note.</small>}
        </div>
      </fieldset>

      <section className="card pw-review" aria-live="polite" aria-label="Return summary">
        {previewBody === null ? <p className="muted">{noItemsSelected && !hasLineErrors ? 'Enter a return quantity to see the total.' : 'Fix the highlighted details to see the total.'}</p>
          : preview ? <dl className="pw-totals">
            <dt>Items subtotal</dt><dd>{receiptMoney(preview.subtotal)}</dd>
            {Number(preview.tax_amount) > 0 && <><dt>{PURCHASE.gst}</dt><dd>{receiptMoney(preview.tax_amount)}</dd></>}
            {Number(preview.discount_amount) !== 0 && <><dt>{PURCHASE.returnDiscount}</dt><dd>{lessMoney(preview.discount_amount)}</dd></>}
            <dt className="pw-grand">Return total</dt><dd className="pw-grand"><strong>{receiptMoney(preview.total)}</strong></dd>
            <dt>Payable credit</dt><dd>{receiptMoney(preview.payable_credit)}</dd>
            {needsRefundMethod && <><dt>Supplier refund</dt><dd><strong>{receiptMoney(preview.refund_amount)}</strong></dd></>}
          </dl>
          : review.error && settledBody === previewBody && !review.isFetching ? <Alert>{describeError(review.error)} <button type="button" className="link" onClick={() => void review.refetch()}>Try again</button></Alert>
          : <p className="muted">Calculating the total…</p>}
        {notRecorded && (
          <p className="muted pw-note">Payment is not recorded for this purchase yet. The return will be taken off what you owe when you record it.</p>
        )}
      </section>

      {error && <Alert>{error}</Alert>}
      <div className="actions">
        <Button disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy || (previewBody !== null && !preview)}>{busy ? 'Recording…' : 'Record return'}</Button>
      </div>
    </form>
  </Modal>
}
