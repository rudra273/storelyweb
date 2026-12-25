import { useState } from 'react'
import { api } from '../../api/client'
import { Alert, Card, Field, Loading } from '../../components/ui/ui'
import { Button } from '../../components/ui/workspace'
import { Change, Info, QueryState, ReasonDialog, Stat } from '../Bits'
import { Bars, ChartCard, Meter } from '../charts/Charts'
import type { AiBudget, AiPrice, AiPrices, AiUsage } from '../contract'
import { AGENTS, buckets, count, countingNote, estimate, rupees, sum, usePlatform } from '../shared'

export function AiUse({ days, showLimits }: { days: number; showLimits: () => void }) {
  const q = usePlatform<AiUsage>(`/ai/usage?days=${days}`, { keep: true })
  return <><QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />{q.data && !q.error && <UseData d={q.data} days={days} showLimits={showLimits} loading={q.isPlaceholderData} />}</>
}

function UseData({ d, days, showLimits, loading }: { d: AiUsage; days: number; showLimits: () => void; loading: boolean }) {
  const [editing, setEditing] = useState<'budget' | 'prices' | null>(null)
  const groups = buckets(d.daily)
  const uses = sum(d.by_agent, a => a.uses), failed = sum(d.by_agent, a => a.failed)
  const note = d.daily[0] ? countingNote(d.recorded_from, d.daily[0].day, days) : null
  const cost = estimate(d.cost, d.cost_complete), spent = estimate(d.budget.spent_today, d.budget.spent_complete)
  return <div aria-busy={loading} className={loading ? 'pf-loading' : undefined}>
    <div className="pf-stats">
      <Stat label="AI uses" value={count(uses)}><Change current={uses} previous={d.previous_uses} days={days} note={note} /></Stat>
      <Stat label="Estimated cost" value={cost.replace('at least', 'At least')}>{!d.cost_complete ? 'Some prices or token counts are missing' : Number(d.previous_cost) > 0 ? `${rupees(d.previous_cost)} known for the ${days} days before` : 'No earlier cost to compare'}</Stat>
      <Stat label="Shops using AI" value={count(d.shops_using)}>In {days} days</Stat>
      <Stat label="Did not finish" value={count(failed)}>{uses ? `${(failed / uses * 100).toFixed(1)}% of uses` : 'No uses yet'}</Stat>
    </div>
    <div className="pf-two">
      <ChartCard title="Uses by helper" note="Questions, voice bills and bill photos" first={d.daily.length < 60 ? 'Day' : 'Week'} kind="bars" labels={groups.map(g => g.label)} series={AGENTS.map(a => ({ name: a.name, color: a.color, values: groups.map(g => sum(g.rows, r => r[a.key])) }))} empty={note ?? undefined} />
      <Card title="Today"><p className="pf-sub">Shared by all shops. Limits reset at midnight.</p>
        <Meter label="Questions" used={d.limits_today.questions_used} max={d.limits_today.questions_max} /><Meter label="Voice minutes" used={Math.ceil(d.limits_today.voice_seconds_used / 60)} max={Math.floor(d.limits_today.voice_seconds_max / 60)} /><Meter label="Photo reads" used={d.limits_today.reads_used} max={d.limits_today.reads_max} /><Button onClick={showLimits}>Change limits</Button>
        <h2 className="pf-gap">Money limit</h2>{d.budget.reached && <Alert>Today’s money limit is reached. New AI work is refused until midnight.</Alert>}
        <p>{d.budget.daily_limit === null ? <>No daily limit. Spent today: {spent}.</> : <>Spent today: {spent}, of {rupees(d.budget.daily_limit)}.</>}</p><Button onClick={() => setEditing('budget')}>{d.budget.daily_limit === null ? 'Set a money limit' : 'Change money limit'}</Button></Card>
    </div>
    <div className="pf-half">
      <Card title="Did not finish, by helper">{failed ? <Bars rows={AGENTS.map(a => { const row = d.by_agent.find(x => x.agent === a.key); return { label: a.name, value: row?.failed ?? 0, text: `${count(row?.failed ?? 0)} of ${count(row?.uses ?? 0)}` } })} /> : <p className="pf-none">Every use finished.</p>}</Card>
      <Card title="How the cost is worked out"><p>Tokens used × the price you enter for each model. It is an estimate, not the Google or OpenAI bill.</p><Info>Some voice models do not report tokens. Their cost shows as Unknown, never as ₹0, and does not count towards the money limit.</Info><Button onClick={() => setEditing('prices')}>Edit prices</Button></Card>
    </div>
    <Card title="Cost by model">{d.by_model.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Model</th><th className="num">Calls</th><th className="num">Without tokens</th><th className="num">Tokens in</th><th className="num">Tokens out</th><th className="num">Cost</th></tr></thead><tbody>{d.by_model.map(m => <tr key={m.model}><td>{m.model}</td><td className="num">{count(m.calls)}</td><td className="num">{count(m.unmeasured)}</td><td className="num">{count(m.input_tokens)}</td><td className="num">{count(m.output_tokens)}</td><td className="num">{rupees(m.cost)}</td></tr>)}</tbody></table></div> : <p className="pf-none">No model was called in this period.</p>}</Card>
    {editing === 'budget' && <BudgetForm budget={d.budget} onClose={() => setEditing(null)} />}
    {editing === 'prices' && <Prices used={d.by_model.map(m => m.model)} onClose={() => setEditing(null)} />}
  </div>
}

const money = /^\d{1,9}(\.\d{1,4})?$/
function BudgetForm({ budget: current, onClose }: { budget: AiBudget; onClose: () => void }) {
  const [budget] = useState(current)
  const [text, setText] = useState(budget.daily_limit === null ? '' : String(Number(budget.daily_limit)))
  const bad = text.trim() !== '' && (!/^\d{1,9}(\.\d{1,2})?$/.test(text.trim()) || Number(text) <= 0)
  return <ReasonDialog title="Daily money limit for AI" body="When today’s known cost reaches this amount, new AI work is refused for every shop until midnight. Work already started can finish, so the final cost can be a little higher." action="Save limit" done="Money limit saved" blocked={bad} onClose={onClose}
    save={reason => api.put('/v1/platform/ai/budget', { daily_limit: text.trim() || null, reason, expected_revision: budget.revision })}>
    <Field label="Limit for one day (₹)" inputMode="decimal" hint="Leave it empty for no limit." value={text} onChange={e => setText(e.target.value)} error={bad ? 'Enter an amount above 0, like 500.' : undefined} /></ReasonDialog>
}

function Prices({ used, onClose }: { used: string[]; onClose: () => void }) {
  const q = usePlatform<AiPrices>('/ai/prices')
  if (!q.data || q.error) return <ReasonDialog title="AI prices" action="Save prices" done="" blocked onClose={onClose} save={async () => undefined}>{q.error ? <QueryState pending={false} error={q.error} retry={() => void q.refetch()} /> : <Loading />}</ReasonDialog>
  return <PriceForm data={q.data} used={used} onClose={onClose} />
}
function PriceForm({ data: current, used, onClose }: { data: AiPrices; used: string[]; onClose: () => void }) {
  const [data] = useState(current)
  const [rows, setRows] = useState<AiPrice[]>(() => [...data.prices, ...used.filter(m => !data.prices.some(p => p.model === m)).map(model => ({ model, input_per_million: '', output_per_million: '' }))])
  const [extra, setExtra] = useState('')
  const set = (i: number, part: Partial<AiPrice>) => setRows(all => all.map((r, n) => n === i ? { ...r, ...part } : r))
  const filled = rows.filter(r => r.input_per_million.trim() || r.output_per_million.trim())
  const bad = filled.some(r => !money.test(r.input_per_million.trim()) || !money.test(r.output_per_million.trim()))
  const name = extra.trim()
  return <ReasonDialog title="AI prices" body="Rupees for one million tokens. Leave both boxes empty when you do not know the price; its cost then shows as Unknown." action="Save prices" done="Prices saved" blocked={bad} onClose={onClose}
    save={reason => api.put('/v1/platform/ai/prices', { prices: filled.map(r => ({ model: r.model, input_per_million: r.input_per_million.trim(), output_per_million: r.output_per_million.trim() })), reason, expected_revision: data.revision })}>
    {rows.map((r, i) => <fieldset key={r.model} className="bare"><legend><strong>{r.model}</strong></legend><div className="form-grid"><Field label="Tokens in (₹)" aria-label={`${r.model}, tokens in`} inputMode="decimal" value={r.input_per_million} onChange={e => set(i, { input_per_million: e.target.value })} /><Field label="Tokens out (₹)" aria-label={`${r.model}, tokens out`} inputMode="decimal" value={r.output_per_million} onChange={e => set(i, { output_per_million: e.target.value })} /></div></fieldset>)}
    {bad && <Alert>Enter both prices for a model, like 8.50, or leave both empty.</Alert>}
    <div className="pf-add"><Field label="Add a model" maxLength={100} value={extra} onChange={e => setExtra(e.target.value)} /><Button disabled={!name || rows.some(r => r.model === name)} onClick={() => { setRows([...rows, { model: name, input_per_million: '', output_per_million: '' }]); setExtra('') }}>Add</Button></div>
  </ReasonDialog>
}
