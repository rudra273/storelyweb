// The invoice design settings (bill_settings.invoice_template, thermal_template, theme_color,
// print_copies, copy_labels), compared by their effective values so an absent field from an
// older server and its default never count as an edit.
import { clampCopies, cleanThemeColor, pageDesign, thermalDesign, THEME_COLORS } from '../designs'
import type { DesignSettings } from '../view/buildInvoiceView'

export interface DesignValues {
  invoice_template: string
  thermal_template: string
  theme_color: string | null
  print_copies: number
  copy_labels: boolean
}

export function designValues(s: DesignSettings): DesignValues {
  return {
    invoice_template: pageDesign(s.invoice_template).id,
    thermal_template: thermalDesign(s.thermal_template).id,
    theme_color: cleanThemeColor(s.theme_color),
    print_copies: clampCopies(s.print_copies ?? 1),
    copy_labels: s.copy_labels !== false,
  }
}

const LABELS: Record<keyof DesignValues, string> = {
  invoice_template: 'Invoice design', thermal_template: 'Receipt style', theme_color: 'Theme colour', print_copies: 'Copies', copy_labels: 'Label copies',
}

function display(key: keyof DesignValues, v: DesignValues): string {
  if (key === 'invoice_template') return pageDesign(v.invoice_template).name
  if (key === 'thermal_template') return thermalDesign(v.thermal_template).name
  if (key === 'theme_color') return v.theme_color ? THEME_COLORS.find(c => c.hex === v.theme_color)?.name ?? v.theme_color : 'Default'
  if (key === 'copy_labels') return v.copy_labels ? 'On' : 'Off'
  return String(v[key])
}

const keys = Object.keys(LABELS) as (keyof DesignValues)[]

/** The design fields that differ from the opened snapshot, for the PATCH body. */
export function designChanges(base: DesignSettings, mine: DesignSettings): Partial<DesignValues> {
  const a = designValues(base), b = designValues(mine)
  return Object.fromEntries(keys.filter(k => a[k] !== b[k]).map(k => [k, b[k]]))
}


export function designReview(base: DesignSettings, mine: DesignSettings, latest: DesignSettings) {
  const changed = designChanges(base, mine)
  const l = designValues(latest), m = designValues(mine)
  return (Object.keys(changed) as (keyof DesignValues)[]).map(k => ({ label: LABELS[k], current: display(k, l), mine: display(k, m) }))
}
