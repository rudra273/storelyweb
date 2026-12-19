// Invoice numbering for the settings page: the simple PREFIX/{FY}/{SEQ} form (Android
// SimpleNumbering) and the full pattern under Advanced. Numbers are issued by the server;
// this only previews the next one.
import type { InvoiceSettings } from '../../queries'

export type ResetPeriod = 'never' | 'financial_year' | 'monthly' | 'daily'
export type NumberingSettings = InvoiceSettings & {
  series_name?: string
  format_template?: string
  sequence_padding?: number
  reset_period?: ResetPeriod
  next_sequence?: number
  next_bill_number_preview?: string
}

export const RESET_PERIODS: { value: ResetPeriod; label: string }[] = [
  { value: 'financial_year', label: 'Financial year (Apr–Mar)' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'daily', label: 'Daily' },
  { value: 'never', label: 'Never' },
]

/** GST allows 16 characters in an expanded invoice number. */
export const MAX_NUMBER_LENGTH = 16
export const MAX_TEMPLATE_LENGTH = 40
const TOKENS = new Set(['FY', 'YYYY', 'YY', 'MM', 'DD', 'SEQ', 'DEVICE'])
const SIMPLE = /^(?:([A-Za-z0-9-]+)\/)?\{FY\}\/\{SEQ\}$/

export const formatTemplate = (s: NumberingSettings): string => s.format_template ?? 'INV/{FY}/{SEQ}'
export const sequencePadding = (s: NumberingSettings): number => (typeof s.sequence_padding === 'number' ? s.sequence_padding : 4)
export const resetPeriod = (s: NumberingSettings): ResetPeriod =>
  s.reset_period === 'never' || s.reset_period === 'financial_year' || s.reset_period === 'monthly' || s.reset_period === 'daily' ? s.reset_period : 'financial_year'
export const nextSequence = (s: NumberingSettings): number => (typeof s.next_sequence === 'number' ? s.next_sequence : 1)

/** The prefix of a simple pattern ('' for none), or null when the pattern or its reset period
 * cannot be shown in the simple form. */
export function simplePrefix(template: string, reset: ResetPeriod): string | null {
  if (reset !== 'financial_year' && reset !== 'never') return null
  const match = SIMPLE.exec(template.trim())
  return match ? match[1] ?? '' : null
}

export function simpleTemplate(prefix: string): string {
  const clean = prefix.trim()
  return clean ? `${clean}/{FY}/{SEQ}` : '{FY}/{SEQ}'
}

export function prefixProblem(prefix: string): string | null {
  return /^[A-Za-z0-9-]*$/.test(prefix.trim()) ? null : 'Use only letters, numbers and "-".'
}

export function formatTemplateProblem(raw: string, padding = 4, reset: ResetPeriod = 'financial_year'): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return 'Enter an invoice number format template.'
  if (trimmed.length > MAX_TEMPLATE_LENGTH) return `Format template can be at most ${MAX_TEMPLATE_LENGTH} characters.`
  if (!trimmed.includes('{SEQ}')) return 'Pattern must include {SEQ}.'
  for (const match of trimmed.matchAll(/\{([^}]*)\}/g)) {
    const token = match[1] ?? ''
    if (!TOKENS.has(token)) return `Unknown token {${token}}. Allowed: {FY}, {YYYY}, {YY}, {MM}, {DD}, {SEQ}, {DEVICE}.`
  }
  const literal = trimmed.replace(/\{[^}]*\}/g, '')
  if (literal.includes('{') || literal.includes('}')) return 'Unmatched brace in format template.'
  if (!/^[A-Za-z0-9/-]*$/.test(literal)) return 'Use only letters, numbers, "-" and "/".'
  const hasYear = trimmed.includes('{YYYY}') || trimmed.includes('{YY}')
  const hasFy = trimmed.includes('{FY}')
  if (reset === 'daily' && !(trimmed.includes('{DD}') && trimmed.includes('{MM}') && (hasYear || hasFy))) {
    return 'With this reset the pattern needs {DD}, {MM} and a year ({FY} or {YYYY}), otherwise numbers repeat.'
  }
  if (reset === 'monthly' && !(trimmed.includes('{MM}') && (hasYear || hasFy))) {
    return 'With this reset the pattern needs {MM} and a year ({FY} or {YYYY}), otherwise numbers repeat.'
  }
  if (reset === 'financial_year' && !(hasFy || (trimmed.includes('{MM}') && hasYear))) {
    return 'With this reset the pattern needs {FY}, otherwise numbers repeat.'
  }
  // Mirror server validation (billing_math.py): worst-case multi-device code is "BB".
  const withDevice = trimmed.includes('{DEVICE}') ? trimmed : trimmed.replace('{SEQ}', '{DEVICE}{SEQ}')
  const longest = numberPreview(withDevice.replaceAll('{DEVICE}', 'BB'), padding, 1, new Date(2026, 11, 31))
  if (longest.length > MAX_NUMBER_LENGTH) return `Too long: ${longest.length} characters (GST allows ${MAX_NUMBER_LENGTH}).`
  return null
}

/** The next number this pattern issues today (another device's letter is added on save). */
export function numberPreview(template: string, padding: number, next: number, now = new Date()): string {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate()
  const fyStart = m >= 3 ? y : y - 1
  const fy = `${String(fyStart % 100).padStart(2, '0')}${String((fyStart + 1) % 100).padStart(2, '0')}`
  const pad = Number.isInteger(padding) ? Math.min(8, Math.max(1, padding)) : 4
  const seq = String(Number.isInteger(next) && next >= 1 ? next : 1).padStart(pad, '0')
  return template
    .replaceAll('{FY}', fy).replaceAll('{YYYY}', String(y)).replaceAll('{YY}', String(y % 100).padStart(2, '0'))
    .replaceAll('{MM}', String(m + 1).padStart(2, '0')).replaceAll('{DD}', String(d).padStart(2, '0'))
    .replaceAll('{SEQ}', seq).replaceAll('{DEVICE}', '')
}
