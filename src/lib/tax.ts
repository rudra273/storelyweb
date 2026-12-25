// Taxability, GST and cess for items, categories and bill lines (M1.0).
// The server is the record for every amount; `splitTax` only explains a price on screen
// and follows the API's billing_math exactly so what is shown is what is billed.
import { toPaise, paiseToDecimal } from './money'

export type TaxType = 'taxable' | 'exempt' | 'none'
export type ItemType = 'product' | 'service'

/** GST rates offered first; the API also accepts the less common ones below. */
export const MAIN_GST_RATES = ['0', '5', '12', '18', '28'] as const
export const OTHER_GST_RATES = ['0.25', '3', '40'] as const
/** True for a GST rate the API accepts on an item. */
export function isGstRate(text: string): boolean {
  return /^\d{1,3}(\.\d{1,2})?$/.test(text.trim()) && [...MAIN_GST_RATES, ...OTHER_GST_RATES].some(rate => Number(rate) === Number(text))
}
export const GST_RATE_PROBLEM = `GST % must be one of ${[...MAIN_GST_RATES, ...OTHER_GST_RATES].sort((a, b) => Number(a) - Number(b)).join(', ')}.`
/** Common cess rates (tobacco, aerated drinks, cars and so on); any 0–100 is accepted. */
export const CESS_PRESETS = ['1', '3', '5', '12', '15', '22'] as const

export const TAX_TYPE_LABEL: Record<TaxType, string> = { taxable: 'GST', exempt: 'Tax exempt', none: 'None (non-GST)' }

/** True for a cess the API accepts: a number 0–100 with at most 4 decimal places. */
export function isCess(text: string): boolean {
  const t = text.trim()
  return /^\d{1,3}(\.\d{1,4})?$/.test(t) && Number(t) <= 100
}

/** "GST 18% + 12% cess", "Tax exempt", "None" … for badges and lists. */
export function taxLabel(taxType: TaxType | null | undefined, gst: string | null | undefined, cess: string | null | undefined): string {
  if (taxType === 'exempt') return 'Tax exempt'
  if (taxType === 'none') return 'None (non-GST)'
  const rate = gst === null || gst === undefined || gst === '' ? null : `GST ${Number(gst)}%`
  const extra = cess && Number(cess) > 0 ? `${Number(cess)}% cess` : null
  return [rate ?? 'Default GST', extra].filter(Boolean).join(' + ')
}

const SCALE = 10_000n // percents carry up to 4 decimal places
const HUNDRED = 100n * SCALE

function percentUnits(text: string | null | undefined): bigint {
  const t = (text ?? '').trim()
  if (!/^\d+(\.\d{1,4})?$/.test(t)) return 0n
  const [whole = '0', frac = ''] = t.split('.')
  return BigInt(whole) * SCALE + BigInt(frac.padEnd(4, '0'))
}

/** n / d rounded half away from zero, as Python's ROUND_HALF_UP does on Decimals. */
function roundDiv(n: bigint, d: bigint): bigint {
  if (d < 0n) { n = -n; d = -d }
  const negative = n < 0n
  const q = ((negative ? -n : n) * 2n + d) / (2n * d)
  return negative ? -q : q
}

export interface TaxSplit {
  taxable: string
  gst: string
  cess: string
  total: string
}

/**
 * How a line's net amount (after discounts) divides into taxable value, GST and cess.
 * - exempt / none, or no rate at all: no tax, the taxable value is the whole amount.
 * - inclusive: taxable = net / (1 + (gst + cess) / 100); cess = taxable × cess%;
 *   the paise left over go to cess when cess is the only tax, otherwise to GST.
 * - exclusive: taxable = net; GST and cess are each net × rate, rounded once, and added.
 * `registered` false (a shop not charging GST) also means no tax, as on the server.
 */
export function splitTax({ amount, gst, cess, taxType = 'taxable', mode = 'inclusive', registered = true }: {
  amount: string
  gst: string | null | undefined
  cess?: string | null
  taxType?: TaxType
  mode?: 'inclusive' | 'exclusive'
  registered?: boolean
}): TaxSplit | null {
  const net = toPaise(amount)
  if (net === null) return null
  const untaxed = taxType === 'exempt' || taxType === 'none'
  const g = untaxed ? 0n : percentUnits(gst)
  const c = untaxed ? 0n : percentUnits(cess)
  const out = (taxable: bigint, gstPaise: bigint, cessPaise: bigint): TaxSplit => ({
    taxable: paiseToDecimal(taxable), gst: paiseToDecimal(gstPaise), cess: paiseToDecimal(cessPaise), total: paiseToDecimal(taxable + gstPaise + cessPaise),
  })
  if (!registered || (g === 0n && c === 0n)) return out(net, 0n, 0n)
  if (mode === 'exclusive') return out(net, roundDiv(net * g, HUNDRED), roundDiv(net * c, HUNDRED))
  const divisor = HUNDRED + g + c
  const taxable = roundDiv(net * HUNDRED, divisor)
  if (c === 0n) return out(taxable, net - taxable, 0n)
  if (g === 0n) return out(taxable, 0n, net - taxable)
  const cessPaise = roundDiv(net * c, divisor)
  return out(taxable, net - taxable - cessPaise, cessPaise)
}
