import { useState } from 'react'
import { Empty } from '../../components/ui/ui'
import { Pager, Person, PlanBadge, QueryState } from '../Bits'
import type { AiShops } from '../contract'
import { AGENTS, count, PAGE, plural, query, usePlatform } from '../shared'

export function AiShopUse({ days }: { days: number }) {
  const [offset, setOffset] = useState(0)
  const [range, setRange] = useState(days)
  if (range !== days) { setRange(days); setOffset(0) }
  const q = usePlatform<AiShops>(`/ai/shops${query({ days, limit: PAGE, offset })}`, { keep: true })
  return <><QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {q.data && !q.error && (q.data.items.length === 0 ? <Empty title="No shop used AI in this period" /> : <>
      <p className="muted" role="status">{plural(q.data.total, 'shop')} used Storely AI, most uses first.</p>
      <div className="table-wrap" aria-busy={q.isPlaceholderData}><table className="table"><thead><tr><th>Shop</th><th>Plan</th>{AGENTS.map(a => <th key={a.key} className="num">{a.name}</th>)}<th className="num">Did not finish</th><th className="num">All uses</th></tr></thead>
        <tbody>{q.data.items.map(s => <tr key={s.shop_id}><td><Person square name={s.name} to={`/platform/shops/${encodeURIComponent(s.shop_id)}`} /></td><td><PlanBadge premium={s.plan === 'premium'} /></td>{AGENTS.map(a => <td key={a.key} className="num">{count(s[a.key])}</td>)}<td className="num">{count(s.failed)}</td><td className="num"><strong>{count(s.total)}</strong></td></tr>)}</tbody></table></div>
      <Pager offset={offset} setOffset={setOffset} more={offset + PAGE < q.data.total} /></>)}</>
}
