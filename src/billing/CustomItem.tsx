import { saleQuantity, SALE_QUANTITY_ERROR } from './checkout/quantity'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '../components/ui/workspace'
import { Modal } from '../components/ui/Modal'
import { Alert, Field } from '../components/ui/ui'
import { describeError } from '../components/useAction'
import type { components } from '../api/schema'
import { billCopy as copy } from '../lib/billCopy'
import { isAmount } from '../lib/money'
import { useRetryKey } from '../lib/retryKey'
import { GST_RATES, useUnits } from '../products/queries'
import type { DiscountMode, TaxMode } from './checkout/cart'

export interface CustomLine {
  key: string
  name: string
  unit_price: string
  gst_percent: string
  quantity: string
  cost: string
  hsn_code: string
  unit: string
  discount_mode?: DiscountMode
  discount_value?: string
  tax_mode?: TaxMode | null
}

export type QuickProduct = components['schemas']['ProductCreate']

export function CustomItemEditor({
  onClose, onAdd, onSave, initialName = '', defaultGst, gstEnabled, amountOnly = false, saveByDefault = true,
}: {
  onClose: () => void
  onAdd: (line: CustomLine) => void
  onSave?: (body: QuickProduct, key: string) => Promise<void>
  initialName?: string
  defaultGst: string
  gstEnabled: boolean
  amountOnly?: boolean
  saveByDefault?: boolean
}) {
  const [form, setForm] = useState({ name: initialName.slice(0, 200), unit_price: '', gst_percent: '', quantity: '1', cost: '', hsn_code: '', unit: 'pcs' })
  const [saveToItems, setSaveToItems] = useState(!!onSave && saveByDefault)
  const [unitId, setUnitId] = useState<string | null>(null)
  const [openingStock, setOpeningStock] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<Record<string, string>>({})
  const retryKey = useRetryKey()
  const mounted = useRef(false)
  const saving = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const units = useUnits(saveToItems)
  const defaultUnit = units.data?.find(unit => unit.name.toLowerCase() === 'pcs')?.uuid ?? ''
  const selectedUnit = unitId ?? defaultUnit
  const gstRate = gstEnabled ? form.gst_percent || defaultGst : '0'
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value })

  async function submit(event: FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (saving.current) return
    const found: Record<string, string> = {}
    const name = form.name.trim() || (amountOnly ? copy.sale : '')
    if (!name) found.name = copy.itemNameRequired
    if (!isAmount(form.unit_price) || (amountOnly && Number(form.unit_price) <= 0)) {
      found.unit_price = amountOnly ? copy.invalidAmount : copy.invalidPrice
    }
    if (saleQuantity(form.quantity) === null) found.quantity = SALE_QUANTITY_ERROR
    if (form.cost.trim() && !isAmount(form.cost)) found.cost = copy.invalidCost
    const stock = openingStock.trim()
    if (saveToItems && stock && !(isAmount(stock) && Number(stock) === 0) && saleQuantity(stock) === null) found.stock = SALE_QUANTITY_ERROR
    setProblems(found)
    if (Object.keys(found).length) return
    if (!saveToItems || !onSave) {
      onAdd({
        ...form, key: crypto.randomUUID(), name, gst_percent: gstRate, hsn_code: form.hsn_code.trim(),
        unit: amountOnly ? '' : form.unit.trim(),
        ...(amountOnly ? { tax_mode: 'inclusive' } : {}),
      })
      return
    }
    const tracksStock = Number(stock) > 0
    const body: QuickProduct = {
      name, selling_price: form.unit_price.trim(), gst_percent: gstRate,
      ...(selectedUnit ? { unit_uuid: selectedUnit } : {}),
      ...(form.cost.trim() ? { purchase_price: form.cost.trim() } : {}),
      ...(form.hsn_code.trim() ? { hsn_code: form.hsn_code.trim() } : {}),
      track_stock: tracksStock,
      ...(tracksStock ? { opening_quantity: stock } : {}),
    }
    saving.current = true
    setBusy(true)
    setFailure('')
    try {
      await onSave(body, retryKey(body))
    } catch (error) {
      if (mounted.current) setFailure(describeError(error))
    } finally {
      saving.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return <Modal title={amountOnly ? copy.amountInstead : copy.itemDialog} onClose={onClose} canClose={!busy}>
    <form onSubmit={submit} noValidate>
      <fieldset className="bare" disabled={busy}>
        {!amountOnly && <Field label={copy.itemName} required autoFocus maxLength={200} value={form.name} onChange={set('name')} error={problems.name} />}
        <div className="form-grid">
          <Field label={amountOnly ? copy.amount : copy.price} autoFocus={amountOnly} required inputMode="decimal" value={form.unit_price} onChange={set('unit_price')} error={problems.unit_price} />
          <div className="field">
            <label htmlFor="ci-gst">{copy.gst}</label>
            <select id="ci-gst" value={gstRate} onChange={set('gst_percent')} disabled={!gstEnabled}>
              {GST_RATES.map(g => <option key={g} value={g}>{g}%</option>)}
            </select>
          </div>
          {amountOnly
            ? <Field label={copy.saleDescription} maxLength={200} placeholder={copy.sale} value={form.name} onChange={set('name')} />
            : saveToItems
              ? <label>{copy.unit}<select value={selectedUnit} onChange={e => setUnitId(e.target.value)}>
                <option value="">—</option>
                {units.data?.map(unit => <option key={unit.uuid} value={unit.uuid}>{unit.name}</option>)}
              </select></label>
              : <Field label={copy.unit} maxLength={30} value={form.unit} onChange={set('unit')} />}
        </div>
        {!amountOnly && <>
          {onSave && <label className="check"><input type="checkbox" checked={saveToItems} onChange={e => setSaveToItems(e.target.checked)} />{copy.saveToItems}</label>}
          {units.error && saveToItems && <Alert>{describeError(units.error)}</Alert>}
          <details className="checkout-extra" open={Object.keys(problems).some(key => ['quantity', 'cost', 'stock'].includes(key)) || undefined}>
            <summary>+ {copy.more}</summary>
            <div className="form-grid">
              {!saveToItems && <Field label={copy.quantity} inputMode="decimal" value={form.quantity} onChange={set('quantity')} error={problems.quantity} />}
              <Field label={copy.cost} inputMode="decimal" value={form.cost} onChange={set('cost')} error={problems.cost} />
              <Field label={copy.hsn} maxLength={20} value={form.hsn_code} onChange={set('hsn_code')} />
              {saveToItems && <Field label={copy.openingStock} inputMode="decimal" value={openingStock} onChange={e => setOpeningStock(e.target.value)} error={problems.stock} />}
            </div>
          </details>
        </>}
      </fieldset>
      {failure && <Alert>{failure}</Alert>}
      <div className="actions"><Button onClick={onClose} disabled={busy}>{copy.cancel}</Button><Button type="submit" variant="primary" disabled={busy || (saveToItems && units.isFetching)}>{busy ? copy.saving : copy.addToBill}</Button></div>
    </form>
  </Modal>
}
