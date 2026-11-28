import { SupplierEditor } from '../suppliers/Suppliers'
import { CategoryEditor, UnitEditor } from './QuickCreate'
import { PriceBreakdown } from './PriceBreakdown'
import { TaxSelector } from './TaxSelector'
import { categoryTax } from './categoryTax'
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Button, FormSection } from '../../components/ui/workspace'
import { Modal } from '../../components/ui/Modal'
import { Alert, Field } from '../../components/ui/ui'
import { describeError, useAction } from '../../components/useAction'
import { decimalOrNull, isAmount } from '../../lib/money'
import { isCess, type ItemType, type TaxType } from '../../lib/tax'
import { useDebounced } from '../../lib/useDebounced'
import { useRetryKey } from '../../lib/retryKey'
import { useAuth } from '../../auth/context'
import { useShop } from '../../shops/context'
import { clearDraft, loadDraft, saveDraft } from '../../lib/drafts'
import { generateCode, saveProduct, useCategories, usePricePreview, useProductMutation, useUnits, useSuppliers, type PriceInput, type Product } from '../queries'
import { api, ApiError } from '../../api/client'
import { assertProductEditSupport, changedFields, rebaseEditedFields } from '../editGuard'
import { ProductConflictReview } from './ProductConflictReview'
import { useDirtyClose } from '../../lib/dirty'
import { barcodeForCreation } from '../../billing/checkout/barcode'

const untaxedType = (t: string) => t === 'none' || t === 'exempt'
const plainRate = (v: string | null | undefined) => (v === null || v === undefined || v === '' ? '' : String(Number(v)))

/** Add an item (no `product`) or edit one. A spacious, near full-screen view: the quick
 * fields (name, type, category, price, GST, code) come first, everything else folds away.
 * Stock is never typed in on edit: it is changed with "Adjust stock", so the history always
 * explains the number. */
export function ProductForm({ product, startingBarcode, onClose, onSaved }: { product?: Product; startingBarcode?: string; onClose: () => void; onSaved: (id: string, savedProduct: Product) => void | Promise<void> }) {
  const sending = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const close = () => { if (!sending.current) onClose() }
  const editing = !!product
  // A form opened for one scanned code is its own small task: it neither restores nor overwrites the saved new-item draft.
  const keepsDraft = !editing && !startingBarcode
  const save = useProductMutation(saveProduct)
  const retryKey = useRetryKey()
  const categories = useCategories()
  const units = useUnits()
  const suppliers = useSuppliers()
  const [addingSupplier, setAddingSupplier] = useState(false)
  const [adding, setAdding] = useState<'category' | 'unit' | null>(null)
  const { busy: saving, error, run, setError, fieldErrors, setFieldErrors } = useAction()
  const [delivering, setDelivering] = useState(false)
  const [generating, setGenerating] = useState(false)
  const busy = saving || delivering
  const formRef = useRef<HTMLFormElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const codeId = useId()
  const [scanning, setScanning] = useState(false)
  const [codeNote, setCodeNote] = useState<string | null>(null)
  const [taxNote, setTaxNote] = useState<string | null>(null)
  const [invalid, setInvalid] = useState<Record<string, string>>({})
  const errors = { ...fieldErrors, ...invalid }
  const [focusTick, setFocusTick] = useState(0)
  const [baseline, setBaseline] = useState(product)
  const [stale, setStale] = useState(false)
  const [latest, setLatest] = useState<Product | null>(null)
  const fields = (value?: Product) => ({
    name: value?.name ?? '',
    itemType: (value?.item_type ?? 'product') as ItemType,
    supplier: value?.supplier_uuid ?? '',
    code: value?.product_code ?? '',
    barcode: value?.barcode ?? startingBarcode ?? '',
    category: value?.category_uuid ?? '',
    unit: value?.unit_uuid ?? '',
    hsn: value?.hsn_code ?? '',
    // '' = taxable at the category's or shop's rate.
    taxType: (!value ? '' : value.tax_type === 'taxable' || !value.tax_type ? (value.gst_percent == null ? '' : 'taxable') : value.tax_type) as TaxType | '',
    gst: untaxedType(value?.tax_type ?? '') ? '0' : plainRate(value?.gst_percent),
    cess: value && !untaxedType(value.tax_type ?? '') && Number(value.cess_percent ?? 0) > 0 ? plainRate(value.cess_percent) : '',
    selling: value?.selling_price ?? '',
    mrp: value?.mrp_price ?? '',
    purchase: value?.purchase_price ?? '',
    reorder: value?.reorder_level ?? '',
    track: value?.track_stock ?? true,
    opening: '',
    mode: value?.price_mode ?? 'fixed',
    margin: value?.profit_margin_percent ?? '',
    overhead: value?.overhead_cost ?? '',
  })
  const blank = fields(baseline)
  type Fields = typeof blank
  // A new item is kept per person and shop, so a reload or an accidental close does not lose it.
  const userId = useAuth().user?.id ?? ''
  const shopId = useShop().current?.shop_id ?? ''
  const [restored, setRestored] = useState(() => !keepsDraft ? null : loadDraft<Partial<Fields>>('product', userId, shopId))
  // A draft saved before a field existed is completed from the blank form.
  const [f, setF] = useState<Fields>(restored ? { ...blank, ...restored.data } : blank)
  const service = f.itemType === 'service'
  const formula = f.mode === 'formula'
  const advancedKeys = ['purchase_price', 'mrp_price', 'opening_quantity', 'reorder_level', 'hsn_code', 'product_code', 'profit_margin_percent', 'overhead_cost']
  const [moreOpen, setMoreOpen] = useState(editing || formula)
  // After a failed save, take the shop owner straight to the first field that needs fixing.
  useEffect(() => {
    if (!focusTick) return
    if (advancedKeys.some(k => errors[k])) setMoreOpen(true)
    setTimeout(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new failed save moves focus
  }, [focusTick])
  const dirtyText = JSON.stringify(f)
  useEffect(() => {
    if (!keepsDraft || !userId || !shopId) return
    if (dirtyText === JSON.stringify(blank)) clearDraft('product', userId, shopId)
    else saveDraft('product', userId, shopId, JSON.parse(dirtyText) as Fields)
  // `blank` is rebuilt from the same props each render; the saved text is what changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirtyText, keepsDraft, userId, shopId])
  const forget = () => { clearDraft('product', userId, shopId); setRestored(null) }
  // Dirty means different from a fresh form, so a restored draft counts and "Start again" does not.
  const leave = useDirtyClose(dirtyText !== JSON.stringify(blank), () => { if (keepsDraft) clearDraft('product', userId, shopId); close() })
  const untaxed = untaxedType(f.taxType)
  // The breakdown comes from the server, so what the owner sees is what billing charges.
  const priceInput: PriceInput | null = (formula ? isAmount(f.purchase) : isAmount(f.selling)) && [f.purchase, f.margin, f.overhead].every(v => !v.trim() || isAmount(v)) && (!f.cess || isCess(f.cess))
    ? { price_mode: f.mode, selling_price: formula ? null : f.selling.trim(), purchase_price: decimalOrNull(f.purchase), overhead_cost: formula ? decimalOrNull(f.overhead) : null, profit_margin_percent: formula ? decimalOrNull(f.margin) : null, gst_percent: untaxed ? '0' : decimalOrNull(f.gst), category_uuid: f.category || null, tax_type: f.taxType || null, cess_percent: untaxed ? '0' : decimalOrNull(f.cess) }
    : null
  const settled = useDebounced(priceInput ? JSON.stringify(priceInput) : '', 300)
  const price = usePricePreview(settled ? JSON.parse(settled) as PriceInput : null)
  // Form keys → the API field each one is saved as, so a server complaint lands on the right input.
  const API: Partial<Record<keyof Fields, string>> = { name: 'name', code: 'product_code', barcode: 'barcode', hsn: 'hsn_code', selling: 'selling_price', mrp: 'mrp_price', purchase: 'purchase_price', reorder: 'reorder_level', opening: 'opening_quantity', gst: 'gst_percent', cess: 'cess_percent', taxType: 'tax_type', category: 'category_uuid', unit: 'unit_uuid', supplier: 'supplier_uuid', margin: 'profit_margin_percent', overhead: 'overhead_cost', itemType: 'item_type' }
  const dropErrors = (keys: (keyof Fields)[]) => {
    const names = keys.map(k => API[k]).filter((k): k is string => !!k && !!errors[k])
    if (!names.length) return
    const drop = (all: Record<string, string>) => { const rest = { ...all }; for (const n of names) delete rest[n]; return rest }
    setInvalid(drop)
    setFieldErrors(drop)
  }
  const change = (patch: Partial<Fields>) => {
    setF(current => ({ ...current, ...patch }))
    dropErrors(Object.keys(patch) as (keyof Fields)[])
  }
  const set = (key: keyof Fields) => (e: { target: { value: string } }) => change({ [key]: e.target.value } as Partial<Fields>)

  /** A new item takes its category's tax visibly; the owner can still change it. */
  function pickCategory(uuid: string) {
    const category = categories.data?.find(c => c.uuid === uuid)
    const tax = editing ? null : categoryTax(category)
    if (tax) {
      change({ category: uuid, taxType: tax.taxType, gst: tax.gst, cess: tax.cess })
      setTaxNote(`Tax filled from ${category!.name}. Change it if this item is different.`)
    } else {
      change({ category: uuid })
      setTaxNote(null)
    }
  }

  function startScan() {
    setScanning(true)
    setCodeNote('Scanner ready: scan the barcode now, or type it.')
    codeRef.current?.focus()
    codeRef.current?.select()
  }
  function codeKey(e: KeyboardEvent<HTMLInputElement>) {
    // Keyboard-wedge scanners press Enter after the code: that finishes the scan, never saves the form.
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (!scanning) return
    setScanning(false)
    const scanned = f.barcode.trim()
    setCodeNote(scanned ? (barcodeForCreation(scanned) ? `Scanned ${scanned}.` : 'That scan does not look like a product barcode. Check it before saving.') : null)
  }
  async function generate() {
    if (generating || busy) return
    if (f.barcode.trim() && !window.confirm(`Replace the code “${f.barcode.trim()}” with a new generated one?`)) return
    setScanning(false)
    setGenerating(true)
    try {
      const { code } = await generateCode(shopId)
      if (!mounted.current) return
      change({ barcode: code })
      setCodeNote(`Generated ${code}. It is kept when you save this item.`)
    } catch (failure) {
      if (mounted.current) { setCodeNote(null); setError(describeError(failure)) }
    } finally {
      if (mounted.current) setGenerating(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending.current || stale) return
    const problems: Record<string, string> = {}
    if (!f.name.trim()) problems.name = 'Enter an item name.'
    if (!formula && !f.selling.trim()) problems.selling_price = 'Enter the price you sell this item at.'
    if (formula && !f.purchase.trim()) problems.purchase_price = 'Enter the purchase price: the selling price is worked out from it.'
    const amounts: [string, string, string][] = [['selling_price', 'Selling price', formula ? '' : f.selling], ['purchase_price', 'Purchase price', f.purchase], ['mrp_price', 'MRP', f.mrp], ['opening_quantity', 'Opening stock', service ? '' : f.opening], ['reorder_level', 'Low-stock alert', service ? '' : f.reorder], ['profit_margin_percent', 'Margin', formula ? f.margin : ''], ['overhead_cost', 'Overhead', formula ? f.overhead : '']]
    for (const [api, label, value] of amounts) {
      if (value.trim() !== '' && !isAmount(value)) problems[api] = `${label} must be a number, like 25 or 25.5.`
    }
    if (formula && isAmount(f.margin) && Number(f.margin) > 100) problems.profit_margin_percent = 'Margin can be at most 100%.'
    if (!untaxed && f.cess.trim() && !isCess(f.cess)) problems.cess_percent = 'Cess must be a number from 0 to 100.'
    setInvalid(problems)
    setFieldErrors({})
    if (Object.keys(problems).length) {
      setError(Object.keys(problems).length === 1 ? Object.values(problems)[0]! : 'Some details need fixing. Check the highlighted fields.')
      setFocusTick(t => t + 1)
      return
    }
    setError(null)
    const body: Record<string, unknown> = {
      name: f.name.trim(),
      item_type: f.itemType,
      product_code: decimalOrNull(f.code),
      barcode: decimalOrNull(f.barcode),
      category_uuid: f.category || null,
      unit_uuid: f.unit || null,
      hsn_code: decimalOrNull(f.hsn),
      price_mode: f.mode,
      ...(formula
        ? { profit_margin_percent: decimalOrNull(f.margin), overhead_cost: decimalOrNull(f.overhead) }
        : { selling_price: decimalOrNull(f.selling) }),
      mrp_price: decimalOrNull(f.mrp),
      reorder_level: service ? null : decimalOrNull(f.reorder),
      track_stock: service ? false : f.track,
    }
    // Tax: a new item leaves what it does not set to its category (the server fills it in);
    // an edited item says exactly what it is. Exempt and non-GST items carry no rate.
    if (untaxed) Object.assign(body, { tax_type: f.taxType, gst_percent: '0', cess_percent: '0' })
    else if (editing) Object.assign(body, { tax_type: 'taxable', gst_percent: decimalOrNull(f.gst), cess_percent: decimalOrNull(f.cess) ?? '0' })
    else Object.assign(body, { tax_type: f.taxType || null, gst_percent: decimalOrNull(f.gst), cess_percent: decimalOrNull(f.cess) })
    // The cost fields exist for owners and admins only; a staff member never sees this form.
    body.supplier_uuid = f.supplier || null
    // The version this form was opened on: if someone changed the item since, the save is refused, not applied.
    if (editing) body.expected_updated_at = baseline?.updated_at
    body.purchase_price = decimalOrNull(f.purchase)
    if (!editing && !service && decimalOrNull(f.opening)) body.opening_quantity = decimalOrNull(f.opening)
    sending.current = true
    try {
      const saved = await run(async () => {
        if (editing) {
          if (!baseline?.updated_at) throw new ApiError(409, 'missing_revision', 'This item has no saved version. Reload it before editing.')
          await assertProductEditSupport(shopId)
          if (!mounted.current) return
        }
        try { return await save.mutateAsync({ id: baseline?.uuid, body, retryKey: product ? undefined : retryKey(body) }) }
        catch (failure) { if (failure instanceof ApiError && failure.code === 'changed_elsewhere') { setStale(true); setLatest(null) }; throw failure }
      })
      if (saved && mounted.current) {
        if (keepsDraft) clearDraft('product', userId, shopId)
        setDelivering(true)
        try { await onSaved(saved.product.uuid, saved.product) }
        finally { if (mounted.current) setDelivering(false) }
      }
      else setFocusTick(t => t + 1)
    } finally { sending.current = false }
  }

  const codeHint = codeNote ?? (editing ? 'Scan the barcode printed on the package, or generate one for printed labels.' : 'Scan the barcode on the package, or generate one. Left empty, Storely gives the item a short code of its own.')
  return (
    <Modal title={editing ? 'Edit item' : 'Add item'} onClose={leave} canClose={!busy} full>
      <form ref={formRef} onSubmit={submit} noValidate className="product-form item-form" aria-busy={busy}>
        {restored && <Alert kind="info">Your unfinished item from {new Date(restored.savedAt).toLocaleString()} was restored. <button type="button" className="link" onClick={() => { forget(); setF(blank) }}>Start again</button></Alert>}
        <p className="muted form-legend">Fields marked <span className="required-mark" aria-hidden="true">*</span> are required. Everything under “More details” is optional and can be added later.</p>
        {categories.error && <Alert>Categories could not be loaded. <button type="button" className="link" onClick={() => void categories.refetch()}>Retry categories</button></Alert>}
        {units.error && <Alert>Units could not be loaded. <button type="button" className="link" onClick={() => void units.refetch()}>Retry units</button></Alert>}
        <fieldset disabled={busy}>
          <FormSection title="Item" description="The essentials for billing. Most items need only these.">
            <Field label="Item name" value={f.name} onChange={set('name')} maxLength={200} required autoFocus error={errors.name} />
            <fieldset className="field item-type" aria-describedby={service ? `${codeId}-type` : undefined}>
              <legend>Type</legend>
              <div className="segmented" role="radiogroup" aria-label="Item type">
                <label className={!service ? 'on' : undefined}><input type="radio" name="item-type" checked={!service} onChange={() => change({ itemType: 'product' })} />Product</label>
                <label className={service ? 'on' : undefined}><input type="radio" name="item-type" checked={service} onChange={() => change({ itemType: 'service' })} />Service</label>
              </div>
              <small id={`${codeId}-type`} className="hint">{service ? 'A service has no stock: it never runs out and is never counted.' : 'A product is stocked and counted.'}</small>
            </fieldset>
            <div className="field">
              <div className="field-label-row"><label htmlFor="pf-cat">Category</label><button type="button" className="link" onClick={() => setAdding('category')}>+ New category</button></div>
              <select id="pf-cat" disabled={categories.isPending || categories.isError} value={f.category} onChange={e => pickCategory(e.target.value)}>
                <option value="">None</option>
                {categories.data?.map((c) => <option key={c.uuid} value={c.uuid}>{c.gst_percent === null ? c.name : `${c.name} · GST ${Number(c.gst_percent)}%`}</option>)}
              </select>
            </div>
            {!formula
              ? <Field label="Selling price (₹)" inputMode="decimal" value={f.selling} onChange={set('selling')} required error={errors.selling_price} />
              : <div className="field"><span className="field-label">Selling price</span><p className="muted">Worked out from the purchase price and margin under “More details”.</p></div>}
            <div className="tax-field">
              <TaxSelector label="GST rate" defaultLabel={f.category ? 'Category or shop rate' : 'Shop default rate'} value={{ taxType: f.taxType, gst: f.gst, cess: f.cess }} error={errors.gst_percent ?? errors.tax_type ?? errors.cess_percent} onChange={next => { change({ taxType: next.taxType, gst: next.gst, cess: next.cess }); setTaxNote(null) }} />
              {taxNote && <small className="hint tax-note" role="status">{taxNote}</small>}
            </div>
            <div className="field code-field">
              <label htmlFor={codeId}>Item code / Barcode</label>
              <div className="code-input-row">
                <input ref={codeRef} id={codeId} value={f.barcode} maxLength={64} autoComplete="off" spellCheck={false} aria-invalid={errors.barcode ? true : undefined} aria-describedby={`${codeId}-hint`} onChange={set('barcode')} onKeyDown={codeKey} onBlur={() => setScanning(false)} placeholder={scanning ? 'Scan now…' : undefined} />
                <Button onClick={startScan} aria-pressed={scanning}>Scan</Button>
                <Button onClick={() => void generate()} disabled={generating}>{generating ? 'Generating…' : 'Generate'}</Button>
              </div>
              {errors.barcode && <small className="field-error">{errors.barcode}</small>}
              <small id={`${codeId}-hint`} className="hint" role={codeNote ? 'status' : undefined}>{codeHint}</small>
            </div>
          </FormSection>

          <details className="optional-fields more-details" open={moreOpen} onToggle={e => setMoreOpen(e.currentTarget.open)}>
            <summary>More details: purchase price, {service ? 'unit' : 'stock'}, {service ? 'SAC' : 'HSN'}</summary>
            <FormSection title="Pricing" description="The breakdown shows exactly what billing will charge.">
              <fieldset className="price-mode wide-row">
                <legend>How is the price set?</legend>
                <label className="check"><input type="radio" name="price-mode" checked={!formula} onChange={() => change({ mode: 'fixed' })} />I set the selling price</label>
                <label className="check"><input type="radio" name="price-mode" checked={formula} onChange={() => change({ mode: 'formula' })} />Work it out from purchase price + margin</label>
              </fieldset>
              <Field label="Purchase price (₹)" inputMode="decimal" value={f.purchase} onChange={set('purchase')} required={formula} error={errors.purchase_price} hint={formula ? undefined : 'Used for profit and stock value.'} />
              {formula && <Field label="Margin (%)" inputMode="decimal" value={f.margin} onChange={set('margin')} error={errors.profit_margin_percent} hint="Leave blank to use the category or shop margin." />}
              {formula && <Field label="Overhead per unit (₹)" inputMode="decimal" value={f.overhead} onChange={set('overhead')} error={errors.overhead_cost} hint="Transport, packing and similar costs." />}
              <Field label="MRP (₹)" inputMode="decimal" value={f.mrp} onChange={set('mrp')} error={errors.mrp_price} />
              <div className="wide-row"><PriceBreakdown preview={priceInput ? price.data : undefined} pending={price.isFetching} error={priceInput ? price.error : null} /></div>
              {price.data && priceInput && isAmount(f.mrp) && Number(price.data.selling_price) > Number(f.mrp) && <Alert kind="info">The selling price is above MRP. Check the price before saving.</Alert>}
            </FormSection>
            <FormSection title={service ? 'Unit' : 'Stock'} description={service ? 'Services are not counted, so there is no stock to set.' : 'Track availability and get a low-stock alert.'}>
              <div className="field">
                <div className="field-label-row"><label htmlFor="pf-unit">Unit</label><button type="button" className="link" onClick={() => setAdding('unit')}>+ New unit</button></div>
                <select id="pf-unit" disabled={units.isPending || units.isError} value={f.unit} onChange={set('unit')}>
                  <option value="">None</option>
                  {units.data?.map((u) => <option key={u.uuid} value={u.uuid}>{u.name}</option>)}
                </select>
              </div>
              {!service && <>
                <label className="check wide-row"><input type="checkbox" checked={f.track} onChange={e => change({ track: e.target.checked })} />Track stock for this item</label>
                {!editing && <Field label="Opening stock" inputMode="decimal" value={f.opening} onChange={set('opening')} hint="Actual stock on the shelf today. Leave blank if none yet. Receive stock before selling a tracked item." error={errors.opening_quantity} />}
                <Field label="Low-stock alert at" inputMode="decimal" value={f.reorder} onChange={set('reorder')} error={errors.reorder_level} hint="Shown as low stock at or below this quantity." />
                <div className="field">
                  <div className="field-label-row"><label htmlFor="pf-supplier">Preferred supplier</label><button type="button" className="link" onClick={() => setAddingSupplier(true)}>+ New supplier</button></div>
                  <select id="pf-supplier" value={f.supplier} onChange={set('supplier')} disabled={suppliers.isPending || suppliers.isError}>
                    <option value="">None</option>
                    {f.supplier && !suppliers.data?.some(s => s.uuid === f.supplier) && <option value={f.supplier}>Current supplier</option>}
                    {suppliers.data?.map(s => <option key={s.uuid} value={s.uuid}>{s.name}</option>)}
                  </select>
                  {suppliers.error && <Alert>Suppliers could not be loaded. <button type="button" className="link" onClick={() => void suppliers.refetch()}>Retry suppliers</button></Alert>}
                  <small className="hint">Suggested when you record a purchase.</small>
                </div>
              </>}
            </FormSection>
            <FormSection title="Codes">
              <Field label={service ? 'SAC code' : 'HSN code'} value={f.hsn} onChange={set('hsn')} maxLength={20} error={errors.hsn_code} hint={service ? 'Services Accounting Code, printed on GST invoices.' : 'Printed on GST invoices.'} />
              <Field label="Short code" value={f.code} onChange={set('code')} maxLength={64} error={errors.product_code} hint="An optional short code to type at the counter." />
            </FormSection>
          </details>
        </fieldset>
        {/* Next to the Save button, where the eye is after clicking it. */}
        {error && <Alert>{error}</Alert>}
        {stale && <button type="button" disabled={busy} onClick={async () => {
          const result = await run(() => api.get<{ product: Product }>(`/v1/shops/${shopId}/products/${baseline!.uuid}`))
          if (result) {
            if (result.product.uuid !== baseline!.uuid || !result.product.updated_at) { setError('The latest item could not be safely reviewed. Your edits are kept.'); return }
            setLatest(result.product)
          }
        }}>Review latest item</button>}
        {stale && latest && <ProductConflictReview rows={changedFields(blank, f, fields(latest), { name: 'Name', itemType: 'Type', supplier: 'Supplier', code: 'Short code', barcode: 'Item code / Barcode', category: 'Category', unit: 'Unit', hsn: 'HSN / SAC', taxType: 'Taxability', gst: 'GST', cess: 'Cess', selling: 'Selling price', mrp: 'MRP', purchase: 'Purchase price', reorder: 'Low-stock alert', track: 'Track stock', mode: 'Pricing mode', margin: 'Margin', overhead: 'Overhead' }, (key, value) => {
          if (key === 'category') return categories.data?.find(category => category.uuid === value)?.name ?? (value ? 'Selected category' : 'None')
          if (key === 'unit') return units.data?.find(unit => unit.uuid === value)?.name ?? (value ? 'Selected unit' : 'None')
          if (key === 'supplier') return suppliers.data?.find(supplier => supplier.uuid === value)?.name ?? (value ? 'Selected supplier' : 'None')
          return typeof value === 'boolean' ? value ? 'Yes' : 'No' : value || 'None'
        })} onApply={() => {
          setF(rebaseEditedFields(blank, f, fields(latest))); setBaseline(latest); setLatest(null); setStale(false); setError(null)
        }} />}

        <div className="actions form-footer">
          <Button disabled={busy} onClick={leave}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || stale}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add item'}</Button>
        </div>
      </form>
      {adding === 'category' && <CategoryEditor onClose={() => setAdding(null)} onSaved={category => {
        setAdding(null)
        const tax = editing ? null : categoryTax(category)
        change(tax ? { category: category.uuid, taxType: tax.taxType, gst: tax.gst, cess: tax.cess } : { category: category.uuid })
        setTaxNote(tax ? `Tax filled from ${category.name}. Change it if this item is different.` : null)
      }} />}
      {adding === 'unit' && <UnitEditor onClose={() => setAdding(null)} onSaved={unit => { change({ unit: unit.uuid }); setAdding(null) }} />}
      {addingSupplier && <SupplierEditor onClose={() => setAddingSupplier(false)} onSaved={supplier => { change({ supplier: supplier.uuid }); setAddingSupplier(false) }} />}
    </Modal>
  )
}
