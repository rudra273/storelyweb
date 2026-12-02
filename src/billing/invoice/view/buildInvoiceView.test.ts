import { describe, expect, test } from 'vitest'
import { buildInvoiceView, COPY_LABELS, forCopy, invoiceDate, taxRate, upiPaymentLink, type DesignSettings } from './buildInvoiceView'
import { sampleBill } from '../settings/sampleBill'
import { tones } from '../designs'
import type { BillDetail } from '../../queries'

const SHOW = Object.fromEntries(['show_invoice_title', 'show_hsn_column', 'show_gst_breakdown', 'show_hsn_summary'].map(k => [k, true]))
const settings = (over: Partial<DesignSettings> = {}): DesignSettings => ({
  revision: 's1:1', shop_name: 'Acme Traders', shop_phone: '9876543210', shop_email: null, shop_gstin: '27AAAAA0000A1Z5', shop_address: 'MG Road, Pune',
  gst_registered: true, gst_scheme: 'regular', invoice_title: 'TAX INVOICE', footer_text: 'Thank you.', paper_size: 'a4', upi_id: 'acme@okaxis',
  terms_text: null, bank_details: null, round_off_total: true, default_gst_percent: '18', low_stock_threshold: '5', default_tax_mode: 'inclusive',
  round_off_mode: 'nearest', round_off_increment: '1.00', series_name: 'Default', format_template: 'INV/{FY}/{SEQ}', sequence_padding: 4,
  reset_period: 'financial_year', next_sequence: 1, next_bill_number_preview: '', show: SHOW, ...over,
}) as DesignSettings

describe('buildInvoiceView', () => {
  test('a GST bill gets the tax table, CGST/SGST totals and HSN summary', () => {
    const v = buildInvoiceView(sampleBill(true), settings())
    expect(v.document).toMatchObject({ type: 'invoice', title: 'TAX INVOICE', numberLabel: 'Invoice No' })
    expect(v.columns.map(c => c.kind)).toEqual(['serial', 'item', 'hsn', 'quantity', 'rate', 'gstPercent', 'gstAmount', 'amount'])
    expect(v.rows[0]).toEqual(['1', 'Basmati Rice 1 kg', '1006', '2 pkt', '₹100.00', '5%', '₹10.00', '₹210.00'])
    expect(v.taxTable?.columns.map(c => c.kind)).toEqual(['serial', 'item', 'hsn', 'quantity', 'unit', 'rate', 'taxable', 'cgst', 'sgst', 'amount'])
    expect(v.taxTable?.rates[1]).toContain('9%')
    expect(v.totals.map(t => [t.kind, t.text])).toEqual([['taxable', '₹300.00'], ['cgst', '₹14.00'], ['sgst', '₹14.00'], ['gstTotal', '₹28.00'], ['grand', '₹328.00']])
    expect(v.hsnSummary?.headers).toEqual(['HSN/SAC', 'Taxable', 'Rate', 'CGST', 'SGST', 'Total Tax'])
    expect(v.amountInWords).toBe('Rupees Three Hundred Twenty Eight Only')
    expect(v.payment.lines).toEqual([{ label: 'Paid', value: '₹200.00 (Cash)', bold: false }, { label: 'Balance due', value: '₹128.00', bold: true }])
    expect(v.payment.upi?.caption).toBe('Scan to pay ₹128.00')
  })

  test('a non-GST bill from an unregistered shop prints as BILL with subtotal lines', () => {
    const v = buildInvoiceView(sampleBill(false), settings({ gst_scheme: 'unregistered' }))
    expect(v.document.title).toBe('BILL')
    expect(v.taxTable).toBeNull()
    expect(v.columns.map(c => c.kind)).not.toContain('gstAmount')
    expect(v.rows[0]!.at(-1)).toBe('₹210.00')
    expect(v.totals.map(t => t.kind)).toEqual(['subtotal', 'grand'])
    expect(v.meta.map(f => f.kind)).not.toContain('taxMode')
  })

  test('switches hide columns, totals, the buyer name and the title', () => {
    const v = buildInvoiceView(sampleBill(true), settings({ show: { ...SHOW, show_hsn_column: false, show_grand_total: false, show_customer_name: false, show_invoice_title: false } }))
    expect(v.columns.map(c => c.kind)).not.toContain('hsn')
    expect(v.totals.some(t => t.kind === 'grand')).toBe(false)
    expect(v.buyer?.name).toBeNull()
    expect(v.showTitle).toBe(false)
  })

  test('copies: labels only when more than one and labels are on; overrides clamp to 3', () => {
    expect(buildInvoiceView(sampleBill(true), settings()).copies).toEqual([null])
    expect(buildInvoiceView(sampleBill(true), settings({ print_copies: 3 })).copies).toEqual([...COPY_LABELS])
    expect(buildInvoiceView(sampleBill(true), settings({ print_copies: 2, copy_labels: false })).copies).toEqual([null, null])
    expect(buildInvoiceView(sampleBill(true), settings(), { copies: 9 }).copies).toHaveLength(3)
    const v = buildInvoiceView(sampleBill(true), settings({ print_copies: 2 }))
    expect(forCopy(v, v.copies[1]!).copyLabel).toBe('DUPLICATE FOR TRANSPORTER')
  })

  test('design ids, one-off overrides and the theme colour', () => {
    expect(buildInvoiceView(sampleBill(true), settings({ invoice_template: 'nope', theme_color: '#1f3a5f' })).style).toEqual({ pageTemplateId: 'classic', thermalTemplateId: 'simple', accentColor: '#1F3A5F' })
    expect(buildInvoiceView(sampleBill(true), settings({ invoice_template: 'tally' }), { pageTemplate: 'modern', thermalTemplate: 'advanced', paper: '58mm' }))
      .toMatchObject({ paper: '58mm', style: { pageTemplateId: 'modern', thermalTemplateId: 'advanced' } })
  })

  test('a credit note stored negative prints positive and shows how it was settled', () => {
    const base = sampleBill(true)
    const neg = (v: string) => (Number(v) ? String(-Number(v)) : v)
    const bill = { ...base.bill, document_type: 'credit_note', original_bill_number: 'INV/2627/0001', payment_method: 'credit_note' } as Record<string, unknown>
    for (const k of ['subtotal_amount', 'taxable_amount', 'cgst_amount', 'sgst_amount', 'total_amount', 'paid_amount']) bill[k] = neg(String(bill[k]))
    const items = base.items.map(i => ({ ...i, quantity: neg(i.quantity), subtotal: neg(i.subtotal), line_taxable_value: neg(i.line_taxable_value), line_gst: neg(i.line_gst), amount: neg(i.amount) }))
    const v = buildInvoiceView({ ...base, bill, items } as unknown as BillDetail, settings())
    expect(v.document).toMatchObject({ type: 'creditNote', title: 'CREDIT NOTE', againstNumber: 'INV/2627/0001' })
    expect(v.totals.at(-1)?.text).toBe('₹328.00')
    expect(v.rows[0]![3]).toBe('2 pkt')
    expect(v.payment.lines[0]).toEqual({ label: 'Adjusted', value: '₹200.00 against INV/2627/0001', bold: false })
  })

  test('a voided bill is labelled and asks for no payment', () => {
    const base = sampleBill(true)
    const v = buildInvoiceView({ ...base, bill: { ...base.bill, cancelled: true, cancel_reason: 'Wrong customer' } }, settings())
    expect(v.voidLabel).toBe('VOID · Wrong customer')
    expect(v.payment.upi).toBeNull()
    expect(v.payment.lines).toEqual([])
  })

  test('formatting helpers', () => {
    expect(invoiceDate('2026-11-14T15:42:00')).toBe('14 Nov 2026, 03:42 PM')
    expect(invoiceDate('2026-11-14T09:05:00', true)).toBe('14 Nov 26, 09:05 AM')
    expect([taxRate(18), taxRate(2.5), taxRate(0), taxRate(null)]).toEqual(['18%', '2.50%', '-', '-'])
    expect(upiPaymentLink('a@ok', 'A & B', '5', 'Bill X/1', 'X/1')).toBe('upi://pay?pa=a%40ok&pn=A%20%26%20B&am=5.00&cu=INR&tn=Bill%20X%2F1&tr=X%2F1')
  })

  test('theme tones keep text dark: light colours get a darker ink, tints are light', () => {
    expect(tones('#F5A623')).toMatchObject({ accent: '#F5A623', tint: '#FEF3E0' })
    expect(tones('#F5A623').accentInk).not.toBe('#F5A623')
    expect(tones('#1F3A5F').accentInk).toBe('#1F3A5F')
    expect(tones(null).accent).toBe('#37474F')
  })
})
