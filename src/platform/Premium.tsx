import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Segmented } from '../components/ui/filters'
import { Card } from '../components/ui/ui'
import { Badge, Button, PageHeader } from '../components/ui/workspace'
import { DownloadCsv, Person, QueryState, Stat } from './Bits'
import type { PremiumSummary } from './contract'
import { PaymentForm, PaymentList, type Payer } from './Payments'
import { PremiumRequests } from './Requests'
import { count, formatDate, plural, paid, usePlatform } from './shared'
import { Subscription } from './Subscription'

export function PlatformPremium() {
  const [params, setParams] = useSearchParams()
  const ending = params.get('ending') === '7' ? 7 : 30
  const [plan, setPlan] = useState<string | null>(null)
  const [payment, setPayment] = useState<Payer | 'choose' | null>(null)
  const q = usePlatform<PremiumSummary>(`/premium?ending_days=${ending}`, { keep: true })
  const d = q.data
  return <><PageHeader title="Premium" description="Premium is on a person’s account and covers all the shops they own." actions={<><DownloadCsv name="payments" /><Button variant="primary" onClick={() => setPayment('choose')}>Record payment</Button></>} />
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {d && !q.error && <div className="pf-stats">
      <Stat label="Premium accounts" value={count(d.active)}>{[d.scheduled && `${count(d.scheduled)} start later`, d.expired && `${count(d.expired)} ended`, d.suspended && `${count(d.suspended)} suspended`].filter(Boolean).join(' · ') || 'None ended or suspended'}</Stat>
      <Stat label="Income this month" value={paid(d.income.current_month)}>{paid(d.income.previous_month)} last month, from payments you record</Stat>
      <Stat label="Renewed" value={count(d.renewed_30d)}>In the last 30 days</Stat>
      <Stat label="Ended" value={count(d.ended_30d)}>In the last 30 days</Stat>
    </div>}
    <PremiumRequests />
    {d && !q.error && <Card title="Ending soon"><Segmented label="Ending in" options={[['7', 'Next 7 days'], ['30', 'Next 30 days']]} value={String(ending)} onChange={v => setParams({ ending: v }, { replace: true })} />
      {d.ending.length ? <ul className="pf-rows" aria-busy={q.isPlaceholderData}>{d.ending.map(e => { const name = e.name || e.email; return <li key={e.user_id}><span className="grow"><Person name={name} to={`/platform/users/${encodeURIComponent(e.user_id)}`} detail={`${e.shop_names.join(', ') || 'No shop'} · ends ${formatDate(e.ends_at)}`} /></span>
        <Badge tone={e.days_left <= 7 ? 'warning' : 'neutral'}>{e.days_left <= 0 ? 'Ends today' : plural(e.days_left, 'day') + ' left'}</Badge><Button aria-label={`Record payment from ${name}`} onClick={() => setPayment(e)}>Payment</Button><Button aria-label={`Extend ${name}`} onClick={() => setPlan(e.user_id)}>Extend</Button></li> })}</ul> : <p className="pf-none">No Premium ends in the next {ending} days.</p>}</Card>}
    <PaymentList />
    {plan && <Subscription userId={plan} onClose={() => setPlan(null)} />}
    {payment && <PaymentForm person={payment === 'choose' ? null : payment} onClose={() => setPayment(null)} />}
  </>
}
