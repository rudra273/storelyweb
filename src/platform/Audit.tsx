import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Empty, Field } from '../components/ui/ui'
import { PageHeader } from '../components/ui/workspace'
import { useDebounced } from '../lib/useDebounced'
import { Changes, Pager, Person, QueryState } from './Bits'
import type { AuditItem, AuditPage } from './contract'
import { date, PAGE, query, usePlatform, words } from './shared'

export function PlatformAudit() {
  const [params, setParams] = useSearchParams()
  const [offset, setOffset] = useState(0)
  const action = params.get('action') ?? '', shop = params.get('shop_id') ?? '', account = params.get('account_id') ?? ''
  const shopId = useDebounced(shop.trim(), 250), accountId = useDebounced(account.trim(), 250)
  const filter = (key: string, value: string) => { setOffset(0); setParams(before => { const next = new URLSearchParams(before); if (value) next.set(key, value); else next.delete(key); return next }, { replace: true }) }
  const q = usePlatform<AuditPage>(`/audit${query({ action, account_id: accountId, shop_id: shopId, limit: PAGE, offset })}`, { keep: true })
  const actions = [...new Set([...(q.data?.actions ?? []), ...(action ? [action] : [])])]
  return <><PageHeader title="Audit" description="Every change made in this panel. It cannot be edited or deleted." />
    <div className="pf-filters pf-filter-fields"><label>What<select value={action} onChange={e => filter('action', e.target.value)}><option value="">Everything</option>{actions.map(a => <option key={a} value={a}>{words(a)}</option>)}</select></label>
      <Field label="Account ID" maxLength={64} value={account} onChange={e => filter('account_id', e.target.value)} /><Field label="Shop ID" maxLength={64} value={shop} onChange={e => filter('shop_id', e.target.value)} /></div>
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {q.data && !q.error && (q.data.items.length === 0 ? <Empty title="No changes found" /> : <>
      <div className="table-wrap" aria-busy={q.isPlaceholderData}><table className="table pf-audit"><thead><tr><th>When</th><th>What</th><th>For</th><th>Reason</th><th>Change</th></tr></thead>
        <tbody>{q.data.items.map(a => <tr key={a.id}><td>{date(a.created_at)}<small>{a.actor_email ?? 'Database operator or deleted account'}</small></td><td><strong>{words(a.action)}</strong></td><td><Target target={a.target} /></td><td>{a.reason}</td><td><Changes changes={a.changes} /></td></tr>)}</tbody></table></div>
      <Pager offset={offset} setOffset={setOffset} more={offset + PAGE < q.data.total} /></>)}
  </>
}
function Target({ target }: { target: AuditItem['target'] }) {
  if (!target) return <>All of Storely</>
  const name = target.label || target.id
  const to = target.kind === 'user' ? `/platform/users/${encodeURIComponent(target.id)}` : `/platform/shops/${encodeURIComponent(target.id)}`
  return <Person name={name} square={target.kind === 'shop'} to={to} detail={words(target.kind)} />
}
