import { QueryState } from './Bits'
import { Card } from '../components/ui/ui'
import { PageHeader, Button } from '../components/ui/workspace'
import { date, usePlatform, type Schemas } from './shared'

export function PlatformOverview() {
  const q = usePlatform<Schemas['PlatformKpisOut']>('/kpis')
  const stats = q.data
  return <><PageHeader title="Platform overview" description="Cloud shops, accounts and premium operations. Premium is per account." actions={<Button onClick={() => void q.refetch()}>Refresh</Button>} /><QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {stats && !q.error && <><p className="muted">As of {date(stats.as_of)}</p><div className="platform-kpis">{([
      ['Registered shops', stats.registered_shops, 'Non-deleted shops registered with the API. Offline-only shops are unknown.'],
      ['Registered accounts', stats.registered_accounts, 'Accounts registered with the API, with or without a shop.'],
      ['Active premium accounts', stats.active_premium, 'Accounts whose Premium has started and has not ended. Premium covers every business the account owns.'],
      ['Premium shops', stats.premium_shops, 'Live shops whose owner’s account has active Premium.'],
      ['Request backlog', stats.request_backlog, 'Pending and contacted requests awaiting a decision.'],
      ['Expiring within 7 days', stats.expiring_7d, 'Accounts with active Premium ending in the next seven days.'],
      ['Expired', stats.expired, 'Accounts explicitly expired, or active past their end date.'],
      ['Suspended', stats.suspended, 'Accounts manually suspended by a developer.'],
      ['Scheduled', stats.scheduled, 'Accounts with Premium whose start is in the future.'],
      ['Synced in 24 hours', stats.synced_24h, 'Distinct shops with a completed pull or a push without rejected rows in the last 24 hours.'],
    ] as const).map(([label, value, hint]) => <Card key={label} title={label}><strong className="platform-number">{value}</strong><p className="muted">{hint}</p></Card>)}</div><Card title="Oldest open request"><p>{date(stats.oldest_request_at)}</p><p className="muted">Earliest submission still pending or contacted. Approval turns Premium on for the owner’s account at once; the shop is linked when the owner claims it. Sync activity starts with this release; it is not an uptime or error-rate metric.</p></Card></>}
  </>
}
