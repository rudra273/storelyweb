import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import type { components } from '../api/schema'
import type { Shop } from '../api/types'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/context'
import { Alert, Card, Field } from '../components/ui/ui'
import { Button, PageHeader } from '../components/ui/workspace'
import { useAction } from '../components/useAction'
import { RequestStatus } from './Status'
import { businessAllowance, useAccount } from '../shops/account'
import { remembered } from '../shops/selection'
import { PremiumUpgradeCard } from './PremiumBenefits'

type RequestBody = components['schemas']['WebRequestIn']
export function PremiumRequestPage() {
  const { user } = useAuth()
  const client = useQueryClient()
  const [chosenKind, setKind] = useState<RequestBody['request_kind'] | null>(null)
  // Owners pick one of the businesses they own (the open one first); the server refuses any other.
  const shops = useQuery({ queryKey: ['shops'], queryFn: () => api.get<Shop[]>('/v1/shops') })
  const owned = (shops.data ?? []).filter(s => s.is_owner)
  const preferred = owned.find(s => s.shop_id === remembered(user?.id ?? '')) ?? owned[0]
  const allowance = businessAllowance(useAccount().data)
  // With no owned business only a new web shop can be requested.
  const kind: RequestBody['request_kind'] = owned.length === 0 ? 'new_cloud' : chosenKind ?? 'existing_android'
  const [pickedShop, setShop] = useState<string | null>(null)
  const [typedName, setName] = useState<string | null>(null)
  const picked = owned.find(s => s.shop_id === pickedShop) ?? preferred
  const shop = picked?.shop_id ?? ''
  const name = typedName ?? (kind === 'existing_android' ? picked?.name ?? '' : '')
  const [contact, setContact] = useState(user?.full_name ?? '')
  const [phone, setPhone] = useState('')
  const [consent, setConsent] = useState(false)
  const [attempt, setAttempt] = useState<RequestBody | null>(null)
  const [sent, setSent] = useState(false)
  const { busy, error, run } = useAction()
  const normalisedPhone = (value: string) => value.replace(/[\s()-]/g, '')
  async function submit(event: FormEvent) {
    event.preventDefault()
    const body: RequestBody = attempt ?? { id: crypto.randomUUID(), request_kind: kind, shop_id: kind === 'existing_android' ? shop : null, shop_name: name.trim(), contact_name: contact.trim(), phone: normalisedPhone(phone), contact_consent: true }
    setAttempt(body)
    const result = await run(async () => {
      try { return await api.post<components['schemas']['MyPremiumRequestOut']>('/v1/me/premium-requests', body) }
      catch (error) {
        if (error instanceof ApiError && (error.status === 422 || error.code === 'request_not_ready')) setAttempt(null)
        throw error
      }
    })
    if (result) {
      setSent(true)
      await client.invalidateQueries({queryKey:['my-premium-requests']})
    }
  }
  return <><PageHeader title="Request Premium" description="Request cloud sync and web access. Our team will contact you to review your request." />
    <p><Link to="/">Back to workspace</Link> · <Link to="/account/security">Account security</Link></p>
    {!allowance.premium && <PremiumUpgradeCard limit={allowance.limit} title="What Premium unlocks" action={false} />}
    <Card title="Contact and shop details">{sent ? <Alert kind="success">Your request was received. Track its status below. No subscription or charge starts just by submitting a request.</Alert> : allowance.premium && !attempt ? <Alert kind="info">Your account already has Premium. It covers all your businesses{allowance.canAdd ? <>; to start another one, use <Link to="/businesses/new">Add business</Link></> : ''}. To renew it, contact the Storely team.</Alert> : <form onSubmit={submit}>
      <p>Requesting as <strong>{user?.email}</strong>. Premium is for this verified account and covers all your businesses.</p>
      {error && <Alert>{error} You can retry the same request or refresh its status below. A request may already have been received.</Alert>}
      {attempt && !sent && !busy && <p className="muted">The submitted details are kept for a safe retry. Check your requests below before starting another.</p>}
      <fieldset disabled={busy || attempt !== null} className="ui-form-section"><legend>Which shop is this for?</legend>
        <label className="check"><input type="radio" name="shop-kind" value="existing_android" checked={kind==='existing_android'} disabled={owned.length === 0} onChange={()=>{ setKind('existing_android'); setName(null) }} />One of my businesses</label>
        <label className="check"><input type="radio" name="shop-kind" value="new_cloud" checked={kind==='new_cloud'} onChange={()=>{ setKind('new_cloud'); setName(null) }} />A new shop starting on the web</label>
        {owned.length === 0 && !shops.isPending && <p className="muted">You do not own a business yet, so this request is for a new shop.</p>}
        {kind==='existing_android' ? <label className="field-block">Your business<select value={shop} onChange={e => { setShop(e.target.value); setName(null) }}>{owned.map(s => <option key={s.shop_id} value={s.shop_id}>{s.name}</option>)}</select></label> : <p>Choose this only if you do not already have a business to bring over. After approval, you can explicitly activate a new empty cloud shop here.</p>}
        <Field label="Shop name" required maxLength={120} value={name} onChange={e=>setName(e.target.value)} />
        <Field label="Contact name" required maxLength={120} value={contact} onChange={e=>setContact(e.target.value)} />
        <Field label="Phone with country code" type="tel" required pattern="\+[1-9][0-9\s()-]{7,20}" maxLength={24} placeholder="+919876543210" value={phone} onChange={e=>setPhone(e.target.value)} />
        <label className="check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} required />I agree that the Storely team may contact me about this premium request.</label>
      </fieldset>
      <Button type="submit" variant="primary" disabled={busy || !consent || !name.trim() || !contact.trim() || !/^\+[1-9][0-9]{7,14}$/.test(normalisedPhone(phone)) || (kind==='existing_android' && !picked)}>{busy ? 'Sending…' : attempt ? 'Retry same request' : 'Send premium request'}</Button>
      <p className="muted">Premium is on your account and covers all your businesses. To renew it, contact the Storely team; one request is enough for every business you own.</p>
    </form>}</Card>
    <RequestStatus />
  </>
}
