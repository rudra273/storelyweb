import { useConfirm } from '../../components/ui/confirmContext'
import { validRoutes, tasks } from './routing'
import { ModelRoutes, RoutePreview } from './ModelRoutes'
import { Usage } from './Usage'
import { describeLimits, fromDraft, limitFields, limitProblem, toDraft } from './limits'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '../../api/client'
import { useAuth } from '../../auth/context'
import { Alert, Card, Field, Loading } from '../../components/ui/ui'
import { Button, PageHeader } from '../../components/ui/workspace'
import { describeError } from '../../components/useAction'
import type { Overview, Policy, Publish, Stop } from '../../assist/contract'

const root = '/v1/platform/ai'

export function AiManagement() {
  const { user } = useAuth()
  const [notice, setNotice] = useState('')
  const overview = useQuery({
    queryKey: ['platform', 'ai', user?.id],
    queryFn: ({ signal }) => api.get<Overview>(root + '/overview', { signal }),
    retry: false, gcTime: 0, refetchInterval: 60000, refetchOnMount: 'always',
  })
  const refresh = () => void overview.refetch()
  const data = overview.data
  return <>
    <PageHeader title="AI management" description="Manage Storely AI across shops and devices." actions={<Button onClick={refresh}>Refresh</Button>} />
    {notice && <Alert kind="info">{notice}</Alert>}
    {overview.isPending ? <Loading /> : overview.isError ? <Alert>{describeError(overview.error)}</Alert> : data && <>
      <div className="platform-kpis">
        <Card title="Active version"><strong className="platform-number">{data.policy.version}</strong></Card>
        <Card title="Tasks"><strong className="platform-number">{data.tasks}</strong></Card>
        <Card title="Trials consumed"><strong className="platform-number">{data.consumed}</strong></Card>
        <Card title="Reserved"><strong className="platform-number">{data.reserved}</strong></Card>
      </div>
      <Usage days={data.days ?? []} quotas={data.policy.quotas} />
      <PolicyEditor key={user?.id} policy={data.policy} refresh={refresh} notify={setNotice} />
    </>}
  </>
}

function describe(policy: Policy) {
  return [policy.enabled ? 'Enabled' : 'Paused', policy.daily_trials + ' free per day', policy.max_turns + ' turns per session', describeLimits(policy.quotas)].join(' · ')
}

function PolicyEditor({ policy, refresh, notify }: { policy: Policy; refresh: () => void; notify: (text: string) => void }) {
  const [base, setBase] = useState(policy)
  const [enabled, setEnabled] = useState(policy.enabled)
  const [daily, setDaily] = useState(policy.daily_trials)
  const [turns, setTurns] = useState(String(policy.max_turns))
  const [routes, setRoutes] = useState(policy.routes)
  const [limits, setLimits] = useState(() => toDraft(policy.quotas))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Policy>()
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const stale = base.version !== policy.version || uncertain
  const routingReady = validRoutes(policy.routes, policy.model_options) && validRoutes(routes, policy.model_options)
  const limitError = limitProblem(limits)
  const ready = !stale && reason.trim() && !busy
  function reset(next: Policy) {
    setBase(next)
    setEnabled(next.enabled)
    setDaily(next.daily_trials)
    setTurns(String(next.max_turns))
    setRoutes(next.routes)
    setLimits(toDraft(next.quotas))
    setReason('')
    setPreview(undefined)
    setError('')
    setUncertain(false)
  }
  const confirm = useConfirm()
  async function run(action: 'validate' | 'publish' | 'stop') {
    if (action !== 'stop' && (!routingReady || limitError)) return
    if (!ready || (action === 'publish' && !preview)) return
    const common: Stop = { expected_version: base.version, request_key: crypto.randomUUID(), reason: reason.trim() }
    const draft: Publish = { ...common, enabled, daily_trials: daily, max_turns: Number(turns), routes, quotas: fromDraft(limits) }
    if (action === 'stop' && !await confirm({ title: 'Pause Assist for all shops now?', body: 'Nobody can use it until you turn it on again.', action: 'Pause' })) return
    notify('')
    setBusy(true)
    setError('')
    try {
      const result = action === 'stop'
        ? await api.post<Policy>(root + '/stop', common)
        : await api.post<Policy>(root + '/policy/' + action, draft)
      if (action === 'validate') {
        if (!validRoutes(result.routes, result.model_options) || tasks.some(task =>
          result.routes[task].primary !== routes[task].primary || result.routes[task].fallback !== routes[task].fallback
        )) {
          setPreview(undefined)
          setError('The validated routes differ from this draft. Refresh before continuing.')
          return
        }
        setPreview(result)
      }
      else {
        notify('Version ' + result.version + ' accepted. ' + describe(result))
        reset(result)
        refresh()
      }
    } catch (err) {
      setPreview(undefined)
      setError(describeError(err))
      if (action !== 'validate' || (err instanceof ApiError && (err.status === 409 || err.status === 403))) {
        setUncertain(true)
        refresh()
      }
    } finally { setBusy(false) }
  }
  return <Card title="Global access and limits">
    <p><strong>Active</strong> · {describe(policy)}</p>
    <p className="muted">Provider · {policy.provider === 'gemini' ? 'Google Gemini' : 'Unknown provider'} · {policy.available ? 'Configured' : 'Unavailable'}</p>
    <p>These settings apply to live shops. Storely AI sends questions, voice audio, photos and file rows to Google Gemini or OpenAI. Analyst, Biller and Stocker use the models set in the API; the model routing below is only for older versions of the app and website. Biller also requires STORELY_AI_VOICE_ENABLED on the API.</p>
    <form onChange={() => setPreview(undefined)} onSubmit={e => { e.preventDefault(); void run('validate') }}>
      <fieldset className="bare" disabled={busy}>
        <label><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Enable Assist</label>
        <div className="form-grid">
          <label className="field">Daily trials per Free owner<select value={daily} onChange={e => setDaily(e.target.value === '2' ? 2 : 1)}><option>1</option><option>2</option></select></label>
          <Field label="Maximum turns per session" type="number" min={1} max={20} required value={turns} onChange={e => setTurns(e.target.value)} />
        </div>
        <h3>Daily limits</h3>
        <div className="form-grid">
          {limitFields.map(f => <Field key={f.key} label={f.label} type="number" min={f.min} max={f.max} step={1} required
            value={limits[f.key]} onChange={e => setLimits({ ...limits, [f.key]: e.target.value })} />)}
        </div>
        {limitError && <Alert>{limitError}</Alert>}
        <p className="muted">A question counts once, even when a backup model also answers. Biller time counts while the mic is on: 60 is one minute, 0 turns it off. A Stocker read is one bill, item list or file; set all three Stocker limits to 0 to turn off only Stocker. Limits and trials reset at midnight IST across devices. Unused trials expire.</p>
        {routingReady ? <ModelRoutes policy={policy} draft={routes} change={setRoutes} />
          : <Alert>Model routing is unavailable. Refresh the policy before publishing.</Alert>}
        <Field label="Reason for change" required maxLength={200} value={reason} onChange={e => setReason(e.target.value)} />
        <div className="actions">
          <Button type="submit" disabled={!ready || !routingReady || !!limitError}>Validate changes</Button>
          {policy.enabled && <Button type="button" variant="danger" disabled={!ready} onClick={() => void run('stop')}>Pause all Assist</Button>}
        </div>
        {preview && !stale && routingReady && <Alert kind="info"><p>Proposed · {describe(preview)}</p><RoutePreview routes={preview.routes} /><Button type="button" variant="primary" onClick={() => void run('publish')}>Confirm and publish</Button></Alert>}
        {error && <Alert>{error}</Alert>}
        {stale && <Alert>Check active version {policy.version} before continuing. Your draft started on version {base.version}. <Button onClick={() => reset(policy)}>Use active policy</Button></Alert>}
      </fieldset>
    </form>
  </Card>
}
