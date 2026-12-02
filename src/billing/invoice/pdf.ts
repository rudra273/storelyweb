import { request } from '../../api/client'
import { downloadFile } from '../../lib/download'
import type { Paper } from './InvoiceDocument'

/** INV/2627/0209 -> INV-2627-0209.pdf, the name the server gives the file too. */
export function pdfFileName(billNumber: string): string {
  return `${billNumber.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'invoice'}.pdf`
}

/** Whether the browser supports native Web Share with PDF files. */
export function canSharePdfFile(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false
  }
  try {
    return navigator.canShare({ files: [new File([''], 'invoice.pdf', { type: 'application/pdf' })] })
  } catch {
    return false
  }
}

/** One-off design and copies for the server PDF; omitted values use the shop's saved settings. */
export interface PdfChoice { template?: string; copies?: number }

/** `GET /bills/{id}/pdf?paper=&template=&copies=`. Template and copies are sent only when they
 * differ from the saved settings, so a server without them still draws the saved design. */
export function invoicePdfPath(shop: string, billId: string, paper: Paper, choice: PdfChoice = {}): string {
  const query = new URLSearchParams({ paper })
  if (choice.template) query.set('template', choice.template)
  if (choice.copies) query.set('copies', String(choice.copies))
  return `/v1/shops/${encodeURIComponent(shop)}/bills/${encodeURIComponent(billId)}/pdf?${query}`
}

/** The server draws the PDF when asked and sends it straight back; nothing is stored. */
export function downloadInvoicePdf(shop: string, billId: string, billNumber: string, paper: Paper, choice?: PdfChoice): Promise<void> {
  return downloadFile(invoicePdfPath(shop, billId, paper, choice), pdfFileName(billNumber))
}

/** Fetches the server PDF and hands it to the browser's native Share sheet. */
export async function shareInvoicePdf(shop: string, billId: string, billNumber: string, paper: Paper, choice?: PdfChoice): Promise<void> {
  const path = invoicePdfPath(shop, billId, paper, choice)
  const blob = await request<Blob>('GET', path, { as: 'blob' })
  const file = new File([blob], pdfFileName(billNumber), { type: 'application/pdf' })
  try {
    await navigator.share({ title: `Invoice ${billNumber}`, files: [file] })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return
    throw err
  }
}
