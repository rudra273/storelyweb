// The web builder against the shared invoice view vectors (Storely/docs/invoice_view_vectors.json,
// copied to ./fixtures). Inputs are stored rows; they are shaped the way the API's BillDetail and
// invoice-settings responses carry them, then the resolved view is compared section by section.
import { describe, expect, test } from 'vitest'
import vectors from './fixtures/invoice_view_vectors.json'
import { buildInvoiceView, type DesignSettings } from './buildInvoiceView'
import type { InvoiceParty, InvoiceView } from './types'
import type { BillDetail } from '../../queries'
import type { Paper } from '../InvoiceDocument'

type Row = Record<string, unknown>
const n = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0))
/** Money rounding half away from zero, on floats the way the phone's ExactDecimal ends up. */
const r2 = (v: number) => Math.sign(v) * Math.round(Math.abs(v) * 100 + 1e-7) / 100
const money = (v: number) => r2(v).toFixed(2)
const text = (v: unknown) => (v == null ? null : typeof v === 'number' ? String(v) : String(v))

/** One bill_items row as the API's BillLine (line totals per BillItem's getters). */
function line(i: Row, billTaxMode: string) {
  const qty = n(i.quantity)
  const taxableUnit = n(i.taxable_value_snapshot), gstUnit = n(i.gst_snapshot), cessUnit = n(i.cess_amount_snapshot)
  void billTaxMode
  const amount = r2((taxableUnit + gstUnit + cessUnit) * qty)
  const taxable = r2(taxableUnit * qty)
  const cess = cessUnit === 0 ? 0 : gstUnit === 0 ? r2(amount - taxable) : r2(cessUnit * qty)
  const gst = r2(amount - taxable - cess)
  return {
    uuid: String(i.uuid ?? ''), product_uuid: null, product_name: String(i.product_name), hsn_code: text(i.hsn_code_snapshot), unit: text(i.unit_name),
    quantity: String(qty), selling_price: money(n(i.selling_price_snapshot)), subtotal: money(n(i.subtotal)), taxable_value: String(taxableUnit), gst: String(gstUnit),
    gst_percent: i.gst_percent_snapshot == null ? null : String(i.gst_percent_snapshot), cgst: String(i.cgst_amount_snapshot ?? 0), sgst: String(i.sgst_amount_snapshot ?? 0), igst: String(i.igst_amount_snapshot ?? 0),
    cess: String(cessUnit), cess_percent: String(i.cess_percent_snapshot ?? 0), line_cess: money(cess), line_gst: money(gst), line_taxable_value: money(taxable), amount: money(amount),
    discount_mode: String(i.discount_mode ?? 'percent'), discount_value: String(i.discount_value ?? 0), discount_amount: money(n(i.discount_amount)), tax_mode: text(i.tax_mode),
    tax_type: String(i.tax_type_snapshot ?? 'taxable'), item_type: 'product', original_item_uuid: null, mrp: i.mrp_snapshot == null ? null : money(n(i.mrp_snapshot)),
  }
}

function detail(input: Row): BillDetail {
  const b = input.bill as Row
  const moneyKeys = ['subtotal_amount', 'discount_amount', 'taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'cess_amount', 'round_off_amount', 'total_amount', 'paid_amount', 'balance_due']
  const bill: Row = { ...b, cancelled: !!b.cancelled_at || b.lifecycle_status === 'cancelled' || b.lifecycle_status === 'voided' }
  for (const k of moneyKeys) bill[k] = money(n(b[k]))
  for (const k of ['discount_value', 'discount_percent']) bill[k] = String(b[k] ?? 0)
  return { bill, items: (input.items as Row[]).map(i => line(i, String(b.tax_mode))), payments: [], credit_notes: [], history: [] } as unknown as BillDetail
}

function settings(input: Row): DesignSettings {
  const s = input.settings as Row
  const shop = input.shop as Row | null
  const show = Object.fromEntries(Object.entries(s).filter(([k]) => k.startsWith('show_')).map(([k, v]) => [k, v === 1 || v === true]))
  return {
    revision: 's1:1', shop_name: (shop?.name as string) ?? '', shop_phone: text(shop?.phone), shop_email: text(shop?.email), shop_gstin: text(shop?.gstin), shop_address: text(shop?.address),
    shop_city: text(shop?.city), shop_state_code: text(shop?.state_code), shop_pincode: text(shop?.pincode), shop_pan: text(shop?.pan),
    shop_business_types: [], shop_tds_enabled: false, shop_tcs_enabled: false, shop_extra_details: [],
    gst_registered: input.gst_scheme === 'regular', gst_scheme: (input.gst_scheme as 'regular') ?? 'unregistered', invoice_title: String(s.invoice_title ?? 'TAX INVOICE'),
    footer_text: String(s.footer_text ?? 'Thank you for your business.'), paper_size: String(s.paper_size ?? 'a4'), upi_id: text(s.upi_id), terms_text: text(s.terms_text),
    bank_details: text(s.bank_details), round_off_total: true, default_gst_percent: '18', low_stock_threshold: '5', default_tax_mode: 'inclusive', round_off_mode: 'nearest',
    round_off_increment: '1.00', series_name: 'Default', format_template: 'INV/{FY}/{SEQ}', sequence_padding: 4, reset_period: 'financial_year', next_sequence: 1, next_bill_number_preview: '',
    shop_logo: text(s.shop_logo_base64), digital_signature: text(s.digital_signature_base64), show,
    invoice_template: text(s.invoice_template) ?? undefined, thermal_template: text(s.thermal_template) ?? undefined, theme_color: text(s.theme_color),
    print_copies: s.print_copies == null ? undefined : n(s.print_copies), copy_labels: s.copy_labels == null ? undefined : s.copy_labels === 1 || s.copy_labels === true,
  }
}

const snake = (s: string) => s.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)
const party = (p: InvoiceParty | null) => (p ? { heading: p.heading, lines: p.lines, has_name: p.name !== null } : null)

/** The web view in the contract's JSON shape. */
function contract(v: InvoiceView) {
  const r = v.receipt
  return {
    document: { type: snake(v.document.type), title: v.document.title, number_label: v.document.numberLabel, legend: v.document.legend, against_number: v.document.againstNumber, shows_balance: v.document.showsBalance, shows_mrp_saving: v.document.showsMrpSaving },
    paper: v.paper.toLowerCase(),
    style: { page_template: v.style.pageTemplateId, thermal_template: v.style.thermalTemplateId, theme_color: v.style.accentColor },
    number: v.number, raw_number: v.rawNumber, date_text: v.dateText, date_text_short: v.dateTextShort, shop_name: v.shopName,
    show_title: v.showTitle, has_logo: v.logo !== null, has_signature: v.signature !== null,
    seller: party(v.seller), buyer: party(v.buyer), consignee: party(v.consignee),
    meta: v.meta.map(f => ({ kind: snake(f.kind), label: f.label, value: f.value })),
    void_label: v.voidLabel,
    columns: v.columns.map(c => ({ kind: snake(c.kind), label: c.label })),
    rows: v.rows,
    totals: v.totals.map(t => ({ kind: snake(t.kind), label: t.label, amount: t.amount, text: t.text, style: t.style })),
    mrp_saving_text: v.mrpSavingText, amount_in_words: v.amountInWords, hsn_summary: v.hsnSummary,
    tax_table: v.taxTable && { ...v.taxTable, columns: v.taxTable.columns.map(c => ({ kind: snake(c.kind), label: c.label })) },
    payment: { lines: v.payment.lines, bank_details: v.payment.bankDetails, upi: v.payment.upi && { upi_id: v.payment.upi.upiId, link: v.payment.upi.link, amount: v.payment.upi.amount, caption: v.payment.upi.caption } },
    notes: v.notes, terms_text: v.termsText, footer_text: v.footerText, copies: v.copies,
    receipt: {
      has_gst: r.hasGst, title: r.title, shop_lines: r.shopLines, customer_name: r.customerName, tax_mode_text: r.taxModeText, void_reason: r.voidReason,
      lines: r.lines.map(l => ({ name: l.name, quantity: l.quantity, unit: l.unit, price: l.price, amount: l.amount, discount: l.discount, tax_rate: l.taxRate })),
      tax_lines: r.taxLines, discount: r.discount && { amount: r.discount.amount, amount_off: r.discount.amountOff, percent: r.discount.percent },
      round_off: r.roundOff, total: r.total, mrp_saved: r.mrpSaved, payment_lines: r.paymentLines, upi: r.upi && { upi_id: r.upi.upiId, link: r.upi.link, amount: r.upi.amount },
      item_count: r.itemCount, show_shop_name: r.showShopName, visible_shop_lines: r.visibleShopLines, customer_lines: r.customerLines, show_number: r.showNumber, show_date: r.showDate,
      show_tax_breakdown: r.showTaxBreakdown, subtotal: r.subtotal, total_discount: r.totalDiscount, tax_added: r.taxAdded, tax_total: r.taxTotal, tax_summary: r.taxSummary,
    },
  }
}

const PAPER: Record<string, Paper> = { a4: 'A4', a5: 'A5', '80mm': '80mm', '58mm': '58mm' }

describe('InvoiceView matches the shared vectors', () => {
  for (const vector of vectors.vectors as unknown as { name: string; input: Row; expected: Record<string, unknown> }[]) {
    test(vector.name, () => {
      const input = vector.input
      const view = buildInvoiceView(detail(input), settings(input), {
        paper: input.paper ? PAPER[String(input.paper)] : undefined,
        copies: input.copies == null ? undefined : n(input.copies),
      })
      const got = contract(view) as Record<string, unknown>
      for (const key of Object.keys(vector.expected)) expect({ [key]: got[key] }).toEqual({ [key]: vector.expected[key] })
    })
  }
})
