import { memo, useEffect, useRef, useState } from 'react'
import type { BillDetail, InvoiceSettings } from '../../queries'
import type { Paper } from '../InvoiceDocument'
import { InvoicePages } from '../InvoicePages'
import { isThermal, PAPER_PX } from '../paper'
import { cleanThemeColor, PAGE_DESIGNS, THEME_COLORS, THERMAL_DESIGNS, type DesignChoice } from '../designs'
import { Segmented } from './rows'

type PaperKind = 'A4' | 'A5' | 'thermal'

/** Paper (A4 / A5 / Thermal, then roll width), the gallery of real thumbnails, and — for
 * designs that use it — the theme colour. */
export function DesignPicker({ paper, onPaper, design, onDesign, color, onColor, sample, settings }: {
  paper: Paper; onPaper: (paper: Paper) => void
  design: string; onDesign: (id: string) => void
  color: string | null; onColor: (hex: string | null) => void
  sample: BillDetail; settings: InvoiceSettings
}) {
  const thermal = isThermal(paper)
  const kind: PaperKind = thermal ? 'thermal' : paper === 'A5' ? 'A5' : 'A4'
  const designs = thermal ? THERMAL_DESIGNS : PAGE_DESIGNS
  const chosen = designs.find(d => d.id === design) ?? designs[0]!
  return <>
    <div className="design-paper">
      <Segmented label="Paper" name="design-paper" value={kind} onChange={k => onPaper(k === 'thermal' ? (thermal ? paper : '80mm') : k)}
        options={[{ value: 'A4', label: 'A4' }, { value: 'A5', label: 'A5' }, { value: 'thermal', label: 'Thermal' }]} />
      {thermal && <Segmented label="Roll width" name="design-roll" value={paper} onChange={onPaper} options={[{ value: '80mm', label: '80 mm' }, { value: '58mm', label: '58 mm' }]} />}
    </div>
    <div className={`design-gallery${thermal ? ' thermal' : ''}`} role="radiogroup" aria-label={thermal ? 'Receipt style' : 'Invoice design'}>
      {designs.map(d => <DesignCard key={d.id} choice={d} selected={d.id === chosen.id} onSelect={() => onDesign(d.id)} paper={paper} sample={sample} settings={settings} />)}
    </div>
    {chosen.usesThemeColor
      ? <ColorPicker value={color} onChange={onColor} />
      : <p className="muted design-note">{thermal ? 'Receipts print in black on thermal paper.' : `${chosen.name} stays black and grey by design, so it reads well on any printer.`}</p>}
  </>
}

function DesignCard({ choice, selected, onSelect, paper, sample, settings }: { choice: DesignChoice; selected: boolean; onSelect: () => void; paper: Paper; sample: BillDetail; settings: InvoiceSettings }) {
  return <label className={`design-card${selected ? ' on' : ''}`}>
    <input type="radio" name="invoice-design" className="sr-only" checked={selected} onChange={onSelect} aria-describedby={`design-${choice.id}-hint`} />
    <Thumb paper={paper} design={choice.id} sample={sample} settings={settings} />
    <span className="design-card-name">{choice.name}</span>
    <span className="design-card-hint" id={`design-${choice.id}-hint`}>{choice.description}</span>
  </label>
}

/** A real, scaled-down rendering of the design with the sample bill. */
const Thumb = memo(function Thumb({ paper, design, sample, settings }: { paper: Paper; design: string; sample: BillDetail; settings: InvoiceSettings }) {
  const box = useRef<HTMLSpanElement>(null)
  const [scale, setScale] = useState(0.18)
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const fit = () => { if (el.clientWidth) setScale(el.clientWidth / PAPER_PX[paper]) }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    return () => watch.disconnect()
  }, [paper])
  const thermal = isThermal(paper)
  return <span ref={box} className={`design-thumb${thermal ? ' thermal' : ''}`} aria-hidden="true" inert>
    <span className="design-thumb-page" style={{ width: PAPER_PX[paper], transform: `scale(${scale})` }}>
      <InvoicePages detail={sample} settings={settings} paper={paper} copies={1} pageTemplate={thermal ? undefined : design} thermalTemplate={thermal ? design : undefined} />
    </span>
  </span>
})

/** Default (the design's own colours), the presets, and Custom (any hex). */
function ColorPicker({ value, onChange }: { value: string | null; onChange: (hex: string | null) => void }) {
  const preset = THEME_COLORS.find(c => c.hex === value)
  const custom = value !== null && !preset
  const [editing, setEditing] = useState(custom)
  const [hex, setHex] = useState((value ?? '#1F3A5F').slice(1))
  const clean = cleanThemeColor(hex)
  return <div className="theme-colors">
    <span className="field-label" id="theme-color-label">Theme colour</span>
    <div className="theme-chips" role="radiogroup" aria-labelledby="theme-color-label">
      <button type="button" role="radio" aria-checked={value === null} className="chip theme-default" onClick={() => { setEditing(false); onChange(null) }}>Default</button>
      {THEME_COLORS.map(c => <button key={c.id} type="button" role="radio" aria-checked={value === c.hex} aria-label={c.name} title={c.name} className="theme-swatch" style={{ background: c.hex }} onClick={() => { setEditing(false); onChange(c.hex) }} />)}
      <button type="button" role="radio" aria-checked={custom || editing} className="chip theme-custom" onClick={() => setEditing(true)}>
        {custom && <span className="theme-dot" style={{ background: value ?? undefined }} />}{custom ? value : 'Custom'}
      </button>
    </div>
    {editing && <div className="theme-custom-row">
      <input type="color" aria-label="Pick a colour" value={clean ?? '#1F3A5F'} onChange={e => { const v = cleanThemeColor(e.target.value); setHex(e.target.value.slice(1).toUpperCase()); if (v) onChange(v) }} />
      <div className="field">
        <label htmlFor="theme-hex">Hex colour</label>
        <div className="hex-input"><span aria-hidden="true">#</span><input id="theme-hex" maxLength={6} value={hex} aria-invalid={hex !== '' && !clean} aria-describedby="theme-hex-hint"
          onChange={e => { const t = e.target.value.replace(/[^0-9a-fA-F]/g, '').toUpperCase(); setHex(t); const v = cleanThemeColor(t); if (v) onChange(v) }} /></div>
        <small id="theme-hex-hint" className={hex !== '' && !clean ? 'field-error' : 'hint'}>{hex !== '' && !clean ? 'Enter 6 hex digits, like 1F3A5F.' : 'Text stays dark; the colour only tints bands and rules.'}</small>
      </div>
    </div>}
  </div>
}
