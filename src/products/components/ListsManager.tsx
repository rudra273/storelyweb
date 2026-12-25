import { useConfirm } from '../../components/ui/confirmContext'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import { Modal } from '../../components/ui/Modal'
import { Alert, Field, Loading } from '../../components/ui/ui'
import { useAction } from '../../components/useAction'
import { taxLabel, type TaxType } from '../../lib/tax'
import { useShop } from '../../shops/context'
import { useCategories, useProductMutation, useUnits, type Category } from '../queries'
import { categoryTaxBody, categoryTaxValue } from './categoryTax'
import { TaxSelector } from './TaxSelector'
import { NO_TAX_CHOICE, type TaxValue } from './taxValue'

type Kind = 'categories' | 'units'
interface Item { uuid: string; name: string; product_count?: number | null; gst_percent?: string | null; tax_type?: TaxType | null; cess_percent?: string | null }

const itemCount = (n: number) => `${n.toLocaleString('en-IN')} item${n === 1 ? '' : 's'}`
const taxBody = (tax: TaxValue) => { const { problem: _problem, ...body } = categoryTaxBody(tax); return body }
const sameTax = (a: TaxValue, b: TaxValue) => JSON.stringify(taxBody(a)) === JSON.stringify(taxBody(b))
const hasDefault = (c: Item) => c.tax_type != null || c.gst_percent != null || (c.cess_percent != null && Number(c.cess_percent) > 0)
const describe = (tax: TaxValue) => taxLabel(tax.taxType || (tax.gst ? 'taxable' : null), tax.gst, tax.cess)

function Section({ kind, title, items, loading, blocked, onBusyChange }: { kind: Kind; title: string; items: Item[] | undefined; loading: boolean; blocked: boolean; onBusyChange: (kind: Kind, busy: boolean) => void }) {
  const { current } = useShop()
  const base = `/v1/shops/${current?.shop_id}/${kind}`
  const withTax = kind === 'categories'
  // Units have only a name; a category may also carry the default tax for its new items.
  const create = useProductMutation((_: string, v: { name: string; tax: TaxValue }) => api.post(base, withTax ? { name: v.name, ...taxBody(v.tax) } : { name: v.name }))
  const rename = useProductMutation((_: string, v: { id: string; name: string; tax: TaxValue; apply: boolean }) => api.patch<Category>(`${base}/${v.id}`, withTax ? { name: v.name, ...taxBody(v.tax), apply_tax_to_items: v.apply } : { name: v.name }))
  const remove = useProductMutation((_: string, id: string) => api.delete(`${base}/${id}`))
  const { error, run, busy, setError } = useAction()
  useEffect(() => onBusyChange(kind, busy), [kind, busy, onBusyChange])
  const [name, setName] = useState('')
  const [tax, setTax] = useState<TaxValue>(NO_TAX_CHOICE)
  const [editing, setEditing] = useState<{ id: string; name: string; tax: TaxValue; was: TaxValue; count: number } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function add(e: FormEvent) {
    e.preventDefault()
    const problem = withTax ? categoryTaxBody(tax).problem : undefined
    if (problem) { setError(problem); return }
    if (await run(async () => { await create.mutateAsync({ name: name.trim(), tax }); return true })) { setName(''); setTax(NO_TAX_CHOICE) }
  }

  const confirm = useConfirm()
  async function saveEdit(e: FormEvent, it: Item) {
    e.preventDefault()
    if (!editing) return
    const problem = withTax ? categoryTaxBody(editing.tax).problem : undefined
    if (problem) { setError(problem); return }
    // A new default never touches past invoices; existing items change only when the owner says so.
    const apply = withTax && editing.count > 0 && !sameTax(editing.tax, editing.was)
      && await confirm({ title: 'Also update existing items?', body: `Set ${describe(editing.tax)} on all ${itemCount(editing.count)} in ${it.name}, or only make it the default for new items. Past invoices never change.`, action: 'Update all items', other: 'Only new items', danger: false })
    const saved = await run(() => rename.mutateAsync({ id: it.uuid, name: editing.name.trim(), tax: editing.tax, apply }))
    if (saved) {
      setEditing(null)
      setNotice(withTax && apply && typeof saved.items_updated === 'number' ? `${editing.name.trim()}: tax updated on ${itemCount(saved.items_updated)}.` : null)
    }
  }

  return (
    <section>
      <h3>{title}</h3>
      {error && <Alert>{error}</Alert>}
      {notice && <Alert kind="success">{notice} <button type="button" className="link" onClick={() => setNotice(null)}>Dismiss</button></Alert>}
      {loading && <Loading />}
      <fieldset disabled={busy || blocked}><ul className="plain">
        {items?.map((it) => (
          <li key={it.uuid} className="row">
            {editing?.id === it.uuid ? (
              <form className={withTax ? 'category-edit' : 'inline-form'} onSubmit={e => void saveEdit(e, it)}>
                <input aria-label={`New name for ${it.name}`} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus />
                {withTax && <TaxSelector label={`Default GST for ${it.name}`} defaultLabel="No default" value={editing.tax} onChange={next => setEditing({ ...editing, tax: next })} />}
                <span className="actions">
                  <button className="primary" disabled={busy || !editing.name.trim()}>Save</button>
                  <button type="button" onClick={() => setEditing(null)}>Cancel</button>
                </span>
              </form>
            ) : (
              <>
                <span>
                  {it.name} {withTax && hasDefault(it) && <span className="badge">{taxLabel(it.tax_type ?? (it.gst_percent != null ? 'taxable' : null), it.gst_percent, it.cess_percent)}</span>} <small className="muted">{it.product_count ? itemCount(it.product_count) : ''}</small>
                </span>
                <span>
                  <button className="link" onClick={() => { setNotice(null); const value = categoryTaxValue(it); setEditing({ id: it.uuid, name: it.name, tax: value, was: value, count: it.product_count ?? 0 }) }}>{withTax ? 'Edit' : 'Rename'}</button>
                  <button className="link danger" disabled={busy} onClick={() => void run(async () => { await remove.mutateAsync(it.uuid); return true })}>Delete</button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className={withTax ? 'category-edit' : 'inline-form'} noValidate>
        <Field label={`New ${kind === 'units' ? 'unit' : 'category'}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={kind === 'units' ? 30 : 100} />
        {withTax && <TaxSelector label="Default GST for the new category" defaultLabel="No default" value={tax} onChange={setTax} />}
        <span className="actions"><button className="primary" disabled={busy || !name.trim()}>Add</button></span>
      </form></fieldset>
    </section>
  )
}

export function ListsManager({ onClose }: { onClose: () => void }) {
  const [pending, setPending] = useState<ReadonlySet<Kind>>(new Set())
  const reportBusy = useCallback((kind: Kind, busy: boolean) => setPending(previous => {
    if (previous.has(kind) === busy) return previous
    const next = new Set(previous)
    if (busy) next.add(kind)
    else next.delete(kind)
    return next
  }), [])
  const categories = useCategories()
  const units = useUnits()
  return (
    <Modal title="Categories and units" onClose={onClose} canClose={pending.size === 0} wide>
      {categories.error && <Alert>Categories could not be loaded. <button className="link" onClick={() => void categories.refetch()}>Retry categories</button></Alert>}
      {units.error && <Alert>Units could not be loaded. <button className="link" onClick={() => void units.refetch()}>Retry units</button></Alert>}
      <div className="two-col">
        <Section kind="categories" title="Categories" items={categories.data} loading={categories.isPending} blocked={pending.size > 0} onBusyChange={reportBusy} />
        <Section kind="units" title="Units" items={units.data} loading={units.isPending} blocked={pending.size > 0} onBusyChange={reportBusy} />
      </div>
      <p className="muted">A category's default tax fills in on new items. A category or unit that items still use cannot be deleted; move those items first.</p>
    </Modal>
  )
}
