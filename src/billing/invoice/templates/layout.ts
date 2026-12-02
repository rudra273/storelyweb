// Layout rules the page designs share (Android page_columns.dart): column widths, the A5
// column drop order, and the short date on A5.
import type { InvoiceColumn, InvoiceColumnKind, InvoiceField, InvoiceView } from '../view/types'

export const isA5 = (view: InvoiceView) => view.paper === 'A5'

export function metaValue(view: InvoiceView, field: InvoiceField): string {
  return isA5(view) && field.kind === 'date' ? view.dateTextShort : field.value
}

/** Relative widths of item-table columns (page_columns.dart). */
export const FLEX: Partial<Record<InvoiceColumnKind, number>> = {
  serial: 0.32, item: 2.8, hsn: 0.85, quantity: 0.6, unit: 0.55, mrp: 0.85, rate: 0.9, discount: 0.9,
  gstPercent: 0.55, gstAmount: 0.85, taxable: 0.95, cgst: 1.05, sgst: 1.05, igst: 1.1, cess: 1, amount: 1,
}
/** Lower-priority columns, dropped first on A5. */
const A5_DROP: InvoiceColumnKind[] = ['unit', 'mrp', 'discount', 'rate', 'gstPercent', 'hsn']
export const LEFT = new Set<InvoiceColumnKind>(['serial', 'item'])

export function keptColumns(columns: InvoiceColumn[], { compact, max, hide = [] }: { compact: boolean; max: number; hide?: InvoiceColumnKind[] }): number[] {
  const keep = columns.map((c, i) => (hide.includes(c.kind) ? -1 : i)).filter(i => i >= 0)
  if (!compact) return keep
  for (const kind of A5_DROP) {
    if (keep.length <= max) break
    for (let k = keep.length - 1; k >= 0; k--) if (columns[keep[k]!]!.kind === kind) keep.splice(k, 1)
  }
  return keep
}

