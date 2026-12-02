// Invoice designs and theme colours, by the same ids and names as the phone
// (lib/invoice/templates/template_registry.dart, invoice_theme_colors.dart). Ids are stored
// in bill_settings and never change; unknown ids fall back to Classic / Simple.

export interface DesignChoice {
  id: string
  name: string
  /** One line for the gallery. */
  description: string
  /** Uses the theme colour for bands and accents (false: black and grey, title tinted at most). */
  usesThemeColor: boolean
}

export const PAGE_DESIGNS: readonly DesignChoice[] = [
  { id: 'advanced_gst', name: 'Advanced GST', description: 'Full GST tax invoice with HSN, CGST/SGST/IGST and HSN summary', usesThemeColor: true },
  { id: 'tally', name: 'Tally style', description: 'Ruled grid like a Tally invoice, with declaration and HSN summary', usesThemeColor: false },
  { id: 'classic', name: 'Classic', description: "Storely's original invoice with bordered boxes", usesThemeColor: false },
  { id: 'modern', name: 'Modern', description: 'Colour header band, large total and light table', usesThemeColor: true },
  { id: 'simple', name: 'Simple', description: 'Minimal layout with thin rules and white space', usesThemeColor: true },
  { id: 'compact', name: 'Compact', description: 'Dense one-page layout for long item lists', usesThemeColor: true },
]

export const THERMAL_DESIGNS: readonly DesignChoice[] = [
  { id: 'compact', name: 'Compact', description: 'Item, qty and amount on one line; fewest lines', usesThemeColor: false },
  { id: 'advanced', name: 'Advanced', description: 'Qty, rate, discount, GST and amount per item, with a tax summary', usesThemeColor: false },
  { id: 'simple', name: 'Simple', description: 'Item, qty x rate and amount, with tax lines', usesThemeColor: false },
  { id: 'classic', name: 'Classic', description: 'Shop receipt with item, qty, rate; no tax lines', usesThemeColor: false },
]

export const DEFAULT_PAGE_DESIGN = 'classic'
export const DEFAULT_THERMAL_DESIGN = 'simple'

export function pageDesign(id: string | null | undefined): DesignChoice {
  return PAGE_DESIGNS.find(d => d.id === id) ?? PAGE_DESIGNS.find(d => d.id === DEFAULT_PAGE_DESIGN)!
}

export function thermalDesign(id: string | null | undefined): DesignChoice {
  return THERMAL_DESIGNS.find(d => d.id === id) ?? THERMAL_DESIGNS.find(d => d.id === DEFAULT_THERMAL_DESIGN)!
}

export interface ThemeColor { id: string; name: string; hex: string }

/** Preset colours. Null theme_color ("Default") keeps each design's own colours. */
export const THEME_COLORS: readonly ThemeColor[] = [
  { id: 'amber', name: 'Storely amber', hex: '#F5A623' },
  { id: 'navy', name: 'Navy', hex: '#1F3A5F' },
  { id: 'green', name: 'Green', hex: '#2E7D32' },
  { id: 'teal', name: 'Teal', hex: '#00796B' },
  { id: 'maroon', name: 'Maroon', hex: '#7B1E2B' },
  { id: 'purple', name: 'Purple', hex: '#5B3E8C' },
  { id: 'grey', name: 'Grey', hex: '#5F6B73' },
  { id: 'black', name: 'Black', hex: '#212121' },
]

/** '#RRGGBB' (upper case) for a 6-digit hex with or without '#', else null (BillSettings.cleanThemeColor). */
export function cleanThemeColor(value: unknown): string | null {
  let text = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (text.startsWith('#')) text = text.slice(1)
  return /^[0-9A-F]{6}$/.test(text) ? `#${text}` : null
}

export const MIN_COPIES = 1
export const MAX_COPIES = 3

export function clampCopies(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 1
  return Math.min(MAX_COPIES, Math.max(MIN_COPIES, n))
}

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [0, 2, 4].map(i => parseInt(hex.slice(1 + i, 3 + i), 16)) as Rgb
const toHex = ([r, g, b]: Rgb) => `#${[r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export interface Tones {
  /** Full colour (rules, bars). */
  accent: string
  /** Dark enough for text on white (titles). */
  accentInk: string
  /** Very light tint behind dark text (bands, table headers). */
  tint: string
  /** Lighter still (zebra rows). */
  wash: string
}

/** Android PageTones: text stays dark; the colour only fills light bands and draws rules. */
export function tones(accent: string | null, fallback = '#37474F'): Tones {
  const base = rgb(cleanThemeColor(accent) ?? fallback)
  const light = luminance(base) > 0.35
  return {
    accent: toHex(base),
    accentInk: toHex(light ? mix(base, [0, 0, 0], 0.45) : base),
    tint: toHex(mix(base, [255, 255, 255], 0.86)),
    wash: toHex(mix(base, [255, 255, 255], 0.95)),
  }
}
