import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router'
import { api, ApiError } from '../api/client'
import type { components } from '../api/schema'
import { Alert, Card, Field } from '../components/ui/ui'
import { Button, PageHeader } from '../components/ui/workspace'
import { buttonClass } from '../components/ui/buttonClass'
import { describeError, fieldErrorsOf } from '../components/errorText'
import { STATE_OPTIONS } from '../lib/states'
import { businessAllowance, useAccount } from './account'
import { PremiumUpgradeCard } from '../subscriptions/PremiumBenefits'
import { useShop } from './context'

const REQUEST_PREMIUM = '/request-premium'
export const NEW_BUSINESS_PATH = '/businesses/new'

/** Sidebar: add a business. Free owners land on the page that shows what Premium unlocks; at the limit it says why not. */
export function AddBusinessAction() {
  const me = useAccount().data
  const allowance = businessAllowance(me)
  // People who only work in someone else's shop do not own a business to add to.
  if (!me || allowance.owned === 0) return null
  if (allowance.canAdd || !allowance.premium) {
    return <div className="add-business"><Link className={buttonClass('secondary', 'sm', 'add-business-link')} to={NEW_BUSINESS_PATH}>Add business</Link></div>
  }
  return <div className="add-business">
    <Button size="sm" disabled aria-describedby="add-business-reason">Add business</Button>
    <small id="add-business-reason" className="muted">{allowance.reason}</small>
  </div>
}

type ShopIn = components['schemas']['ShopIn']
type Created = components['schemas']['ShopCreatedOut']
const EMPTY = { name: '', phone: '', email: '', gstin: '', pan: '', address: '', city: '', state_code: '', pincode: '' }
type Form = typeof EMPTY

/** Creates another business on the owner's Premium account, then opens it. */
export function NewBusinessPage() {
  const account = useAccount()
  const allowance = businessAllowance(account.data)
  const { select } = useShop()
  const client = useQueryClient()
  const navigate = useNavigate()
  const [form, setForm] = useState<Form>(EMPTY)
  const [busy, setBusy] = useState(false)
  // One id per form: a retry after a lost response finds the same shop (already_member) instead of making a second one.
  const [shopId] = useState(() => crypto.randomUUID())
  const [failure, setFailure] = useState<unknown>(null)
  const set = (key: keyof Form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [key]: e.target.value }))
  const fieldErrors = fieldErrorsOf(failure)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !form.name.trim()) return
    setBusy(true)
    setFailure(null)
    const optional = (value: string) => value.trim() || null
    // Our own id keeps retries safe; preset_units gives the new shop the phone's preset units.
    const body: ShopIn = {
      shop_id: shopId, preset_units: true, name: form.name.trim(), phone: optional(form.phone), email: optional(form.email), gstin: optional(form.gstin.toUpperCase()),
      pan: optional(form.pan.toUpperCase()), address: optional(form.address), city: optional(form.city), state_code: form.state_code || null,
      pincode: optional(form.pincode), tds_enabled: false, tcs_enabled: false,
    }
    try {
      const created = await api.post<Created>('/v1/shops', body)
      await Promise.all([client.invalidateQueries({ queryKey: ['shops'] }), client.invalidateQueries({ queryKey: ['me'] })])
      select(created.shop_id)
      void navigate('/')
    } catch (error) {
      setFailure(error)
      // The account changed elsewhere (Premium ended, or another business was added): show the current state.
      if (error instanceof ApiError && (error.code === 'premium_required' || error.code === 'business_limit')) void client.invalidateQueries({ queryKey: ['me'] })
    } finally {
      setBusy(false)
    }
  }

  const premiumMissing = failure instanceof ApiError && failure.code === 'premium_required'
  return <>
    <PageHeader title="Add a business" description={`Premium covers all your businesses. Businesses: ${allowance.owned} of ${allowance.limit}.`} />
    {!allowance.premium && !failure ? <>
      <PremiumUpgradeCard limit={allowance.limit} title="Another business needs Premium">{allowance.reason} One plan covers your account and all your businesses.</PremiumUpgradeCard>
      <p><Link className={buttonClass('secondary')} to="/">Back to dashboard</Link></p>
    </> : !allowance.canAdd && !failure ? <Card>
      <Alert kind="info">{allowance.reason}</Alert>
      <p>Your businesses stay as they are.</p>
      <p><Link className={buttonClass('secondary')} to="/">Back to dashboard</Link></p>
    </Card> : <Card>
      <form onSubmit={submit}>
        {!!failure && <Alert>{describeError(failure)}{premiumMissing && <> <Link to={REQUEST_PREMIUM}>Request Premium</Link></>}</Alert>}
        <fieldset disabled={busy} className="ui-form-section"><legend>Business</legend>
          <Field label="Business name" required maxLength={120} value={form.name} onChange={set('name')} error={fieldErrors.name} autoFocus />
          <div className="form-grid">
            <Field label="Phone" type="tel" maxLength={30} value={form.phone} onChange={set('phone')} error={fieldErrors.phone} />
            <Field label="Email" type="email" maxLength={254} value={form.email} onChange={set('email')} error={fieldErrors.email} />
            <Field label="GSTIN" maxLength={15} placeholder="27ABCDE1234F1Z5" value={form.gstin} onChange={set('gstin')} error={fieldErrors.gstin} />
            <Field label="PAN" maxLength={10} placeholder="ABCDE1234F" value={form.pan} onChange={set('pan')} error={fieldErrors.pan} />
          </div>
        </fieldset>
        <fieldset disabled={busy} className="ui-form-section"><legend>Address</legend>
          <label className="field-block">Street, building, area<textarea rows={2} maxLength={500} value={form.address} onChange={set('address')} /></label>
          <div className="form-grid">
            <Field label="City" maxLength={80} value={form.city} onChange={set('city')} error={fieldErrors.city} />
            <Field label="Pincode" inputMode="numeric" maxLength={6} value={form.pincode} onChange={e => setForm(f => ({ ...f, pincode: e.target.value.replace(/[^0-9]/g, '') }))} error={fieldErrors.pincode} />
            <div className="field">
              <label htmlFor="new-business-state">State</label>
              <select id="new-business-state" value={form.state_code} onChange={set('state_code')}>
                <option value="">Not set</option>
                {STATE_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </div>
          </div>
        </fieldset>
        <p className="muted">You can add the rest (logo, invoice details, tax settings) later in Settings.</p>
        <div className="actions">
          <Button type="submit" variant="primary" disabled={busy || !form.name.trim()}>{busy ? 'Creating…' : 'Create business'}</Button>
          <Link className={buttonClass('secondary')} to="/">Cancel</Link>
        </div>
      </form>
    </Card>}
  </>
}
