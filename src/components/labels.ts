import { PAYMENT_STATUS } from '../lib/vocabulary'
/** Words for the codes and dates the API sends, so the screens never show raw values
 * ("2026-11-01", "partial", "upi", "own_use"). One place, the same everywhere. */

const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

/** "2026-11-01" or an ISO timestamp → "1 Nov 2026". Unknown text is returned as is. */
export function day(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)
  return Number.isNaN(date.getTime()) ? value : DAY.format(date)
}

/** "Today", "Yesterday" or "1 Nov 2026", for lists people read from the top. */
export function nearDay(value: string | null | undefined, now = new Date()): string {
  const text = day(value)
  if (text === DAY.format(now)) return 'Today'
  return text === DAY.format(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)) ? 'Yesterday' : text
}

/** Rows already in date order, under headings: consecutive rows with the same heading go together. */
function grouped<T>(rows: readonly T[], heading: (row: T) => string): [string, T[]][] {
  const groups: [string, T[]][] = []
  for (const row of rows) {
    const title = heading(row)
    const last = groups.at(-1)
    if (last?.[0] === title) last[1].push(row); else groups.push([title, [row]])
  }
  return groups
}
export const byDay = <T>(rows: readonly T[], at: (row: T) => string) => grouped(rows, row => nearDay(at(row)))
export const byMonth = <T>(rows: readonly T[], at: (row: T) => string) => grouped(rows, row => new Date(`${at(row).slice(0, 7)}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }))

/** "1 Nov 2026" or "1 – 30 Nov 2026" for a period. */
export function dayRange(from: string, to: string): string {
  return from === to ? day(from) : `${day(from)} – ${day(to)}`
}

function words(code: string): string {
  const text = code.replace(/_/g, ' ').trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const METHODS: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer', bank_transfer: 'Bank transfer', online: 'Online', credit: 'Credit', cheque: 'Cheque' }
export const paymentMethod = (code: string | null | undefined) => (code ? METHODS[code] ?? words(code) : '—')

export const paymentStatus = (code: string) => PAYMENT_STATUS[code] ?? words(code)

const ROLES: Record<string, string> = { owner: 'Owner', admin: 'Admin', staff: 'Staff' }
export const roleLabel = (code: string) => ROLES[code] ?? words(code)

const REASONS: Record<string, string> = { damage: 'Damaged', expired: 'Expired', theft: 'Lost / theft', return: 'Customer return', own_use: 'Own use', count: 'Stock count corrected', other: 'Other', purchase_reversal: 'Purchase reversed', purchase_return: 'Purchase return' }
export const stockReason = (code: string | null | undefined) => (code ? REASONS[code] ?? words(code) : '')

const ACTIONS: Record<string, string> = { created: 'Created', payment: 'Payment recorded', cancelled: 'Cancelled', credit_note: 'Items returned', refund: 'Refund', marked_unpaid: 'Marked unpaid (payments reversed)', commission: 'Commission changed' }
export const billAction = (code: string) => ACTIONS[code] ?? words(code)
