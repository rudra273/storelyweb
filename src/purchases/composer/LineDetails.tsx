import { useState, type FormEvent } from 'react'
import { Modal } from '../../components/ui/Modal'
import { Alert, Field } from '../../components/ui/ui'
import { Button } from '../../components/ui/workspace'
import { formatQty } from '../../lib/money'
import { amountInCents, centsText, costChange, lineAmounts, type DraftLine } from './draft'
import { receiptMoney } from './money'

/** GST, box, free goods, discount and new prices of one line, as printed on the bill. */
export function LineDetails({ line, onClose, onSave }: { line: DraftLine; onClose: () => void; onSave: (line: DraftLine) => void }) {
  const [f, setF] = useState(line)
  const [error, setError] = useState<string | null>(null)
  const unit = line.unit ?? 'units'
  const boxed = !!f.pack_size?.trim()
  const pack = f.pack_name?.trim() || 'pack'
  const amounts = lineAmounts(f)
  const change = costChange(f)
  const text = (key: 'quantity' | 'unit_cost' | 'gst_percent' | 'pack_size' | 'pack_name' | 'free_quantity' | 'line_discount' | 'new_selling_price' | 'new_mrp_price', label: string, hint?: string) =>
    <Field label={label} hint={hint} inputMode={key === 'pack_name' ? undefined : 'decimal'} maxLength={key === 'pack_name' ? 30 : 16} value={f[key] ?? ''} onChange={e => setF({ ...f, [key]: e.target.value })} />
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!amounts) { setError('Check the quantity, cost, GST, box size, free quantity and discount.'); return }
    if ([f.new_selling_price, f.new_mrp_price].some(price => price?.trim() && amountInCents('1', price) === null)) { setError('Check the new selling price and MRP.'); return }
    onSave(f)
  }
  return <Modal title={`Bill details of ${line.name}`} onClose={onClose}>
    <form onSubmit={submit} noValidate>
      {error && <Alert>{error}</Alert>}
      <div className="pw-fields">
        {text('quantity', boxed ? `Quantity billed (${pack})` : `Quantity billed (${unit})`)}
        {text('unit_cost', boxed ? `Cost per ${pack} (₹)` : 'Cost per unit (₹)')}
        {text('gst_percent', 'GST % (optional)')}
      </div>
      {f.gst_percent?.trim() && <div className="pw-choices" role="radiogroup" aria-label="The cost is">
        {([[false, 'Before GST', 'GST is added on the bill.'], [true, 'With GST', 'The cost already contains GST.']] as const).map(([value, label, note]) => <label key={label} className={`pw-choice${!!f.rate_includes_tax === value ? ' on' : ''}`}>
          <input type="radio" name="rate-tax" checked={!!f.rate_includes_tax === value} onChange={() => setF({ ...f, rate_includes_tax: value })} />
          <span><strong>{label}</strong><small className="muted">{note}</small></span>
        </label>)}
      </div>}
      <div className="pw-fields">
        {text('pack_size', `One box or pack holds (${unit})`, `Fill this when the bill counts boxes. Stock still counts ${unit}.`)}
        {text('pack_name', 'Pack name, such as Box')}
        {text('free_quantity', 'Free quantity', 'For 10 + 1 free, enter 10 as billed and 1 here.')}
        {text('line_discount', 'Discount on this line (₹)')}
      </div>
      {!line.new_product && <div className="pw-fields">
        {text('new_selling_price', 'New selling price (₹)', 'Blank keeps the current price.')}
        {text('new_mrp_price', 'New MRP (₹)', 'Blank keeps the current MRP.')}
      </div>}
      {amounts && <p aria-live="polite">Adds <strong>{formatQty(amounts.quantity)} {unit}</strong> at <strong>{receiptMoney(amounts.unit_cost)}</strong> each{amounts.tax > 0n && ` (${f.cost_includes_tax ? 'with' : 'before'} GST)`}. Line total {receiptMoney(centsText(amounts.taxable + amounts.tax))}.
        {change && <> Cost {change.up ? 'up' : 'down'} {change.percent}% from {receiptMoney(f.last_cost!)}.</>}</p>}
      <div className="actions"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save details</Button></div>
    </form>
  </Modal>
}
