// Resolves an InvoiceView from a bill, the shop's invoice settings and the paper, following the
// phone's lib/invoice/invoice_view_builder.dart and builders/. Every figure is the server's:
// this only selects, labels, groups and formats them (exact BigInt paise; display only).
import { paymentMethod } from '../../../components/labels'
import { formatMoney, paiseToDecimal, toPaise } from '../../../lib/money'
import { stateLabel, stateName } from '../../../lib/states'
import { upiProblem } from '../../../lib/validate'
import { amountInWords } from '../../../lib/words'
import { imageSrc } from '../../../lib/images'
import type { BillDetail, InvoiceSettings } from '../../queries'
import type { Paper } from '../InvoiceDocument'
import { clampCopies, cleanThemeColor, pageDesign, thermalDesign } from '../designs'
import type {
  DocumentSpec, InvoiceColumn, InvoiceColumnKind, InvoiceField, InvoiceParty, InvoicePayment, InvoiceTable,
  InvoiceTaxTable, InvoiceTotalKind, InvoiceTotalLine, InvoiceTotalStyle, InvoiceView, ReceiptAmount, ReceiptView,
} from './types'

export type { InvoiceView } from './types'

/** Copy labels in print order (the GST rule for goods invoices). */
export const COPY_LABELS = ['ORIGINAL FOR RECIPIENT', 'DUPLICATE FOR TRANSPORTER', 'TRIPLICATE FOR SUPPLIER'] as const

export const COMPOSITION_LEGEND = 'Composition taxable person, not eligible to collect tax on supplies'

/** Invoice settings with the design fields (optional until every server sends them). */
export type DesignSettings = Omit<InvoiceSettings, 'invoice_template' | 'thermal_template' | 'theme_color' | 'print_copies' | 'copy_labels'> & {
  invoice_template?: string
  thermal_template?: string
  theme_color?: string | null
  print_copies?: number
  copy_labels?: boolean
}

export interface BuildOptions {
  /** Paper to draw for; default the saved paper. */
  paper?: Paper
  /** Copies (1 to 3); default the saved print_copies. */
  copies?: number
  /** One-off design overrides (Invoice options). */
  pageTemplate?: string
  thermalTemplate?: string
}

type Bill = BillDetail['bill']
type Item = BillDetail['items'][number]

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad2 = (n: number) => String(n).padStart(2, '0')

/** 'dd MMM yyyy, hh:mm a' (or 'dd MMM yy, …' when short), in local time. */
export function invoiceDate(value: string, short = false): string {
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value)
  if (Number.isNaN(date.getTime())) return value
  const h = date.getHours()
  const year = short ? pad2(date.getFullYear() % 100) : String(date.getFullYear())
  return `${pad2(date.getDate())} ${MONTHS[date.getMonth()]} ${year}, ${pad2(h % 12 || 12)}:${pad2(date.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`
}

/** Whole numbers plain, else two places ('5', '2.50'). */
export function percentText(value: number): string {
  return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2)
}

/** '18%', '2.50%', or '-' when there is no rate. */
export function taxRate(percent: number | null): string {
  return percent === null || !(percent > 0) ? '-' : `${percentText(percent)}%`
}

const receiptQuantity = (q: number) => (Number.isInteger(q) ? q.toFixed(0) : q.toFixed(3))
const clean = (value: string | null | undefined) => { const t = (value ?? '').trim().replace(/\s+/g, ' '); return t || null }
const cleanGstin = (value: string | null | undefined) => { const t = (value ?? '').trim().replace(/\s+/g, '').toUpperCase(); return t || null }
/** Street, "city - pincode" and state on one line, as the phone's ShopProfile.fullAddress. */
export function shopFullAddress(s: Pick<InvoiceSettings, 'shop_address' | 'shop_city' | 'shop_pincode' | 'shop_state_code'>): string | null {
  const pincode = (s.shop_pincode ?? '').replace(/[^0-9]/g, '') || null
  const cityPin = [clean(s.shop_city), pincode].filter(Boolean).join(' - ')
  const parts = [clean(s.shop_address), cityPin, stateName(s.shop_state_code)].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}
const cleanState = (value: string | null | undefined) => { const d = (value ?? '').replace(/[^0-9]/g, ''); return d ? d.padStart(2, '0').slice(0, 2) : null }
const stateText = (code: string) => stateLabel(code) ?? code

const paise = (value: string | null | undefined): bigint => toPaise(value ?? '0') ?? 0n
const decimal = (p: bigint) => paiseToDecimal(p)
/** Rupees for exact paise: '₹1,234.50', '-₹22.42'. */
export const rupees = (p: bigint) => formatMoney(decimal(p))
const abs = (p: bigint) => (p < 0n ? -p : p)
/** Half of a tax amount, rounded half away from zero (CGST; SGST takes the rest). */
const half = (p: bigint) => (p >= 0n ? (p + 1n) / 2n : -((-p + 1n) / 2n))
const sum = (values: bigint[]) => values.reduce((t, v) => t + v, 0n)
const num = (value: string | null | undefined) => { const n = Number(value ?? ''); return Number.isFinite(n) ? n : 0 }

/** One bill line with its figures in paise, already signed positive for a credit note. */
interface Line {
  item: Item
  name: string
  hsn: string | null
  quantity: number
  unit: string
  price: bigint
  subtotal: bigint
  taxableUnit: bigint
  taxable: bigint
  gst: bigint
  cess: bigint
  amount: bigint
  discount: bigint
  gstPercent: number | null
  cessPercent: number
  cgst: bigint
  sgst: bigint
  igst: bigint
  /** MRP per unit, when the line carries one (optional until the API sends it). */
  mrp: bigint | null
  /** What the customer saved against MRP on this line. */
  mrpSaving: bigint
}

function lines(items: Item[], sign: bigint): Line[] {
  // A credit note flips its line totals and quantities; per-unit figures print as they are
  // (positive whichever way a store keeps them).
  const unit = (value: string | null | undefined) => (sign < 0n ? abs(paise(value)) : paise(value))
  return items.map(item => {
    const gst = paise(item.line_gst) * sign
    const mrpText = (item as Item & { mrp?: string | null }).mrp
    const mrp = mrpText == null || mrpText === '' ? null : abs(paise(mrpText))
    const price = unit(item.selling_price)
    const quantity = sign < 0n ? Math.abs(num(item.quantity)) : num(item.quantity)
    const inter = unit(item.igst) > 0n
    return {
      item,
      name: item.product_name,
      hsn: clean(item.hsn_code),
      quantity,
      unit: (item.unit ?? '').trim(),
      price,
      subtotal: paise(item.subtotal) * sign,
      taxableUnit: unit(item.taxable_value),
      taxable: paise(item.line_taxable_value) * sign,
      gst,
      cess: paise(item.line_cess) * sign,
      amount: paise(item.amount) * sign,
      discount: abs(paise(item.discount_amount)),
      gstPercent: item.gst_percent == null ? null : num(item.gst_percent),
      cessPercent: num(item.cess_percent),
      // BillItem.totalCgst / totalSgst: CGST is half the line GST, SGST the rest.
      cgst: unit(item.cgst) > 0n ? half(gst) : 0n,
      sgst: unit(item.sgst) > 0n ? gst - (unit(item.cgst) > 0n ? half(gst) : 0n) : 0n,
      igst: inter ? gst : 0n,
      mrp,
      mrpSaving: mrp !== null && mrp > price ? BigInt(Math.round(Number(mrp - price) * quantity)) : 0n,
    }
  })
}

const quantityLabel = (l: Line) => `${Number.isInteger(l.quantity) ? l.quantity.toFixed(0) : l.quantity.toFixed(2)}${l.unit ? ` ${l.unit}` : ''}`

export function buildInvoiceView(detail: BillDetail, settings: DesignSettings, options: BuildOptions = {}): InvoiceView {
  const b = detail.bill as Bill & { notes?: string | null; customer_gst_trade_name?: string | null }
  const flag = (key: string) => settings.show[key] !== false
  const isCredit = b.document_type === 'credit_note'
  // A credit note is stored negative; print it with positive figures.
  const sign = isCredit && paise(b.total_amount) < 0n ? -1n : 1n
  const bm = (value: string | null | undefined) => paise(value) * sign
  const items = lines(detail.items, sign)

  const cgst = bm(b.cgst_amount), sgst = bm(b.sgst_amount), igst = bm(b.igst_amount), cess = bm(b.cess_amount)
  const subtotal = bm(b.subtotal_amount), discount = abs(paise(b.discount_amount)), taxable = bm(b.taxable_amount)
  const roundOff = bm(b.round_off_amount), total = bm(b.total_amount), paid = bm(b.paid_amount)
  // GST visibility follows the bill's own figures, not the shop's current registration.
  const hasGst = cgst > 0n || sgst > 0n || igst > 0n || cess > 0n || items.some(l => l.gst > 0n)
  const showGst = hasGst && flag('show_gst_breakdown')

  const scheme = settings.gst_scheme
  const document = documentSpec(b, settings, hasGst)
  // A device-local number (not yet synced) prints as 'Bill #id', as on the phone.
  const localId = (b as Bill & { id?: number | string | null }).id ?? ''
  const number = b.bill_number && !b.bill_number.startsWith('SHOP-LOCAL-') ? b.bill_number : `Bill #${localId}`
  const mrpSaved = document.showsMrpSaving ? sum(items.map(l => l.mrpSaving)) : 0n
  const reason = (b.cancel_reason ?? '').trim()
  const notes = (b.notes ?? '').trim()
  const terms = (settings.terms_text ?? '').trim()
  const footer = flag('show_footer_text') ? (settings.footer_text ?? '').trim() : ''
  const paper = options.paper ?? resolveSavedPaper(settings.paper_size)
  const copies = clampCopies(options.copies ?? settings.print_copies ?? 1)
  const labelled = settings.copy_labels !== false && copies > 1

  // ── Item columns ──
  const showHsn = flag('show_hsn_column') && (hasGst || items.some(l => l.hsn))
  const lineDiscount = flag('show_discount') && items.some(l => l.discount > 0n)
  const discountCell = (l: Line) => {
    if (l.discount <= 0n) return '-'
    const value = num(l.item.discount_value)
    return l.item.discount_mode === 'percent' && value > 0 ? `${rupees(l.discount)} (${percentText(value)}%)` : rupees(l.discount)
  }
  const columnDefs: [InvoiceColumnKind, string, (l: Line, n: number) => string, boolean][] = [
    ['serial', '#', (_, n) => String(n + 1), flag('show_item_serial_column')],
    ['item', 'Item', l => l.name, flag('show_item_name_column')],
    ['hsn', 'HSN', l => l.hsn ?? '-', showHsn],
    ['quantity', 'Qty', quantityLabel, flag('show_quantity_column')],
    ['mrp', 'MRP', l => (l.mrp === null ? '-' : rupees(l.mrp)), items.some(l => l.mrpSaving > 0n)],
    // GST layout: the taxable rate after discount; else the selling price.
    ['rate', 'Rate', l => rupees(showGst ? l.taxableUnit : l.price), flag('show_rate_column')],
    ['discount', 'Disc.', discountCell, lineDiscount],
    ['gstPercent', 'GST %', l => taxRate(l.gstPercent), showGst && flag('show_gst_percent_column')],
    ['gstAmount', 'GST', l => rupees(l.gst), showGst && flag('show_gst_amount_column')],
    // GST layout: after discount incl. tax; else before the bill discount.
    ['amount', 'Amount', l => rupees(showGst ? l.amount : l.subtotal), flag('show_amount_column')],
  ]
  const visible = columnDefs.filter(c => c[3])
  const columns: InvoiceColumn[] = visible.map(([kind, label]) => ({ kind, label }))
  const rows = items.map((l, n) => visible.map(c => c[2](l, n)))

  // ── Totals ──
  const line = (kind: InvoiceTotalKind, label: string, amount: bigint, style: InvoiceTotalStyle = 'normal'): InvoiceTotalLine =>
    ({ kind, label, amount: decimal(amount), text: rupees(amount), style })
  const discountLabel = documentDiscountLabel(b)
  const grand = flag('show_grand_total') ? line('grand', 'Grand total', total, 'grand') : null
  const round = roundOff !== 0n ? line('roundOff', 'Round off', roundOff) : null
  const totals: InvoiceTotalLine[] = !showGst
    ? [
        ...(flag('show_subtotal') ? [line('subtotal', 'Subtotal', subtotal)] : []),
        ...(flag('show_discount') && discount > 0n ? [line('discount', discountLabel, -discount)] : []),
        ...(round ? [round] : []),
        ...(grand ? [grand] : []),
      ]
    : [
        ...(flag('show_discount') && discount > 0n ? [line('discount', `${discountLabel} on ${rupees(subtotal)}`, -discount, 'muted')] : []),
        ...(flag('show_taxable_amount') ? [line('taxable', 'Taxable Amount', taxable)] : []),
        ...(flag('show_cgst_sgst_igst') && cgst > 0n ? [line('cgst', 'CGST', cgst)] : []),
        ...(flag('show_cgst_sgst_igst') && sgst > 0n ? [line('sgst', 'SGST', sgst)] : []),
        ...(flag('show_cgst_sgst_igst') && igst > 0n ? [line('igst', 'IGST', igst)] : []),
        ...(cess > 0n ? [line('cess', 'Cess', cess)] : []),
        ...(flag('show_gst_total') && cgst + sgst + igst > 0n ? [line('gstTotal', 'GST Total', cgst + sgst + igst)] : []),
        ...(round ? [round] : []),
        ...(grand ? [grand] : []),
      ]

  const seller = party('Seller / From', flag('show_shop_name'), [
    flag('show_shop_name') ? clean(settings.shop_name) ?? 'Storely' : null,
    flag('show_shop_address') ? clean(shopFullAddress(settings)) : null,
    flag('show_shop_phone') && clean(settings.shop_phone) ? `Phone: ${clean(settings.shop_phone)}` : null,
    flag('show_shop_email') && clean(settings.shop_email) ? `Email: ${clean(settings.shop_email)}` : null,
    flag('show_shop_gstin') && cleanGstin(settings.shop_gstin) ? `GSTIN: ${cleanGstin(settings.shop_gstin)}` : null,
    flag('show_shop_gstin') && clean(settings.shop_pan) ? `PAN: ${clean(settings.shop_pan)}` : null,
  ])

  const upiId = (settings.upi_id ?? '').trim()
  const live = !b.cancelled
  const balance = live ? bm(b.balance_due) : 0n
  const upiOk = !!upiId && upiProblem(upiId) === null
  const upiLink = (amount: bigint) => upiPaymentLink(upiId, settings.shop_name ?? '', decimal(amount), `Bill ${number}`, b.bill_number)

  const view: InvoiceView = {
    document,
    paper,
    style: {
      pageTemplateId: pageDesign(options.pageTemplate ?? settings.invoice_template).id,
      thermalTemplateId: thermalDesign(options.thermalTemplate ?? settings.thermal_template).id,
      accentColor: cleanThemeColor(settings.theme_color),
    },
    number,
    rawNumber: b.bill_number,
    dateText: invoiceDate(b.created_at),
    dateTextShort: invoiceDate(b.created_at, true),
    shopName: clean(settings.shop_name) ?? 'Storely',
    showTitle: flag('show_invoice_title'),
    logo: flag('show_shop_logo') ? imageSrc(settings.shop_logo) : null,
    signature: settings.show.show_digital_signature === true ? imageSrc(settings.digital_signature) : null,
    seller,
    buyer: buyerParty(b, flag),
    consignee: consigneeParty(b, flag),
    meta: metaFields(b, settings, flag, document, number, hasGst),
    voidLabel: b.cancelled ? (reason ? `VOID · ${reason}` : 'VOID') : null,
    columns,
    rows,
    totals,
    mrpSavingText: mrpSaved > 0n ? `You saved ${rupees(mrpSaved)} on MRP` : null,
    amountInWords: flag('show_amount_in_words') ? amountInWords(decimal(abs(total))) : null,
    hsnSummary: hasGst && flag('show_gst_breakdown') && flag('show_hsn_summary') ? hsnSummary(items) : null,
    taxTable: showGst ? taxTable(b, items, flag) : null,
    payment: document.showsBalance
      ? {
          lines: live && flag('show_payment_details')
            ? [
                { label: 'Paid', value: paid > 0n ? `${rupees(paid)} (${paymentMethod(b.payment_method)})` : rupees(0n), bold: false },
                { label: 'Balance due', value: rupees(balance), bold: balance > 0n },
              ]
            : [],
          bankDetails: (settings.bank_details ?? '').trim() || null,
          upi: live && flag('show_upi_qr') && balance > 0n && upiOk
            ? { upiId, link: upiLink(balance), amount: decimal(balance), caption: `Scan to pay ${rupees(balance)}` }
            : null,
        }
      : settlement(b, paid),
    notes: notes || null,
    termsText: terms || null,
    footerText: footer || null,
    receipt: receiptView(),
    copies: Array.from({ length: copies }, (_, i) => (labelled ? COPY_LABELS[i]! : null)),
    copyLabel: null,
  }
  return view

  function receiptView(): ReceiptView {
    const totalsGst = cgst + sgst + igst + cess > 0n
    const hasDiscount = discount > 0n
    const added = total - roundOff - (subtotal - discount)
    const showQr = live && document.showsBalance && flag('show_upi_qr') && bm(b.balance_due) > 0n && upiOk
    const shopPhone = clean(settings.shop_phone)
    const shopGstin = cleanGstin(settings.shop_gstin)
    const taxLines: ReceiptAmount[] = totalsGst
      ? [
          { label: 'Taxable', amount: decimal(taxable), bold: false },
          ...([['CGST', cgst], ['SGST', sgst], ['IGST', igst], ['Cess', cess]] as const)
            .filter(([, v]) => v > 0n).map(([label, v]) => ({ label, amount: decimal(v), bold: false })),
        ]
      : [{ label: 'Subtotal', amount: decimal(subtotal), bold: false }]
    const byRate = new Map<number, Line[]>()
    for (const l of items) if (l.gst > 0n || l.cess > 0n) byRate.set(l.gstPercent ?? 0, [...(byRate.get(l.gstPercent ?? 0) ?? []), l])
    const customerName = clean(b.customer_name), customerPhone = clean(b.customer_phone), customerGstin = cleanGstin(b.customer_gstin)
    return {
      hasGst: totalsGst,
      title: document.type === 'creditNote' ? document.title : titleFor(settings, totalsGst, scheme),
      shopLines: [shopFullAddress(settings), settings.shop_phone ? `Ph: ${settings.shop_phone}` : null, settings.shop_gstin ? `GSTIN: ${settings.shop_gstin}` : null]
        .filter((v): v is string => !!v && !!v.trim()),
      customerName: b.customer_name ?? '',
      taxModeText: taxModeText(b),
      voidReason: b.cancelled ? reason : null,
      lines: items.map(l => ({
        name: l.name,
        quantity: receiptQuantity(l.quantity),
        unit: l.unit,
        price: decimal(l.price),
        amount: decimal(totalsGst ? l.amount : l.subtotal),
        discount: flag('show_discount') && l.discount > 0n ? decimal(l.discount) : null,
        taxRate: totalsGst && l.gst > 0n ? taxRate(l.gstPercent) : '-',
      })),
      taxLines,
      discount: hasDiscount
        ? {
            amount: decimal(discount),
            amountOff: b.discount_mode === 'amount' && num(b.discount_value) > 0 ? decimal(abs(paise(b.discount_value))) : null,
            percent: num(b.discount_percent) > 0 ? num(b.discount_percent).toFixed(2) : null,
          }
        : null,
      roundOff: roundOff !== 0n ? decimal(roundOff) : null,
      total: decimal(total),
      mrpSaved: mrpSaved > 0n ? decimal(mrpSaved) : null,
      paymentLines: !document.showsBalance
        ? [{ label: b.payment_method === 'credit_note' ? 'Adjusted' : 'Refunded', amount: decimal(paid), bold: false }]
        : live && flag('show_payment_details')
          ? [{ label: 'Paid', amount: decimal(paid), bold: false }, ...(bm(b.balance_due) > 0n ? [{ label: 'Balance due', amount: decimal(bm(b.balance_due)), bold: true }] : [])]
          : [],
      upi: showQr ? { upiId, amount: decimal(bm(b.balance_due)), link: upiPaymentLink(upiId, settings.shop_name ?? '', decimal(bm(b.balance_due)), `Bill ${b.bill_number}`, b.bill_number) } : null,
      itemCount: items.length,
      showShopName: flag('show_shop_name'),
      visibleShopLines: [
        flag('show_shop_address') ? clean(shopFullAddress(settings)) : null,
        flag('show_shop_phone') && shopPhone ? `Ph: ${shopPhone}` : null,
        flag('show_shop_gstin') && shopGstin ? `GSTIN: ${shopGstin}` : null,
      ].filter((v): v is string => !!v),
      customerLines: [
        flag('show_customer_name') && customerName ? `Customer: ${customerName}` : null,
        flag('show_customer_phone') && customerPhone ? `Ph: ${customerPhone}` : null,
        flag('show_customer_gstin') && customerGstin ? `GSTIN: ${customerGstin}` : null,
      ].filter((v): v is string => !!v),
      showNumber: flag('show_invoice_number'),
      showDate: flag('show_invoice_date'),
      showTaxBreakdown: totalsGst && flag('show_gst_breakdown'),
      subtotal: flag('show_subtotal') ? decimal(subtotal) : null,
      totalDiscount: flag('show_discount') && hasDiscount ? decimal(discount) : null,
      taxAdded: abs(added) > 0n ? decimal(added) : null,
      taxTotal: decimal(cgst + sgst + igst + cess),
      taxSummary: totalsGst && flag('show_gst_breakdown')
        ? [...byRate.keys()].sort((x, y) => x - y).map(rate => {
            const group = byRate.get(rate)!
            const of = (pick: (l: Line) => bigint) => decimal(sum(group.map(pick)))
            return { rate: taxRate(rate), taxable: of(l => l.taxable), cgst: of(l => l.cgst), sgst: of(l => l.sgst), igst: of(l => l.igst), cess: of(l => l.cess) }
          })
        : [],
    }
  }
}

/** The view as copy [label] (printed small at the top right of that copy). */
export function forCopy(view: InvoiceView, label: string | null): InvoiceView {
  return { ...view, copyLabel: label }
}

/** The grand total line, when shown. */
export function grandTotal(view: InvoiceView): InvoiceTotalLine | null {
  return view.totals.find(t => t.style === 'grand') ?? null
}

function resolveSavedPaper(value: string | null | undefined): Paper {
  const v = (value ?? '').trim().toLowerCase()
  return v === 'a5' ? 'A5' : v === '80mm' ? '80mm' : v === '58mm' ? '58mm' : 'A4'
}

/** BillSettings.documentTitle: custom title, else TAX INVOICE with GST, BILL unregistered, else BILL OF SUPPLY. */
function titleFor(settings: DesignSettings, hasGst: boolean, scheme: string): string {
  const custom = (settings.invoice_title ?? '').trim().toUpperCase()
  if (custom && custom !== 'TAX INVOICE') return custom
  if (hasGst) return 'TAX INVOICE'
  return scheme === 'unregistered' ? 'BILL' : 'BILL OF SUPPLY'
}

function documentSpec(b: Bill, settings: DesignSettings, hasGst: boolean): DocumentSpec {
  if (b.document_type === 'credit_note') {
    return { type: 'creditNote', title: 'CREDIT NOTE', numberLabel: 'Credit Note No', legend: null, againstNumber: b.original_bill_number ?? null, showsBalance: false, showsMrpSaving: false }
  }
  const scheme = settings.gst_scheme
  return {
    type: !hasGst && scheme !== 'unregistered' ? 'billOfSupply' : 'invoice',
    title: titleFor(settings, hasGst, scheme),
    numberLabel: 'Invoice No',
    legend: scheme === 'composition' && !hasGst ? COMPOSITION_LEGEND : null,
    againstNumber: null,
    showsBalance: true,
    showsMrpSaving: true,
  }
}

function party(heading: string, hasName: boolean, raw: (string | null)[]): InvoiceParty | null {
  // A switched-off name leaves no null in front, so the first line is the name only when shown.
  const named = hasName && raw[0] != null
  const lines = raw.map(l => (l ?? '').trim()).filter(Boolean)
  if (!lines.length) return null
  return { heading, lines, name: named ? lines[0]! : null, details: named ? lines.slice(1) : lines }
}

function isB2b(b: Bill): boolean {
  return b.bill_type === 'b2b' || cleanGstin(b.customer_gstin) !== null
}

function buyerParty(b: Bill & { customer_gst_trade_name?: string | null }, flag: (k: string) => boolean): InvoiceParty | null {
  const customerName = clean(b.customer_name) ?? 'Walk-in Customer'
  const legal = clean(b.customer_gst_legal_name)
  const trade = clean(b.customer_gst_trade_name)
  const gstin = cleanGstin(b.customer_gstin)
  const address = clean(b.customer_address_snapshot)
  const phone = clean(b.customer_phone)
  const state = cleanState(b.place_of_supply_state_code ?? gstin)
  const b2b = isB2b(b)
  const display = b2b ? legal ?? trade ?? customerName : customerName
  return party('Buyer / Bill To', flag('show_customer_name'), [
    flag('show_customer_name') ? display : null,
    flag('show_customer_trade_name') && b2b && trade && trade !== display ? `Trade Name: ${trade}` : null,
    flag('show_customer_legal_name') && b2b && legal && legal !== display ? `Legal Name: ${legal}` : null,
    flag('show_customer_name') && b2b && customerName !== display ? `Contact: ${customerName}` : null,
    flag('show_customer_gstin') && b2b && gstin ? `GSTIN: ${gstin}` : null,
    phone && flag('show_customer_phone') ? `Phone: ${phone}` : null,
    address && flag('show_customer_address') ? `Address: ${address}` : null,
    flag('show_customer_place_of_supply') && b2b && state ? `Place of Supply: ${stateText(state)}` : null,
  ])
}

/** Ship-to block for a B2B bill (bills hold no separate delivery address yet). */
function consigneeParty(b: Bill & { customer_gst_trade_name?: string | null }, flag: (k: string) => boolean): InvoiceParty | null {
  if (!isB2b(b)) return null
  const gstin = cleanGstin(b.customer_gstin)
  const name = clean(b.customer_gst_legal_name) ?? clean(b.customer_gst_trade_name) ?? clean(b.customer_name) ?? 'Walk-in Customer'
  const address = clean(b.customer_address_snapshot)
  const state = cleanState(b.place_of_supply_state_code ?? gstin)
  return party('Ship To / Consignee', flag('show_customer_name'), [
    flag('show_customer_name') ? name : null,
    address && flag('show_customer_address') ? address : null,
    flag('show_customer_gstin') && gstin ? `GSTIN: ${gstin}` : null,
    flag('show_customer_place_of_supply') && state ? `State: ${stateText(state)}` : null,
  ])
}

export function taxModeText(b: Bill): string {
  return b.tax_mode === 'exclusive' ? 'Prices excl. GST' : 'Prices incl. GST'
}

function metaFields(b: Bill, settings: DesignSettings, flag: (k: string) => boolean, document: DocumentSpec, number: string, hasGst: boolean): InvoiceField[] {
  const shopState = cleanState(settings.shop_gstin)
  // A counter (B2C) sale is supplied in the shop's own state.
  const supplyState = cleanState(b.place_of_supply_state_code ?? b.customer_gstin) ?? shopState
  const supplyType = !shopState || !supplyState ? null : shopState === supplyState ? 'Intra-state' : 'Inter-state'
  const out: InvoiceField[] = []
  if (flag('show_invoice_number')) out.push({ kind: 'number', label: document.numberLabel, value: number })
  if (document.againstNumber) out.push({ kind: 'againstInvoice', label: 'Against Invoice', value: document.againstNumber })
  if (flag('show_invoice_date')) out.push({ kind: 'date', label: 'Date', value: invoiceDate(b.created_at) })
  if (flag('show_invoice_place_of_supply')) out.push({ kind: 'placeOfSupply', label: 'Place of Supply', value: supplyState ? stateText(supplyState) : '-' })
  if (flag('show_invoice_supply_type')) out.push({ kind: 'supplyType', label: 'Supply Type', value: supplyType ?? '-' })
  if (hasGst) out.push({ kind: 'taxMode', label: 'Tax Mode', value: taxModeText(b) })
  return out
}

/** 'Discount (₹100.00 off)', 'Discount (5%)' or 'Discount'. */
function documentDiscountLabel(b: Bill): string {
  if (b.discount_mode === 'amount' && num(b.discount_value) > 0) return `Discount (${rupees(abs(paise(b.discount_value)))} off)`
  const pct = num(b.discount_value) > 0 ? num(b.discount_value) : num(b.discount_percent)
  return pct > 0 ? `Discount (${percentText(pct)}%)` : 'Discount'
}

/** HSN-wise tax summary (GSTR-1 table 12), one row per HSN and rate, sorted by HSN. */
function hsnSummary(items: Line[]): InvoiceTable {
  const groups = new Map<string, { hsn: string; rate: number; taxable: bigint; intra: bigint; igst: bigint; cess: bigint }>()
  for (const l of items) {
    const hsn = l.hsn ?? '-'
    const rate = l.gstPercent ?? 0
    const key = `${hsn}|${rate}`
    const row = groups.get(key) ?? { hsn, rate, taxable: 0n, intra: 0n, igst: 0n, cess: 0n }
    row.taxable += l.taxable
    row.cess += l.cess
    if (l.igst > 0n) row.igst += l.igst
    else row.intra += l.gst
    groups.set(key, row)
  }
  const rows = [...groups.values()].sort((a, b) => (a.hsn < b.hsn ? -1 : a.hsn > b.hsn ? 1 : 0))
  const hasIgst = rows.some(r => r.igst > 0n)
  const hasCess = rows.some(r => r.cess > 0n)
  return {
    headers: ['HSN/SAC', 'Taxable', 'Rate', ...(hasIgst ? ['IGST'] : ['CGST', 'SGST']), ...(hasCess ? ['Cess'] : []), 'Total Tax'],
    rows: rows.map(r => {
      // Split once per row (not per line) so CGST and SGST stay equal.
      const c = half(r.intra), s = r.intra - half(r.intra)
      return [r.hsn, rupees(r.taxable), taxRate(r.rate), ...(hasIgst ? [rupees(r.igst)] : [rupees(c), rupees(s)]), ...(hasCess ? [rupees(r.cess)] : []), rupees(c + s + r.igst + r.cess)]
    }),
  }
}

/** The full GST item table. Rate is the pre-tax unit price before any discount, and Disc. is that
 * gross value minus the taxable value, so Rate × Qty − Disc. = Taxable on every line. */
function taxTable(b: Bill, items: Line[], flag: (k: string) => boolean): InvoiceTaxTable {
  const gross = items.map(l => {
    const mode = l.item.tax_mode ?? b.tax_mode
    const taxed = l.gst > 0n || l.cess > 0n
    const pct = (taxed ? l.gstPercent ?? 0 : 0) + (l.cess > 0n ? l.cessPercent : 0)
    const value = mode === 'exclusive' || pct <= 0 ? l.subtotal : BigInt(Math.round(Number(l.subtotal) / (1 + pct / 100)))
    const off = value - l.taxable
    return { value, discount: off > 0n ? off : 0n }
  })
  const hasIgst = items.some(l => l.igst > 0n)
  const hasIntra = items.some(l => l.cgst > 0n || l.sgst > 0n)
  const hasCess = items.some(l => l.cess > 0n)
  const showDiscount = flag('show_discount') && gross.some(g => g.discount > 0n)
  const showRates = flag('show_gst_percent_column')
  const showTax = flag('show_gst_amount_column')
  const total = (pick: (l: Line) => bigint) => rupees(sum(items.map(pick)))
  type Col = [InvoiceColumnKind, string, (l: Line, i: number) => string, ((l: Line) => string | null) | null, () => string]
  const none = () => ''
  const cols: Col[] = []
  if (flag('show_item_serial_column')) cols.push(['serial', '#', (_, i) => String(i + 1), null, none])
  if (flag('show_item_name_column')) cols.push(['item', 'Item', l => l.name, null, () => 'Total'])
  if (flag('show_hsn_column')) cols.push(['hsn', 'HSN/SAC', l => l.hsn ?? '-', null, none])
  if (flag('show_quantity_column')) {
    cols.push(['quantity', 'Qty', l => receiptQuantity(l.quantity), null, none])
    cols.push(['unit', 'Unit', l => l.unit, null, none])
  }
  if (flag('show_rate_column')) cols.push(['rate', 'Rate', (l, i) => (l.quantity === 0 ? rupees(0n) : formatMoney(String(Number(gross[i]!.value) / 100 / l.quantity))), null, none])
  if (showDiscount) cols.push(['discount', 'Disc.', (_, i) => (gross[i]!.discount > 0n ? rupees(gross[i]!.discount) : '-'), null, () => rupees(sum(gross.map(g => g.discount)))])
  cols.push(['taxable', 'Taxable', l => rupees(l.taxable), null, () => total(l => l.taxable)])
  const halfRate = (l: Line) => (showRates && l.cgst > 0n ? taxRate((l.gstPercent ?? 0) / 2) : null)
  if (showTax && hasIntra) {
    cols.push(['cgst', 'CGST', l => rupees(l.cgst), halfRate, () => total(l => l.cgst)])
    cols.push(['sgst', 'SGST', l => rupees(l.sgst), halfRate, () => total(l => l.sgst)])
  }
  if (showTax && hasIgst) cols.push(['igst', 'IGST', l => rupees(l.igst), l => (showRates && l.igst > 0n ? taxRate(l.gstPercent) : null), () => total(l => l.igst)])
  if (hasCess) cols.push(['cess', 'Cess', l => rupees(l.cess), l => (showRates && l.cessPercent > 0 ? taxRate(l.cessPercent) : null), () => total(l => l.cess)])
  if (flag('show_amount_column')) cols.push(['amount', 'Amount', l => rupees(l.amount), null, () => total(l => l.amount)])
  return {
    columns: cols.map(([kind, label]) => ({ kind, label })),
    rows: items.map((l, i) => cols.map(c => c[2](l, i))),
    rates: items.map(l => cols.map(c => (c[3] ? c[3](l) : null))),
    totals: cols.map(c => c[4]()),
  }
}

function settlement(b: Bill, paid: bigint): InvoicePayment {
  const adjusted = b.payment_method === 'credit_note'
  const value = paid <= 0n ? rupees(0n)
    : adjusted ? `${rupees(paid)} against ${b.original_bill_number ?? 'the invoice'}`
    : `${rupees(paid)} (${paymentMethod(b.payment_method)})`
  const reason = (b.cancel_reason ?? '').trim()
  return {
    lines: [{ label: adjusted ? 'Adjusted' : 'Refunded', value, bold: false }, ...(reason ? [{ label: 'Reason', value: reason, bold: false }] : [])],
    bankDetails: null,
    upi: null,
  }
}

/** Upi.paymentLink: every value URL-encoded, amount to 2 places. */
export function upiPaymentLink(upiId: string, payee: string, amount: string, note: string, reference: string): string {
  const params: [string, string][] = [['pa', upiId.trim()], ['pn', payee.trim() || upiId.trim()], ['am', Number(amount).toFixed(2)], ['cu', 'INR']]
  if (note.trim()) params.push(['tn', note.trim()])
  if (reference.trim()) params.push(['tr', reference.trim()])
  return `upi://pay?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`
}
