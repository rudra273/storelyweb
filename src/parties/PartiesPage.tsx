import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Avatar } from '../components/ui/Avatar'
import { Chips, Segmented, SelectChip } from '../components/ui/filters'
import { Kpi } from '../components/ui/Kpi'
import { KpiSkeletons, ErrorState } from '../components/ui/states'
import { Empty, Loading } from '../components/ui/ui'
import { Button, PageHeader } from '../components/ui/workspace'
import { formatMoney } from '../lib/money'
import { phoneLabel } from '../lib/validate'
import { can } from '../permissions'
import { useShop } from '../shops/context'
import { PartyForm } from './PartyForm'
import { balanceTone, partyPath, useAllCustomers, usePartySettings, usePartySuppliers, type PartyRow, type PartyType } from './queries'
import { buttonClass } from '../components/ui/buttonClass'

const TYPES: [PartyType, string][] = [['customer', 'Customers'], ['supplier', 'Suppliers']]
const people = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Every customer and supplier with what is still due, as the phone's Parties tab. */
export function PartiesPage() {
  const { current } = useShop()
  const seeSuppliers = can(current, 'suppliers.manage')
  const canEditCustomers = can(current, 'customers.edit')
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const type: PartyType = seeSuppliers && params.get('type') === 'supplier' ? 'supplier' : 'customer'
  const canAdd = type === 'supplier' ? seeSuppliers : canEditCustomers
  const show = params.get('show') ?? ''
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
    ...(seeSuppliers ? suppliers.data ?? [] : []).map(s => ({ type: 'supplier' as const, uuid: s.uuid, name: s.name, phone: s.phone, category: s.category, balance: s.balance })),
  ].sort((a, b) => a.name.localeCompare(b.name))
  const needle = search.trim().toLowerCase()
  const digits = needle.replace(/\D/g, '')
  const ofType = all.filter(p => p.type === type)
  /** What this party owes in the direction of its tab: customers to collect from, suppliers to pay. */
  const owing = (p: PartyRow) => balanceTone(p.balance).label === (p.type === 'customer' ? 'To collect' : 'To pay')
  const rows = ofType.filter(p => (!category || p.category === category) &&
    (!show || (show === 'due' ? owing(p) : balanceTone(p.balance).label === 'Settled')) &&
    (!needle || p.name.toLowerCase().includes(needle) || (!!digits && (p.phone ?? '').replace(/\D/g, '').includes(digits))))
  // The balances are the server's; this adds them up for display, as on the phone.
  const owed = (kind: PartyType) => {
    const list = all.filter(p => p.type === kind && owing(p))
    return { count: list.length, total: formatMoney(list.reduce((sum, p) => sum + Math.abs(Number(p.balance)), 0).toFixed(2)) }
  }
  const collect = owed('customer')
  const pay = owed('supplier')
  const loading = customers.isPending || (seeSuppliers && suppliers.isPending)
  const error = customers.error ?? (seeSuppliers ? suppliers.error : null)
  const categories = settings.data?.categories ?? []

  return <div className="parties-page">
    <PageHeader title="Parties" actions={<>
      {canEditCustomers && <Link className={buttonClass('secondary')} to="/parties/settings">Party settings</Link>}
      {canAdd && <Button variant="primary" onClick={() => setCreating(true)}>{type === 'customer' ? 'Add customer' : 'Add supplier'}</Button>}
    </>} />
    {loading && <KpiSkeletons count={seeSuppliers ? 2 : 1} label="Loading totals…" />}
    {!loading && !error && <div className="kpis party-totals">
      <Kpi label="You will collect" value={collect.total} tone={collect.count ? 'bad' : undefined} note={collect.count ? `from ${people(collect.count, 'customer')}` : 'Nobody owes you'} />
      {seeSuppliers && <Kpi label="You will pay" value={pay.total} tone={pay.count ? 'info' : undefined} note={pay.count ? `to ${people(pay.count, 'supplier')}` : 'You owe nobody'} />}
    </div>}
    <div className="list-filters" role="search" aria-label="Find parties">
      {seeSuppliers && <Segmented label="Party type" options={TYPES} value={type} onChange={v => set({ type: v })} />}
      <input type="search" aria-label="Search" placeholder="Search name or phone" maxLength={60} value={search} onChange={e => set({ q: e.target.value })} />
      <Chips label="Balance" value={show} options={[['', 'All'], ['due', type === 'customer' ? 'To collect' : 'To pay'], ['settled', 'Settled']]} onChange={v => set({ show: v })} />
      {categories.length > 0 && <SelectChip label="Category" value={category} options={[['', 'Category'], ...categories.map(c => [c, c] as const)]} onChange={v => set({ category: v })} />}
    </div>
    {loading && <Loading label="Loading parties…" />}
    {error && <ErrorState error={error} onRetry={() => { void customers.refetch(); if (seeSuppliers) void suppliers.refetch() }} />}
    {!loading && !error && (ofType.length === 0
      ? <Empty art="parties" title={type === 'customer' ? 'No customers yet' : 'No suppliers yet'}>{type === 'customer' ? 'Add the customers you sell to, to keep track of who owes you.' : 'Add the suppliers you buy from, to keep track of what you owe.'}
        {canAdd && <div className="actions empty-actions"><Button variant="primary" onClick={() => setCreating(true)}>{type === 'customer' ? 'Add customer' : 'Add supplier'}</Button></div>}</Empty>
      : rows.length === 0
        ? <Empty art="search" title="No one here">{needle ? `No party matches “${search.trim()}”.` : 'Nobody is in this filter right now.'}
          <div className="actions empty-actions"><Button onClick={() => set({ q: '', show: '', category: '' })}>Show all</Button></div></Empty>
        : <ul className="plain row-list">{rows.map(p => {
          const tone = balanceTone(p.balance)
          return <li key={p.uuid}><Link to={partyPath(p.type, p.uuid)}>
            <Avatar name={p.name} />
            <span className="row-who"><strong>{p.name}</strong><small>{[p.phone ? phoneLabel(p.phone) : null, p.category].filter(Boolean).join(' · ') || 'No phone number'}</small></span>
            <span className="row-amount"><strong className={tone.tone}>{formatMoney(Math.abs(Number(p.balance)).toFixed(2))}</strong><small>{tone.label}</small></span>
          </Link></li>
        })}</ul>)}
    {creating && <PartyForm initialType={type} onClose={() => setCreating(false)} onSaved={(t, uuid) => { setCreating(false); void navigate(partyPath(t, uuid)) }} />}
  </div>
}
