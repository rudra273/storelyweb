import { AmountInWords, Bank, HsnTable, Items, Label, Logo, MetaRows, PageRoot, Party, PaymentLines, Seller, Signatory, Title, Totals, UpiQr, VoidBanner, type PageProps } from './parts'

/** A full GST tax invoice in boxes: title band, seller with details, bill-to and ship-to,
 * the tax table, totals, HSN summary, bank + UPI + terms and the signatory. The theme
 * colour tints the title band, table headers and the grand total. */
export function AdvancedGstInvoice({ view }: PageProps) {
  const hasQr = !!view.payment.upi
  return <PageRoot view={view} design="advanced-gst">
    <div className="inv-box inv-band"><Title view={view} /></div>
    <div className={`inv-box inv-cells${view.meta.length ? ' split' : ''}`}>
      <div className="inv-seller-cell"><Logo view={view} size={50} /><Seller view={view} /></div>
      {view.meta.length > 0 && <MetaRows view={view} />}
    </div>
    {(view.buyer || view.consignee) && <div className="inv-box inv-cells even">
      {view.buyer && <Party party={view.buyer} heading="Bill to" />}
      {view.consignee && <Party party={view.consignee} heading="Ship to" />}
    </div>}
    <VoidBanner view={view} />
    <div className="inv-gap" />
    <Items view={view} maxTax={9} maxPlain={7} withTotals className="grid tinted" />
    <div className="inv-gap" />
    <div className="inv-box inv-cells split">
      <div><AmountInWords view={view} /><PaymentLines view={view} /></div>
      <Totals view={view} filled ruled={false} />
    </div>
    {view.hsnSummary && <><div className="inv-gap" /><HsnTable table={view.hsnSummary} className="grid tinted" /></>}
    <div className="inv-gap" />
    <div className={`inv-box inv-cells closing${hasQr ? ' with-qr' : ''}`}>
      <div>
        <Bank view={view} />
        {view.notes && <div className="inv-remark"><Label>Notes</Label><p>{view.notes}</p></div>}
        {view.termsText && <div className="inv-remark"><Label>Terms &amp; conditions</Label><p className="muted">{view.termsText}</p></div>}
      </div>
      {hasQr && <UpiQr view={view} size={66} />}
      <Signatory view={view} />
    </div>
    {view.footerText && <p className="inv-footer-center">{view.footerText}</p>}
  </PageRoot>
}
