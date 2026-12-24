import type { Policy } from '../../assist/contract'

export type Quotas = Policy['quotas']
export type LimitDraft = Record<keyof Quotas, string>

/** Bounds match the API and database. A backup model call never counts. */
export const limitFields: { key: keyof Quotas; label: string; min: number; max: number }[] = [
  { key: 'free_questions', label: 'Questions per Free owner', min: 1, max: 50 },
  { key: 'premium_questions', label: 'Questions per Premium owner and staff', min: 1, max: 200 },
  { key: 'all_questions', label: 'Questions, all shops together', min: 1, max: 5000 },
  { key: 'free_pool', label: 'Of those, most that Free shops may use', min: 0, max: 5000 },
  { key: 'free_voice', label: 'Voice turns per Free owner', min: 0, max: 20 },
  { key: 'premium_voice', label: 'Voice turns per Premium owner and staff', min: 0, max: 100 },
  { key: 'all_voice', label: 'Voice turns, all shops together', min: 0, max: 1000 },
  { key: 'free_seconds', label: 'Biller mic seconds per Free owner', min: 0, max: 3600 },
  { key: 'premium_seconds', label: 'Biller mic seconds per Premium owner and staff', min: 0, max: 36000 },
  { key: 'all_seconds', label: 'Biller mic seconds, all shops together', min: 0, max: 1000000 },
  { key: 'free_reads', label: 'Stocker reads per Free owner', min: 0, max: 20 },
  { key: 'premium_reads', label: 'Stocker reads per Premium owner and staff', min: 0, max: 500 },
  { key: 'all_reads', label: 'Stocker reads, all shops together', min: 0, max: 20000 },
]

export const toDraft = (q: Quotas) =>
  Object.fromEntries(limitFields.map(f => [f.key, String(q[f.key])])) as LimitDraft

export const fromDraft = (d: LimitDraft) =>
  Object.fromEntries(limitFields.map(f => [f.key, Number(d[f.key])])) as Quotas

/** The reason a draft cannot be published, if any. */
export function limitProblem(d: LimitDraft) {
  const bad = limitFields.find(f => !/^\d+$/.test(d[f.key]) || Number(d[f.key]) < f.min || Number(d[f.key]) > f.max)
  if (bad) return `${bad.label}: enter a whole number from ${bad.min} to ${bad.max}.`
  if (Number(d.free_pool) > Number(d.all_questions)) return 'Free shops cannot be allowed more questions than all shops together.'
  return ''
}

export const describeLimits = (q: Quotas) =>
  `Daily questions: Free ${q.free_questions}, Premium ${q.premium_questions}, all shops ${q.all_questions} (Free up to ${q.free_pool}) · `
  + `Daily voice turns: Free ${q.free_voice}, Premium ${q.premium_voice}, all shops ${q.all_voice} · `
  + `Daily Biller mic seconds: Free ${q.free_seconds}, Premium ${q.premium_seconds}, all shops ${q.all_seconds} · `
  + `Daily Stocker reads: Free ${q.free_reads}, Premium ${q.premium_reads}, all shops ${q.all_reads}`
