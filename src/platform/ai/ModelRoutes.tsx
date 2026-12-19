import type { Policy } from '../../assist/contract'
import { Badge } from '../../components/ui/workspace'

import { labels, tasks, planned, noFallback, summary } from './routing'

type Routes = Policy['routes']

export function ModelRoutes({ policy, draft, change }: {
  policy: Policy
  draft: Routes
  change: (next: Routes) => void
}) {
  return <section aria-label="Model routing">
    <h3>Model routing</h3>
    <p className="muted">Choose a primary model and an optional fallback for each task. Planned tasks stay off when you publish.</p>
    {tasks.map(task => {
      const { primary, fallback } = draft[task]
      const options = policy.model_options[task] ?? []
      const label = labels[task]
      return <fieldset key={task} className="bare">
        <legend><strong>{label}</strong> {planned.has(task) && <Badge>Planned</Badge>}</legend>
        <p className="muted">Current · {summary(task, policy.routes[task])}</p>
        <div className="form-grid">
          <label className="field">Primary model
            <select aria-label={label + ' primary model'} value={primary} onChange={e => {
              const value = e.target.value
              change({ ...draft, [task]: { primary: value, fallback: fallback === value ? null : fallback } })
            }}>
              {options.map(model => <option key={model}>{model}</option>)}
            </select>
          </label>
          <label className="field">Fallback model
            <select aria-label={label + ' fallback model'} value={fallback ?? ''} onChange={e => {
              change({ ...draft, [task]: { primary, fallback: e.target.value || null } })
            }}>
              <option value="">{noFallback(task)}</option>
              {options.filter(model => model !== primary).map(model => <option key={model}>{model}</option>)}
            </select>
          </label>
        </div>
      </fieldset>
    })}
  </section>
}

export function RoutePreview({ routes }: { routes: Routes }) {
  return <ul aria-label="Proposed routes">{tasks.map(task =>
    <li key={task}><strong>{labels[task]}</strong>{planned.has(task) && ' (planned)'} · {summary(task, routes[task])}</li>
  )}</ul>
}
