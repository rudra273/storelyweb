import type { LineName } from '../components/ui/pictures'
import type { Capability } from '../permissions'

export interface ReportInfo { to: string; label: string; about: string; art: LineName; /** Beyond seeing reports at all. */ needs?: Capability }

/** Every report, in the order of the phone's "All reports". */
export const REPORTS: ReportInfo[] = [
  { to: '/reports/analytics', label: 'Analytics', about: 'Best items and busy days', art: 'item-sales' },
  { to: '/reports/day-book', label: 'Day book', about: 'One day’s bills, money and expenses', art: 'day-book' },
  { to: '/reports/profit-loss', label: 'Profit & loss', about: 'Sales, costs and expenses', art: 'reports' },
  { to: '/reports/receivables', label: 'Dues ageing', about: 'Who owes you, and for how long', art: 'customer-sales' },
  { to: '/reports/supplier-dues', label: 'Supplier dues', about: 'Who you owe, and what is late', art: 'supplier-dues', needs: 'reports.suppliers' },
  { to: '/reports/stock', label: 'Stock value', about: 'What your stock is worth', art: 'stock' },
  { to: '/reports/expiring', label: 'Expiring', about: 'Items close to their expiry date', art: 'expiring' },
  { to: '/reports/purchases', label: 'Purchases', about: 'What you bought, and from whom', art: 'purchases' },
  { to: '/reports/tax', label: 'Tax & GSTR-1', about: 'GST totals and the GSTR-1 workbook', art: 'gstr' },
]

/** The chosen period follows you from report to report. */
export function keepPeriod(params: URLSearchParams): string {
  const keep = new URLSearchParams()
  for (const key of ['p', 'from', 'to']) { const value = params.get(key); if (value) keep.set(key, value) }
  return keep.size ? `?${keep}` : ''
}
