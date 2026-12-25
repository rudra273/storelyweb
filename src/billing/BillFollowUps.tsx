import { useShop } from '../shops/context'
import { can } from '../permissions'
import { useState, type FormEvent } from 'react'
import { api } from '../api/client'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toastContext'
import { Alert, Field } from '../components/ui/ui'
import { describeError } from '../components/useAction'
import { Button } from '../components/ui/workspace'
import { formatMoney } from '../lib/money'
import { useBillingMutation, type BillDetail } from './queries'

type Bill = BillDetail['bill']

/**
 * The phone's Mark Paid / Mark Unpaid (bill_card.dart). Mark Paid asks how the bill was
 * paid (Cash or Online, then an optional transaction id) and records the whole balance.
 * Mark Unpaid removes every recorded payment, after a warning.
 */
export function PaidStatusDialog({ bill, close }: { bill: Bill; close: () => void }) {
  const toast = useToast()
  const isPaid = bill.payment_status === 'paid'
  const [step, setStep] = useState<'method' | 'reference'>('method')
  const [reference, setReference] = useState('')
  const mutation = useBillingMutation((base, body: { paid: boolean; method?: 'cash' | 'online'; reference?: string | null }) =>
    api.post<BillDetail>(`${base}/bills/${encodeURIComponent(bill.uuid)}/paid-status`, body),
  )
  async function save(body: { paid: boolean; method?: 'cash' | 'online'; reference?: string | null }) {
    try {
      await mutation.mutateAsync(body)
      toast(body.paid ? 'Marked paid' : 'Marked unpaid')
      close()
    } catch { /* shown below */ }
  }
  const busy = mutation.isPending
  if (isPaid) {
    return <Modal title="Mark as unpaid?" onClose={close} canClose={!busy}>
      <p>This removes all recorded payments on this bill ({formatMoney(bill.paid_amount)}). Use this only to correct a mistake.</p>
      {mutation.error && <Alert>{describeError(mutation.error)}</Alert>}
      <div className="actions">
        <Button disabled={busy} onClick={close}>Keep Paid</Button>
        <Button variant="danger" disabled={busy} onClick={() => void save({ paid: false })}>{busy ? 'Saving…' : 'Mark Unpaid'}</Button>
      </div>
    </Modal>
  }
  if (step === 'reference') {
    return <Modal title="Transaction ID" onClose={close} canClose={!busy}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void save({ paid: true, method: 'online', reference: reference.trim() || null }) }}>
        <fieldset disabled={busy}>
          <Field label="Transaction ID (optional)" maxLength={100} autoFocus value={reference} onChange={e => setReference(e.target.value)} />
        </fieldset>
        {mutation.error && <Alert>{describeError(mutation.error)}</Alert>}
        <div className="actions">
          <Button disabled={busy} onClick={() => void save({ paid: true, method: 'online', reference: null })}>Skip</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Modal>
  }
  return <Modal title="Payment Method" onClose={close} canClose={!busy}>
    <p>How was this bill paid?</p>
    <p className="muted">{formatMoney(bill.balance_due)} is recorded as received.</p>
    {mutation.error && <Alert>{describeError(mutation.error)}</Alert>}
    <div className="actions">
      <Button disabled={busy} onClick={() => void save({ paid: true, method: 'cash' })}>Cash</Button>
      <Button variant="primary" disabled={busy} onClick={() => setStep('reference')}>Online</Button>
    </div>
  </Modal>
}

/** The phone's bill profit sheet (bill_profit_sheet.dart), with Save Commission. */
export function ProfitDialog({ detail, close }: { detail: BillDetail; close: () => void }) {
  const toast = useToast()
  const profit = detail.profit!
  // Only the owner and admins set a commission; others who see costs look at it.
  const canSave = can(useShop().current, 'billing.edit')
  const saved = Number(profit.commission_percent)
  const [text, setText] = useState(saved === 0 ? '' : saved.toFixed(2))
  const percent = Math.min(100, Math.max(0, Number.parseFloat(text) || 0))
  const gross = Number(profit.gross_profit)
  const commission = gross > 0 ? (gross * percent) / 100 : 0
  const net = gross - commission
  const mutation = useBillingMutation((base, body: { percent: string }) =>
    api.put<BillDetail>(`${base}/bills/${encodeURIComponent(detail.bill.uuid)}/commission`, body),
  )
  const money = (v: number) => `${v < 0 ? '−' : ''}${formatMoney(Math.abs(v).toFixed(2))}`
  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      await mutation.mutateAsync({ percent: percent.toFixed(2) })
      toast('Commission saved for this bill')
      close()
    } catch { /* shown below */ }
  }
  return <Modal title={`${detail.bill.bill_number} Profit`} onClose={close} canClose={!mutation.isPending}>
    <form onSubmit={submit}>
      <dl className="bill-totals" aria-label="Profit">
        <div className="row"><dt>Sales (after discount)</dt><dd>{formatMoney(profit.sales)}</dd></div>
        {Number(profit.gst) > 0 && <div className="row"><dt>GST</dt><dd>{formatMoney(profit.gst)}</dd></div>}
        <div className="row"><dt>Cost</dt><dd>{formatMoney(profit.cost)}</dd></div>
        <div className="row grand-total"><dt>Gross Profit</dt><dd>{money(gross)}</dd></div>
      </dl>
      <fieldset disabled={mutation.isPending || !canSave}>
        <Field label="Partner Commission %" inputMode="decimal" value={text} onChange={e => setText(e.target.value)} />
      </fieldset>
      <dl className="bill-totals">
        {commission > 0 && <div className="row"><dt>Commission Payable</dt><dd>{money(-commission)}</dd></div>}
        <div className="row grand-total"><dt>Net Profit</dt><dd>{money(net)}</dd></div>
      </dl>
      {mutation.error && <Alert>{describeError(mutation.error)}</Alert>}
      <div className="actions">
        {canSave && <Button type="submit" variant="primary" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save Commission'}</Button>}
        <Button disabled={mutation.isPending} onClick={close}>Close</Button>
      </div>
    </form>
  </Modal>
}
