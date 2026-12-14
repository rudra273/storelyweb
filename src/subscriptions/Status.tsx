import { useContext, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Outlet, useNavigate } from 'react-router'
import { api } from '../api/client'
import type { components } from '../api/schema'
import type { Shop } from '../api/types'
import { ShopContext, useShop } from '../shops/context'
import { useAuth } from '../auth/context'
import { rememberShop } from '../shops/selection'
import { useShopAccess } from './context'
import { Alert, Card, Empty, Loading } from '../components/ui/ui'
import { Button, PageHeader } from '../components/ui/workspace'
import { Status } from './display'
import { date } from './format'
import { describeError } from '../components/useAction'
import { businessAllowance, useAccount } from '../shops/account'
import { NEW_BUSINESS_PATH } from '../shops/Businesses'
import { PremiumUpgradeCard } from './PremiumBenefits'

type MyRequest = components['schemas']['MyPremiumRequestOut']

/** What a request means for the owner now. Premium is on the account from approval; the shop is linked or created on claim. */
function requestText(r: MyRequest, linked: boolean): string {
  if (r.status === 'pending' || r.status === 'contacted') return 'Our team will contact you using the phone number you provided. Approval is still pending.'
  if (r.status === 'rejected') return 'This request was declined. Contact our team for help.'
  const newWeb = r.channel === 'web' && r.request_kind === 'new_cloud'
  if (r.status === 'approved') return newWeb ? 'Approved. Confirm below to create your new cloud shop.' : 'Awaiting activation: sign in with this account on the original Android phone, open your premium request, then back up and consent to upload.'
  if (linked) return 'Premium is on for your account. It covers all your businesses.'
  return newWeb ? 'Premium is on for your account. Confirm below to create your new cloud shop.' : 'Premium is on for your account. To bring this shop over, sign in with this account on the original Android phone, open your premium request, then back up and consent to upload.'
}

export function RequestStatus({ compact = false }: { compact?: boolean }) {
  const query = useQuery({ queryKey: ['my-premium-requests'], queryFn: () => api.get<MyRequest[]>('/v1/me/premium-requests'), retry: false })
  // Shared with the shop list: a request's shop that is not there yet still needs to be created or linked.
  const shops = useQuery({ queryKey: ['shops'], queryFn: () => api.get<Shop[]>('/v1/shops') })
  const linked = (r: MyRequest) => !!shops.data?.some(s => s.shop_id === r.local_shop_id)
  const canCreate = (r: MyRequest) => r.channel === 'web' && r.request_kind === 'new_cloud' && (r.status === 'approved' || (r.status === 'activated' && !shops.isPending && !linked(r)))
  return <Card title="Your premium requests">{query.isPending && <Loading />}{query.error && <Alert>{describeError(query.error)} <Button onClick={() => void query.refetch()}>Retry request status</Button></Alert>}{query.data && !query.error && <>{query.data.length === 0 ? compact ? <div className="onboarding-request-empty"><p><strong>No requests yet</strong></p><p className="muted">Submit a web request to track it here. Android requests stay on your phone until approval links your account.</p></div> : <Empty title="No account-bound requests yet">Submit a web request to track it here. Pending requests submitted on Android stay on that phone until approval binds your verified account.</Empty> : <ul className="plain">{query.data.map(r => <li key={r.id}><strong>{r.shop_name}</strong> · <Status value={r.status} />
    <p>{requestText(r, linked(r))}</p>
    <p className="muted">{date(r.starts_at)} → {date(r.ends_at)}</p>
    {canCreate(r) && <ActivateWeb requestId={r.id} />}
  </li>)}</ul>}<Button onClick={() => void query.refetch()}>Refresh request status</Button></>}</Card>
}
function ActivateWeb({requestId}:{requestId:string}) {
  const [confirmed,setConfirmed]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState<string|null>(null)
  const client=useQueryClient()
  const navigate=useNavigate()
  const userId = useAuth().user?.id ?? ''
  const shop = useContext(ShopContext)
  const activeAccount = useRef(userId)
  useEffect(() => {
    activeAccount.current = userId
    return () => { activeAccount.current = '' }
  }, [userId])
  async function activate() {
    setBusy(true);setError(null)
    try {
      const activated = await api.post<components['schemas']['RequestOut']>(`/v1/me/premium-requests/${requestId}/activate`,{confirm_new_shop:true})
      if (!userId || activeAccount.current !== userId) return
      if (shop) shop.select(activated.local_shop_id)
      else rememberShop(userId, activated.local_shop_id)
      await Promise.all([client.invalidateQueries({queryKey:['shops']}), client.invalidateQueries({queryKey:['me']})])
      navigate('/')
      void client.invalidateQueries({queryKey:['my-premium-requests']})
    } catch(e) {setError(describeError(e))} finally {setBusy(false)}
  }
  return <div>{error && <Alert>{error}</Alert>}<label className="check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy} />Create a new empty cloud shop. I am not transferring an existing Android shop.</label><Button variant="primary" onClick={()=>void activate()} disabled={busy || !confirmed}>{busy?'Activating…':'Activate new web shop'}</Button></div>
}
export function SubscriptionStatus() {
  const { current, role } = useShop()
  const access = useShopAccess()
  const state = access.entitlement
  const owner = role === 'owner'
  return <><PageHeader title="Subscription" description={`${current?.name ?? 'Your shop'} · Cloud sync and web access`} actions={<Button onClick={access.refresh}>Refresh access</Button>} />
    <AccountPremium />
    <UpgradeForOwner />
    {access.pending ? <Loading label="Checking subscription…" /> : access.error ? <Alert>{describeError(access.error)} Business screens stay closed until access can be verified.</Alert> : <Card title={access.readOnly ? 'Free plan' : access.active ? 'Premium is active' : state?.effective_status === 'expired' ? 'Your subscription has expired' : state?.effective_status === 'suspended' ? 'Your subscription is suspended' : state?.effective_status === 'scheduled' ? 'Premium starts soon' : 'Premium is required for web access'}>
      {!access.active && <Status value={state?.effective_status ?? 'unavailable'} />}
      <p>Premium interval: {date(state?.starts_at)} → {date(state?.ends_at)}</p>
      {!owner && <p className="muted">This shop’s plan comes from its owner’s account.</p>}
      {access.readOnly && <><p>Your phone backs up the first {state?.limits?.products ?? 100} items and {state?.limits?.bills ?? 500} bills to the cloud. In the cloud now: {state?.usage?.products ?? 0} items, {state?.usage?.bills ?? 0} bills. The web shows them but cannot change anything.</p><p>Premium adds editing on the web, more phones and staff, more businesses, and no limits.</p></>}
      {access.active ? <p><Link to="/">Open your workspace</Link></p> : <p>Free Storely works independently on Android. Your phone’s records and retained cloud records are not deleted when access stops.</p>}
      <p>{owner ? 'Premium is on your account and covers all your businesses. To start it, send a request from the web or from Store → Cloud Backup & Sync on the phone. Pending: wait for approval. Expired or suspended: contact the Storely team to renew your account’s Premium; every business you own follows it.' : 'Ask your shop owner to arrange activation or renewal with the Storely team.'}</p>
      <p className="muted">No automatic payment or renewal is enabled. Approval alone does not upload phone data.</p>
    </Card>}
    {(!access.active || access.readOnly) && <p><Link to="/request-premium">Request Premium from the web</Link></p>}
    <RequestStatus />
  </>
}

const ACCOUNT_TITLES: Record<string, string> = { active: 'Premium is active on your account', scheduled: 'Premium starts soon on your account', expired: 'Your account’s Premium has expired', suspended: 'Your account’s Premium is suspended', free: 'Your account is on the free plan' }

/** The signed-in account's own Premium: it covers every business the account owns. */
function AccountPremium() {
  const me = useAccount().data
  const allowance = businessAllowance(me)
  const premium = me?.premium
  // Staff who own no business have no account plan that matters here.
  if (!premium || allowance.owned === 0) return null
  return <Card title={ACCOUNT_TITLES[premium.effective_status] ?? 'Your account'}>
    <p><Status value={premium.effective_status} /> {premium.starts_at || premium.ends_at ? <>Premium interval: {date(premium.starts_at)} → {date(premium.ends_at)}</> : null}</p>
    <p><strong>Businesses: {allowance.owned} of {allowance.limit}</strong></p>
    <p>Premium covers all your businesses. {allowance.premium ? allowance.canAdd ? <Link to={NEW_BUSINESS_PATH}>Add a business</Link> : allowance.reason : 'When Premium ends, every business stays and follows the free plan.'}</p>
  </Card>
}

/** Free owners: what Premium unlocks, above the shop's own plan. */
function UpgradeForOwner() {
  const allowance = businessAllowance(useAccount().data)
  if (allowance.premium || allowance.owned === 0) return null
  return <PremiumUpgradeCard limit={allowance.limit} />
}

export function RequirePaid() {
  const access = useShopAccess()
  // While the check is in flight, wait quietly; showing the subscription page here
  // flashes it at every paying shop right after sign-in.
  if (access.pending) return <Loading label="Opening your workspace…" />
  return access.active ? <Outlet /> : <SubscriptionStatus />
}
