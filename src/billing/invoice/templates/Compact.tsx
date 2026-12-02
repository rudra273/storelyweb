import { metaValue } from './layout'
import { AmountInWords, Bank, HsnTable, Items, Label, Logo, PageRoot, PaymentLines, Remarks, Seller, Signatory, Title, Totals, UpiQr, VoidBanner, type PageProps } from './parts'

/** Dense one-page layout for long item lists: one-line header and buyer, tight rows. */
export function CompactInvoice({ view }: PageProps) {
  const buyer = view.buyer
  return <PageRoot view={view} design="compact">
    <header className="inv-compact-head">
      <Logo view={view} size={34} />
      <Seller view={view} joined />
      <Title view={view} className="right" />
    </header>
    <VoidBanner view={view} />
    <div className="inv-compact-parties">
      <div>{buyer && <div className="inv-party"><Label>Bill to</Label>{buyer.name && <p className="inv-party-name">{buyer.name}</p>}{buyer.details.length > 0 && <p className="inv-party-line">{buyer.details.join('  |  ')}</p>}</div>}</div>
      <dl className="inv-meta-wrap">{view.meta.map(f => <div key={f.kind}><dt>{f.label}</dt><dd className={f.kind === 'number' ? 'strong' : undefined}>{metaValue(view, f)}</dd></div>)}</dl>
    </div>
    <Items view={view} maxTax={8} maxPlain={7} withTotals withRates={false} hide={['unit']} className="dense tinted" />
    <div className="inv-money">
      <div>
        <AmountInWords view={view} />
        <PaymentLines view={view} />
        {view.hsnSummary && <HsnTable table={view.hsnSummary} className="dense tinted small" />}
      </div>
      <Totals view={view} filled ruled={false} />
    </div>
    <div className="inv-closing">
      <div><Bank view={view} /><Remarks view={view} /></div>
      <UpiQr view={view} size={56} />
      <Signatory view={view} />
    </div>
  </PageRoot>
}
