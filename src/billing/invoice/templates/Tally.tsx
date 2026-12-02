import { metaValue } from './layout'
import { HsnTable, ItemTable, Logo, PageRoot, Party, PaymentLines, Seller, Signatory, Title, UpiQr, VoidBanner, type PageProps, type Trailer } from './parts'
import type { InvoiceColumnKind, InvoiceTotalKind } from '../view/types'

const TAX_KINDS: InvoiceColumnKind[] = ['cgst', 'sgst', 'igst', 'cess', 'amount']
const LABELS: Partial<Record<InvoiceColumnKind, string>> = { serial: 'Sl', item: 'Description of Goods', quantity: 'Quantity', unit: 'per', taxable: 'Amount' }

/** A ruled grid like a Tally-printed invoice: bordered cells, item rows without rules between
 * them, taxes added under the taxable amounts, "E. & O.E.", declaration and signatory.
 * Black and grey; the theme colour only tints the title. */
export function TallyInvoice({ view }: PageProps) {
  const table = view.taxTable
  const keep = table ? table.columns.map((c, i) => (TAX_KINDS.includes(c.kind) ? -1 : i)).filter(i => i >= 0) : []
  const columns = table ? keep.map(i => table.columns[i]!) : view.columns
  const rows = table ? table.rows.map(row => keep.map(i => row[i]!)) : view.rows
  const split = view.totals.some(t => t.kind === 'cgst' || t.kind === 'sgst' || t.kind === 'igst')
  const added = new Set<InvoiceTotalKind>(table ? ['cgst', 'sgst', 'igst', 'cess', 'roundOff', ...(split ? [] : ['gstTotal' as const])] : ['discount', 'roundOff'])
  const grand = view.totals.find(t => t.style === 'grand')
  const trailers: Trailer[] = [
    ...view.totals.filter(t => added.has(t.kind)).map(t => ({ label: t.label, value: t.text })),
    ...(grand ? [{ label: 'Total', value: grand.text, bold: true }] : []),
  ]
  const labels = view.paper === 'A5' ? { ...LABELS, quantity: 'Qty' } : LABELS
  const declaration = `We declare that this ${view.document.type === 'creditNote' ? 'credit note' : 'invoice'} shows the actual price of the goods described and that all particulars are true and correct.`
  return <PageRoot view={view} design="tally" fallback="#1F2328">
    <Title view={view} className="center" />
    <div className="inv-grid-row head">
      <div className="inv-seller-cell"><Logo view={view} size={42} /><Seller view={view} /></div>
      {view.meta.length > 0 && <dl className="inv-field-grid">{view.meta.map(f => <div key={f.kind}><dt>{f.label}</dt><dd>{metaValue(view, f)}</dd></div>)}</dl>}
    </div>
    {(view.buyer || view.consignee) && <div className="inv-grid-row even">
      {view.consignee && <Party party={view.consignee} heading="Consignee (Ship to)" />}
      {view.buyer && <Party party={view.buyer} heading="Buyer (Bill to)" />}
    </div>}
    <VoidBanner view={view} />
    <ItemTable view={view} columns={columns} rows={rows} trailers={trailers} maxA5={7} labels={labels} className="ruled-columns" />
    <div className="inv-grid-row words">
      <div>
        {view.amountInWords && <><p className="inv-small muted">Amount Chargeable (in words)</p><p className="strong">{view.amountInWords}</p></>}
        <PaymentLines view={view} />
      </div>
      <p className="inv-small muted right">E. &amp; O.E.</p>
    </div>
    {view.hsnSummary && <HsnTable table={view.hsnSummary} className="grid" />}
    <div className={`inv-grid-row closing${view.payment.upi ? ' with-qr' : ''}`}>
      <div>
        {view.payment.bankDetails && view.document.showsBalance && <div className="inv-bank"><p className="inv-label">Bank details</p><p>{view.payment.bankDetails}</p></div>}
        {view.notes && <p>Notes: {view.notes}</p>}
        <p className="strong inv-small">Declaration</p>
        <p className="inv-small">{declaration}</p>
        {view.termsText && <p className="inv-small">{view.termsText}</p>}
      </div>
      {view.payment.upi && <UpiQr view={view} size={60} />}
      <Signatory view={view} />
    </div>
    <p className="inv-footer-center muted">{view.footerText ?? 'This is a computer generated invoice'}</p>
  </PageRoot>
}
