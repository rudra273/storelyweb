import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { SelectChip, Segmented } from '../components/ui/filters'
import { Empty } from '../components/ui/ui'
import { PageHeader } from '../components/ui/workspace'
import { useDebounced } from '../lib/useDebounced'
import { DownloadCsv, Pager, Person, QueryState, Status } from './Bits'
import type { Page, ShopRow } from './contract'
import { ago, count, formatDate, PAGE, people, plural, query, usePlatform } from './shared'

const MAIN = [['all', 'All'], ['free', 'Free'], ['active', 'Premium'], ['near_limit', 'Near Free limit']] as const
const OTHER = [['', 'Other plans'], ['scheduled', 'Premium starts later'], ['expired', 'Premium ended'], ['suspended', 'Suspended']] as const

export function PlatformShops() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('status') ?? 'all'
  const status = [...MAIN, ...OTHER].some(([v]) => v && v === asked) ? asked : 'all'
  const [search, setSearch] = useState('')
  const term = useDebounced(search.trim(), 250)
  const [offset, setOffset] = useState(0)
  const show = (value: string) => { setParams(value === 'all' || !value ? {} : { status: value }, { replace: true }); setOffset(0) }
  const q = usePlatform<Page<ShopRow>>(`/shops${query({ search: term, status, limit: PAGE, offset })}`, { keep: true })
  return <><PageHeader title="Shops" description="Premium is on the owner’s account and covers all their shops." actions={<DownloadCsv name="shops" />} />
    <div className="pf-filters"><input type="search" aria-label="Search shops" placeholder="Shop name, ID or owner email" maxLength={120} value={search} onChange={e => { setSearch(e.target.value); setOffset(0) }} />
      <Segmented label="Show" options={MAIN} value={status} onChange={show} /><SelectChip label="Other plans" options={OTHER} value={OTHER.some(([v]) => v === status) ? status : ''} onChange={show} /></div>
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {q.data && !q.error && (q.data.items.length === 0 ? <Empty title="No matching shops"><p>Try another name or filter.</p></Empty> : <>
      <p className="muted" role="status">{plural(q.data.total, 'shop')}</p>
      <div className="table-wrap" aria-busy={q.isPlaceholderData}><table className="table"><thead><tr><th>Shop</th><th>Owner</th><th>Plan</th><th>Last sync</th><th className="num">Items</th><th className="num">Bills</th><th className="num">AI uses, 30 days</th></tr></thead>
        <tbody>{q.data.items.map(s => <tr key={s.shop_id}><td><Person square name={s.name} detail={`Since ${formatDate(s.created_at)}`} to={`/platform/shops/${encodeURIComponent(s.shop_id)}`} /></td>
          <td>{s.owner_name || s.owner_email || 'No owner'}<small>{s.owner_name && s.owner_email} {people(s.people_count)}</small></td>
          <td><Status value={s.effective_status === 'active' ? 'premium' : s.effective_status} />{s.effective_status === 'active' && <small>to {formatDate(s.ends_at)}</small>}</td>
          <td>{ago(s.last_sync_at)}</td><td className="num">{count(s.item_count)}</td><td className="num">{count(s.bill_count)}</td><td className="num">{count(s.ai_uses_30d)}</td></tr>)}</tbody></table></div>
      <Pager offset={offset} setOffset={setOffset} more={offset + PAGE < q.data.total} /></>)}
  </>
}
