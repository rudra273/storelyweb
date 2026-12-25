import { addDays, todayIst } from './shared'
/** The last 30 full India days, oldest first. */
export const last30Days = () => { const today = todayIst(); return Array.from({ length: 30 }, (_, i) => addDays(today, i - 30)) }
