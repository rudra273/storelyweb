import type { ReactNode } from 'react'
import { formatQty } from '../lib/money'
import { paymentMethod } from '../components/labels'
import type { AnalystTool, ToolResultItem } from './v3'

type Json = Record<string, unknown>
const record = (v: unknown): Json => v && typeof v === 'object' && !Array.isArray(v) ? v as Json : {}
const rows = (v: unknown): Json[] => Array.isArray(v) ? v.map(record) : []
/** Money arrives with its own display text. Nothing is calculated here. */
const show = (v: unknown): string => typeof v === 'string' || typeof v === 'number' ? String(v) : typeof record(v).display === 'string' ? record(v).display as string : ''
const qty = (row: Json, key = 'quantity') => [formatQty(show(row[key])), show(row.unit)].filter(Boolean).join(' ')
const bills = (v: unknown) => show(v) + (v === 1 ? ' bill' : ' bills')
const day = (v: unknown) => {
  const text = show(v)
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(text + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''
}
const range = (v: Json) => day(v.from) && (v.from === v.to ? day(v.from) : day(v.from) + ' – ' + day(v.to))
const join = (...parts: string[]) => parts.filter(Boolean).join(' · ')

interface Row { name: string; detail?: string; value: string }
interface Layout {
  title: string
  figures?: (r: Json) => [string, string][]
  rows?: (r: Json) => Row[]
  /** Said when the list has nothing in it. */
  empty?: string
}

const LAYOUTS: Record<Exclude<AnalystTool, 'propose_bill'>, Layout> = {
  low_stock: {
    title: 'Low stock', empty: 'Nothing is running low.',
    figures: r => [['Low', show(r.low_stock_count)], ['Out of stock', show(r.out_of_stock_count)]],
    rows: r => rows(r.items).map(i => ({ name: show(i.name), detail: 'Order ' + qty(i, 'suggested_order_quantity'), value: qty(i) + ' left' })),
  },
  search_products: {
    title: 'Items', empty: 'No matching item.',
    rows: r => rows(r.items).map(i => ({ name: show(i.name), detail: join(show(i.category), show(i.stock) === 'not tracked' ? 'Stock not tracked' : qty(i, 'stock') + ' in stock', i.cost_price ? 'Cost ' + show(i.cost_price) : ''), value: show(i.selling_price) })),
  },
  sales_summary: {
    title: 'Sales',
    figures: r => [['Net sales', show(r.net_sales)], ['Bills', show(r.bills)], ['Average bill', show(r.average_bill)], ['Credit notes', show(r.credit_notes)], ['Collected', show(r.collected)], ['Still due', show(r.still_due)], ['Period before', show(record(r.previous_period).net_sales)]],
    rows: r => rows(r.payments_by_method).map(p => ({ name: paymentMethod(show(p.method)), value: show(p) })),
  },
  sales_by_day: {
    title: 'Sales over time', empty: 'No sales in this period.',
    figures: r => [['Net sales', show(r.total_net_sales)]],
    rows: r => rows(r.rows).map(d => ({ name: day(d.date) || range(d), detail: bills(d.bills), value: show(d.net_sales) })),
  },
  top_items: {
    title: 'Selling items', empty: 'Nothing sold in this period.',
    rows: r => rows(r.items).map(i => ({ name: show(i.name), detail: qty(i), value: show(i.revenue) })),
  },
  customer_dues: {
    title: 'Customer dues', empty: 'Nobody owes the shop money.',
    figures: r => [['To collect', show(r.total_to_collect)], ['Customers', show(r.count)]],
    rows: r => rows(r.customers).map(c => ({ name: show(c.name), detail: join(show(c.phone), day(c.last_activity)), value: show(c.to_collect) })),
  },
  supplier_dues: {
    title: 'Supplier dues', empty: 'Nothing to pay to suppliers.',
    figures: r => [['To pay', show(r.total_to_pay)], ['Suppliers', show(r.count)]],
    rows: r => rows(r.suppliers).map(s => ({ name: show(s.name), detail: join(show(s.phone), day(s.last_activity)), value: show(s.to_pay) })),
  },
  customer_activity: {
    title: 'Customer', empty: 'No matching customer.',
    rows: r => rows(r.customers).map(c => {
      const period = record(c.in_period)
      return {
        name: show(c.name),
        detail: join(c.in_period ? bills(period.bills) + ', ' + show(period.spend) + ' in ' + range(period) : '', bills(c.bills_all_time) + ', ' + show(c.spend_all_time) + ' in all', c.last_visit ? 'Last visit ' + day(c.last_visit) : ''),
        value: show(c.to_collect) + ' due',
      }
    }),
  },
  list_bills: {
    title: 'Bills', empty: 'No matching bill.',
    figures: r => [['Bills', show(r.matching_bills)], ['Total', show(r.matching_total)], ['Due', show(r.matching_due)]],
    rows: r => rows(r.bills).map(b => ({ name: show(b.invoice_no), detail: join(b.type === 'credit_note' ? 'Credit note' : '', day(b.date), show(b.customer), Number(record(b.due).amount) ? show(b.due) + ' due' : ''), value: show(b.total) })),
  },
  purchases_summary: {
    title: 'Purchases',
    figures: r => [['Total', show(r.total)], ['Purchases', show(r.purchases)], ['Paid', show(r.paid)], ['Due', show(r.due)]],
    rows: r => rows(r.top_suppliers).map(s => ({ name: show(s.name), value: show(s) })),
  },
  profit_summary: {
    title: 'Profit',
    figures: r => [['Net profit', show(r.net_profit)], ['Gross profit', show(r.gross_profit)], ['Margin', r.margin_percent ? show(r.margin_percent) + '%' : '—'], ['Revenue without GST', show(r.revenue_ex_gst)], ['Cost of goods', show(r.cost_of_goods)], ['Expenses', show(r.expenses)], ...(r.items_missing_cost ? [['Items without cost', show(r.items_missing_cost)] as [string, string]] : [])],
  },
  inventory_overview: {
    title: 'Inventory',
    figures: r => [['Items', show(r.items)], ['Value at cost', show(r.inventory_value_at_cost)], ['Low stock', show(r.low_stock)], ['Out of stock', show(r.out_of_stock)], ['Not sold in 30 days', show(r.dead_stock_30_days)]],
    rows: r => rows(r.dead_stock_examples).map(i => ({ name: show(i.name), detail: 'Not sold in 30 days', value: qty(i) })),
  },
}

const DRAFT: Layout = {
  title: 'Draft bill',
  figures: r => [...(r.customer_name ? [['Customer', show(r.customer_name)] as [string, string]] : []), ...(r.draft_total ? [['Draft total', show(r.draft_total)] as [string, string]] : [])],
  rows: r => rows(r.items).map(i => i.status === 'matched'
    ? { name: show(i.product), detail: qty(i) + ' × ' + show(i.price), value: show(i.amount) }
    : { name: show(i.mention), detail: qty(i), value: i.status === 'needs_choice' ? 'Choose on the bill' : 'Not found' }),
}

/** Draws one tool result the page already has. `children` holds what can be done with it. */
export function ResultCard({ item, children }: { item: ToolResultItem; children?: ReactNode }) {
  const layout = item.name === 'propose_bill' ? DRAFT : LAYOUTS[item.name]
  const { result } = item
  const list = layout.rows?.(result) ?? []
  const asOf = Date.parse(show(result.as_of))
  return <section className="result-card" aria-label={layout.title}>
    <header><h3>{layout.title}</h3><small className="muted">{range(result)}</small></header>
    {layout.figures && <dl>{layout.figures(result).filter(([, v]) => v).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {list.length > 0
      // The rows never change or move once received.
      ? <ul className="plain">{list.map((row, i) => <li key={i}><span dir="auto">{row.name}{row.detail && <small className="muted">{row.detail}</small>}</span><span className="num">{row.value}</span></li>)}</ul>
      : layout.empty && <p className="muted">{layout.empty}</p>}
    {children}
    <footer className="muted">Synced records only{Number.isNaN(asOf) ? '' : ' · As of ' + new Date(asOf).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</footer>
  </section>
}
