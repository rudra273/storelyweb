import { GST_RATES } from '../../products/queries'
import type { InvoiceSettings } from '../queries'

export const PRICING_SETTING_KEYS = ['gst_scheme', 'default_gst_percent'] as const

function decimal(text: string, max: string, places: number) {
  const value = text.trim()
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(value)
  if (!match) return null
  const fractionText = match[3] ?? match[4] ?? ''
  const coefficient = ((match[2] ?? '') + fractionText).replace(/^0+/, '')
  if (!coefficient) return { whole: '0', fraction: '', canonical: '0' }
  if (match[1] === '-') return null
  const digits = coefficient.replace(/0+$/, '')
  const scale = BigInt(fractionText.length) - BigInt(match[5] ?? '0') - BigInt(coefficient.length - digits.length)
  if (scale > BigInt(places) || BigInt(digits.length) - scale > BigInt(max.length)) return null
  // Only bounded string positions become numbers; monetary values never do.
  const position = Number(scale)
  const whole = position <= 0 ? digits + '0'.repeat(-position) : digits.length > position ? digits.slice(0, -position) : '0'
  const fraction = position <= 0 ? '' : digits.length > position ? digits.slice(-position) : '0'.repeat(position - digits.length) + digits
  if (whole.length > max.length || (whole.length === max.length && (whole > max || (whole === max && fraction)))) return null
  return { whole, fraction, canonical: fraction ? `${whole}.${fraction}` : whole }
}

/** Mirror the write contract only. Untouched legacy values stay opaque decimal text. */
export function pricingSettingsProblems(base: InvoiceSettings, mine: InvoiceSettings): Record<string, string> {
  const errors: Record<string, string> = {}
  const key = 'default_gst_percent'
  if ((base[key] ?? '') !== (mine[key] ?? '')) {
    const value = decimal(String(mine[key] ?? ''), '100', 3)
    if (!value || !GST_RATES.includes(value.canonical)) errors[key] = 'Choose a supported GST rate: 0, 0.25, 3, 5, 12, 18, 28 or 40%.'
  }
  return errors
}
