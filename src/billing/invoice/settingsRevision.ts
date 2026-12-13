import type { components } from '../../api/schema'
import { ApiError, api } from '../../api/client'
import type { InvoiceSettings } from '../queries'

type Change = components['schemas']['InvoiceSettingsIn']
export const SETTINGS_FIELDS = [
  ['shop_name', 'Store name'], ['shop_address', 'Address'], ['shop_phone', 'Phone'], ['shop_email', 'Email'], ['shop_gstin', 'GSTIN'],
  ['shop_city', 'City'], ['shop_state_code', 'State'], ['shop_pincode', 'Pincode'], ['shop_pan', 'PAN'], ['shop_industry_type', 'Industry type'],
  ['shop_tds_enabled', 'TDS'], ['shop_tcs_enabled', 'TCS'],
  ['low_stock_threshold', 'Default low-stock threshold'], ['gst_scheme', 'GST registration'], ['default_gst_percent', 'Default GST'],
  ['invoice_title', 'Invoice title'], ['footer_text', 'Footer'], ['paper_size', 'Default paper'], ['upi_id', 'UPI ID'], ['terms_text', 'Terms'], ['bank_details', 'Bank details'],
  ['round_off_total', 'Round off total'], ['shop_logo', 'Store logo'], ['digital_signature', 'Signature'],
] as const

type ExtraDetail = components['schemas']['ExtraDetail']

/** List fields, compared and sent whole. Blank detail rows are dropped. */
export const LIST_FIELDS = [['shop_business_types', 'Business type'], ['shop_extra_details', 'More details']] as const
type ListKey = typeof LIST_FIELDS[number][0]

export function cleanExtraDetails(rows: readonly ExtraDetail[] | null | undefined): ExtraDetail[] {
  return (rows ?? []).map(r => ({ name: r.name.trim().replace(/\s+/g, ' '), value: r.value.trim().replace(/\s+/g, ' ') })).filter(r => r.name || r.value)
}

function listValue(key: ListKey, s: InvoiceSettings): unknown[] {
  return key === 'shop_extra_details' ? cleanExtraDetails(s.shop_extra_details) : [...(s.shop_business_types ?? [])].sort()
}

const listChanged = (key: ListKey, a: InvoiceSettings, b: InvoiceSettings) => JSON.stringify(listValue(key, a)) !== JSON.stringify(listValue(key, b))

export function requireSettingsRevision(value: InvoiceSettings): string {
  if (typeof value.revision !== 'string' || value.revision.length > 30 || !/^s1:\d+$/.test(value.revision)) throw new ApiError(409, 'unsupported_settings_contract', 'This server cannot confirm safe settings editing. Your changes are kept. Update or reconnect to a compatible Storely server before saving.')
  return value.revision
}

export async function assertSettingsRevisionSupport(shop: string): Promise<void> {
  let value: unknown
  try { value = await api.get<components['schemas']['CapabilitiesOut']>(`/v1/shops/${shop}/capabilities`) }
  catch (failure) {
    if (failure instanceof ApiError && failure.status === 404 && failure.code === 'http_404') throw new ApiError(409, 'unsupported_settings_contract', 'This server does not support guarded settings edits. Your changes are kept; update the Storely server before saving.')
    throw failure
  }
  const record = (data: unknown): data is Record<string, unknown> => !!data && typeof data === 'object' && !Array.isArray(data)
  if (!record(value) || value.contract_version !== 1 || value.shop_id !== shop || !['owner', 'admin', 'staff'].includes(String(value.role)) || !record(value.features) || value.features.settings_revision !== 1) {
    throw new ApiError(409, 'unsupported_settings_contract', 'This server cannot confirm safe settings editing. Your changes are kept. Update or reconnect to a compatible Storely server before saving.')
  }
}

/** Compare against the snapshot this editor opened or explicitly reviewed, never a live cache prop. */
export function settingsChanges(base: InvoiceSettings, mine: InvoiceSettings): Change {
  const out: Change = {}
  for (const [key] of SETTINGS_FIELDS) {
    if ((mine[key] ?? '') !== (base[key] ?? '')) Object.assign(out, { [key]: typeof mine[key] === 'string' ? mine[key].trim() || null : mine[key] })
  }
  for (const [key] of LIST_FIELDS) if (listChanged(key, mine, base)) Object.assign(out, { [key]: listValue(key, mine) })
  const show = Object.fromEntries(Object.entries(mine.show).filter(([key, value]) => base.show[key] !== value))
  if (Object.keys(show).length) out.show = show
  return out
}

export function rebaseSettings(base: InvoiceSettings, mine: InvoiceSettings, latest: InvoiceSettings): InvoiceSettings {
  const merged = { ...latest, show: { ...latest.show } }
  for (const [key] of SETTINGS_FIELDS) if ((mine[key] ?? '') !== (base[key] ?? '')) Object.assign(merged, { [key]: mine[key] })
  for (const [key] of LIST_FIELDS) if (listChanged(key, mine, base)) Object.assign(merged, { [key]: mine[key] })
  for (const [key, value] of Object.entries(mine.show)) if (base.show[key] !== value) merged.show[key] = value
  return merged
}

export function settingsReview(base: InvoiceSettings, mine: InvoiceSettings, latest: InvoiceSettings) {
  const display = (key: string, value: unknown) => key === 'shop_logo' || key === 'digital_signature' ? value ? 'Image set' : 'No image' : typeof value === 'boolean' ? value ? 'On' : 'Off' : String(value ?? '') || 'None'
  const rows = SETTINGS_FIELDS.filter(([key]) => (mine[key] ?? '') !== (base[key] ?? '')).map(([key, label]) => ({ label: String(label), current: display(key, latest[key]), mine: display(key, mine[key]) }))
  const listText = (key: ListKey, s: InvoiceSettings) => key === 'shop_extra_details'
    ? cleanExtraDetails(s.shop_extra_details).map(d => `${d.name} = ${d.value}`).join('; ') || 'None'
    : (s.shop_business_types ?? []).join(', ') || 'None'
  for (const [key, label] of LIST_FIELDS) if (listChanged(key, mine, base)) rows.push({ label, current: listText(key, latest), mine: listText(key, mine) })
  for (const [key, value] of Object.entries(mine.show)) if (base.show[key] !== value) rows.push({ label: `Invoice visibility: ${key.replace(/^show_/, '').replace(/_/g, ' ')}`, current: latest.show[key] ? 'On' : 'Off', mine: value ? 'On' : 'Off' })
  return rows
}
