export type SettingsTab = 'invoice' | 'shop' | 'pricing'

/** Search only public setting labels and task aliases, never saved shop values. */
export const SETTINGS_SEARCH: readonly { id: string; tab: SettingsTab; label: string; aliases: string }[] = [
  { id: 'design', tab: 'invoice', label: 'Design', aliases: 'invoice layout template design gallery paper size default paper A4 A5 thermal receipt roll 58mm 80mm style theme colour color advanced GST tally classic modern simple compact' },
  { id: 'numbering', tab: 'invoice', label: 'Invoice number', aliases: 'invoice numbering prefix next number sequence series reset financial year format pattern padding' },
  { id: 'business', tab: 'invoice', label: 'Business details', aliases: 'shop logo picture digital signature image seller show hide' },
  { id: 'party', tab: 'invoice', label: 'Party details', aliases: 'customer buyer consignee legal trade name place of supply show hide' },
  { id: 'invoiceInfo', tab: 'invoice', label: 'Invoice details', aliases: 'invoice date place of supply supply type intra inter state' },
  { id: 'columns', tab: 'invoice', label: 'Item columns', aliases: 'visibility columns serial HSN SAC quantity rate GST amount hide show' },
  { id: 'totals', tab: 'invoice', label: 'Totals & tax', aliases: 'subtotal discount taxable CGST SGST IGST breakdown amount in words grand total' },
  { id: 'payment', tab: 'invoice', label: 'Payment', aliases: 'UPI id QR bank details account IFSC paid balance due' },
  { id: 'footer', tab: 'invoice', label: 'Footer', aliases: 'invoice title footer text terms conditions' },
  { id: 'print', tab: 'invoice', label: 'Print', aliases: 'printing printer copies original duplicate triplicate label copies transporter supplier' },
  { id: 'identity', tab: 'shop', label: 'Store profile', aliases: 'shop store details name phone email business identity contact' },
  { id: 'store-tax', tab: 'shop', label: 'GST and tax', aliases: 'GSTIN PAN tax number registration' },
  { id: 'store-address', tab: 'shop', label: 'Business address', aliases: 'address street city pincode pin state' },
  { id: 'store-business', tab: 'shop', label: 'Business', aliases: 'business type retailer wholesaler distributor manufacturer services industry' },
  { id: 'store-tds', tab: 'shop', label: 'TDS / TCS', aliases: 'tds tcs tax deducted collected at source' },
  { id: 'store-details', tab: 'shop', label: 'More details', aliases: 'msme udyam website custom field extra' },
  { id: 'stock', tab: 'shop', label: 'Stock alerts', aliases: 'default low-stock threshold reorder inventory warning' },
  { id: 'tax', tab: 'pricing', label: 'Tax and pricing defaults', aliases: 'GST scheme registration regular composition unregistered default rate round totals round off rupee tax mode inclusive exclusive' },
]
export type SettingsSearchEntry = (typeof SETTINGS_SEARCH)[number]
export function findSettings(text: string): SettingsSearchEntry[] {
  const query = text.trim().toLowerCase()
  return query ? SETTINGS_SEARCH.filter(entry => `${entry.label} ${entry.aliases}`.toLowerCase().includes(query)) : []
}
