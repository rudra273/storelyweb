// The InvoiceView the invoice templates draw, mirroring the phone's `lib/invoice/invoice_view.dart`.
// Built once from a bill, the shop and its invoice settings; templates only read it. Every GST,
// B2B, place-of-supply, HSN, discount, total and payment rule lives in the builder, never in layout.
import type { Paper } from '../InvoiceDocument'

export type DocumentType = 'invoice' | 'billOfSupply' | 'creditNote'

/** The document being printed and which of its blocks apply (Android `DocumentSpec`). */
export interface DocumentSpec {
  type: DocumentType
  /** TAX INVOICE, BILL OF SUPPLY, BILL, CREDIT NOTE, or the shop's custom title. */
  title: string
  /** 'Invoice No' or 'Credit Note No'. */
  numberLabel: string
  /** Legend a composition dealer prints under the title (CGST Rule 49). */
  legend: string | null
  /** Number of the invoice a credit note reverses. */
  againstNumber: string | null
  /** true: paid / balance due (+ UPI). false: how a credit note was settled. */
  showsBalance: boolean
  showsMrpSaving: boolean
}

/** A seller, buyer or consignee block: heading plus its visible, non-empty lines. */
export interface InvoiceParty {
  heading: string
  lines: string[]
  /** The first line when the name is shown, else null. */
  name: string | null
  /** Every line after the name. */
  details: string[]
}

export type InvoiceFieldKind = 'number' | 'againstInvoice' | 'date' | 'placeOfSupply' | 'supplyType' | 'taxMode'

export interface InvoiceField { kind: InvoiceFieldKind; label: string; value: string }

export type InvoiceColumnKind =
  | 'serial' | 'item' | 'hsn' | 'quantity' | 'mrp' | 'rate' | 'discount' | 'gstPercent' | 'gstAmount' | 'amount'
  // Tax-invoice table only (InvoiceTaxTable).
  | 'unit' | 'taxable' | 'cgst' | 'sgst' | 'igst' | 'cess'

export interface InvoiceColumn { kind: InvoiceColumnKind; label: string }

export type InvoiceTotalStyle = 'normal' | 'muted' | 'grand'
export type InvoiceTotalKind = 'subtotal' | 'discount' | 'taxable' | 'cgst' | 'sgst' | 'igst' | 'cess' | 'gstTotal' | 'roundOff' | 'grand'

export interface InvoiceTotalLine {
  label: string
  /** Exact decimal ('-22.42'). */
  amount: string
  /** amount in rupees ('-₹22.42'). */
  text: string
  style: InvoiceTotalStyle
  kind: InvoiceTotalKind
}

/** A small table of strings (the HSN/SAC summary). */
export interface InvoiceTable { headers: string[]; rows: string[][] }

/** The full GST item table (Advanced GST and others on a GST bill). */
export interface InvoiceTaxTable {
  columns: InvoiceColumn[]
  rows: string[][]
  /** Same shape as rows: the rate under a tax amount ('9%'), null elsewhere. */
  rates: (string | null)[][]
  /** 'Total' under the item column, sums under value columns, '' elsewhere. */
  totals: string[]
}

export interface InvoiceKeyValue { label: string; value: string; bold: boolean }

export interface InvoiceUpi { upiId: string; link: string; amount: string; caption: string }

export interface InvoicePayment {
  lines: InvoiceKeyValue[]
  bankDetails: string | null
  upi: InvoiceUpi | null
}

export interface InvoiceStyle {
  pageTemplateId: string
  thermalTemplateId: string
  /** '#RRGGBB' from bill_settings.theme_color; null keeps each design's own colours. */
  accentColor: string | null
}

export interface ReceiptLine {
  name: string
  quantity: string
  unit: string
  /** Exact decimals. */
  price: string
  amount: string
  discount: string | null
  /** '18%', or '-' for an untaxed line or a non-GST bill. */
  taxRate: string
}

export interface ReceiptAmount { label: string; amount: string; bold: boolean }

export interface ReceiptTaxRow { rate: string; taxable: string; cgst: string; sgst: string; igst: string; cess: string }

/** The narrow receipt's own facts (thermal styles), Android `ReceiptView`. */
export interface ReceiptView {
  hasGst: boolean
  title: string
  /** Address, 'Ph: …' and 'GSTIN: …' as stored (the Simple style). */
  shopLines: string[]
  customerName: string
  taxModeText: string
  voidReason: string | null
  lines: ReceiptLine[]
  /** Taxable + CGST/SGST/IGST/Cess on a GST bill, else Subtotal. */
  taxLines: ReceiptAmount[]
  discount: { amount: string; amountOff: string | null; percent: string | null } | null
  roundOff: string | null
  total: string
  mrpSaved: string | null
  paymentLines: ReceiptAmount[]
  upi: { upiId: string; link: string; amount: string } | null
  itemCount: number
  showShopName: boolean
  /** Address, phone and GSTIN, each only when its switch is on. */
  visibleShopLines: string[]
  customerLines: string[]
  showNumber: boolean
  showDate: boolean
  showTaxBreakdown: boolean
  subtotal: string | null
  totalDiscount: string | null
  taxAdded: string | null
  taxTotal: string
  taxSummary: ReceiptTaxRow[]
}

export interface InvoiceView {
  document: DocumentSpec
  paper: Paper
  style: InvoiceStyle
  /** Number as printed. */
  number: string
  /** Number exactly as stored (receipts print it as is). */
  rawNumber: string
  /** 'dd MMM yyyy, hh:mm a' and the compact 'dd MMM yy, hh:mm a'. */
  dateText: string
  dateTextShort: string
  shopName: string
  showTitle: boolean
  /** Image sources (data URIs) when shown, else null. */
  logo: string | null
  signature: string | null
  seller: InvoiceParty | null
  buyer: InvoiceParty | null
  consignee: InvoiceParty | null
  meta: InvoiceField[]
  /** 'VOID' or 'VOID · reason' for a cancelled bill. */
  voidLabel: string | null
  columns: InvoiceColumn[]
  /** One row per bill line, one cell per column. */
  rows: string[][]
  totals: InvoiceTotalLine[]
  mrpSavingText: string | null
  amountInWords: string | null
  hsnSummary: InvoiceTable | null
  taxTable: InvoiceTaxTable | null
  payment: InvoicePayment
  notes: string | null
  termsText: string | null
  footerText: string | null
  receipt: ReceiptView
  /** One entry per copy to print (1 to 3): its label, or null when copies are not labelled. */
  copies: (string | null)[]
  /** The label of the copy being drawn; null = none. */
  copyLabel: string | null
}
