import { AmountInWords, Bank, HsnTable, Items, Logo, MetaRows, PageRoot, Party, PaymentLines, Remarks, Seller, Signatory, Title, Totals, UpiQr, VoidBanner, type PageProps } from './parts'

/** Minimal: no boxes, thin rules and white space. The theme colour draws the header rule
 * and the small title. */
export function SimpleInvoice({ view }: PageProps) {
  return <PageRoot view={view} design="simple" fallback="#1F2328">
    <header className="inv-simple-head">
      <div><Title view={view} /><Seller view={view} /></div>
      <Logo view={view} size={52} />
    </header>
    <VoidBanner view={view} />
    <div className="inv-simple-parties">
      <div>{view.buyer && <Party party={view.buyer} heading="Bill to" />}</div>
      <MetaRows view={view} />
    </div>
    <Items view={view} maxTax={7} maxPlain={6} hide={['unit']} className="open upper" />
    <div className="inv-money">
      <div><AmountInWords view={view} /><PaymentLines view={view} /></div>
      <Totals view={view} />
    </div>
    {view.hsnSummary && <HsnTable table={view.hsnSummary} className="open upper small" />}
    <div className="inv-closing">
      <div><Bank view={view} /><Remarks view={view} /></div>
      <UpiQr view={view} size={64} />
      <Signatory view={view} />
    </div>
  </PageRoot>
}
