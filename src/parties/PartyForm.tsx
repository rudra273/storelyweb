import { can } from '../permissions'
import { useState, type FormEvent } from 'react'
import { api, request } from '../api/client'
import { Modal } from '../components/ui/Modal'
import { Alert, Field } from '../components/ui/ui'
import { Button, FormSection } from '../components/ui/workspace'
import { useAction } from '../components/useAction'
import { useFirstError } from '../components/useFirstError'
import { useDirtyClose, useIsDirty } from '../lib/dirty'
import { isAmount } from '../lib/money'
import { useRetryKey } from '../lib/retryKey'
import { useShop } from '../shops/context'
import { usePartySettings, useRefreshParties, type CustomerDetail, type PartyType, type Supplier } from './queries'

/** The fields both customers and suppliers share (the API's PartyOut). */
export type PartyRecord = Pick<Supplier, 'uuid' | 'name' | 'phone' | 'email' | 'gstin' | 'pan' | 'address' | 'shipping_address' | 'opening_balance' | 'category' | 'custom_fields' | 'credit_period_days' | 'credit_limit' | 'notes'>

const plain = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(v))
/** "1500.00" shows as "1500", "12.50" stays. */
const moneyText = (v: string | number | null | undefined) => {
  const n = Math.abs(Number(v ?? 0))
  return n < 0.005 ? '' : Number.isInteger(n) ? String(n) : n.toFixed(2)
}

function draftOf(party: PartyRecord | undefined, type: PartyType) {
  return {
    name: party?.name ?? '',
    phone: party?.phone ?? '',
    category: party?.category ?? '',
    gstin: party?.gstin ?? '',
    pan: party?.pan ?? '',
    billing: party?.address ?? '',
    sameShipping: !party?.shipping_address || party.shipping_address === party.address,
    shipping: party?.shipping_address ?? '',
    opening: moneyText(party?.opening_balance),
    // A new supplier usually starts with money owed to them.
    toCollect: party ? Number(party.opening_balance ?? 0) >= 0 : type === 'customer',
    creditDays: plain(party?.credit_period_days),
    creditLimit: party?.credit_limit == null ? '' : moneyText(party.credit_limit),
    email: party?.email ?? '',
    notes: party?.notes ?? '',
    custom: { ...(party?.custom_fields ?? {}) } as Record<string, string>,
  }
}
type Draft = ReturnType<typeof draftOf>

function problems(d: Draft): Record<string, string> {
  const out: Record<string, string> = {}
  if (d.name.trim().length < 2) out.name = 'Enter at least 2 characters'
  const digits = d.phone.replace(/\D/g, '')
  if (digits && (digits.length < 10 || digits.length > 12)) out.phone = 'Enter a valid mobile number'
  const gstin = d.gstin.replace(/\s/g, '').toUpperCase()
  if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) out.gstin = 'GSTIN has 15 letters and digits'
  const pan = d.pan.trim().toUpperCase()
  if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) out.pan = 'PAN looks like ABCDE1234F'
  if (d.opening.trim() && !isAmount(d.opening)) out.opening_balance = 'Enter an amount, like 500 or 500.50'
  if (d.creditDays.trim() && !/^\d{1,4}$/.test(d.creditDays.trim())) out.credit_period_days = 'Enter a number of days'
  if (d.creditLimit.trim() && !isAmount(d.creditLimit)) out.credit_limit = 'Enter an amount, like 5000'
  const email = d.email.trim()
  if (email && (!email.includes('@') || email.startsWith('@') || email.endsWith('@'))) out.email = 'Enter an email like name@example.com'
  return out
}

const nullIfBlank = (v: string) => v.trim() || null

/** Create or edit a party, with the phone's fields in the phone's order. A party's type is fixed once saved. */
export function PartyForm({ type: startType, initialType = 'customer', party, onClose, onSaved }: {
  type?: PartyType
  initialType?: PartyType
  party?: PartyRecord
  onClose: () => void
  onSaved: (type: PartyType, uuid: string) => void
}) {
  const { current } = useShop()
  const shop = current?.shop_id ?? ''
  const allowed = { customer: can(current, 'customers.edit'), supplier: can(current, 'suppliers.manage') }
  const settings = usePartySettings()
  const refresh = useRefreshParties()
  const retryKey = useRetryKey()
  const action = useAction()
  const [type, setType] = useState<PartyType>(startType ?? initialType)
  const [d, setD] = useState<Draft>(() => draftOf(party, startType ?? initialType))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const leave = useDirtyClose(useIsDirty([type, d]), onClose)
  const { ref, focusFirstError } = useFirstError()
  const editing = !!party
  const categories = settings.data?.categories ?? []
  const fields = settings.data?.custom_fields ?? []
  const change = (patch: Partial<Draft>) => {
    setD(current => ({ ...current, ...patch }))
    setErrors({})
  }
  const text = (key: keyof Draft) => (e: { target: { value: string } }) => change({ [key]: e.target.value } as Partial<Draft>)
  const err = (key: string) => errors[key] ?? action.fieldErrors[key]
  function pickType(next: PartyType) {
    setType(next)
    if (!editing) change({ toCollect: next === 'customer' })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found = problems(d)
    setErrors(found)
    if (Object.keys(found).length) { focusFirstError(); return }
    const opening = Number(d.opening.trim() || '0')
    const billing = d.billing.trim()
    const body = {
      name: d.name.trim(),
      phone: nullIfBlank(d.phone),
      category: d.category || null,
      gstin: nullIfBlank(d.gstin.replace(/\s/g, '').toUpperCase()),
      pan: nullIfBlank(d.pan.toUpperCase()),
      address: billing || null,
      shipping_address: (d.sameShipping ? billing : d.shipping.trim()) || null,
      opening_balance: (d.toCollect ? opening : -opening).toFixed(2),
      credit_period_days: d.creditDays.trim() ? Number(d.creditDays.trim()) : null,
      credit_limit: d.creditLimit.trim() ? Number(d.creditLimit).toFixed(2) : null,
      email: nullIfBlank(d.email),
      notes: nullIfBlank(d.notes),
      // Drop values for custom fields removed from shop settings so the API does not reject them.
      custom_fields: Object.fromEntries(
        Object.entries(d.custom)
          .filter(([k, v]) => v.trim() && (!settings.isSuccess || fields.some(f => f.id === k)))
          .map(([k, v]) => [k, v.trim()]),
      ),
    }
    const base = `/v1/shops/${shop}/${type === 'customer' ? 'customers' : 'suppliers'}`
    const saved = await action.run(async () => {
      if (type === 'customer') {
        const result = editing
          ? await api.patch<CustomerDetail>(`${base}/${party!.uuid}`, body)
          : await request<CustomerDetail>('POST', base, { body, idempotencyKey: retryKey(body) })
        return result.customer.uuid
      }
      const result = editing ? await api.patch<Supplier>(`${base}/${party!.uuid}`, body) : await api.post<Supplier>(base, body)
      return result.uuid
    })
    if (saved) {
      await refresh()
      onSaved(type, saved)
    }
  }

  return <Modal title={editing ? 'Edit party' : 'Create party'} onClose={leave} canClose={!action.busy} full>
    <form ref={ref} onSubmit={submit} noValidate className="party-form">
      <fieldset disabled={action.busy}>
        <FormSection title="Party">
          <fieldset className="field wide-row">
            <legend>Type</legend>
            <div className="segmented" role="radiogroup" aria-label="Party type">
              {(['customer', 'supplier'] as const).map(t => <label key={t} className={type === t ? 'on' : undefined}>
                <input type="radio" name="party-type" checked={type === t} disabled={editing || !allowed[t]} onChange={() => pickType(t)} />{t === 'customer' ? 'Customer' : 'Supplier'}
              </label>)}
            </div>
          </fieldset>
          <Field label="Party name" required autoFocus={!editing} maxLength={120} value={d.name} onChange={text('name')} error={err('name')} />
          <Field label="Mobile number" type="tel" inputMode="tel" maxLength={20} hint="Optional" value={d.phone} onChange={text('phone')} error={err('phone')} />
          {categories.length > 0 && <label>Party category<select value={categories.includes(d.category) ? d.category : ''} onChange={text('category')}>
            <option value="">None</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </select></label>}
        </FormSection>
        <FormSection title="GST & address">
          <Field label="GSTIN" maxLength={15} value={d.gstin} onChange={e => change({ gstin: e.target.value.toUpperCase() })} error={err('gstin')} />
          <Field label="PAN" maxLength={10} value={d.pan} onChange={e => change({ pan: e.target.value.toUpperCase() })} error={err('pan')} />
          <label className="field-block wide-row">Billing address<textarea rows={2} maxLength={500} value={d.billing} onChange={text('billing')} /></label>
          <label className="check wide-row"><input type="checkbox" checked={d.sameShipping} onChange={e => change({ sameShipping: e.target.checked })} />Shipping address same as billing</label>
          {!d.sameShipping && <label className="field-block wide-row">Shipping address<textarea rows={2} maxLength={500} value={d.shipping} onChange={text('shipping')} /></label>}
        </FormSection>
        <FormSection title="Balance & credit">
          <div className="party-opening wide-row">
            <Field label="Opening balance (₹)" inputMode="decimal" value={d.opening} onChange={text('opening')} error={err('opening_balance')} />
            <div className="segmented" role="radiogroup" aria-label="Opening balance direction">
              <label className={d.toCollect ? 'on' : undefined}><input type="radio" name="opening-direction" checked={d.toCollect} onChange={() => change({ toCollect: true })} />To collect</label>
              <label className={!d.toCollect ? 'on' : undefined}><input type="radio" name="opening-direction" checked={!d.toCollect} onChange={() => change({ toCollect: false })} />To pay</label>
            </div>
          </div>
          <Field label="Credit period (days)" inputMode="numeric" maxLength={4} value={d.creditDays} onChange={text('creditDays')} error={err('credit_period_days')} />
          <Field label="Credit limit (₹)" inputMode="decimal" value={d.creditLimit} onChange={text('creditLimit')} error={err('credit_limit')} />
        </FormSection>
        <FormSection title="More">
          <Field label="Email" type="email" maxLength={254} value={d.email} onChange={text('email')} error={err('email')} />
          <label className="field-block wide-row">Notes<textarea rows={2} maxLength={500} value={d.notes} onChange={text('notes')} /></label>
          {fields.map(f => f.id && <Field key={f.id} label={f.name} maxLength={200} value={d.custom[f.id] ?? ''} onChange={e => change({ custom: { ...d.custom, [f.id!]: e.target.value } })} />)}
        </FormSection>
      </fieldset>
      {action.error && <Alert>{action.error}</Alert>}
      <div className="actions form-footer">
        <Button disabled={action.busy} onClick={leave}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? 'Saving…' : 'Save party'}</Button>
      </div>
    </form>
  </Modal>
}
