import { reminderMessage, whatsAppLink } from '../parties/duesReminder'
import type { BillDetail } from './queries'

type Bill = BillDetail['bill']

/** The phone's Remind on a bill (bill_quick_sheet.dart): the DuesReminder text for this one bill. */
export function billReminderLink(bill: Pick<Bill, 'customer_name' | 'customer_phone' | 'balance_due' | 'created_at'>, shopName: string, upiId?: string | null): string | null {
  return whatsAppLink(bill.customer_phone, reminderMessage({
    customerName: bill.customer_name ?? '',
    shopName,
    due: bill.balance_due,
    billCount: 1,
    oldest: bill.created_at,
    upiId,
  }))
}
