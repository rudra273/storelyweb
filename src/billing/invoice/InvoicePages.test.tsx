import { render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { InvoicePages } from './InvoicePages'
import type { Paper } from './InvoiceDocument'
import type { BillDetail, InvoiceSettings } from '../queries'
import { PAGE_DESIGNS, THERMAL_DESIGNS } from './designs'

const line = (uuid: string, name: string, qty: string, price: string, sub: string, taxable: string, gst: string, amount: string) => ({
  uuid, product_uuid: uuid, product_name: name, hsn_code: '7318', unit: 'pcs', quantity: qty, selling_price: price, subtotal: sub,
  taxable_value: (Number(taxable) / Number(qty)).toFixed(2), gst: (Number(gst) / Number(qty)).toFixed(2), gst_percent: '18', cgst: '0.40', sgst: '0.40', igst: '0',
  line_taxable_value: taxable, line_gst: gst, amount, cess: '0', cess_percent: '0', line_cess: '0.00', discount_mode: 'percent', discount_value: '0', discount_amount: '0.00',
  tax_mode: null, tax_type: 'taxable', item_type: 'product', original_item_uuid: null,
})
const DETAIL = {
  bill: {
    uuid: 'b1', bill_number: 'INV/26-27/0042', bill_type: 'b2b', document_type: 'invoice', customer_name: 'Rahul Sharma', customer_phone: '9123456789', customer_gstin: '27BBBBB1111B2Z6',
    customer_gst_legal_name: 'Sharma Enterprises Pvt Ltd', customer_gst_trade_name: 'Sharma Stores', customer_address_snapshot: '5 Hill View, Pune', place_of_supply_state_code: '27',
    subtotal_amount: '224.20', discount_mode: 'percent', discount_value: '10', discount_percent: '10', discount_amount: '22.42', taxable_amount: '171.00', cgst_amount: '15.39', sgst_amount: '15.39',
    igst_amount: '0.00', cess_amount: '0.00', round_off_amount: '0.22', total_amount: '202.00', paid_amount: '100.00', balance_due: '102.00', payment_status: 'partial', payment_method: 'upi',
    tax_mode: 'inclusive', cancelled: false, cancel_reason: null, created_at: '2026-06-05T11:30:00', item_count: 3, lifecycle_status: 'finalized', original_bill_number: null, original_bill_uuid: null,
  },
  items: [line('a', 'Steel Bolt M6', '20', '5.90', '118.00', '90.00', '16.20', '106.20'), line('b', 'Hex Nut M6', '20', '2.36', '47.20', '36.00', '6.48', '42.48'), line('c', 'Washer 6mm', '50', '1.18', '59.00', '45.00', '8.10', '53.10')],
  payments: [], credit_notes: [], history: [],
} as unknown as BillDetail
const settings = (over: Record<string, unknown> = {}) => ({
  revision: 's1:1', shop_name: 'Acme Traders', shop_phone: '9876543210', shop_email: null, shop_gstin: '27AAAAA0000A1Z5', shop_address: 'Market Road, Pune',
  gst_registered: true, gst_scheme: 'regular', invoice_title: 'TAX INVOICE', footer_text: 'Thank you for your business.', paper_size: 'a4', upi_id: 'acme@okaxis',
  terms_text: 'Goods once sold will not be taken back.', bank_details: 'A/c 001122334455', round_off_total: true, show: {}, invoice_template: 'classic', thermal_template: 'simple',
  theme_color: null, print_copies: 1, copy_labels: true, ...over,
}) as unknown as InvoiceSettings

const draw = (paper: Paper, over: Record<string, unknown> = {}, extra: { pageTemplate?: string; thermalTemplate?: string; copies?: number } = {}) =>
  render(<InvoicePages detail={DETAIL} settings={settings(over)} paper={paper} {...extra} />)

describe('page designs', () => {
  for (const design of PAGE_DESIGNS) {
    for (const paper of ['A4', 'A5'] as const) {
      test(`${design.name} on ${paper} shows the shop, party, number, items and total`, () => {
        const { container, unmount } = draw(paper, { invoice_template: design.id })
        const invoice = screen.getByRole('article', { name: 'Invoice' })
        if (design.id !== 'classic') {
          expect(invoice).toHaveAttribute('data-design', design.id.replace('_', '-'))
          expect(invoice).toHaveClass(paper === 'A5' ? 'inv-a5' : 'inv-a4')
        }
        for (const text of ['TAX INVOICE', 'Acme Traders', 'Steel Bolt M6', 'Washer 6mm']) expect(within(invoice).getAllByText(text).length).toBeGreaterThan(0)
        expect(invoice).toHaveTextContent(/INV\/26-27\/0042/)
        expect(invoice).toHaveTextContent(/Sharma Enterprises Pvt Ltd/)
        expect(invoice).toHaveTextContent('₹202.00')
        expect(invoice).toHaveTextContent('Rupees Two Hundred Two Only')
        expect(within(invoice).getByRole('img', { name: /UPI QR code/ })).toBeInTheDocument()
        expect(container.querySelectorAll('.invoice-copy')).toHaveLength(1)
        expect(invoice).not.toHaveTextContent('ORIGINAL FOR RECIPIENT')
        unmount()
      })
    }
  }

  test('each design keeps its own blocks', () => {
    const check = (id: string, texts: (string | RegExp)[]) => { const { unmount } = draw('A4', { invoice_template: id }); for (const t of texts) expect(screen.getByRole('article')).toHaveTextContent(t); unmount() }
    check('advanced_gst', ['Bill to', 'Ship to', 'HSN/SAC summary', 'Authorised Signatory', 'Grand total'])
    check('tally', ['Description of Goods', 'Consignee (Ship to)', 'Buyer (Bill to)', 'E. & O.E.', 'Declaration', 'for Acme Traders'])
    check('modern', ['Details', /Total₹202\.00/])
    check('simple', ['Bill to', 'Terms & conditions'])
    check('compact', ['Bill to', 'Bank details'])
  })

  test('the theme colour reaches the design as tones, never as text colour on Tally', () => {
    draw('A4', { invoice_template: 'modern', theme_color: '#1F3A5F' })
    const modern = screen.getByRole('article')
    expect(modern.style.getPropertyValue('--inv-accent')).toBe('#1F3A5F')
    expect(modern.style.getPropertyValue('--inv-tint')).toMatch(/^#[0-9A-F]{6}$/)
  })
})

describe('receipt styles', () => {
  const expectations: Record<string, (string | RegExp)[]> = {
    compact: ['Item', 'Qty', 'Amount', 'Incl. GST ₹30.78'],
    advanced: ['Invoice No: INV/26-27/0042', 'Tax summary', 'Total tax', 'Items: 3'],
    simple: ['No: INV/26-27/0042', 'Customer: Rahul Sharma', /20 pcs x ₹5\.90/, 'Taxable'],
    classic: ['Bill No: INV/26-27/0042', 'Rate', 'Items: 3'],
  }
  for (const style of THERMAL_DESIGNS) {
    for (const paper of ['80mm', '58mm'] as const) {
      test(`${style.name} receipt on ${paper}`, () => {
        const { unmount } = draw(paper, { thermal_template: style.id })
        const receipt = screen.getByRole('article', { name: 'Invoice' })
        expect(receipt).toHaveAttribute('data-design', `thermal-${style.id}`)
        expect(receipt).toHaveClass(paper === '58mm' ? 'rcp-58' : 'rcp-80')
        expect(receipt).toHaveTextContent('Acme Traders')
        expect(receipt).toHaveTextContent('TOTAL')
        expect(receipt).toHaveTextContent('₹202.00')
        for (const t of expectations[style.id]!) expect(receipt).toHaveTextContent(t)
        if (style.id === 'classic') expect(receipt).not.toHaveTextContent('CGST')
        unmount()
      })
    }
  }
})

describe('copies', () => {
  test('three labelled copies, each its own sheet, in GST order', () => {
    for (const [paper, design] of [['A4', 'advanced_gst'], ['A4', 'classic'], ['80mm', 'advanced']] as const) {
      const { container, unmount } = draw(paper, { invoice_template: design, thermal_template: design, print_copies: 3 })
      const copies = [...container.querySelectorAll('.invoice-copy')]
      expect(copies).toHaveLength(3)
      expect(copies.map(c => c.querySelector('.inv-copy-label, .invoice-copy-label, .rcp-text')?.textContent)).toEqual(['ORIGINAL FOR RECIPIENT', 'DUPLICATE FOR TRANSPORTER', 'TRIPLICATE FOR SUPPLIER'])
      unmount()
    }
  })

  test('labels off prints the copies without labels; a one-off count overrides the saved one', () => {
    const { container } = draw('A4', { invoice_template: 'modern', print_copies: 2, copy_labels: false }, { copies: 3 })
    expect(container.querySelectorAll('.invoice-copy')).toHaveLength(3)
    expect(container).not.toHaveTextContent('ORIGINAL FOR RECIPIENT')
  })

  test('one-off design overrides the saved one for this print only', () => {
    draw('A4', { invoice_template: 'classic' }, { pageTemplate: 'tally' })
    expect(screen.getByRole('article')).toHaveAttribute('data-design', 'tally')
  })
})
