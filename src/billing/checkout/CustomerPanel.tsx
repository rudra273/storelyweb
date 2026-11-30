import { Alert, Field, Loading } from '../../components/ui/ui'
import { describeError } from '../../components/useAction'
import { useState } from 'react'
import { useDebounced } from '../../lib/useDebounced'
import { STATE_OPTIONS } from '../../lib/states'
import { gstinProblem } from '../../lib/validate'
import { useBillingQuery, type Customer } from '../queries'
import { BLANK_CUSTOMER, fromCustomer, type BillType, type CustomerFields } from './customerFields'

/** The party bar at the top of a new bill. The customer is optional: it says "Walk-in / Cash"
 * until someone is picked, and never stops billing. A name-or-phone search picks a saved customer
 * in one step; "Add customer" opens the full details (business / B2B details only when chosen). */
export function CustomerPanel({ customer, onChange, billType, onBillType, errors, open, onOpen, disabled }: {
  customer: CustomerFields
  onChange: (next: CustomerFields) => void
  billType: BillType
  onBillType: (type: BillType) => void
  errors: { phone: string | null; gstin: string | null }
  open: boolean
  onOpen: (open: boolean) => void
  disabled: boolean
}) {
  const phoneDigits = customer.customer_phone.replace(/\D/g, '')
  // Typing either a name or a phone number finds the saved customer.
  const term = useDebounced(customer.customer_name.trim().length >= 2 ? customer.customer_name.trim() : phoneDigits.length >= 3 ? phoneDigits : '', 300)
  const found = useBillingQuery<Customer[]>('customers', `customers?q=${encodeURIComponent(term)}`, open && term !== '')
  const gstin = customer.customer_gstin.trim()
  // Changing the name or phone by hand means this is no longer the saved customer that was picked.
  const set = (key: keyof CustomerFields) => (e: { target: { value: string } }) => onChange({ ...customer, [key]: e.target.value, ...(key === 'customer_name' || key === 'customer_phone' ? { customer_uuid: '' } : {}) })

  if (!open) return <PartyBar customer={customer} billType={billType} disabled={disabled} onOpen={() => onOpen(true)}
    onPick={c => { onChange(fromCustomer(c)); if (c.gstin) onBillType('b2b') }}
    onClear={() => { onChange(BLANK_CUSTOMER); onBillType('b2c') }} />

  return <section className="card checkout-customer" aria-label="Customer">
    <div className="customer-row"><strong>Customer</strong><button type="button" className="link" onClick={() => onOpen(false)} disabled={!!(errors.phone || errors.gstin)}>Done</button></div>
    <div className="form-grid">
      <Field label="Name" maxLength={120} autoFocus autoComplete="off" value={customer.customer_name} onChange={set('customer_name')} />
      <Field label="Phone" type="tel" inputMode="tel" maxLength={20} placeholder="98765 43210" name="customer_phone" error={errors.phone ?? undefined} value={customer.customer_phone} onChange={set('customer_phone')} />
    </div>
    <p className="muted customer-hint">With a phone number the bill is added to the customer's account. Leave both empty for a walk-in.</p>
    {found.isFetching && <Loading label="Finding customers…" />}
    {found.error && <Alert>{describeError(found.error)}</Alert>}
    {!!found.data?.length && <ul className="plain customer-results" aria-label="Saved customers">{found.data.slice(0, 5).map(c => <li key={c.uuid}><button type="button" className="link" onClick={() => { onChange(fromCustomer(c)); if (c.gstin) onBillType('b2b'); onOpen(false) }}>{c.name} · {c.phone || 'No phone'}</button></li>)}</ul>}
    <fieldset className="bill-type"><legend>Customer type</legend>
      <label className="check"><input type="radio" name="bill_type" checked={billType === 'b2c'} onChange={() => onBillType('b2c')} />Consumer</label>
      <label className="check"><input type="radio" name="bill_type" checked={billType === 'b2b'} onChange={() => onBillType('b2b')} />Business (GST bill)</label>
    </fieldset>
    {billType === 'b2b' && <div className="form-grid">
      <Field label="GSTIN" required maxLength={15} placeholder="27ABCDE1234F1Z5" name="customer_gstin" error={errors.gstin ?? undefined} value={customer.customer_gstin} onChange={e => onChange({ ...customer, customer_gstin: e.target.value.toUpperCase() })} />
      <Field label="GST legal name" maxLength={150} value={customer.customer_gst_legal_name} onChange={set('customer_gst_legal_name')} />
      <Field label="GST trade name" maxLength={150} value={customer.customer_gst_trade_name} onChange={set('customer_gst_trade_name')} />
      <label>Place of supply<select value={customer.place_of_supply_state_code} onChange={set('place_of_supply_state_code')}><option value="">{gstin && !gstinProblem(gstin) ? 'From the GSTIN' : 'Same as the shop'}</option>{STATE_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
      <Field label="Address" maxLength={300} value={customer.customer_address} onChange={set('customer_address')} />
    </div>}
  </section>
}

export const WALK_IN = 'Walk-in / Cash'

function PartyBar({ customer, billType, disabled, onOpen, onPick, onClear }: {
  customer: CustomerFields
  billType: BillType
  disabled: boolean
  onOpen: () => void
  onPick: (customer: Customer) => void
  onClear: () => void
}) {
  const named = customer.customer_name.trim() !== ''
  const hasAny = named || customer.customer_phone.trim() !== ''
  const [text, setText] = useState('')
  const typed = text.trim()
  const digits = typed.replace(/\D/g, '')
  const term = useDebounced(/^[\d\s+()-]+$/.test(typed) ? (digits.length >= 3 ? digits : '') : typed.length >= 2 ? typed : '', 300)
  const found = useBillingQuery<Customer[]>('customers', `customers?q=${encodeURIComponent(term)}`, !hasAny && term !== '')
  const results = term && term === (/^[\d\s+()-]+$/.test(typed) ? digits : typed) ? found.data?.slice(0, 6) ?? [] : []
  return <section className="card checkout-customer party-bar" aria-label="Customer">
    <span className="party-label" aria-hidden="true">Party</span>
    {hasAny
      ? <span className="party-current customer-name"><strong>{customer.customer_name.trim() || customer.customer_phone}</strong>{named && <small className="muted"> · {customer.customer_phone.trim() || 'No phone'}</small>}{billType === 'b2b' && <span className="badge warn">Business</span>}</span>
      : <span className="party-current">{WALK_IN}</span>}
    {!hasAny && <div className="party-search">
      <input type="search" aria-label="Find a customer" placeholder="Find customer by name or phone" autoComplete="off" disabled={disabled} value={text}
        onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setText('') }} />
      {found.isFetching && term && <span className="sr-only" role="status">Finding customers…</span>}
      {found.error && term && <small className="field-error" role="alert">{describeError(found.error)}</small>}
      {results.length > 0 && <ul className="plain party-results" aria-label="Saved customers">{results.map(c => <li key={c.uuid}>
        <button type="button" disabled={disabled} onClick={() => { onPick(c); setText('') }}>{c.name} · {c.phone || 'No phone'}{c.gstin ? ' · GSTIN' : ''}</button>
      </li>)}</ul>}
      {term && found.data && !found.isFetching && results.length === 0 && <small className="muted">No saved customer matches. Use Add customer.</small>}
    </div>}
    <span className="party-actions customer-actions">
      <button type="button" className="link" disabled={disabled} onClick={onOpen}>{hasAny ? 'Change' : 'Add customer'}</button>
      {hasAny && <button type="button" className="link" disabled={disabled} onClick={onClear}>Remove</button>}
    </span>
  </section>
}
