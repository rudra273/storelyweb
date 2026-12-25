import { Card } from '../components/ui/ui'
import { Bars } from './charts/Charts'
import type { Feature, Version } from './contract'
import { count, FEATURES } from './shared'

export function FeatureBars({ features, total }: { features: Feature[]; total: number }) {
  return <Card title="What shops use"><p className="pf-sub">Shops that used it</p>
    {features.some(f => f.shops) ? <Bars max={total} rows={[...features].sort((a, b) => b.shops - a.shops).map(f => ({ label: FEATURES[f.key], value: f.shops }))} /> : <p className="pf-none">No shop has used anything yet.</p>}</Card>
}
export function VersionBars({ versions, days }: { versions: Version[]; days: number }) {
  const total = versions.reduce((n, v) => n + v.people, 0)
  return <Card title="App versions"><p className="pf-sub">People who used the app in the last {days} days</p>
    {total ? <Bars max={total} rows={versions.map(v => ({ label: v.version ?? 'Not known', value: v.people, text: `${count(v.people)} · ${Math.round(v.people / total * 100)}%` }))} /> : <p className="pf-none">Nobody counted yet.</p>}</Card>
}
