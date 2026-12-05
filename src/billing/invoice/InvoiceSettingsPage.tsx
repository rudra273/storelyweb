import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { api, ApiError } from '../../api/client'
import type { components } from '../../api/schema'
import { Alert, Field, Loading } from '../../components/ui/ui'
import { useAction } from '../../components/useAction'
import { useFirstError } from '../../components/useFirstError'
import { emailProblem, gstinProblem, shopPhoneProblem, upiProblem } from '../../lib/validate'
import { imageSrc, prepareImage } from '../../lib/images'
import { Button, PageHeader } from '../../components/ui/workspace'
import { useAuth } from '../../auth/context'
import { useShop } from '../../shops/context'
import type { Paper } from './InvoiceDocument'
import { isThermal, PAPERS, paperGuidance, resolvePaper } from './paper'
import { useDirtyClose, useLeaveGuard } from '../../lib/dirty'
import { Link, useSearchParams } from 'react-router'
import { useBillingQuery, type InvoiceSettings } from '../queries'
import { findSettings, type SettingsSearchEntry, type SettingsTab } from './settingsSearch'
import { lowStockThresholdProblem } from './lowStockThreshold'
import { pricingSettingsProblems, PRICING_SETTING_KEYS } from './pricingDefaults'
import { assertSettingsRevisionSupport, rebaseSettings, requireSettingsRevision, settingsChanges, settingsReview } from './settingsRevision'
import type { RoundOffMode, TaxMode } from '../checkout/cart'
import { MAX_COPIES, MIN_COPIES } from './designs'
import { designChanges, designReview, designValues } from './settings/designFields'
import { DesignPicker } from './settings/DesignPicker'
import { NumberingCard } from './settings/NumberingCard'
import { formatTemplate, formatTemplateProblem, nextSequence, numberPreview, prefixProblem, resetPeriod, sequencePadding, simplePrefix, type NumberingSettings } from './settings/numbering'
import { PreviewPanel } from './settings/PreviewPanel'
import { Segmented, SettingsSection, SwitchRow } from './settings/rows'
import { sampleBill } from './settings/sampleBill'
import { BUSINESS_TYPES, extraDetailsProblem, INDUSTRIES, MAX_EXTRA_DETAILS, panFromGstin, panProblem, pincodeProblem } from './settings/storeProfile'
import { STATE_OPTIONS } from '../../lib/states'

type Change = components['schemas']['InvoiceSettingsIn']
type ShowKey = keyof NonNullable<Change['show']>
type Settings = NumberingSettings & {
  default_tax_mode?: TaxMode
  round_off_mode?: RoundOffMode
  round_off_increment?: string
}

const ROUND_OFF_INCREMENTS = [
  { value: '0.50', label: '₹0.50' },
  { value: '1.00', label: '₹1' },
  { value: '5.00', label: '₹5' },
  { value: '10.00', label: '₹10' },
] as const

const effectiveTaxMode = (s: Settings): TaxMode => (s.default_tax_mode === 'exclusive' ? 'exclusive' : 'inclusive')
const effectiveRoundOffMode = (s: Settings): RoundOffMode => {
  if (s.round_off_mode === 'none' || s.round_off_mode === 'nearest' || s.round_off_mode === 'up' || s.round_off_mode === 'down') return s.round_off_mode
  return s.round_off_total ? 'nearest' : 'none'
}
const normalizeIncrement = (raw: string | number | null | undefined): string => {
  if (raw === null || raw === undefined || raw === '') return '1.00'
  const n = Number(raw)
  return n === 0.5 ? '0.50' : n === 5 ? '5.00' : n === 10 ? '10.00' : '1.00'
}

/** Fields compared by their effective value (an absent field and its default are the same). */
const EFFECTIVE: { key: keyof Settings; label: string; of: (s: Settings) => string | number }[] = [
  { key: 'default_tax_mode', label: 'Default rate tax mode', of: effectiveTaxMode },
  { key: 'round_off_increment', label: 'Round-off increment', of: s => normalizeIncrement(s.round_off_increment) },
  { key: 'format_template', label: 'Format template', of: s => formatTemplate(s).trim() },
  { key: 'sequence_padding', label: 'Sequence padding', of: sequencePadding },
  { key: 'reset_period', label: 'Reset period', of: resetPeriod },
  { key: 'next_sequence', label: 'Next number', of: nextSequence },
]
const NUMBERING = EFFECTIVE.slice(2)

function allSettingsChanges(base: Settings, mine: Settings): Record<string, unknown> {
  const out: Record<string, unknown> = { ...settingsChanges(base, mine), ...designChanges(base, mine) }
  for (const f of EFFECTIVE) if (f.of(mine) !== f.of(base)) out[f.key] = f.of(mine)
  if (effectiveRoundOffMode(mine) !== effectiveRoundOffMode(base)) {
    out.round_off_mode = effectiveRoundOffMode(mine)
    out.round_off_total = effectiveRoundOffMode(mine) !== 'none'
  }
  return out
}

function allRebaseSettings(base: Settings, mine: Settings, latest: Settings): Settings {
  const merged: Settings = { ...rebaseSettings(base, mine, latest), ...(designChanges(base, mine) as Partial<Settings>) }
  for (const f of EFFECTIVE) if (f.of(mine) !== f.of(base)) Object.assign(merged, { [f.key]: f.of(mine) })
  if (effectiveRoundOffMode(mine) !== effectiveRoundOffMode(base)) {
    merged.round_off_mode = effectiveRoundOffMode(mine)
    merged.round_off_total = effectiveRoundOffMode(mine) !== 'none'
  }
  return merged
}

function allSettingsReview(base: Settings, mine: Settings, latest: Settings) {
  const rows = [...settingsReview(base, mine, latest), ...designReview(base, mine, latest)]
  for (const f of EFFECTIVE) if (f.of(mine) !== f.of(base)) rows.push({ label: f.label, current: String(f.of(latest)), mine: String(f.of(mine)) })
  if (effectiveRoundOffMode(mine) !== effectiveRoundOffMode(base)) rows.push({ label: 'Round-off mode', current: effectiveRoundOffMode(latest), mine: effectiveRoundOffMode(mine) })
  return rows
}

/** Show/hide switches by section, in the phone's order and words. */
const SWITCHES: Record<'business' | 'party' | 'invoiceInfo' | 'columns' | 'totals', [ShowKey, string][]> = {
  business: [['show_shop_name', 'Store name'], ['show_shop_address', 'Store address'], ['show_shop_phone', 'Store phone'], ['show_shop_email', 'Store email'], ['show_shop_gstin', 'Store GSTIN and PAN']],
  party: [['show_customer_name', 'Customer name'], ['show_customer_phone', 'Customer phone'], ['show_customer_address', 'Customer address'], ['show_customer_gstin', 'Customer GSTIN'], ['show_customer_legal_name', 'Legal business name'], ['show_customer_trade_name', 'Trade name'], ['show_customer_place_of_supply', 'Customer place of supply']],
  invoiceInfo: [['show_invoice_number', 'Invoice number'], ['show_invoice_date', 'Invoice date'], ['show_invoice_place_of_supply', 'Place of supply'], ['show_invoice_supply_type', 'Supply type']],
  columns: [['show_item_serial_column', 'Serial number'], ['show_item_name_column', 'Item name'], ['show_hsn_column', 'HSN / SAC'], ['show_quantity_column', 'Quantity'], ['show_rate_column', 'Rate'], ['show_gst_percent_column', 'GST %'], ['show_gst_amount_column', 'GST amount'], ['show_amount_column', 'Amount']],
  totals: [['show_subtotal', 'Subtotal'], ['show_discount', 'Discount'], ['show_taxable_amount', 'Taxable amount'], ['show_cgst_sgst_igst', 'CGST / SGST / IGST'], ['show_gst_total', 'GST total'], ['show_grand_total', 'Grand total'], ['show_gst_breakdown', 'GST breakdown'], ['show_hsn_summary', 'HSN tax summary (GST bills)'], ['show_amount_in_words', 'Amount in words']],
}

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'invoice', label: 'Invoice' },
  { id: 'shop', label: 'Store profile' },
  { id: 'pricing', label: 'Pricing & tax' },
]
/** Older links (?tab=printing) open the Print section of the Invoice tab. */
const TAB_ALIASES: Record<string, { tab: SettingsTab; section?: string }> = { printing: { tab: 'invoice', section: 'print' } }

const SCHEMES = [
  { value: 'regular', label: 'Regular GST', note: 'GST is charged on invoices; they print as Tax Invoices.' },
  { value: 'composition', label: 'Composition scheme', note: 'No GST on invoices; they print as Bills of Supply with the composition note.' },
  { value: 'unregistered', label: 'Not GST-registered', note: 'No GST on invoices; GST paid on purchases is part of your cost.' },
] as const

function ImagePicker({ label, hint, box, value, shown, disabled, onChange, onShow }: { label: string; hint?: string; box: [number, number]; value: string | null; shown: boolean; disabled: boolean; onChange: (v: string | null) => void; onShow: (on: boolean) => void }) {
  const [problem, setProblem] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const src = imageSrc(value)
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setProblem(null)
    setWorking(true)
    try { onChange(await prepareImage(file, box[0], box[1])) } catch (err) { setProblem(err instanceof Error ? err.message : 'This picture could not be used.') } finally { setWorking(false) }
  }
  return <div className="image-picker">
    <strong>{label}</strong>
    <div className="image-picker-box">{src ? <img src={src} alt={`${label} preview`} /> : <span className="muted">No {label.toLowerCase()} yet</span>}</div>
    <div className="image-picker-actions">
      <label className={`button secondary${disabled || working ? ' disabled' : ''}`}>{working ? 'Preparing…' : src ? 'Change picture' : 'Choose picture'}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={disabled || working} onChange={e => void pick(e)} /></label>
      {src && <button type="button" className="link danger-link" disabled={disabled} onClick={() => onChange(null)}>Remove</button>}
    </div>
    {src && <label className="check"><input type="checkbox" checked={shown} disabled={disabled} onChange={e => onShow(e.target.checked)} />Show on invoices</label>}
    {hint && <small className="hint">{hint}</small>}
    {problem && <small className="field-error" role="alert">{problem}</small>}
  </div>
}

export function InvoiceSettingsPage() {
  const user = useAuth().user?.id ?? ''
  const scope = `${user}/${useShop().current?.shop_id ?? ''}`
  const query = useBillingQuery<InvoiceSettings>('invoice-settings', 'invoice-settings')
  if (query.isPending) return <Loading label="Loading shop settings…" />
  if (!query.data) return <Alert>Shop settings could not be loaded. <button className="link" onClick={() => void query.refetch()}>Retry</button></Alert>
  return <>
    {query.error && <Alert>Latest settings could not be refreshed. Your edits are kept. <button className="link" onClick={() => void query.refetch()}>Retry refresh</button></Alert>}
    <Editor key={scope} saved={query.data} />
  </>
}

/** One screen like the phone's Bill Settings: design first (paper, template, colour), then the
 * invoice number, then short show/hide sections; the real invoice is pinned on the right. */
function Editor({ saved }: { saved: Settings }) {
  const shop = useShop().current?.shop_id ?? ''
  const client = useQueryClient()
  const { busy, error, run, setError, fieldErrors } = useAction()
  const [problems, setProblems] = useState<Record<string, string>>({})
  const { ref: formRef, focusFirstError } = useFirstError()
  const [done, setDone] = useState(false)
  const [params] = useSearchParams()
  const requested = params.get('tab') ?? ''
  const alias = TAB_ALIASES[requested]
  const [tab, setTab] = useState<SettingsTab>(TABS.find(t => t.id === requested)?.id ?? alias?.tab ?? 'invoice')
  const [search, setSearch] = useState('')
  const [destination, setDestination] = useState<{ id: string } | null>(alias?.section ? { id: alias.section } : null)
  const searchResults = findSettings(search)
  const [baseline, setBaseline] = useState<Settings>(saved)
  const [draft, setDraft] = useState<Settings>(saved)
  const [stale, setStale] = useState(false)
  const [latest, setLatest] = useState<Settings | null>(null)
  const sending = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!destination) return
    const heading = formRef.current?.querySelector<HTMLElement>(`[data-settings-section="${destination.id}"]`)
    heading?.focus(); heading?.scrollIntoView?.({ block: 'nearest' })
  }, [destination, formRef])
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setDraft(d => ({ ...d, [key]: value }))
    setDone(false)
    const cleared = key === 'format_template' ? ['format_template', 'prefix'] : [key as string]
    if (cleared.some(k => problems[k])) setProblems(p => ({ ...p, ...Object.fromEntries(cleared.map(k => [k, ''])) }))
  }
  const show = (key: ShowKey) => (key === 'show_digital_signature' ? draft.show[key] === true : draft.show[key] !== false)
  const toggle = (key: ShowKey) => (on: boolean) => { setDraft(d => ({ ...d, show: { ...d.show, [key]: on } })); setDone(false) }
  const err = (key: string) => problems[key] || fieldErrors[key] || undefined
  const text = (key: 'shop_name' | 'shop_address' | 'shop_phone' | 'shop_email' | 'shop_gstin' | 'shop_city' | 'shop_pincode' | 'shop_pan' | 'invoice_title' | 'footer_text' | 'upi_id' | 'terms_text' | 'bank_details') =>
    (e: { target: { value: string } }) => set(key, (key === 'shop_gstin' || key === 'shop_pan' ? e.target.value.toUpperCase() : e.target.value) as never)
  // A valid GSTIN carries the state code and the PAN: fill the blanks, as the phone does.
  const onGstin = (e: { target: { value: string } }) => {
    const gstin = e.target.value.toUpperCase()
    const pan = panFromGstin(gstin)
    setDraft(d => ({
      ...d,
      shop_gstin: gstin,
      shop_pan: pan && !(d.shop_pan ?? '').trim() ? pan : d.shop_pan,
      shop_state_code: pan && !d.shop_state_code && STATE_OPTIONS.some(([c]) => c === gstin.slice(0, 2)) ? gstin.slice(0, 2) : d.shop_state_code,
    }))
    setDone(false)
    if (problems.shop_gstin) setProblems(p => ({ ...p, shop_gstin: '' }))
  }
  const businessTypes = draft.shop_business_types ?? []
  const details = draft.shop_extra_details ?? []
  const setDetail = (index: number, part: 'name' | 'value', value: string) =>
    set('shop_extra_details', details.map((d, i) => (i === index ? { ...d, [part]: value } : d)))

  const paper: Paper = resolvePaper(draft.paper_size)
  const thermal = isThermal(paper)
  const design = designValues(draft)
  const preview = useMemo<Settings>(() => ({ ...draft, gst_registered: draft.gst_scheme === 'regular', invoice_title: draft.invoice_title || 'TAX INVOICE' }), [draft])
  const sample = useMemo(() => sampleBill(draft.gst_scheme === 'regular'), [draft.gst_scheme])
  // Thumbnails follow only what changes their look at a glance, so typing elsewhere stays fast.
  const { shop_name, shop_address, shop_gstin, shop_logo, theme_color, gst_scheme, invoice_title } = preview
  const thumbs = useMemo<Settings>(() => ({ ...saved, shop_name, shop_address, shop_gstin, shop_logo, theme_color, gst_scheme, invoice_title, show: {}, footer_text: 'Thank you for your business.', terms_text: null, bank_details: null, print_copies: 1 }),
    [saved, shop_name, shop_address, shop_gstin, shop_logo, theme_color, gst_scheme, invoice_title])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (sending.current || stale) return
    const found: Record<string, string> = pricingSettingsProblems(baseline, draft)
    const thresholdProblem = lowStockThresholdProblem(baseline, draft)
    if (thresholdProblem) found.low_stock_threshold = thresholdProblem
    if (!draft.shop_name.trim()) found.shop_name = 'Enter the store name.'
    const checks: [string, string | null][] = [['shop_phone', shopPhoneProblem(draft.shop_phone ?? '')], ['shop_email', emailProblem(draft.shop_email ?? '')], ['shop_gstin', gstinProblem(draft.shop_gstin ?? '')],
      ['shop_pan', panProblem(draft.shop_pan ?? '')], ['shop_pincode', pincodeProblem(draft.shop_pincode ?? '')], ['shop_extra_details', extraDetailsProblem(draft.shop_extra_details)], ['upi_id', upiProblem(draft.upi_id ?? '')]]
    for (const [key, problem] of checks) if (problem) found[key] = problem
    if (formatTemplate(draft).trim() !== formatTemplate(baseline).trim()) {
      const prefix = simplePrefix(formatTemplate(draft), resetPeriod(draft))
      const problem = prefix !== null ? prefixProblem(prefix) : null
      const tplProblem = formatTemplateProblem(formatTemplate(draft))
      if (problem) found.prefix = problem
      else if (tplProblem) found.format_template = tplProblem
    }
    if (sequencePadding(draft) !== sequencePadding(baseline)) {
      const pad = sequencePadding(draft)
      if (!Number.isInteger(pad) || pad < 1 || pad > 8) found.sequence_padding = 'Enter a whole number from 1 to 8.'
    }
    if (nextSequence(draft) !== nextSequence(baseline)) {
      const seq = nextSequence(draft)
      if (!Number.isInteger(seq) || seq < 1) found.next_sequence = 'Next invoice number must be 1 or more.'
    }
    setProblems(found)
    if (Object.keys(found).length) {
      if (['low_stock_threshold', 'shop_name', 'shop_phone', 'shop_email', 'shop_gstin', 'shop_pan', 'shop_pincode', 'shop_extra_details'].some(key => found[key])) setTab('shop')
      else if (PRICING_SETTING_KEYS.some(key => found[key])) setTab('pricing')
      else setTab('invoice')
      setError('Some details need fixing. They are marked below.')
      focusFirstError()
      return
    }
    setError(null)
    const change = allSettingsChanges(baseline, draft)
    if (!Object.keys(change).length) { setDone(true); return }
    sending.current = true
    let result: Settings | undefined
    try {
      result = await run(async () => {
        const revision = requireSettingsRevision(baseline)
        await assertSettingsRevisionSupport(shop)
        if (!mounted.current) return
        try { return await api.patch<Settings>(`/v1/shops/${shop}/invoice-settings`, { ...change, expected_revision: revision }) }
        catch (failure) {
          if (mounted.current && failure instanceof ApiError && failure.code === 'settings_changed') { setStale(true); setLatest(null) }
          throw failure
        }
      })
    } finally { sending.current = false }
    if (!mounted.current) return
    if (result) {
      setDraft(result)
      setBaseline(result)
      setDone(true)
      client.setQueryData(['invoice-settings', shop, 'invoice-settings'], result)
      const keys = new Set(['bill-preview', ...(PRICING_SETTING_KEYS.some(key => key in change) ? ['products', 'product'] : []), ...('low_stock_threshold' in change ? ['products', 'product', 'report'] : [])])
      await Promise.all([...keys].map(key => client.invalidateQueries({ queryKey: [key, shop] })))
    }
  }

  const changed = Object.keys(allSettingsChanges(baseline, draft)).length > 0
  const numberingChanged = NUMBERING.some(f => f.of(draft) !== f.of(baseline))
  const nextNumber = !numberingChanged && draft.next_bill_number_preview
    ? draft.next_bill_number_preview
    : numberPreview(formatTemplate(draft), sequencePadding(draft), nextSequence(draft))
  useDirtyClose(changed, () => undefined)
  useLeaveGuard(changed)
  const panel = (id: SettingsTab) => ({ hidden: tab !== id, role: 'tabpanel' as const, 'aria-labelledby': `tab-${id}` })
  const go = (entry: SettingsSearchEntry) => { setTab(entry.tab); setDestination({ id: entry.id }); setSearch('') }
  const discard = () => { const back = latest ?? saved; setBaseline(back); setDraft(back); setDone(false); setStale(false); setLatest(null); setError(null); setProblems({}) }
  const switches = (group: keyof typeof SWITCHES) => <div className="switch-list">{SWITCHES[group].map(([key, label]) => <SwitchRow key={key} title={label} checked={show(key)} onChange={toggle(key)} />)}</div>

  return <div className="settings-page">
    <PageHeader title="Shop and invoice" description="How your invoices look and print, and your shop's details. Saved settings also reach your phones when they sync." />
    <div className="settings-grid invoice-settings">
      <form ref={formRef} className="settings-form" onSubmit={save} noValidate aria-busy={busy}>
        <section aria-label="Find settings" className="settings-find">
          <Field label="Search settings" type="search" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); if (event.key === 'Escape') { event.preventDefault(); setSearch('') } }} placeholder="Find a setting, like UPI, copies or HSN" />
          {search && <button type="button" className="link" onClick={() => setSearch('')}>Clear settings search</button>}
          {search.trim() && <div role="region" aria-label="Settings search results" aria-live="polite" className="settings-find-results">
            {searchResults.length ? <ul className="plain">{searchResults.map(entry => <li key={entry.id}><button type="button" className="link" onClick={() => go(entry)}>{entry.label}</button> <span className="muted">· {TABS.find(t => t.id === entry.tab)?.label}</span></li>)}</ul> : <p className="muted">No settings match. Try a setting name or task.</p>}
          </div>}
        </section>
        <div role="tablist" aria-label="Settings sections" className="settings-tabs">
          {TABS.map(t => <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} className={tab === t.id ? 'active' : undefined} onClick={() => setTab(t.id)}>{t.label}</button>)}
        </div>
        <fieldset disabled={busy}>
          <div {...panel('invoice')}>
            <SettingsSection id="design" title="Design" hint={thermal ? 'Receipt printer roll and receipt style' : 'Paper and invoice template'}>
              <DesignPicker paper={paper} onPaper={p => set('paper_size', PAPERS.find(x => x.value === p)!.setting)}
                design={thermal ? design.thermal_template : design.invoice_template}
                onDesign={id => (thermal ? set('thermal_template', id as Settings['thermal_template']) : set('invoice_template', id as Settings['invoice_template']))}
                color={design.theme_color} onColor={hex => set('theme_color', hex)} sample={sample} settings={thumbs} />
              <p className="muted design-note">{paperGuidance(paper)}</p>
            </SettingsSection>

            <SettingsSection id="numbering" title="Invoice number">
              <NumberingCard draft={draft} next={nextNumber} set={set} err={err} />
            </SettingsSection>

            <SettingsSection id="business" title="Business details" hint="Your store's name, address and GSTIN are edited under Store profile.">
              <div className="image-pickers">
                <ImagePicker label="Store logo" box={[600, 300]} value={draft.shop_logo ?? null} shown={draft.show.show_shop_logo !== false} disabled={busy}
                  onChange={v => { setDraft(d => ({ ...d, shop_logo: v, show: v ? { ...d.show, show_shop_logo: true } : d.show })); setDone(false) }}
                  onShow={toggle('show_shop_logo')} />
                <ImagePicker label="Signature" box={[600, 200]} value={draft.digital_signature ?? null} shown={draft.show.show_digital_signature === true} disabled={busy}
                  hint="Printed above Authorised Signatory on A4 and A5."
                  onChange={v => { setDraft(d => ({ ...d, digital_signature: v, show: { ...d.show, show_digital_signature: !!v } })); setDone(false) }}
                  onShow={toggle('show_digital_signature')} />
              </div>
              {switches('business')}
            </SettingsSection>

            <SettingsSection id="party" title="Party details">{switches('party')}</SettingsSection>
            <SettingsSection id="invoiceInfo" title="Invoice details">{switches('invoiceInfo')}</SettingsSection>
            <SettingsSection id="columns" title="Item columns" hint={thermal ? 'Receipts keep item, quantity, rate and amount.' : undefined}>{switches('columns')}</SettingsSection>
            <SettingsSection id="totals" title="Totals & tax" hint="Default tax mode and round-off are under Pricing & tax.">{switches('totals')}</SettingsSection>

            <SettingsSection id="payment" title="Payment">
              <div className="switch-list">
                <SwitchRow title="Payment details" hint="Paid, balance and payment mode" checked={show('show_payment_details')} onChange={toggle('show_payment_details')} />
                <SwitchRow title="UPI QR on unpaid bills" hint="A QR for the balance due" checked={show('show_upi_qr')} onChange={toggle('show_upi_qr')} />
              </div>
              <div className="section-fields form-grid">
                <Field label="UPI ID" maxLength={100} placeholder="shopname@okaxis" error={err('upi_id')} value={draft.upi_id ?? ''} onChange={text('upi_id')} hint="Unpaid bills show a QR to pay the balance." />
              </div>
              <label className="field-block">Bank details<textarea rows={3} maxLength={500} placeholder={'Account name\nAccount number · IFSC\nBank and branch'} value={draft.bank_details ?? ''} onChange={text('bank_details')} /></label>
            </SettingsSection>

            <SettingsSection id="footer" title="Footer">
              <div className="switch-list"><SwitchRow title="Show invoice title" checked={show('show_invoice_title')} onChange={toggle('show_invoice_title')} /></div>
              <div className="section-fields form-grid">
                <Field label="Invoice title" maxLength={40} placeholder="Automatic" value={draft.invoice_title === 'TAX INVOICE' ? '' : draft.invoice_title} onChange={text('invoice_title')} hint="Leave blank for the standard title: Tax Invoice, Bill of Supply or Bill." />
              </div>
              <div className="switch-list"><SwitchRow title="Show footer text" checked={show('show_footer_text')} onChange={toggle('show_footer_text')} /></div>
              <div className="section-fields"><Field label="Footer text" maxLength={300} value={draft.footer_text} onChange={text('footer_text')} /></div>
              <label className="field-block">Terms &amp; conditions<textarea rows={2} maxLength={1000} placeholder="Goods once sold will not be taken back." value={draft.terms_text ?? ''} onChange={text('terms_text')} /></label>
            </SettingsSection>

            <SettingsSection id="print" title="Print">
              <Segmented label="Copies" name="print-copies" value={design.print_copies} onChange={n => set('print_copies', n)}
                options={Array.from({ length: MAX_COPIES - MIN_COPIES + 1 }, (_, i) => ({ value: MIN_COPIES + i, label: String(MIN_COPIES + i) }))} />
              <div className="switch-list">
                <SwitchRow title="Label copies" hint="Original for Recipient, Duplicate for Transporter, Triplicate for Supplier. Shown when you print 2 or 3 copies." checked={design.copy_labels} onChange={on => set('copy_labels', on)} />
              </div>
              <p className="muted design-note">New invoices, reloads and the PDF use this paper, design and number of copies. Staff can pick others for a single bill under Invoice options without changing them here.</p>
            </SettingsSection>
          </div>

          <div {...panel('shop')}>
            <section className="card wide">
              <h2 tabIndex={-1} data-settings-section="identity">Store profile</h2>
              <Field label="Store name" required maxLength={120} value={draft.shop_name} onChange={text('shop_name')} error={err('shop_name')} />
              <div className="form-grid">
                <Field label="Phone" type="tel" inputMode="tel" maxLength={30} error={err('shop_phone')} value={draft.shop_phone ?? ''} onChange={text('shop_phone')} />
                <Field label="Email" type="email" maxLength={254} error={err('shop_email')} value={draft.shop_email ?? ''} onChange={text('shop_email')} />
              </div>

              <h3 tabIndex={-1} data-settings-section="store-tax">GST and tax</h3>
              <div className="form-grid">
                <Field label="GSTIN" maxLength={15} placeholder="27ABCDE1234F1Z5" error={err('shop_gstin')} value={draft.shop_gstin ?? ''} onChange={onGstin} hint="15 characters, starting with your state code. Fills PAN and state when they are empty." />
                <Field label="PAN" maxLength={10} placeholder="ABCDE1234F" error={err('shop_pan')} value={draft.shop_pan ?? ''} onChange={text('shop_pan')} />
              </div>

              <h3 tabIndex={-1} data-settings-section="store-address">Business address</h3>
              <label className="field-block">Street, building, area<textarea rows={2} maxLength={500} value={draft.shop_address ?? ''} onChange={text('shop_address')} /></label>
              <div className="form-grid">
                <Field label="City" maxLength={80} value={draft.shop_city ?? ''} onChange={text('shop_city')} />
                <Field label="Pincode" inputMode="numeric" maxLength={6} error={err('shop_pincode')} value={draft.shop_pincode ?? ''} onChange={e => set('shop_pincode', e.target.value.replace(/[^0-9]/g, ''))} />
                <div className="field">
                  <label htmlFor="store-state">State</label>
                  <select id="store-state" value={draft.shop_state_code ?? ''} onChange={e => set('shop_state_code', e.target.value || null)}>
                    <option value="">Not set</option>
                    {STATE_OPTIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                  </select>
                </div>
              </div>

              <h3 tabIndex={-1} data-settings-section="store-business">Business</h3>
              <fieldset className="store-types">
                <legend>Business type</legend>
                {BUSINESS_TYPES.map(([id, label]) => <label key={id} className="check"><input type="checkbox" checked={businessTypes.includes(id)}
                  onChange={e => set('shop_business_types', e.target.checked ? [...businessTypes, id] : businessTypes.filter(t => t !== id))} /> {label}</label>)}
              </fieldset>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="store-industry">Industry type</label>
                  <select id="store-industry" value={draft.shop_industry_type ?? ''} onChange={e => set('shop_industry_type', (e.target.value || null) as Settings['shop_industry_type'])}>
                    <option value="">Not set</option>
                    {INDUSTRIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </div>
              </div>

              <h3 tabIndex={-1} data-settings-section="store-tds">TDS / TCS</h3>
              <div className="switch-list">
                <SwitchRow title="TDS (tax deducted at source)" checked={draft.shop_tds_enabled ?? false} onChange={on => set('shop_tds_enabled', on)} />
                <SwitchRow title="TCS (tax collected at source)" checked={draft.shop_tcs_enabled ?? false} onChange={on => set('shop_tcs_enabled', on)} />
              </div>
              <p className="muted">Saved on your profile. Adding TDS/TCS to bills and payments is coming soon.</p>

              <h3 tabIndex={-1} data-settings-section="store-details">More details</h3>
              <p className="muted">Add details like MSME number or website.</p>
              {details.map((d, i) => <div key={i} className="form-grid store-detail">
                <Field label={`Detail ${i + 1} name`} maxLength={40} value={d.name} onChange={e => setDetail(i, 'name', e.target.value)} />
                <Field label={`Detail ${i + 1} value`} maxLength={200} value={d.value} onChange={e => setDetail(i, 'value', e.target.value)} />
                <Button variant="ghost" onClick={() => set('shop_extra_details', details.filter((_, j) => j !== i))}>Remove detail {i + 1}</Button>
              </div>)}
              {err('shop_extra_details') && <p className="field-error" role="alert">{err('shop_extra_details')}</p>}
              {details.length < MAX_EXTRA_DETAILS && <div className="store-add-detail"><Button onClick={() => set('shop_extra_details', [...details, { name: '', value: '' }])}>+ Add detail</Button></div>}

              <h3 tabIndex={-1} data-settings-section="stock">Stock alerts</h3>
              <Field label="Default low-stock threshold" inputMode="decimal" value={draft.low_stock_threshold ?? '5'} onChange={e => set('low_stock_threshold', e.target.value)} error={err('low_stock_threshold')} hint="Used when a product has no reorder level. Tracked stock at or below this threshold is low. Zero is valid. Use up to four decimal places." />
            </section>
          </div>

          <div {...panel('pricing')}>
            <section className="card wide">
              <h2 tabIndex={-1} data-settings-section="tax">Tax and pricing defaults</h2>
              <fieldset className="scheme-choice">
                <legend>GST registration</legend>
                {SCHEMES.map(sc => <label key={sc.value} className="check"><input type="radio" name="scheme" checked={draft.gst_scheme === sc.value} onChange={() => set('gst_scheme', sc.value)} /><span><strong>{sc.label}</strong><br /><small className="muted">{sc.note}</small></span></label>)}
                {draft.gst_scheme !== saved.gst_scheme && <Alert kind="info">This changes how new bills are taxed and priced. Bills already made keep their tax.</Alert>}
              </fieldset>
              <div className="form-grid">
                <Field label="Default GST %" inputMode="decimal" value={draft.default_gst_percent ?? '18'} onChange={e => set('default_gst_percent', e.target.value)} error={err('default_gst_percent')} hint="Used when the product and category have no GST rate. Supported rates: 0, 0.25, 3, 5, 12, 18, 28 and 40%." />
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="default-tax-mode">Default rate tax mode</label>
                  <select id="default-tax-mode" value={effectiveTaxMode(draft)} onChange={e => set('default_tax_mode', e.target.value as TaxMode)}>
                    <option value="inclusive">GST inclusive</option>
                    <option value="exclusive">GST exclusive</option>
                  </select>
                  <small className="hint">Applied to new bills. Staff can override per bill or per line.</small>
                </div>
                <div className="field">
                  <label htmlFor="round-off-mode">Round-off mode</label>
                  <select id="round-off-mode" value={effectiveRoundOffMode(draft)} onChange={e => { const mode = e.target.value as RoundOffMode; setDraft(d => ({ ...d, round_off_mode: mode, round_off_total: mode !== 'none' })); setDone(false) }}>
                    <option value="none">None</option>
                    <option value="nearest">Nearest</option>
                    <option value="up">Round up</option>
                    <option value="down">Round down</option>
                  </select>
                  <small className="hint">How new bill totals are rounded.</small>
                </div>
                {effectiveRoundOffMode(draft) !== 'none' && <div className="field">
                  <label htmlFor="round-off-increment">Round-off increment</label>
                  <select id="round-off-increment" value={normalizeIncrement(draft.round_off_increment)} onChange={e => set('round_off_increment', e.target.value)}>
                    {ROUND_OFF_INCREMENTS.map(inc => <option key={inc.value} value={inc.value}>{inc.label}</option>)}
                  </select>
                </div>}
              </div>
              <Alert kind="info">Changing these affects new invoices only. Issued invoices keep their saved prices, tax and totals.</Alert>
            </section>
          </div>
          <p className="muted settings-links">Team access is managed under <Link to="/team">Team &amp; permissions</Link>; plan and renewal under <Link to="/subscription">Subscription</Link>; history under <Link to="/activity">Activity &amp; audit</Link>.</p>
        </fieldset>
        <div className="settings-save">
          {error && <Alert>{error}</Alert>}
          {stale && <>
            <p>Your settings edits are kept. Review the latest saved settings before choosing how to continue.</p>
            <Button disabled={busy} onClick={async () => {
              const result = await run(async () => {
                const value = await api.get<InvoiceSettings>(`/v1/shops/${shop}/invoice-settings`)
                requireSettingsRevision(value)
                return value
              })
              if (result && mounted.current) setLatest(result)
            }}>Review latest settings</Button>
          </>}
          {stale && latest && <section aria-label="Latest settings review">
            <p>These are your edited fields. Other changes in the latest settings will be kept.</p>
            <div className="table-wrap"><table className="table"><thead><tr><th>Field</th><th>Latest value</th><th>Your value</th></tr></thead><tbody>{allSettingsReview(baseline, draft, latest).map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.current}</td><td>{row.mine}</td></tr>)}</tbody></table></div>
            <Button onClick={() => {
              const merged = allRebaseSettings(baseline, draft, latest)
              setDraft(merged); setBaseline(latest); setLatest(null); setStale(false); setError(null); setDone(false)
            }}>Keep my edits with latest settings</Button>
          </section>}

          {done && !changed && <Alert kind="success">Saved. Phones get the new layout on their next sync.</Alert>}
          <Button type="submit" variant="primary" disabled={busy || stale || !changed}>{busy ? 'Saving…' : 'Save settings'}</Button>
          {changed && <><span className="unsaved" role="status">Unsaved changes</span><Button disabled={busy} onClick={discard}>Discard changes</Button></>}
        </div>
      </form>
      <PreviewPanel settings={preview} paper={paper} sample={sample} />
    </div>
  </div>
}
