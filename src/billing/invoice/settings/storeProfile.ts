import type { components } from '../../../api/schema'
import type { InvoiceSettings } from '../../queries'

type BusinessType = InvoiceSettings['shop_business_types'][number]
type Industry = NonNullable<components['schemas']['InvoiceSettingsIn']['shop_industry_type']>

/** Business types in the order the phone and server store them. */
export const BUSINESS_TYPES: [BusinessType, string][] = [
  ['retailer', 'Retailer'], ['wholesaler', 'Wholesaler'], ['distributor', 'Distributor'],
  ['manufacturer', 'Manufacturer'], ['services', 'Services'],
]

/** Industry keys stored on the profile, with the phone's English labels. */
export const INDUSTRIES: [Industry, string][] = [
  ['grocery', 'Grocery / Kirana'], ['electronics', 'Electronics'], ['mobile', 'Mobile & accessories'],
  ['hardware', 'Hardware & tools'], ['clothing', 'Clothing & apparel'], ['footwear', 'Footwear'],
  ['pharmacy', 'Pharmacy / Medical'], ['cosmetics', 'Cosmetics & beauty'], ['stationery', 'Books & stationery'],
  ['furniture', 'Furniture & home'], ['food', 'Restaurant & food'], ['jewellery', 'Jewellery'],
  ['auto', 'Automobile & parts'], ['other', 'Other'],
]

export const MAX_EXTRA_DETAILS = 20

export function panProblem(text: string): string | null {
  const v = text.replace(/\s+/g, '').toUpperCase()
  return !v || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v) ? null : 'A PAN has 10 characters, like ABCDE1234F.'
}

export function pincodeProblem(text: string): string | null {
  const v = text.trim()
  return !v || /^[1-9][0-9]{5}$/.test(v) ? null : 'A pincode has 6 digits.'
}

/** A detail row needs both a name and a value; a fully blank row is ignored. */
export function extraDetailsProblem(rows: readonly { name: string; value: string }[] | null | undefined): string | null {
  const list = rows ?? []
  if (list.some(r => !r.name.trim() !== !r.value.trim())) return 'Enter both a name and a value for each detail.'
  if (list.some(r => r.name.trim().length > 40 || r.value.trim().length > 200)) return 'Keep names to 40 and values to 200 characters.'
  return null
}

/** A PAN read from a valid GSTIN (characters 3 to 12). */
export function panFromGstin(gstin: string | null | undefined): string | null {
  const v = (gstin ?? '').replace(/\s+/g, '').toUpperCase()
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v) ? v.slice(2, 12) : null
}
