import { useState } from 'react'
import { useBillingQuery, type InvoiceSettings } from '../queries'
import type { Paper } from './InvoiceDocument'
import { clampCopies, MAX_COPIES, MIN_COPIES, PAGE_DESIGNS, pageDesign, THERMAL_DESIGNS, thermalDesign } from './designs'
import type { DesignSettings } from './view/buildInvoiceView'

export const PAPERS: { value: Paper; setting: 'a4' | 'a5' | '80mm' | '58mm'; label: string; guidance: string }[] = [
  { value: 'A4', setting: 'a4', label: 'A4', guidance: '210 × 297 mm sheet · Print at 100% scale with default margins.' },
  { value: 'A5', setting: 'a5', label: 'A5', guidance: '148 × 210 mm half-sheet · Print at 100% scale with default margins.' },
  { value: '80mm', setting: '80mm', label: 'Receipt 80 mm', guidance: '80 mm thermal roll (~72 mm printable) · Set margins to None and scale to 100%.' },
  { value: '58mm', setting: '58mm', label: 'Receipt 58 mm', guidance: '58 mm thermal roll (~48 mm printable) · Set margins to None and scale to 100%.' },
]

// Paper widths at 96 dpi: previews lay the page out at its real width, then shrink it.
export const PAPER_PX: Record<Paper, number> = { A4: 794, A5: 559, '80mm': 302, '58mm': 219 }

export const isThermal = (paper: Paper) => paper === '80mm' || paper === '58mm'

export function resolvePaper(value: string | null | undefined): Paper {
  const v = (value ?? '').trim().toLowerCase()
  if (v === 'a5') return 'A5'
  if (v === '80mm') return '80mm'
  if (v === '58mm') return '58mm'
  return 'A4'
}

export function paperGuidance(paper: Paper): string {
  return PAPERS.find(p => p.value === paper)?.guidance ?? PAPERS[0]!.guidance
}

/** One-off invoice choices for a single bill (Android InvoiceOptions): never saved. */
export interface InvoiceOptions {
  paper: Paper
  pageTemplate: string
  thermalTemplate: string
  copies: number
}

export function readInvoiceOptions(value: unknown): Partial<InvoiceOptions> {
  if (!value || typeof value !== 'object') return {}
  const input = value as Partial<InvoiceOptions>
  return {
    ...(PAPERS.some(option => option.value === input.paper) ? { paper: input.paper } : {}),
    ...(PAGE_DESIGNS.some(option => option.id === input.pageTemplate) ? { pageTemplate: input.pageTemplate } : {}),
    ...(THERMAL_DESIGNS.some(option => option.id === input.thermalTemplate) ? { thermalTemplate: input.thermalTemplate } : {}),
    ...(typeof input.copies === 'number' && Number.isInteger(input.copies) && input.copies >= MIN_COPIES && input.copies <= MAX_COPIES ? { copies: input.copies } : {}),
  }
}

/** What the saved settings would print. */
export function savedInvoiceOptions(settings: InvoiceSettings | undefined): InvoiceOptions {
  const s = settings as DesignSettings | undefined
  return {
    paper: resolvePaper(s?.paper_size),
    pageTemplate: pageDesign(s?.invoice_template).id,
    thermalTemplate: thermalDesign(s?.thermal_template).id,
    copies: clampCopies(s?.print_copies ?? 1),
  }
}

/** The shop's saved paper and design, and choices for this print only. Picking here never
 * changes the saved defaults. */
export function useInvoicePaper(initial?: unknown) {
  const settings = useBillingQuery<InvoiceSettings>('invoice-settings', 'invoice-settings')
  const [chosen, setChosen] = useState(() => readInvoiceOptions(initial))
  const saved = savedInvoiceOptions(settings.data)
  const options: InvoiceOptions = { ...saved, ...chosen }
  const oneOff = (Object.keys(chosen) as (keyof InvoiceOptions)[]).some(key => chosen[key] !== saved[key])
  return {
    settings,
    paper: options.paper,
    saved: saved.paper,
    setPaper: (paper: Paper) => setChosen(c => ({ ...c, paper })),
    options,
    savedOptions: saved,
    oneOff,
    setOptions: (patch: Partial<InvoiceOptions>) => setChosen(c => ({ ...c, ...patch })),
    resetOptions: () => setChosen({}),
  }
}
