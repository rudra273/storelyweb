import { Alert } from '../../components/ui/ui'
import { describeError } from '../../components/useAction'
import { formatMoney } from '../../lib/money'
import { splitTax } from '../../lib/tax'
import type { PricePreview } from '../queries'

/** Every number behind an item's price, as the server works it out. The selling price is
 * always the price entered; it includes GST unless the item is priced without tax. */
export function PriceBreakdown({ preview, pending, error }: { preview: PricePreview | undefined; pending: boolean; error: Error | null }) {
  if (error) return <Alert>{describeError(error)}</Alert>
  if (!preview) return <p className="muted price-breakdown">{pending ? 'Working out the price…' : 'Enter the prices above to see how this item is priced.'}</p>
  const p = preview
  const gst = `${Number(p.gst_percent)}%`
  const untaxed = p.tax_type === 'exempt' || p.tax_type === 'none'
  const cess = untaxed ? 0 : Number(p.cess_percent ?? 0)
  const mode = p.sales_tax_mode === 'exclusive' ? 'exclusive' : 'inclusive'
  // With cess, the tax is split for display, exactly as billing splits it.
  const split = cess > 0 && p.gst_registered ? splitTax({ amount: p.selling_price, gst: p.gst_percent, cess: p.cess_percent, mode }) : null
  const prefix = mode === 'exclusive' ? 'Added on bills: ' : 'In the price: '
  const taxRows: [string, string][] = untaxed
    ? [[p.tax_type === 'exempt' ? 'Tax exempt: no GST' : 'Non-GST item: no GST', formatMoney('0')]]
    : split
      ? [[`${prefix}GST (${gst})`, formatMoney(split.gst)], [`${prefix}Cess (${cess}%)`, formatMoney(split.cess)]]
      : [[`${prefix}GST (${gst})`, formatMoney(p.output_gst_amount)]]
  // A cost of 0 means no purchase price was entered, so there is no profit to show.
  const rows: [string, string][] = !p.cost_known
    ? p.gst_registered ? taxRows : []
    : [
        ['Total cost', formatMoney(p.total_cost) + (Number(p.purchase_gst_amount) ? ` (includes ${formatMoney(p.purchase_gst_amount)} GST paid on purchase at ${gst})` : '')],
        ...(p.gst_registered ? taxRows : []),
        ['Profit per unit', formatMoney(p.profit_amount)],
      ]
  return (
    <div className="price-breakdown" aria-live="polite" aria-busy={pending}>
      <dl>
        {rows.map(([label, value]) => <div className="row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        <div className="row grand-total"><dt>Sales price</dt><dd>{formatMoney(p.selling_price)}{mode === 'exclusive' ? ' without tax' : ''}</dd></div>
      </dl>
      {!p.cost_known && <p className="muted">Add a purchase price to see profit.</p>}
    </div>
  )
}
