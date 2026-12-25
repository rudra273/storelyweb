import type { components } from '../../api/schema'
// Stock receipt API contracts. Money and quantities travel as decimal strings.
export interface NewReceiptProduct {
  client_key: string
  name: string
  product_code?: string | null
  barcode?: string | null
  selling_price?: string | null
  unit_name?: string | null
  category_name?: string | null
  hsn_code?: string | null
  gst_percent?: string | null
  reorder_level?: string | null
  mrp_price?: string | null
}
/** The line as the supplier billed it. Left out for a plain quantity and cost. */
export interface BilledFields {
  free_quantity?: string | null
  pack_name?: string | null
  pack_size?: string | null
  rate?: string | null
  rate_includes_tax?: boolean | null
  line_discount?: string | null
  gst_percent?: string | null
  line_tax?: string | null
  supplier_item_name?: string | null
}
export interface ReceiptItemInput extends BilledFields {
  product_uuid: string | null
  new_product?: NewReceiptProduct | null
  import_key?: string | null
  import_row_number?: number | null
  quantity: string
  unit_cost: string
  batch_no: string | null
  expiry_date: string | null
  new_selling_price?: string | null
  new_mrp_price?: string | null
}
export interface ReceiptInput extends Partial<Pick<components['schemas']['ReceiptIn'], 'tax_amount' | 'charges_amount' | 'discount_amount' | 'record_payment_terms' | 'due_date' | 'paid_now' | 'paid_in_full' | 'payment_method' | 'round_off' | 'printed_total' | 'file_keys'>> {
  request_key: string
  purchase_date: string
  supplier_uuid: string | null
  invoice_number: string | null
  notes: string | null
  items: ReceiptItemInput[]
  import_keys?: string[]
  allow_duplicate_import_keys?: string[]
}
export interface ReceiptLine extends ReceiptItemInput {
  product_uuid: string
  uuid: string
  product_name: string
  unit_name: string | null
  amount: string
  movement_uuid: string
  line_number: number
  returned_quantity?: string
  returnable_quantity?: string
}
export interface Receipt extends Partial<Pick<components['schemas']['ReceiptOut'], 'tax_amount' | 'charges_amount' | 'discount_amount' | 'round_off' | 'printed_total' | 'total' | 'due_date' | 'paid_amount' | 'balance_due' | 'payments' | 'reversed_at' | 'reversal_reason' | 'returned_total' | 'returns'>> {
  uuid: string
  supplier_uuid: string | null
  supplier_name: string | null
  purchase_date: string
  invoice_number: string | null
  notes: string | null
  subtotal: string
  payment_status: 'not_recorded' | 'unpaid' | 'partial' | 'paid'
  created_at: string
  items: ReceiptLine[]
}

export interface ImportCandidate { uuid: string; name: string; unit_name: string | null; unit_compatible?: boolean; purchase_tax_mode?: string | null; gst_percent?: string | null }
export interface ImportPreviewRow { number: number; name: string; item: ReceiptItemInput | null; candidates: ImportCandidate[]; requires_choice: boolean; identifier_conflict?: boolean; error: string | null }
export interface ImportPreview { fingerprint: string; file_key?: string; possible_duplicate: boolean; rows: ImportPreviewRow[]; warnings: string[] }
