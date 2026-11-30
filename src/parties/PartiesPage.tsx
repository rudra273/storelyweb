import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Kpi } from '../components/ui/Kpi'
import { KpiSkeletons, ErrorState } from '../components/ui/states'
import { Empty, Field, Loading } from '../components/ui/ui'
import { Badge, Button, PageHeader, Toolbar } from '../components/ui/workspace'
import { formatMoney } from '../lib/money'
import { phoneLabel } from '../lib/validate'
import { can } from '../permissions'
import { useShop } from '../shops/context'
import { PartyForm } from './PartyForm'
import { balanceTone, partyPath, typeLabel, useAllCustomers, usePartySettings, usePartySuppliers, type PartyRow, type PartyType } from './queries'
import { buttonClass } from '../components/ui/buttonClass'

const TYPES: [PartyType | '', string][] = [['', 'All'], ['customer', 'Customers'], ['supplier', 'Suppliers']]

/** Every customer and supplier with what is still due, as the phone's Parties tab. */
export function PartiesPage() {
  const { role } = useShop()
  const canEdit = can(role, 'products.edit')
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const type = (params.get('type') ?? '') as PartyType | ''
  const category = params.get('category') ?? ''
  const search = params.get('q') ?? ''
  const [creating, setCreating] = useState(false)
  const customers = useAllCustomers()
  const suppliers = usePartySuppliers()
  const settings = usePartySettings()
  const set = (patch: Record<string, string>) => setParams(prev => {
    const next = new URLSearchParams(prev)
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k)
    return next
  }, { replace: true })

  const all: PartyRow[] = [
    ...(customers.data ?? []).map(c => ({ type: 'customer' as const, uuid: c.uuid, name: c.name, phone: c.phone, category: c.category, balance: c.balance })),
    ...(canEdit ? suppliers.data ?? [] : []).map(s => ({ type: 'supplier' as const, uuid: s.uuid, name: s.name, phone: s.phone, category: s.category, balance: s.balance })),
  ].sort((a, b) => a.name.localeCompare(b.name))
  const needle = search.trim().toLowerCase()
  const digits = needle.replace(/\D/g, '')
  const rows = all.filter(p => (!type || p.type === type) && (!category || p.category === category) &&
    (!needle || p.name.toLowerCase().includes(needle) || (!!digits && (p.phone ?? '').replace(/\D/g, '').includes(digits))))
  // Totals over every party, as on the phone: positive balances are to collect, negative to pay.
  let collect = 0
  let pay = 0
  for (const p of all) {
    const v = Number(p.balance)
    if (v > 0) collect += v; else pay -= v
  }
  const loading = customers.isPending || (canEdit && suppliers.isPending)
  const error = customers.error ?? (canEdit ? suppliers.error : null)
  const categories = settings.data?.categories ?? []

  return <div className="parties-page">
    <PageHeader title="Parties" actions={<>
      {canEdit && <Link className={buttonClass('secondary')} to="/parties/settings">Party settings</Link>}
      {canEdit && <Button variant="primary" onClick={() => setCreating(true)}>Create party</Button>}
    </>} />
    {loading && <KpiSkeletons count={2} label="Loading totals…" />}
    {!loading && !error && <div className="kpis">
      <Kpi label="To collect" value={formatMoney(collect.toFixed(2))} tone="good" />
      {canEdit && <Kpi label="To pay" value={formatMoney(pay.toFixed(2))} tone="bad" />}
    </div>}
    <Toolbar label="Find parties">
      <Field label="Search" type="search" placeholder="Name or phone" maxLength={60} value={search} onChange={e => set({ q: e.target.value })} />
      {categories.length > 0 && <label>Category<select value={category} onChange={e => set({ category: e.target.value })}>
        <option value="">All categories</option>
        {categories.map(c => <option key={c} value={c}>{c}</option>)}
      </select></label>}
    </Toolbar>
    {canEdit && <div className="chip-row" role="group" aria-label="Party type">
      {TYPES.map(([value, label]) => <button key={label} type="button" className="chip" aria-pressed={type === value} onClick={() => set({ type: value })}>{label}</button>)}
    </div>}
    {loading && <Loading label="Loading parties…" />}
    {error && <ErrorState error={error} onRetry={() => { void customers.refetch(); if (canEdit) void suppliers.refetch() }} />}
    {!loading && !error && (all.length === 0
      ? <Empty title="No parties yet">Add the customers you sell to and the suppliers you buy from.</Empty>
      : rows.length === 0
        ? <Empty title="No parties found">Search for a different name or number.</Empty>
        : <div className="table-wrap"><table className="table">
          <thead><tr><th>Party</th><th className="hide-sm">Type</th><th className="hide-sm">Phone</th><th className="num">Balance</th></tr></thead>
          <tbody>{rows.map(p => {
            const tone = balanceTone(p.balance)
            return <tr key={`${p.type}:${p.uuid}`}>
              <td><Link to={partyPath(p.type, p.uuid)}><strong>{p.name}</strong></Link>{p.category && <Badge>{p.category}</Badge>}</td>
              <td className="hide-sm">{typeLabel(p.type)}</td>
              <td className="hide-sm">{p.phone ? phoneLabel(p.phone) : <span className="muted">—</span>}</td>
              <td className={`num${tone.tone ? ` ${tone.tone}` : ''}`}>{formatMoney(Math.abs(Number(p.balance)).toFixed(2))}<small className="stacked-note muted">{tone.label}</small></td>
            </tr>
          })}</tbody>
        </table></div>)}
    {creating && <PartyForm initialType={type || 'customer'} onClose={() => setCreating(false)} onSaved={(t, uuid) => { setCreating(false); void navigate(partyPath(t, uuid)) }} />}
  </div>
}
