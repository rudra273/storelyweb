import { Link } from 'react-router'
import { formatMoney } from '../../lib/money'
import { billCopy as copy } from '../../lib/billCopy'
import type { BillDetail } from '../queries'
import type { InvoiceOptions } from '../invoice/paper'

/** Shown once a bill is saved: what was recorded, and the three things a cashier does next.
 * The bill is final here, so there is no second "create" button to press by mistake. */
export function Completion({ detail, printOptions, onAnother }: { detail: BillDetail; printOptions: Partial<InvoiceOptions>; onAnother: () => void }) {
  const b = detail.bill
  const due = Number(b.balance_due) > 0
  const customer = [b.customer_name?.trim() || copy.walkInCustomer, b.customer_phone].filter(Boolean).join(' · ')
  return <section className="card completion" aria-labelledby="completion-title">
    <p className="completion-mark" aria-hidden="true">✓</p>
    <h2 id="completion-title" tabIndex={-1} ref={el => el?.focus()}>{copy.saved}</h2>
    <p className="completion-number">{b.bill_number}</p>
    <p className="muted">{customer}</p>
    <dl className="completion-figures">
      <div><dt>{copy.total}</dt><dd>{formatMoney(b.total_amount)}</dd></div>
      <div><dt>{copy.received}</dt><dd>{formatMoney(b.paid_amount)}</dd></div>
      <div className={due ? 'due' : undefined}><dt>{due ? copy.balanceDue : copy.balance}</dt><dd>{formatMoney(b.balance_due)}</dd></div>
    </dl>
    <div className="actions">
      <Link className="button primary" to={`/billing/${b.uuid}?print=1`} state={{ printOptions }}>{copy.print}</Link>
      <button type="button" onClick={onAnother}>{copy.newBill}</button>
      <Link className="button secondary" to={`/billing/${b.uuid}`} state={{ printOptions }}>{copy.viewBill}</Link>
    </div>
  </section>
}
