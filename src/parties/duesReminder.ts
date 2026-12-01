import { formatMoney } from '../lib/money'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** 'dd MMM yyyy', as Dart's DateFormat writes it (ICU would say "Sept"). */
const dayText = (iso: string) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` }

/** The phone's WhatsApp payment reminder (lib/services/dues_reminder.dart), word for word. */
export function reminderMessage({ customerName, shopName, due, billCount, oldest, upiId = '' }: {
  customerName: string
  shopName: string
  /** What the unpaid bills still owe, from the server. */
  due: string
  billCount: number
  /** When the oldest unpaid bill was made. */
  oldest: string | null
  upiId?: string | null
}): string {
  let text = `Namaste ${customerName},\n\nThis is a gentle reminder from ${shopName}. Your pending amount is ${formatMoney(due)} on ${billCount} bill${billCount === 1 ? '' : 's'}`
  if (oldest) text += ` (since ${dayText(oldest)})`
  text += '.\n'
  if (upiId?.trim()) text += `\nPay by UPI: ${upiId.trim()}\n`
  return `${text}\nThank you!`
}

/** wa.me link for an Indian number (adds 91 to 10-digit numbers), or null without a usable phone. */
export function whatsAppLink(phone: string | null | undefined, text: string): string | null {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (!digits || digits === '91') return null
  const number = digits.length === 10 ? `91${digits}` : digits
  return `https://wa.me/${number}?${new URLSearchParams({ text })}`
}
