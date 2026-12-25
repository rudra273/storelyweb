import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ApiError, api } from '../../api/client'
import { NavIcon } from '../../components/layout/NavIcon'
import { Alert } from '../../components/ui/ui'
import { describeError } from '../../components/useAction'
import { formatMoney, isAmount } from '../../lib/money'
import { useShop } from '../../shops/context'
import { saveProduct, useCategories, useProductMutation, type Product } from '../queries'
import { assertProductEditSupport, changedFields, rebaseEditedFields } from '../editGuard'
import { ProductConflictReview } from './ProductConflictReview'

type Mode = 'view' | 'edit' | 'review' | 'saving'
type Draft = { name: string; category: string; price: string; reorder: string }

const sameNumber = (a: string, b: string | null | undefined) => (a.trim() === '' && !b) || (a.trim() !== '' && b != null && Number(a) === Number(b))

/**
 * The pencil inside an item: name, category, a fixed price and the reorder level, without the full form.
 * Stock is never a field here: it changes only through the ledger. A new price is shown before it is saved.
 */
export function QuickEdit({ p, onPrintLabel }: { p: Product; /** Opens label printing (offered after the price changes). */ onPrintLabel: () => void }) {
  const cost = p.purchase_price
  const categories = useCategories().data ?? []
  const shop = useShop().current?.shop_id ?? ''
  const client = useQueryClient()
  const save = useProductMutation(saveProduct)
  const [mode, setMode] = useState<Mode>('view')
  const [baseline, setBaseline] = useState(p)
  const [stale, setStale] = useState(false)
  const [latest, setLatest] = useState<Product | null>(null)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [draft, setDraft] = useState<Draft>({ name: '', category: '', price: '', reorder: '' })
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  // After a price change, printed price labels are out of date: offer the reprint until the row is edited again.
  const [priceChanged, setPriceChanged] = useState(false)
  const nameField = useRef<HTMLInputElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; clearTimeout(timer.current) } }, [])

  const editing = mode !== 'view'
  const tracked = (editing ? baseline : p).track_stock

  // Keyboard focus follows the step: the name field to start, the Confirm button when the effect is shown.
  useEffect(() => {
    if (mode === 'edit') nameField.current?.focus()
    else if (mode === 'review') saveButton.current?.focus()
  }, [mode])

  const fields = (value: Product): Draft => ({ name: value.name, category: value.category_uuid ?? '', price: value.selling_price ?? '', reorder: value.reorder_level ?? '' })
  function start() {
    setBaseline(p); setStale(false); setLatest(null)
    setDraft({ name: p.name, category: p.category_uuid ?? '', price: p.selling_price ?? '', reorder: p.reorder_level ?? '' })
    setError(null)
    setSaved(false)
    setPriceChanged(false)
    setMode('edit')
  }
  function stop() {
    setMode('view')
    setError(null)
    setTimeout(() => editButton.current?.focus(), 0)
  }
  const set = (key: keyof Draft) => (value: string) => setDraft(d => ({ ...d, [key]: value }))

  /** Only what was changed is sent. */
  function changes(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    if (draft.name.trim() !== baseline.name) out.name = draft.name.trim()
    if (draft.category !== (baseline.category_uuid ?? '')) out.category_uuid = draft.category || null
    if (!sameNumber(draft.price, baseline.selling_price)) out.selling_price = draft.price.trim()
    if (tracked && !sameNumber(draft.reorder, baseline.reorder_level)) out.reorder_level = draft.reorder.trim() || null
    return out
  }
  function problem(): string | null {
    if (!draft.name.trim()) return 'An item needs a name.'
    if (!isAmount(draft.price)) return 'Enter the price, like 25 or 25.50.'
    if (tracked && draft.reorder.trim() !== '' && !isAmount(draft.reorder)) return 'Enter the reorder level as a quantity, like 5 or 2.5.'
    return null
  }

  async function commit(body: Record<string, unknown>) {
    setMode('saving')
    try {
      // The token is the version this row showed; if someone changed the product since, the server refuses.
      if (!baseline.updated_at) throw new ApiError(409, 'missing_revision', 'This product has no saved version. Reload it before editing.')
      await assertProductEditSupport(shop)
      if (!mounted.current) return
      await save.mutateAsync({ id: baseline.uuid, body: { ...body, expected_updated_at: baseline.updated_at } })
      setMode('view')
      setSaved(true)
      setPriceChanged('selling_price' in body)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setSaved(false), 2500)
      setTimeout(() => editButton.current?.focus(), 0)
    } catch (e) {
      // Show what it says now; saving again is the deliberate choice to replace it.
      if (e instanceof ApiError && e.code === 'changed_elsewhere') { setStale(true); setLatest(null); for (const key of ['products', 'product']) void client.invalidateQueries({ queryKey: [key, shop] }) }
      setError(describeError(e))
      setMode('edit')
    }
  }
  function submit() {
    if (mode === 'saving' || stale) return
    const bad = problem()
    if (bad) { setError(bad); setMode('edit'); return }
    const body = changes()
    if (Object.keys(body).length === 0) { stop(); return }
    setError(null)
    // A new price changes what customers pay: show that first, then ask once more.
    if ('selling_price' in body && mode === 'edit') { setMode('review'); return }
    void commit(body)
  }
  function keys(e: KeyboardEvent) {
    if (!editing || mode === 'saving') return
    if (e.key === 'Escape') { e.preventDefault(); if (mode === 'review') setMode('edit'); else stop() }
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); submit() }
  }

  const locked = mode !== 'edit'
  const reviewing = mode === 'review'
  const price = Number(draft.price)
  if (!editing) return <div className="quick-edit-bar">
    <button ref={editButton} type="button" className="ui-button icon-button" aria-label={`Edit ${p.name}`} title="Change the name, price, category or reorder level" onClick={start}><NavIcon name="edit" className="button-icon" /></button>
    {saved && <span className="inline-saved" role="status">Saved</span>}
    {priceChanged && (p.barcode || p.product_code) && <button type="button" className="link reprint-link" aria-label={`Reprint the label for ${p.name}, its price changed`} title="Labels printed before show the old price" onClick={onPrintLabel}>Reprint label</button>}
  </div>
  return <div className="quick-edit" role="group" aria-label={`Edit ${p.name}`} onKeyDown={keys}>
    <label>Name<input ref={nameField} aria-label={`Name of ${p.name}`} value={draft.name} maxLength={200} disabled={locked} onChange={e => set('name')(e.target.value)} aria-invalid={error && !draft.name.trim() ? true : undefined} /></label>
    <label>Category<select aria-label={`Category of ${p.name}`} value={draft.category} disabled={locked} onChange={e => set('category')(e.target.value)}>
      <option value="">No category</option>
      {categories.map(c => <option key={c.uuid} value={c.uuid}>{c.name}</option>)}
    </select></label>
    <label>Price (₹)<input aria-label={`Price of ${p.name}`} inputMode="decimal" value={draft.price} disabled={locked} onChange={e => set('price')(e.target.value)} aria-invalid={error && !isAmount(draft.price) ? true : undefined} /></label>
    {tracked && <label>Reorder level<input aria-label={`Reorder level of ${p.name}`} inputMode="decimal" value={draft.reorder} disabled={locked} onChange={e => set('reorder')(e.target.value)} aria-invalid={error && draft.reorder.trim() !== '' && !isAmount(draft.reorder) ? true : undefined} /></label>}
    <div className="quick-edit-notes">
      {error && <Alert>{error}</Alert>}
      {stale && <button type="button" disabled={reviewBusy} onClick={async () => {
        setReviewBusy(true)
        try {
          const value = (await api.get<{ product: Product }>(`/v1/shops/${shop}/products/${baseline.uuid}`)).product
          if (value.uuid !== baseline.uuid || !value.updated_at) throw new ApiError(409, 'invalid_revision', 'The latest product could not be safely reviewed. Your edits are kept.')
          setLatest(value)
        }
        catch (failure) { setError(describeError(failure)) }
        finally { setReviewBusy(false) }
      }}>{reviewBusy ? 'Loading latest item…' : 'Review latest item'}</button>}
      {stale && latest && <ProductConflictReview rows={changedFields(fields(baseline), draft, fields(latest), { name: 'Name', category: 'Category', price: 'Sales price', reorder: 'Reorder level' }, (key, value) => key === 'category' ? categories.find(category => category.uuid === value)?.name ?? (value ? 'Selected category' : 'None') : value || 'None')} incompatible={baseline.track_stock !== latest.track_stock} onApply={() => {
        setDraft(rebaseEditedFields(fields(baseline), draft, fields(latest))); setBaseline(latest); setLatest(null); setStale(false); setError(null); setMode('edit')
      }} />}

      {reviewing && <p className="inline-review" role="status">{formatMoney(p.selling_price)} to <strong>{formatMoney(draft.price)}</strong>. New invoices use the new price; saved invoices keep theirs.{cost && price < Number(cost) ? <> This is below your cost of {formatMoney(cost)}.</> : null}</p>}
    </div>
    <div className="actions">
      <button ref={saveButton} type="button" className="ui-button primary icon-button" disabled={mode === 'saving' || stale || reviewBusy} onClick={submit}><NavIcon name="check" className="button-icon" />{mode === 'saving' ? 'Saving…' : reviewing ? 'Confirm' : 'Save'}</button>
      <button type="button" className="ui-button" aria-label={reviewing ? 'Go back and keep editing' : `Cancel editing ${p.name}`} disabled={mode === 'saving'} onClick={() => reviewing ? setMode('edit') : stop()}>{reviewing ? 'Back' : 'Cancel'}</button>
    </div>
  </div>
}
