import { metaValue } from './layout'
import { grandTotal } from '../view/buildInvoiceView'
import { AmountInWords, Bank, HsnTable, Items, Label, Logo, PageRoot, Party, PaymentLines, Remarks, Seller, Signatory, Title, Totals, UpiQr, VoidBanner, type PageProps } from './parts'

/** A light, contemporary invoice: theme-colour header band with the logo, a large total
 * card, and an open table with zebra rows. */
export function ModernInvoice({ view }: PageProps) {
  const grand = grandTotal(view)
  const details = view.meta.filter(f => f.kind !== 'number')
  return <PageRoot view={view} design="modern">
    <header className="inv-modern-band">
      <Logo view={view} size={46} />
      <Seller view={view} />
      <div className="inv-modern-title"><Title view={view} /><p className="strong">{view.number}</p></div>
    </header>
    <VoidBanner view={view} />
    <div className="inv-modern-summary">
      <div>{view.buyer && <Party party={view.buyer} heading="Bill to" />}</div>
      <div>{details.length > 0 && <><Label>Details</Label><dl className="inv-meta">{details.map(f => <div key={f.kind}><dt>{f.label}</dt><dd>{metaValue(view, f)}</dd></div>)}</dl></>}</div>
      {grand && <div className="inv-total-card"><Label>{view.document.type === 'creditNote' ? 'Credit total' : 'Total'}</Label><p>{grand.text}</p></div>}
    </div>
    <Items view={view} maxTax={7} maxPlain={6} hide={['unit']} className="open zebra tinted upper" />
    <div className="inv-money">
      <div><AmountInWords view={view} /><PaymentLines view={view} /></div>
      <Totals view={view} />
    </div>
    {view.hsnSummary && <HsnTable table={view.hsnSummary} className="open tinted upper small" />}
    <div className="inv-closing">
      <div><Bank view={view} /><Remarks view={view} /></div>
      <UpiQr view={view} size={68} />
      <Signatory view={view} />
    </div>
  </PageRoot>
}
