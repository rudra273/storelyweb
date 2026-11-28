import { useId, useState } from 'react'
import { CESS_PRESETS, MAIN_GST_RATES, OTHER_GST_RATES, isCess } from '../../lib/tax'
import type { TaxValue } from './taxValue'


const encode = (v: TaxValue): string => (v.taxType === 'none' || v.taxType === 'exempt' ? v.taxType : v.taxType === 'taxable' && v.gst !== '' ? `gst:${Number(v.gst)}` : '')

function decode(code: string, previous: TaxValue): TaxValue {
  if (code === 'none' || code === 'exempt') return { taxType: code, gst: '0', cess: '' }
  if (code.startsWith('gst:')) return { taxType: 'taxable', gst: code.slice(4), cess: previous.taxType === 'none' || previous.taxType === 'exempt' ? '' : previous.cess }
  return { taxType: '', gst: '', cess: previous.taxType === 'none' || previous.taxType === 'exempt' ? '' : previous.cess }
}

/**
 * One choice for how an item is taxed: None, Tax exempt or a GST slab, plus an optional cess.
 * Cess only applies to taxable supplies, so it is hidden for None and Tax exempt.
 */
export function TaxSelector({ value, onChange, label = 'GST', defaultLabel, error, disabled }: {
  value: TaxValue
  onChange: (next: TaxValue) => void
  label?: string
  /** Text for "not set here": the category or shop rate for an item, no default for a category. */
  defaultLabel: string
  error?: string
  disabled?: boolean
}) {
  const id = useId()
  const untaxed = value.taxType === 'none' || value.taxType === 'exempt'
  const hasCess = value.cess !== '' && value.cess !== '0'
  const preset = (CESS_PRESETS as readonly string[]).includes(String(Number(value.cess))) ? String(Number(value.cess)) : 'custom'
  const [adding, setAdding] = useState(false)
  const [custom, setCustom] = useState(hasCess && preset === 'custom')
  const showCess = !untaxed && (hasCess || adding)
  const code = encode(value)
  const known = code === '' || code === 'none' || code === 'exempt' || [...MAIN_GST_RATES, ...OTHER_GST_RATES].some(r => `gst:${Number(r)}` === code)
  const cessError = hasCess && !isCess(value.cess) ? 'Cess must be a number from 0 to 100.' : undefined

  return <div className="field tax-selector">
    <label htmlFor={`${id}-gst`}>{label}</label>
    <div className="tax-selector-row">
      <select id={`${id}-gst`} value={code} disabled={disabled} aria-invalid={error ? true : undefined} onChange={e => onChange(decode(e.target.value, value))}>
        <option value="">{defaultLabel}</option>
        <option value="none">None (non-GST)</option>
        <option value="exempt">Tax exempt</option>
        {MAIN_GST_RATES.map(r => <option key={r} value={`gst:${r}`}>GST {r}%</option>)}
        <optgroup label="Other rates">{OTHER_GST_RATES.map(r => <option key={r} value={`gst:${r}`}>GST {r}%</option>)}</optgroup>
        {!known && <option value={code}>GST {value.gst}%</option>}
      </select>
      {!untaxed && !showCess && <button type="button" className="link tax-add-cess" disabled={disabled} onClick={() => { setAdding(true); onChange({ ...value, cess: value.cess || CESS_PRESETS[0] }) }}>+ Cess</button>}
    </div>
    {showCess && <div className="tax-cess-row">
      <label htmlFor={`${id}-cess`}>Cess</label>
      <select id={`${id}-cess`} value={custom ? 'custom' : hasCess ? preset : ''} disabled={disabled} onChange={e => {
        const next = e.target.value
        if (next === 'custom') { setCustom(true); return }
        setCustom(false)
        onChange({ ...value, cess: next })
      }}>
        <option value="">No cess</option>
        {CESS_PRESETS.map(r => <option key={r} value={r}>+{r}% cess</option>)}
        <option value="custom">Custom…</option>
      </select>
      {custom && <input aria-label="Custom cess (%)" className="tax-cess-custom" inputMode="decimal" placeholder="%" disabled={disabled} value={value.cess === '0' ? '' : value.cess} aria-invalid={cessError ? true : undefined} onChange={e => onChange({ ...value, cess: e.target.value })} />}
      <button type="button" className="link" disabled={disabled} onClick={() => { setAdding(false); setCustom(false); onChange({ ...value, cess: '' }) }}>Remove cess</button>
    </div>}
    {(error || cessError) && <small className="field-error" role="alert">{error ?? cessError}</small>}
  </div>
}
