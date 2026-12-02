// The four 58/80 mm receipt styles (Android thermal_lines.dart and the *_thermal_template.dart
// files). Compact, Advanced and Classic are described as lines, as on the phone, so the slip
// reads the same as the printed one; Simple keeps Storely's original receipt.
import { QRCodeSVG } from 'qrcode.react'
import type { CSSProperties } from 'react'
import { formatMoney } from '../../../lib/money'
import type { InvoiceView, ReceiptView } from '../view/types'

type Align = 'left' | 'center' | 'right'
interface Cell { text: string; width: number; align?: Align; fit?: boolean }
type Line =
  | { kind: 'text'; text: string; align?: Align; bold?: boolean; large?: boolean }
  | { kind: 'row'; cells: Cell[]; bold?: boolean; large?: boolean }
  | { kind: 'rule' } | { kind: 'logo' } | { kind: 'gap' } | { kind: 'qr'; data: string }

const text = (value: string, opts: { align?: Align; bold?: boolean; large?: boolean } = {}): Line => ({ kind: 'text', text: value, ...opts })
const rule: Line = { kind: 'rule' }
/** '106.20' (no symbol: receipt columns). */
const amount = (v: string) => Number(v).toFixed(2)
/** '-₹22.42' (no grouping, as the printer prints). */
const money = (v: string) => `${Number(v) < 0 ? '-' : ''}₹${Math.abs(Number(v)).toFixed(2)}`

class Kit {
  readonly view: InvoiceView
  readonly narrow: boolean
  constructor(view: InvoiceView, narrow: boolean) { this.view = view; this.narrow = narrow }
  get r(): ReceiptView { return this.view.receipt }
  get columns() { return this.narrow ? 32 : 48 }
  pair(label: string, value: string, opts: { bold?: boolean; large?: boolean } = {}): Line {
    return { kind: 'row', cells: [{ text: label, width: 0 }, { text: value, width: value.length + 1, align: 'right', fit: true }], ...opts }
  }
  header(): Line[] {
    const { view, r } = this
    return [
      ...(view.copyLabel ? [text(view.copyLabel, { align: 'center', bold: true }), { kind: 'gap' } as Line] : []),
      ...(view.logo ? [{ kind: 'logo' } as Line] : []),
      ...(r.showShopName ? [text(view.shopName, { align: 'center', bold: true, large: true })] : []),
      ...r.visibleShopLines.map(l => text(l, { align: 'center' })),
      rule,
      ...(view.showTitle ? [text(r.title, { align: 'center', bold: true })] : []),
      ...(view.voidLabel ? [text(`*** ${view.voidLabel} ***`, { align: 'center', bold: true })] : []),
    ]
  }
  beforeTotal(): Line[] {
    const r = this.r
    return [
      ...(r.subtotal !== null ? [this.pair('Subtotal', money(r.subtotal))] : []),
      ...(r.totalDiscount !== null ? [this.pair('Discount', money(String(-Number(r.totalDiscount))))] : []),
      ...(r.taxAdded !== null ? [this.pair('GST', money(r.taxAdded))] : []),
      ...(r.roundOff !== null ? [this.pair('Round off', money(r.roundOff))] : []),
    ]
  }
  total(): Line { return this.pair('TOTAL', money(this.r.total), { bold: true, large: true }) }
  closing(): Line[] {
    const { view, r } = this
    return [
      ...(r.mrpSaved ? [text(`You saved ${money(r.mrpSaved)} on MRP`, { align: 'center', bold: true })] : []),
      ...r.paymentLines.map(l => this.pair(l.label, money(l.amount), { bold: l.bold })),
      ...(r.upi ? [{ kind: 'gap' } as Line, { kind: 'qr', data: r.upi.link } as Line, text(`Scan to pay ${money(r.upi.amount)}`, { align: 'center', bold: true }), text(r.upi.upiId, { align: 'center' })] : []),
      ...(view.notes ? [rule, text(`Notes: ${view.notes}`)] : []),
      ...(view.termsText || view.footerText ? [rule] : []),
      ...(view.termsText ? [text(view.termsText, { align: 'center' })] : []),
      ...(view.footerText ? [text(view.footerText, { align: 'center', bold: true })] : []),
    ]
  }
}

function compactLines(k: Kit): Line[] {
  const { view, r } = k
  const qty = k.narrow ? 5 : 7, amt = k.narrow ? 10 : 12
  const item = (name: string, q: string, a: string, bold = false): Line => ({ kind: 'row', bold, cells: [{ text: name, width: 0 }, { text: q, width: qty, align: 'right' }, { text: a, width: amt, align: 'right' }] })
  const number = r.showNumber ? `No: ${view.rawNumber}` : ''
  const date = r.showDate ? view.dateTextShort : ''
  return [
    ...k.header(),
    ...(number || date ? [{ kind: 'row', cells: [{ text: number, width: 0 }, { text: date, width: date.length + 1, align: 'right', fit: true }] } as Line] : []),
    ...(view.document.againstNumber ? [text(`Against: ${view.document.againstNumber}`)] : []),
    ...r.customerLines.map(l => text(l)),
    rule,
    item('Item', 'Qty', 'Amount', true),
    ...r.lines.map(l => item(l.name, l.quantity, amount(l.amount))),
    rule,
    ...k.beforeTotal(),
    k.total(),
    ...(r.showTaxBreakdown && r.taxAdded === null && Number(r.taxTotal) > 0 ? [text(`Incl. GST ${money(r.taxTotal)}`, { align: 'right' })] : []),
    ...k.closing(),
  ]
}

function classicLines(k: Kit): Line[] {
  const { view, r } = k
  const qty = k.narrow ? 4 : 6, rate = k.narrow ? 7 : 10, amt = k.narrow ? 8 : 12
  const item = (name: string, q: string, p: string, a: string, bold = false): Line => ({ kind: 'row', bold, cells: [{ text: name, width: 0 }, { text: q, width: qty, align: 'right' }, { text: p, width: rate, align: 'right' }, { text: a, width: amt, align: 'right' }] })
  return [
    ...k.header(),
    ...(r.showNumber ? [text(`Bill No: ${view.rawNumber}`)] : []),
    ...(view.document.againstNumber ? [text(`Against: ${view.document.againstNumber}`)] : []),
    ...(r.showDate ? [text(`Date: ${view.dateText}`)] : []),
    ...r.customerLines.map(l => text(l)),
    rule,
    item('Item', 'Qty', 'Rate', 'Amount', true),
    rule,
    ...r.lines.map(l => item(l.name, l.quantity, amount(l.price), amount(l.amount))),
    rule,
    text(`Items: ${r.itemCount}`),
    ...k.beforeTotal(),
    k.total(),
    ...k.closing(),
  ]
}

function advancedLines(k: Kit): Line[] {
  const { view, r, narrow } = k
  const numbers = (q: string, p: string, d: string, g: string, a: string, bold = false): Line => ({ kind: 'row', bold, cells: [
    { text: q, width: narrow ? 5 : 8, align: 'right' }, { text: p, width: narrow ? 8 : 11, align: 'right' }, { text: d, width: narrow ? 6 : 9, align: 'right' },
    { text: g, width: narrow ? 5 : 7, align: 'right' }, { text: a, width: 0, align: 'right' }] })
  const summary = r.taxSummary
  const igst = summary.some(t => Number(t.igst) > 0)
  const cess = summary.reduce((s, t) => s + Number(t.cess), 0)
  const taxCol = narrow ? 8 : 12
  const taxRow = (rate: string, taxable: string, a: string, b: string, bold = false): Line => ({ kind: 'row', bold, cells: [
    { text: rate, width: narrow ? 6 : 8 }, { text: taxable, width: 0, align: 'right' }, { text: a, width: taxCol, align: 'right' },
    ...(igst ? [] : [{ text: b, width: taxCol, align: 'right' as const }])] })
  return [
    ...k.header(),
    ...(r.showNumber ? [text(`Invoice No: ${view.rawNumber}`)] : []),
    ...(view.document.againstNumber ? [text(`Against: ${view.document.againstNumber}`)] : []),
    ...(r.showDate ? [text(`Date: ${view.dateText}`)] : []),
    ...(r.hasGst ? [text(r.taxModeText)] : []),
    ...r.customerLines.map(l => text(l)),
    rule,
    text('Item', { bold: true }),
    numbers('Qty', 'Rate', 'Disc', 'GST', 'Amount', true),
    rule,
    ...r.lines.flatMap(l => [text(l.name, { bold: true }), numbers(l.quantity, amount(l.price), l.discount === null ? '-' : amount(l.discount), l.taxRate, amount(l.amount))]),
    rule,
    text(`Items: ${r.itemCount}`),
    ...k.beforeTotal(),
    k.total(),
    ...(summary.length ? [
      rule,
      text('Tax summary', { bold: true }),
      taxRow('Rate', 'Taxable', igst ? 'IGST' : 'CGST', 'SGST', true),
      ...summary.map(t => taxRow(t.rate, amount(t.taxable), amount(igst ? t.igst : t.cgst), amount(t.sgst))),
      ...(cess > 0 ? [k.pair('Cess', money(String(cess)))] : []),
      k.pair('Total tax', money(r.taxTotal), { bold: true }),
    ] : []),
    ...k.closing(),
  ]
}

function LineView({ line, view, columns }: { line: Line; view: InvoiceView; columns: number }) {
  switch (line.kind) {
    case 'rule': return <hr className="rcp-rule" />
    case 'gap': return <div className="rcp-gap" />
    case 'logo': return view.logo ? <img className="rcp-logo" src={view.logo} alt={`${view.shopName} logo`} /> : null
    case 'qr': return <div className="rcp-qr"><QRCodeSVG value={line.data} size={160} level="M" marginSize={0} role="img" aria-label="UPI QR code" /></div>
    case 'text': return <p className={`rcp-text ${line.align ?? 'left'}${line.bold ? ' strong' : ''}${line.large ? ' large' : ''}`}>{line.text}</p>
    case 'row': {
      const template = line.cells.map(c => (c.fit ? 'auto' : c.width === 0 ? 'minmax(0, 1fr)' : `${(c.width / columns) * 100}%`)).join(' ')
      return <div className={`rcp-row${line.bold ? ' strong' : ''}${line.large ? ' large' : ''}`} style={{ gridTemplateColumns: template } as CSSProperties}>
        {line.cells.map((c, i) => <span key={i} className={c.align ?? 'left'}>{c.text}</span>)}
      </div>
    }
  }
}

function LineReceipt({ view, lines, style }: { view: InvoiceView; lines: Line[]; style: string }) {
  const narrow = view.paper === '58mm'
  return <article className={`rcp rcp-${style} ${narrow ? 'rcp-58' : 'rcp-80'}`} aria-label="Invoice" data-design={`thermal-${style}`}>
    {lines.map((line, i) => <LineView key={i} line={line} view={view} columns={narrow ? 32 : 48} />)}
  </article>
}

export function CompactReceipt({ view }: { view: InvoiceView }) {
  return <LineReceipt view={view} style="compact" lines={compactLines(new Kit(view, view.paper === '58mm'))} />
}

export function AdvancedReceipt({ view }: { view: InvoiceView }) {
  return <LineReceipt view={view} style="advanced" lines={advancedLines(new Kit(view, view.paper === '58mm'))} />
}

export function ClassicReceipt({ view }: { view: InvoiceView }) {
  return <LineReceipt view={view} style="classic" lines={classicLines(new Kit(view, view.paper === '58mm'))} />
}

/** Storely's original receipt: shop header, name then 'qty x rate' and amount, tax lines,
 * total, payment and UPI QR, notes and footer. */
export function SimpleReceipt({ view }: { view: InvoiceView }) {
  const r = view.receipt
  const d = r.discount
  const discountLabel = d ? (d.amountOff ? `Discount (${formatMoney(d.amountOff)} off)` : d.percent ? `Discount (${Number(d.percent).toFixed(0)}%)` : 'Discount') : ''
  const signed = (v: string) => `${Number(v) < 0 ? '-' : '+'}${formatMoney(String(Math.abs(Number(v))))}`
  const pair = (label: string, value: string, bold = false) => <div className={`rcp-row${bold ? ' strong' : ''}`} style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}><span>{label}</span><span className="right">{value}</span></div>
  return <article className={`rcp rcp-simple ${view.paper === '58mm' ? 'rcp-58' : 'rcp-80'}`} aria-label="Invoice" data-design="thermal-simple">
    {view.copyLabel && <p className="rcp-text center strong">{view.copyLabel}</p>}
    <p className="rcp-text center strong large">{view.shopName}</p>
    {r.shopLines.map(l => <p key={l} className="rcp-text center">{l}</p>)}
    <hr className="rcp-rule" />
    <p className="rcp-text center strong">{r.title}</p>
    {view.voidLabel && <p className="rcp-text center strong rcp-void">{view.voidLabel}</p>}
    <p className="rcp-text">No: {view.rawNumber}</p>
    {view.document.againstNumber && <p className="rcp-text">Against: {view.document.againstNumber}</p>}
    <p className="rcp-text">{view.dateText}</p>
    {r.hasGst && <p className="rcp-text">{r.taxModeText}</p>}
    <p className="rcp-text">Customer: {r.customerName}</p>
    <hr className="rcp-rule" />
    {r.lines.map((l, i) => <div key={i}>
      <p className="rcp-text strong">{l.name}</p>
      {pair(`  ${l.quantity} ${l.unit} x ${formatMoney(l.price)}`, formatMoney(l.amount))}
      {l.discount && <p className="rcp-text small">  Disc: {formatMoney(l.discount)}</p>}
    </div>)}
    <hr className="rcp-rule" />
    {r.taxLines.map(l => <div key={l.label}>{pair(l.label, formatMoney(l.amount))}</div>)}
    {d && pair(discountLabel, `-${formatMoney(d.amount)}`)}
    {r.roundOff && pair('Round off', signed(r.roundOff))}
    <div className="rcp-row strong large" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}><span>TOTAL</span><span className="right">{formatMoney(r.total)}</span></div>
    {r.mrpSaved && <p className="rcp-text center strong">You saved {formatMoney(r.mrpSaved)} on MRP</p>}
    {r.paymentLines.map(l => <div key={l.label}>{pair(l.label, formatMoney(l.amount), l.bold)}</div>)}
    {r.upi && <><div className="rcp-qr"><QRCodeSVG value={r.upi.link} size={160} level="M" marginSize={0} role="img" aria-label="UPI QR code" /></div><p className="rcp-text center strong">Scan to pay {formatMoney(r.upi.amount)}</p></>}
    {view.notes && <p className="rcp-text">Notes: {view.notes}</p>}
    {view.termsText && <p className="rcp-text center small">{view.termsText}</p>}
    {view.footerText && <p className="rcp-text center">{view.footerText}</p>}
  </article>
}
