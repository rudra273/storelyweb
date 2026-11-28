import { isCess } from '../../lib/tax'
import type { Category } from '../queries'
import type { TaxValue } from './taxValue'

const plainRate = (v: string | null | undefined) => (v === null || v === undefined || v === '' ? '' : String(Number(v)))

/** A category's default tax as the API stores it: nothing set means NULLs (no default). */
export function categoryTaxBody(tax: TaxValue): { tax_type: TaxValue['taxType'] | null; gst_percent: string | null; cess_percent: string | null; problem?: string } {
  if (tax.taxType === 'none' || tax.taxType === 'exempt') return { tax_type: tax.taxType, gst_percent: '0', cess_percent: '0' }
  const cess = tax.cess.trim()
  const body = { tax_type: tax.taxType || null, gst_percent: tax.gst || null, cess_percent: cess && Number(cess) > 0 ? cess : tax.taxType || tax.gst ? '0' : null }
  return cess && !isCess(cess) ? { ...body, problem: 'Cess must be a number from 0 to 100.' } : body
}

/** The form value for a category's stored default. */
export function categoryTaxValue(c: { tax_type?: string | null; gst_percent?: string | null; cess_percent?: string | null }): TaxValue {
  if (c.tax_type === 'none' || c.tax_type === 'exempt') return { taxType: c.tax_type, gst: '0', cess: '' }
  const gst = c.gst_percent == null ? '' : String(Number(c.gst_percent))
  const cess = c.cess_percent != null && Number(c.cess_percent) > 0 ? String(Number(c.cess_percent)) : ''
  return { taxType: gst ? 'taxable' : '', gst, cess }
}

/** The tax a category hands a new item: only what it sets (a category may set no default at all). */
export function categoryTax(category: Category | undefined): TaxValue | null {
  if (!category) return null
  const type = category.tax_type ?? null
  const gst = category.gst_percent ?? null
  const cess = category.cess_percent ?? null
  if (type === null && gst === null && cess === null) return null
  if (type === 'none' || type === 'exempt') return { taxType: type, gst: '0', cess: '' }
  return { taxType: gst === null ? '' : 'taxable', gst: plainRate(gst), cess: cess !== null && Number(cess) > 0 ? plainRate(cess) : '' }
}
