import { useMemo, type ComponentType } from 'react'
import './templates/templates.css'
import type { BillDetail, InvoiceSettings } from '../queries'
import { InvoiceDocument, type Paper } from './InvoiceDocument'
import { buildInvoiceView, forCopy, type BuildOptions, type DesignSettings } from './view/buildInvoiceView'
import type { InvoiceView } from './view/types'
import { isThermal } from './paper'
import { AdvancedGstInvoice } from './templates/AdvancedGst'
import { CompactInvoice } from './templates/Compact'
import { ModernInvoice } from './templates/Modern'
import { SimpleInvoice } from './templates/Simple'
import { TallyInvoice } from './templates/Tally'
import { AdvancedReceipt, ClassicReceipt, CompactReceipt, SimpleReceipt } from './templates/Thermal'

type Design = ComponentType<{ view: InvoiceView }>

/** Page designs on the shared view model. Classic is today's invoice (InvoiceDocument). */
const PAGES: Record<string, Design | undefined> = {
  advanced_gst: AdvancedGstInvoice, tally: TallyInvoice, modern: ModernInvoice, simple: SimpleInvoice, compact: CompactInvoice,
}
const RECEIPTS: Record<string, Design> = { compact: CompactReceipt, advanced: AdvancedReceipt, simple: SimpleReceipt, classic: ClassicReceipt }

/** One copy of the invoice in the chosen design. */
export function InvoiceCopy({ view, detail, settings }: { view: InvoiceView; detail: BillDetail; settings: InvoiceSettings }) {
  if (isThermal(view.paper)) {
    const Receipt = RECEIPTS[view.style.thermalTemplateId] ?? SimpleReceipt
    return <Receipt view={view} />
  }
  const Page = PAGES[view.style.pageTemplateId]
  return Page ? <Page view={view} /> : <InvoiceDocument detail={detail} settings={settings} paper={view.paper} copyLabel={view.copyLabel} />
}

/** Every copy to print (1 to 3), each its own sheet with its label. Preview, thumbnails
 * and print all draw through here. */
export function InvoicePages({ detail, settings, paper, ...options }: { detail: BillDetail; settings: InvoiceSettings; paper: Paper } & Omit<BuildOptions, 'paper'>) {
  const { copies, pageTemplate, thermalTemplate } = options
  const view = useMemo(() => buildInvoiceView(detail, settings as DesignSettings, { paper, copies, pageTemplate, thermalTemplate }), [detail, settings, paper, copies, pageTemplate, thermalTemplate])
  return <div className="invoice-copies" data-copies={view.copies.length}>
    {view.copies.map((label, n) => <div className="invoice-copy" key={n}><InvoiceCopy view={forCopy(view, label)} detail={detail} settings={settings} /></div>)}
  </div>
}
