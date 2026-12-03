import { Field } from '../../components/ui/ui'
import { billCopy as copy } from '../../lib/billCopy'
import { balanceAfter, formatMoney } from '../../lib/money'
import { paymentMinorUnits } from './settlement'
import type { BillInput } from '../queries'

export type Method = BillInput['payment']['method']
export type Paid = 'full' | 'part' | 'none'
export const PAY_FULL_ID = 'pay-full'

const METHODS: { value: Method; label: string }[] = [
  { value: 'cash', label: copy.cash }, { value: 'upi', label: 'UPI' }, { value: 'card', label: copy.card },
  { value: 'bank', label: copy.bank }, { value: 'online', label: copy.online },
]

export interface PaymentFields { paid: Paid | null; amount: string; method: Method; reference: string; cash: string }

/** Exact paise change for a valid 2-decimal rupee amount strictly above total; counter-only. */
function cashChange(received: string, owed: string): string | null {
  const cashPaise = paymentMinorUnits(received)
  const totalPaise = paymentMinorUnits(owed)
  if (cashPaise === null || totalPaise === null || cashPaise <= totalPaise) return null
  const diff = cashPaise - totalPaise
  // Keep the rupee portion as bigint: Number would discard paise for large cash.
  const fraction = String(diff % 100n).padStart(2, '0')
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .formatToParts(diff / 100n).map(part => part.type === 'fraction' ? fraction : part.value).join('')
}

/** How the customer paid. Nothing is chosen for the cashier, and picking UPI or card only
 * records how it was paid: Storely does not take or confirm the payment. */
export function PaymentPanel({ total, value, onChange, error, disabled }: {
  total: string | undefined
  value: PaymentFields
  onChange: (next: PaymentFields) => void
  error: string
  disabled: boolean
}) {
  const set = (patch: Partial<PaymentFields>) => onChange({ ...value, ...patch })
  const change = value.paid === 'full' && value.method === 'cash' && total ? cashChange(value.cash, total) : null
  const left = value.paid === 'part' && total ? balanceAfter(total, value.amount) : null
  return <fieldset className="payment-choice" disabled={disabled} aria-invalid={error ? true : undefined} aria-describedby={error ? 'paid-error' : undefined}>
    <legend className="required-label">{copy.payment}</legend>
    <div className="pay-options">
      {([['full', copy.paidFull], ['part', copy.partial], ['none', copy.unpaid]] as const).map(([option, label]) =>
        <label key={option} className="check pay-option"><input id={option === 'full' ? PAY_FULL_ID : undefined} type="radio" name="paid" value={option} checked={value.paid === option} onChange={() => set({ paid: option })} />{label}</label>)}
    </div>
    {value.paid === 'part' && <Field label={copy.amountReceived} inputMode="decimal" required value={value.amount} onChange={e => set({ amount: e.target.value })} hint={left ? `Balance ${formatMoney(left)} stays due.` : undefined} />}
    {value.paid && value.paid !== 'none' && <>
      <div className="pay-detail">
        <label>{copy.paidBy}<select value={value.method} onChange={e => set({ method: e.target.value as Method })}>{METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}</select></label>
        {value.method === 'cash'
          ? value.paid === 'full' && <Field label={copy.cashReceived} inputMode="decimal" placeholder={copy.optional} value={value.cash} onChange={e => set({ cash: e.target.value })} />
          : <Field label={copy.reference} maxLength={100} placeholder={copy.optional} value={value.reference} onChange={e => set({ reference: e.target.value })} />}
      </div>
      {value.method !== 'cash' && <small className="hint">Records how it was paid. Storely does not collect or confirm this payment.</small>}
      {change && <p className="change-due" role="status">Change to return <strong>{change}</strong></p>}
    </>}
    {error && <small id="paid-error" className="field-error" role="alert">{error}</small>}
  </fieldset>
}
