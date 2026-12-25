import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { api } from '../../api/client'
import type { Overview, Policy, Publish, Stop } from '../../assist/contract'
import { Segmented } from '../../components/ui/filters'
import { Alert } from '../../components/ui/ui'
import { Button, PageHeader } from '../../components/ui/workspace'
import { QueryState, RangePicker, ReasonDialog } from '../Bits'
import { useRange } from '../shared'
import { AiManagement } from './AiManagement'
import { AiShopUse } from './Shops'
import { AiUse } from './Use'

const TABS = [['use', 'Use and cost'], ['shops', 'By shop'], ['limits', 'Limits and models']] as const
const root = '/v1/platform/ai'

export function PlatformAi() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(([v]) => v === params.get('tab')) ? params.get('tab')! : 'use'
  const { days, setDays } = useRange()
  const [asking, setAsking] = useState(false)
  const overview = useQuery({ queryKey: ['platform', 'ai', 'overview'], queryFn: ({ signal }) => api.get<Overview>(root + '/overview', { signal }), retry: false, gcTime: 0, refetchInterval: 60000, refetchOnMount: 'always' })
  const policy = overview.data?.policy
  return <><PageHeader title="Storely AI" description={policy ? (policy.enabled ? 'On for all shops.' : 'Stopped for all shops.') : 'Use, cost and limits.'}
    actions={<>{tab !== 'limits' && <RangePicker days={days} setDays={setDays} />}{policy && <Button variant={policy.enabled ? 'danger' : 'primary'} onClick={() => setAsking(true)}>{policy.enabled ? 'Stop AI' : 'Turn AI on'}</Button>}</>} />
    {policy && !policy.enabled && <Alert>Storely AI is stopped. Billing without AI keeps working.</Alert>}
    <div className="pf-filters"><Segmented label="View" options={TABS} value={tab} onChange={v => setParams(before => { const next = new URLSearchParams(before); next.set('tab', v); return next }, { replace: true })} /></div>
    {tab === 'use' && <AiUse days={days} showLimits={() => setParams({ tab: 'limits' })} />}
    {tab === 'shops' && <AiShopUse days={days} />}
    {tab === 'limits' && <><QueryState pending={overview.isPending} error={overview.error} retry={() => void overview.refetch()} />{overview.data && !overview.error && <AiManagement data={overview.data} refresh={() => void overview.refetch()} />}</>}
    {asking && policy && <Switch policy={policy} onClose={() => setAsking(false)} />}
  </>
}

/** One press stops AI for everyone; turning it on publishes the same settings again. */
function Switch({ policy: current, onClose }: { policy: Policy; onClose: () => void }) {
  // Fixed when the box opens, so a change made elsewhere is refused instead of overwritten.
  const [policy] = useState(current)
  const [key] = useState(() => crypto.randomUUID())
  const stop = policy.enabled
  return <ReasonDialog maxReason={200} title={stop ? 'Stop Storely AI for all shops?' : 'Turn Storely AI on?'} body={stop ? 'Analyst, Biller and Stocker stop at once. Billing without AI keeps working.' : 'All shops can use it again, within the daily limits.'}
    action={stop ? 'Stop AI' : 'Turn on'} danger={stop} done={stop ? 'AI is stopped' : 'AI is on'} onClose={onClose} save={reason => {
      const common: Stop = { expected_version: policy.version, request_key: key, reason }
      if (stop) return api.post(root + '/stop', common)
      const body: Publish = { ...common, enabled: true, daily_trials: policy.daily_trials, max_turns: policy.max_turns, routes: policy.routes, quotas: policy.quotas }
      return api.post(root + '/policy/publish', body)
    }} />
}
