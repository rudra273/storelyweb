import type { TaxType } from '../../lib/tax'

export interface TaxValue {
  /** '' = not set here (an item uses its category's or the shop's GST; a category sets no default). */
  taxType: TaxType | ''
  /** The GST rate when taxable; '' = use the category or shop rate. */
  gst: string
  /** '' or '0' = no cess. */
  cess: string
}

export const NO_TAX_CHOICE: TaxValue = { taxType: '', gst: '', cess: '' }
