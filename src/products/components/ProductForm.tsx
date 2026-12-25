import { can } from '../../permissions'
import { useConfirm } from '../../components/ui/confirmContext'
import { CategoryEditor, UnitEditor } from './QuickCreate'
import { TaxSelector } from './TaxSelector'
import { categoryTax } from './categoryTax'
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Button, FormSection } from '../../components/ui/workspace'
import { Modal } from '../../components/ui/Modal'
import { Alert, Field } from '../../components/ui/ui'
import { describeError, useAction } from '../../components/useAction'
import { decimalOrNull, isAmount } from '../../lib/money'
import { useItemSettings } from '../../parties/queries'
import { isCess, type ItemType, type TaxType } from '../../lib/tax'
import { useRetryKey } from '../../lib/retryKey'
import { useAuth } from '../../auth/context'
import { useShop } from '../../shops/context'
import { clearDraft, loadDraft, saveDraft } from '../../lib/drafts'
import { generateCode, saveProduct, useCategories, useProductMutation, useUnits, type Product } from '../queries'
import { api, ApiError } from '../../api/client'
import { assertProductEditSupport, changedFields, rebaseEditedFields } from '../editGuard'
import { ProductConflictReview } from './ProductConflictReview'
import { useDirtyClose } from '../../lib/dirty'
import { barcodeForCreation } from '../../billing/checkout/barcode'

const untaxedType = (t: string) => t === 'none' || t === 'exempt'
const plainRate = (v: string | null | undefined) => (v === null || v === undefined || v === '' ? '' : String(Number(v)))

type TaxMode = 'inclusive' | 'exclusive'

/** Add an item (no `product`) or edit one, with the phone's fields in the phone's order:
 * name, HSN/SAC and type; then pricing (unit, category, sales and purchase price, GST); then
 * stock and codes. Stock is never typed in on edit: it is changed with "Adjust stock", so the
 * history always explains the number. `onSavedAndNew` offers "Save & New" on a new item. */
export function ProductForm({ product, startingBarcode, onClose, onSaved, onSavedAndNew }: { product?: Product; startingBarcode?: string; onClose: () => void; onSaved: (id: string, savedProduct: Product) => void | Promise<void>; onSavedAndNew?: (id: string, savedProduct: Product) => void }) {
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
  const itemSettings = useItemSettings()
  const andNew = useRef(false)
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
    purchase: value?.purchase_price ?? '',
    // New items price both sides before tax, as on the phone; an older item without a mode kept its price with tax.
    salesMode: (value ? value.sales_tax_mode === 'exclusive' ? 'exclusive' : 'inclusive' : 'exclusive') as TaxMode,
    purchaseMode: (value?.purchase_tax_mode === 'inclusive' ? 'inclusive' : 'exclusive') as TaxMode,
    lowAlert: value?.reorder_level != null,
    reorder: value?.reorder_level ?? '',
    description: value?.description ?? '',
    track: value?.track_stock ?? true,
    opening: '',
  })
  const blank = fields(baseline)
  type Fields = typeof blank
  // A new item is kept per person and shop, so a reload or an accidental close does not lose it.
  const userId = useAuth().user?.id ?? ''
  const { current } = useShop()
  const shopId = current?.shop_id ?? ''
  const seeCost = can(current, 'costs.view')
  const [restored, setRestored] = useState(() => !keepsDraft ? null : loadDraft<Partial<Fields>>('product', userId, shopId))
  // A draft saved before a field existed is completed from the blank form.
  const [f, setF] = useState<Fields>(restored ? { ...blank, ...restored.data } : blank)
  const service = f.itemType === 'service'
  // After a failed save, take the shop owner straight to the first field that needs fixing.
  useEffect(() => {
    if (!focusTick) return
    setTimeout(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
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
  // Form keys → the API field each one is saved as, so a server complaint lands on the right input.
  const API: Partial<Record<keyof Fields, string>> = { name: 'name', code: 'product_code', barcode: 'barcode', hsn: 'hsn_code', selling: 'selling_price', purchase: 'purchase_price', description: 'description', reorder: 'reorder_level', opening: 'opening_quantity', gst: 'gst_percent', cess: 'cess_percent', taxType: 'tax_type', category: 'category_uuid', unit: 'unit_uuid', itemType: 'item_type' }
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
    const tax = editing || !itemSettings.data?.category_gst ? null : categoryTax(category)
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
  const confirm = useConfirm()
  async function generate() {
    if (generating || busy) return
    if (f.barcode.trim() && !await confirm({ title: 'Replace this code?', body: `“${f.barcode.trim()}” is replaced with a new generated one.`, action: 'Replace', danger: false })) return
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
    if (!editing && !f.selling.trim()) problems.selling_price = 'Enter the price you sell this item at.'
    const amounts: [string, string, string][] = [['selling_price', 'Sales price', f.selling], ['purchase_price', 'Purchase price', f.purchase], ['opening_quantity', 'Opening stock', service ? '' : f.opening], ['reorder_level', 'Alert at', service || !f.lowAlert ? '' : f.reorder]]
    for (const [api, label, value] of amounts) {
      if (value.trim() !== '' && !isAmount(value)) problems[api] = `${label} must be a number, like 25 or 25.5.`
    }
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
      selling_price: decimalOrNull(f.selling),
      sales_tax_mode: f.salesMode,
      reorder_level: service || !f.lowAlert ? null : decimalOrNull(f.reorder),
      track_stock: service ? false : f.track,
      description: f.description.trim() || null,
    }
    // Tax: a new item leaves what it does not set to its category (the server fills it in);
    // an edited item says exactly what it is. Exempt and non-GST items carry no rate.
    if (untaxed) Object.assign(body, { tax_type: f.taxType, gst_percent: '0', cess_percent: '0' })
    else if (editing) Object.assign(body, { tax_type: 'taxable', gst_percent: decimalOrNull(f.gst), cess_percent: decimalOrNull(f.cess) ?? '0' })
    else Object.assign(body, { tax_type: f.taxType || null, gst_percent: decimalOrNull(f.gst), cess_percent: decimalOrNull(f.cess) })
    // The version this form was opened on: if someone changed the item since, the save is refused, not applied.
    if (editing) body.expected_updated_at = baseline?.updated_at
    // Someone who may not see costs sends none: the server refuses them and keeps the stored ones.
    if (seeCost) Object.assign(body, { purchase_tax_mode: f.purchaseMode, purchase_price: decimalOrNull(f.purchase) })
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
        if (andNew.current && onSavedAndNew) {
          // "Save & New": the form starts again, ready for the next item.
          onSavedAndNew(saved.product.uuid, saved.product)
          setF(fields(undefined)); setRestored(null); setInvalid({}); setCodeNote(null); setTaxNote(null)
          setTimeout(() => formRef.current?.querySelector<HTMLInputElement>('input')?.focus())
          return
        }
        setDelivering(true)
        try { await onSaved(saved.product.uuid, saved.product) }
        finally { if (mounted.current) setDelivering(false) }
      }
      else setFocusTick(t => t + 1)
    } finally { sending.current = false }
  }

  const codeHint = codeNote ?? (editing ? 'Scan the barcode printed on the package, or generate one for printed labels.' : 'Scan the barcode on the package, or generate one. Left empty, Storely gives the item a short code of its own.')
  return (
    <Modal title={editing ? 'Edit item' : 'Create new item'} onClose={leave} canClose={!busy} full>
      <form ref={formRef} onSubmit={submit} noValidate className="product-form item-form" aria-busy={busy}>
        {restored && <Alert kind="info">Your unfinished item from {new Date(restored.savedAt).toLocaleString()} was restored. <button type="button" className="link" onClick={() => { forget(); setF(blank) }}>Start again</button></Alert>}
        <p className="muted form-legend">Fields marked <span className="required-mark" aria-hidden="true">*</span> are required.</p>
        {categories.error && <Alert>Categories could not be loaded. <button type="button" className="link" onClick={() => void categories.refetch()}>Retry categories</button></Alert>}
        {units.error && <Alert>Units could not be loaded. <button type="button" className="link" onClick={() => void units.refetch()}>Retry units</button></Alert>}
        <fieldset disabled={busy}>
          <FormSection title="Item">
            <Field label="Item name" placeholder="Ex: Basmati Rice 1 kg" value={f.name} onChange={set('name')} maxLength={200} required autoFocus error={errors.name} />
            <Field label={service ? 'SAC' : 'HSN'} placeholder={service ? 'Ex: 998729' : 'Ex: 1006'} inputMode="numeric" value={f.hsn} onChange={set('hsn')} maxLength={8} error={errors.hsn_code} />
            <fieldset className="field item-type">
              <legend>Type</legend>
              <div className="segmented" role="radiogroup" aria-label="Item type">
                <label className={!service ? 'on' : undefined}><input type="radio" name="item-type" checked={!service} onChange={() => change({ itemType: 'product' })} />Product</label>
                <label className={service ? 'on' : undefined}><input type="radio" name="item-type" checked={service} onChange={() => change({ itemType: 'service' })} />Service</label>
              </div>
            </fieldset>
          </FormSection>

          <FormSection title="Pricing">
            <div className="field">
              <div className="field-label-row"><label htmlFor="pf-unit">Unit</label><button type="button" className="link" onClick={() => setAdding('unit')}>Add custom</button></div>
              <select id="pf-unit" disabled={units.isPending || units.isError} value={f.unit} onChange={set('unit')}>
                <option value="">No unit</option>
                {units.data?.map((u) => <option key={u.uuid} value={u.uuid}>{u.name}</option>)}
              </select>
            </div>
            <div className="field">
              <div className="field-label-row"><label htmlFor="pf-cat">Category</label><button type="button" className="link" onClick={() => setAdding('category')}>Add category</button></div>
              <select id="pf-cat" disabled={categories.isPending || categories.isError} value={f.category} onChange={e => pickCategory(e.target.value)}>
                <option value="">No category</option>
                {categories.data?.map((c) => <option key={c.uuid} value={c.uuid}>{c.name}</option>)}
              </select>
            </div>
            <PriceWithTax label="Sales price (₹)" required={!editing} value={f.selling} onChange={set('selling')} error={errors.selling_price} mode={f.salesMode} onMode={salesMode => change({ salesMode })} />
            {seeCost && <PriceWithTax label="Purchase price (₹)" hint="Optional" value={f.purchase} onChange={set('purchase')} error={errors.purchase_price} mode={f.purchaseMode} onMode={purchaseMode => change({ purchaseMode })} />}
            <div className="tax-field wide-row">
              <TaxSelector label="GST" defaultLabel={f.category ? 'Category or shop rate' : 'Shop default rate'} value={{ taxType: f.taxType, gst: f.gst, cess: f.cess }} error={errors.gst_percent ?? errors.tax_type ?? errors.cess_percent} onChange={next => { change({ taxType: next.taxType, gst: next.gst, cess: next.cess }); setTaxNote(null) }} />
              {taxNote && <small className="hint tax-note" role="status">{taxNote}</small>}
            </div>
          </FormSection>

          <FormSection title={service ? 'Details' : 'Stock'}>
            {service
              ? <p className="muted wide-row">Services don’t track stock: billing never checks or reduces it.</p>
              : <>
                <label className="check wide-row"><input type="checkbox" checked={f.track} onChange={e => change({ track: e.target.checked })} />Track stock<small className="muted"> · Turn off for loose items</small></label>
                {f.track && !editing && <Field label="Opening stock" inputMode="decimal" placeholder="0" value={f.opening} onChange={set('opening')} error={errors.opening_quantity} />}
              </>}
            <div className="field code-field wide-row">
              <label htmlFor={codeId}>Item code / Barcode</label>
              <div className="code-input-row">
                <input ref={codeRef} id={codeId} value={f.barcode} maxLength={64} autoComplete="off" spellCheck={false} placeholder={scanning ? 'Scan now…' : 'Ex: 8901234567890'} aria-invalid={errors.barcode ? true : undefined} aria-describedby={`${codeId}-hint`} onChange={set('barcode')} onKeyDown={codeKey} onBlur={() => setScanning(false)} />
                <Button onClick={() => void generate()} disabled={generating}>{generating ? 'Generating…' : 'Generate'}</Button>
                <Button onClick={startScan} aria-pressed={scanning}>Scan barcode</Button>
              </div>
              {errors.barcode && <small className="field-error">{errors.barcode}</small>}
              <small id={`${codeId}-hint`} className="hint" role={codeNote ? 'status' : undefined}>{codeHint}</small>
            </div>
            {!service && f.track && <>
              <label className="check wide-row"><input type="checkbox" checked={f.lowAlert} onChange={e => change({ lowAlert: e.target.checked })} />Low stock alert<small className="muted"> · {f.lowAlert ? 'Alert when stock falls to this level' : 'Off: uses the shop default'}</small></label>
              {f.lowAlert && <Field label="Alert at" inputMode="decimal" value={f.reorder} onChange={set('reorder')} error={errors.reorder_level} />}
            </>}
            <Field label="Short code / SKU" placeholder="Optional" value={f.code} onChange={set('code')} maxLength={64} error={errors.product_code} />
            <label className="field-block wide-row">Item description<textarea rows={3} maxLength={500} placeholder="Ex: 100% pure, long-grain basmati" value={f.description} onChange={set('description')} />{errors.description && <small className="field-error">{errors.description}</small>}</label>
          </FormSection>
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
        {stale && latest && <ProductConflictReview rows={changedFields(blank, f, fields(latest), { name: 'Name', itemType: 'Type', code: 'Short code / SKU', barcode: 'Item code / Barcode', category: 'Category', unit: 'Unit', hsn: 'HSN / SAC', taxType: 'Taxability', gst: 'GST', cess: 'Cess', selling: 'Sales price', salesMode: 'Sales price tax', purchase: 'Purchase price', purchaseMode: 'Purchase price tax', lowAlert: 'Low stock alert', reorder: 'Alert at', track: 'Track stock', description: 'Item description' }, (key, value) => {
          if (key === 'category') return categories.data?.find(category => category.uuid === value)?.name ?? (value ? 'Selected category' : 'None')
          if (key === 'unit') return units.data?.find(unit => unit.uuid === value)?.name ?? (value ? 'Selected unit' : 'None')
          return typeof value === 'boolean' ? value ? 'Yes' : 'No' : value || 'None'
        })} onApply={() => {
          setF(rebaseEditedFields(blank, f, fields(latest))); setBaseline(latest); setLatest(null); setStale(false); setError(null)
        }} />}

        <div className="actions form-footer">
          <Button disabled={busy} onClick={leave}>Cancel</Button>
          {!editing && onSavedAndNew && <Button type="submit" disabled={busy || stale} onClick={() => { andNew.current = true }}>Save & New</Button>}
          <Button type="submit" variant="primary" disabled={busy || stale} onClick={() => { andNew.current = false }}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
      {adding === 'category' && <CategoryEditor onClose={() => setAdding(null)} onSaved={category => {
        setAdding(null)
        const tax = editing || !itemSettings.data?.category_gst ? null : categoryTax(category)
        change(tax ? { category: category.uuid, taxType: tax.taxType, gst: tax.gst, cess: tax.cess } : { category: category.uuid })
        setTaxNote(tax ? `Tax filled from ${category.name}. Change it if this item is different.` : null)
      }} />}
      {adding === 'unit' && <UnitEditor onClose={() => setAdding(null)} onSaved={unit => { change({ unit: unit.uuid }); setAdding(null) }} />}
    </Modal>
  )
}

/** A price with its "With tax / Without tax" choice beside it, as on the phone. */
function PriceWithTax({ label, value, onChange, mode, onMode, error, required, hint }: { label: string; value: string; onChange: (e: { target: { value: string } }) => void; mode: TaxMode; onMode: (mode: TaxMode) => void; error?: string; required?: boolean; hint?: string }) {
  const id = useId()
  return <div className="field">
    <label htmlFor={id} className={required ? 'required-label' : undefined}>{label}</label>
    <div className="code-input-row">
      <input id={id} inputMode="decimal" placeholder="0" value={value} onChange={onChange} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
      <select aria-label={`${label.replace(' (₹)', '')} tax`} value={mode} onChange={e => onMode(e.target.value as TaxMode)}>
        <option value="inclusive">With tax</option>
        <option value="exclusive">Without tax</option>
      </select>
    </div>
    {error && <small id={`${id}-error`} className="field-error">{error}</small>}
    {hint && !error && <small className="hint">{hint}</small>}
  </div>
}
