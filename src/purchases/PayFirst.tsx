import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api/client'
import type { components } from '../api/schema'
import { day } from '../components/labels'
import { Avatar } from '../components/ui/Avatar'
import { Kpi } from '../components/ui/Kpi'
import { Button } from '../components/ui/workspace'
import { SupplierPayment } from '../products/suppliers/SupplierPayment'
import { useShop } from '../shops/context'
import type { Receipt } from './composer/contracts'
import { todayInShop } from './composer/draft'
import { receiptMoney } from './composer/money'
import type { PurchaseSummary } from './queries'

type Supplier = components['schemas']['SupplierOut']
const OPEN_LIMIT = 50
const CARDS = 2
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/** Who to pay first: the longest overdue, then the nearest due date. Amounts are the server's own balances. */
export function PayFirst({ suppliers, only, summary, dated, canPay }: { suppliers: Supplier[] | undefined; /** The supplier the page is narrowed to, or ''. */ only: string; summary: PurchaseSummary | undefined; dated: boolean; canPay: boolean }) {
  const shop = useShop().current?.shop_id ?? ''
  const [paying, setPaying] = useState<Supplier | null>(null)
  const owed = (suppliers ?? []).filter(x => Number(x.balance_due) > 0 && (!only || x.uuid === only))
  const open = useQuery({ queryKey: ['purchase-receipts', shop, 'open-dues'], enabled: !!shop && owed.length > 0,
    queryFn: () => api.get<Receipt[]>(`/v1/shops/${shop}/purchase-receipts?status=open&limit=${OPEN_LIMIT}`) })
  // The list is newest first, so once it is full an older due date could be missing: then only the server's overdue figure is used.
  const complete = !!open.data && open.data.length < OPEN_LIMIT
  const today = todayInShop()
  const firstDue = (id: string) => complete ? open.data.filter(r => r.supplier_uuid === id && r.due_date).map(r => r.due_date!).sort()[0] : undefined
  const rows = owed.map(supplier => ({ supplier, due: firstDue(supplier.uuid), late: Number(supplier.overdue_due) > 0 }))
    .sort((a, b) => Number(b.late) - Number(a.late) || (a.due ?? '9999').localeCompare(b.due ?? '9999') || Number(b.supplier.balance_due) - Number(a.supplier.balance_due))
  const when = ({ supplier, due, late }: (typeof rows)[number]) => {
    if (due && due < today) { const n = daysBetween(due, today); return `${n} day${n === 1 ? '' : 's'} late` }
    if (late) return `${receiptMoney(supplier.overdue_due)} overdue`
    if (due) return `Due ${day(due)}`
    return complete ? 'No due date' : ''
  }

  return <>
    {owed.length > 0 && <div className="section-heading"><h2>Suppliers to pay first</h2>{summary && <Link to="/parties?type=supplier&show=due">You owe {receiptMoney(summary.payable)} to {summary.suppliers_owed} supplier{summary.suppliers_owed === 1 ? '' : 's'}</Link>}</div>}
    <div className="pay-first">
      {rows.slice(0, CARDS).map(row => <section key={row.supplier.uuid} className="kpi pay-card" aria-label={row.supplier.name}>
        <Avatar name={row.supplier.name} />
        <span className="row-who"><Link to={`/parties/supplier/${row.supplier.uuid}`}>{row.supplier.name}</Link><small className={row.late ? 'bad' : undefined}>{when(row)}</small></span>
        <strong className="info">{receiptMoney(row.supplier.balance_due)}</strong>
        {canPay && <Button variant={row.late ? 'primary' : 'secondary'} aria-label={`Pay ${row.supplier.name}`} onClick={() => setPaying(row.supplier)}>Pay</Button>}
      </section>)}
      {summary ? <Kpi label={dated ? 'Bought in these dates' : 'Bought, all time'} value={receiptMoney(summary.purchase_value)} note={`${summary.purchases} purchase${summary.purchases === 1 ? '' : 's'} · ${receiptMoney(summary.payments_made)} paid`} /> : null}
    </div>
    {paying && <SupplierPayment supplier={paying} owed={paying.balance_due} onClose={() => setPaying(null)} />}
  </>
}
