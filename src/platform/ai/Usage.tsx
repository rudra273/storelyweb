import { Card } from '../../components/ui/ui'
import type { Overview } from '../../assist/contract'

type Days = NonNullable<Overview['days']>
const count = (n: number) => n.toLocaleString('en-IN')

export function Usage({ days, quotas }: { days: Days; quotas: Overview['policy']['quotas'] }) {
  const today = days[0]
  if (!today) return null
  return <Card title="Usage, last 7 days (IST)">
    <p><strong>Today</strong> · {count(today.questions)} of {count(quotas.all_questions)} questions
      ({count(today.free_questions)} from Free shops) · {count(today.voice)} of {count(quotas.all_voice)} voice turns</p>
    <div className="table-wrap"><table className="table">
      <thead><tr><th>Day</th><th>Questions</th><th>Voice turns</th><th>Model</th><th>Calls</th><th>Input tokens</th><th>Output tokens</th></tr></thead>
      <tbody>{days.flatMap(d => (d.models.length ? d.models : [undefined]).map((m, i) => <tr key={d.day + (m?.model ?? '')}>
        <td>{i ? '' : d.day}</td><td>{i ? '' : count(d.questions)}</td><td>{i ? '' : count(d.voice)}</td>
        <td>{m?.model ?? '–'}</td>
        <td>{m ? count(m.calls) + (m.unmeasured ? ` (${count(m.unmeasured)} without tokens)` : '') : '–'}</td>
        <td>{m ? count(m.input_tokens) : '–'}</td><td>{m ? count(m.output_tokens) : '–'}</td>
      </tr>))}</tbody>
    </table></div>
    <p className="muted">Calls without tokens were cancelled or failed before the provider reported them, so the real total is a little higher.</p>
  </Card>
}
