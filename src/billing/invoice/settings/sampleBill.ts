import type { BillDetail } from '../../queries'

/** A sample bill for the preview, so the layout can be judged before any real sale.
 * Its figures are fixed sample numbers, never a calculation. */
export function sampleBill(gst: boolean): BillDetail {
  const tax = (v: string) => (gst ? v : '0.00')
  const bill = {
    uuid: 'sample', bill_number: 'INV/2627/0042', bill_type: 'b2c', document_type: 'invoice', customer_name: 'Ravi Kumar',
    customer_phone: '98765 43210', customer_gstin: null, customer_gst_legal_name: null, customer_address_snapshot: 'Shivaji Nagar, Pune',
    place_of_supply_state_code: '27', subtotal_amount: '328.00', discount_mode: 'percent', discount_value: '0', discount_percent: '0', discount_amount: '0.00',
    taxable_amount: gst ? '300.00' : '328.00', cgst_amount: tax('14.00'), sgst_amount: tax('14.00'), igst_amount: '0.00', cess_amount: '0.00',
    round_off_amount: '0.00', total_amount: '328.00', paid_amount: '200.00', balance_due: '128.00', payment_status: 'partial', tax_mode: 'inclusive',
    payment_method: 'cash', cancelled: false, cancel_reason: null, created_at: new Date().toISOString(), item_count: 2,
    lifecycle_status: 'finalized', original_bill_number: null, original_bill_uuid: null,
  }
  const item = (uuid: string, name: string, hsn: string, quantity: string, unit: string, rate: string, taxableUnit: string, gstUnit: string, percent: string) => {
    const q = Number(quantity)
    const line = (v: string) => (Number(v) * q).toFixed(2)
    const half = (Number(gstUnit) / 2).toFixed(2)
    return {
      uuid, product_uuid: uuid, product_name: name, hsn_code: hsn, unit, quantity, selling_price: rate, subtotal: line(rate),
      taxable_value: gst ? taxableUnit : rate, gst: tax(gstUnit), gst_percent: gst ? percent : null,
      line_taxable_value: gst ? line(taxableUnit) : line(rate), line_gst: gst ? line(gstUnit) : '0.00', amount: line(rate),
      cgst: gst ? half : '0', sgst: gst ? half : '0', igst: '0', cess: '0', cess_percent: '0', line_cess: '0.00',
      discount_mode: 'percent', discount_value: '0', discount_amount: '0.00', tax_mode: null, tax_type: 'taxable', item_type: 'product', original_item_uuid: null,
    }
  }
  return {
    bill,
    items: [item('a', 'Basmati Rice 1 kg', '1006', '2', 'pkt', '105.00', '100.00', '5.00', '5'), item('b', 'Mustard Oil 1 L', '1514', '1', 'btl', '118.00', '100.00', '18.00', '18')],
    payments: [{ uuid: 'p', amount: '200.00', payment_method: 'cash', payment_reference: null, notes: null, received_at: bill.created_at }],
    credit_notes: [], history: [],
  } as unknown as BillDetail
}
