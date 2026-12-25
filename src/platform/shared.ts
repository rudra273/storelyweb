import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { api } from '../api/client'
import type { Agent, Day, FeatureKey } from './contract'

export type { Schemas } from './contract'
export const PAGE = 25
export function usePlatform<T>(path: string, options: { enabled?: boolean; keep?: boolean } = {}) {
  return useQuery({
    queryKey: ['platform', path], queryFn: ({ signal }) => api.get<T>(`/v1/platform${path}`, { signal }), retry: false, enabled: options.enabled ?? true,
    // Changing the range or page keeps the last answer on screen instead of flashing.
    placeholderData: options.keep ? keepPreviousData : undefined,
  })
}
export function useRefreshPlatform() {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: ['platform'] })
}
export const query = (values: Record<string, string | number | null | undefined>) =>
  '?' + new URLSearchParams(Object.entries(values).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => [k, String(v)]))

export const RANGES = [['7', '7 days'], ['30', '30 days'], ['90', '90 days']] as const
/** The range lives in the address, so a link or a refresh keeps it. */
export function useRange() {
  const [params, setParams] = useSearchParams()
  const days = RANGES.some(([v]) => v === params.get('days')) ? Number(params.get('days')) : 30
  const setDays = (value: string) => setParams(before => { const next = new URLSearchParams(before); next.set('days', value); return next }, { replace: true })
  return { days, setDays }
}

const DAY_MS = 86400000
const asUtc = (day: Day) => new Date(`${day}T00:00:00Z`)
export const addDays = (day: Day, n: number): Day => new Date(asUtc(day).getTime() + n * DAY_MS).toISOString().slice(0, 10)
export const formatDay = (day: Day, year = false) => asUtc(day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC', ...(year ? { year: 'numeric' as const } : {}) })
/** Today in India, where every day in the panel is counted. */
export const todayIst = (now = new Date()): Day => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
export const formatDate = (value: string | null | undefined) => value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—'
export const date = (value: string | null | undefined) => value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—'
export function ago(value: string | null | undefined) {
  if (!value) return 'Never'
  const days = Math.round((asUtc(todayIst()).getTime() - asUtc(todayIst(new Date(value))).getTime()) / DAY_MS)
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`
}
export function localDate(value: string | null | undefined) {
  if (!value) return ''
  const d = new Date(value)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export const count = (n: number) => n.toLocaleString('en-IN')
export const plural = (n: number, one: string, many = one + 's') => `${count(n)} ${n === 1 ? one : many}`
export const people = (n: number) => plural(n, 'person', 'people')
/** Rupees for display. An unknown cost is never shown as ₹0. */
/** An estimate: paise only for small amounts. Money someone paid uses `paid`. */
export function rupees(value: string | null | undefined) {
  const n = Number(value)
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return 'Unknown'
  return n.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: Math.abs(n) < 100 && n % 1 ? 2 : 0 })
}
/** Part-known cost: "at least" the known part, and Unknown when nothing is known. */
export function estimate(value: string | null, complete: boolean) {
  if (complete) return rupees(value)
  return Number(value) > 0 ? `at least ${rupees(value)}` : 'Unknown'
}
/** Money that was really paid, always exact. */
export const paid = (value: string) => Number(value).toLocaleString('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: Number(value) % 1 ? 2 : 0, maximumFractionDigits: 2 })
export const words = (value: string) => value.replace(/[._-]/g, ' ').replace(/^\w/, c => c.toUpperCase()).replace(/^(Ai|Mfa|Csv)\b/, m => m.toUpperCase())

export const AGENTS: { key: Agent; name: string; color: string }[] = [
  { key: 'analyst', name: 'Analyst', color: 'var(--pf-analyst)' },
  { key: 'biller', name: 'Biller', color: 'var(--pf-biller)' },
  { key: 'stocker', name: 'Stocker', color: 'var(--pf-stocker)' },
]
export const FEATURES: Record<FeatureKey, string> = { bills: 'Bills', purchases: 'Purchases', expenses: 'Expenses', returns: 'Returns', staff: 'Staff', ai: 'Storely AI' }

/** Longer ranges are drawn by week so the bars stay readable. */
export function buckets<T extends { day: Day }>(rows: T[]): { label: string; rows: T[] }[] {
  if (rows.length < 60) return rows.map(r => ({ label: formatDay(r.day), rows: [r] }))
  const out: { label: string; rows: T[] }[] = []
  for (let end = rows.length; end > 0; end -= 7) {
    const part = rows.slice(Math.max(0, end - 7), end)
    out.unshift({ label: `${formatDay(part[0]!.day)} – ${formatDay(part[part.length - 1]!.day)}`, rows: part })
  }
  return out
}
export const sum = <T,>(rows: T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0)

/** Why a change cannot be shown, or null when both periods were fully counted. */
export function countingNote(recordedFrom: Day | null, from: Day, days: number): string | null {
  if (!recordedFrom) return 'Counting has not started'
  if (recordedFrom > from) return `Counting since ${formatDay(recordedFrom, true)}`
  if (recordedFrom > addDays(from, -days)) return 'No earlier period to compare yet'
  return null
}
