import { useSearchParams } from 'react-router'
import { useState } from 'react'
import { Segmented } from '../components/ui/filters'
import { Empty } from '../components/ui/ui'
import { PageHeader } from '../components/ui/workspace'
import { useDebounced } from '../lib/useDebounced'
import { DownloadCsv, Pager, Person, PlanBadge, QueryState, UserBadge } from './Bits'
import type { Page, UserRow } from './contract'
import { ago, PAGE, people, query, usePlatform, words } from './shared'

const FILTERS = [['all', 'All'], ['new', 'New'], ['active', 'Active'], ['quiet', 'Quiet 14+ days'], ['premium', 'Premium'], ['blocked', 'Blocked']] as const

export function PlatformUsers() {
  const [params, setParams] = useSearchParams()
  const filter = FILTERS.some(([v]) => v === params.get('filter')) ? params.get('filter')! : 'all'
  const [search, setSearch] = useState('')
  const term = useDebounced(search.trim(), 250)
  const [offset, setOffset] = useState(0)
  const q = usePlatform<Page<UserRow>>(`/users${query({ search: term, filter, limit: PAGE, offset })}`, { keep: true })
  return <><PageHeader title="Users" description="Everyone with a Storely account." actions={<DownloadCsv name="users" />} />
    <div className="pf-filters"><input type="search" aria-label="Search users" placeholder="Name or email" maxLength={120} value={search} onChange={e => { setSearch(e.target.value); setOffset(0) }} />
      <Segmented label="Show" options={FILTERS} value={filter} onChange={v => { setParams(v === 'all' ? {} : { filter: v }, { replace: true }); setOffset(0) }} /></div>
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {q.data && !q.error && (q.data.items.length === 0 ? <Empty title="No one matches"><p>Try another name or filter.</p></Empty> : <>
      <p className="muted" role="status">{people(q.data.total)}</p>
      <div className="table-wrap" aria-busy={q.isPlaceholderData}><table className="table"><thead><tr><th>Person</th><th>Shops</th><th>Status</th><th>Plan</th><th>Last active</th><th>App</th></tr></thead>
        <tbody>{q.data.items.map(u => <tr key={u.user_id}><td><Person name={u.name || u.email} detail={u.email} to={`/platform/users/${encodeURIComponent(u.user_id)}`} /></td>
          <td>{u.shops.length ? u.shops.map(s => s.name).join(', ') : 'No shop yet'}<small>{u.shops[0] && words(u.shops[0].role)}{u.shop_count > u.shops.length && ` · ${u.shop_count - u.shops.length} more`}</small></td>
          <td><UserBadge status={u.status} /></td><td><PlanBadge premium={u.premium} /></td><td>{ago(u.last_active_at)}</td><td>{u.app_version ?? '—'}</td></tr>)}</tbody></table></div>
      <Pager offset={offset} setOffset={setOffset} more={offset + PAGE < q.data.total} /></>)}
  </>
}
