import type { Job } from '../../permissions'

/** Each job in the phone's words. */
export const JOB_INFO: Record<Job, { title: string; hint: string; icon: string }> = {
  billing: { title: 'Billing', hint: 'Make bills, take payments', icon: 'invoice' },
  items: { title: 'Items and stock', hint: 'Add and change items', icon: 'products' },
  purchases: { title: 'Purchases', hint: 'Add supplier bills, see cost', icon: 'suppliers' },
  returns: { title: 'Returns', hint: 'Cancel bills, take returns', icon: 'return' },
  expenses: { title: 'Expenses', hint: 'Add shop expenses', icon: 'expenses' },
  reports: { title: 'Reports', hint: 'See sales and profit', icon: 'reports' },
}
