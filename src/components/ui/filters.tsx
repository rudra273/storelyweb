import { useEffect, useId, useRef, type ReactNode } from 'react'

export type Option = readonly [value: string, label: string]

/** Quick filters: one of a few, always visible. */
export function Chips({ label, options, value, onChange }: { label: string; options: readonly Option[]; value: string; onChange: (value: string) => void }) {
  return <div className="chip-group" role="group" aria-label={label}>
    {options.map(([v, text]) => <button key={v} type="button" className="chip" aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>)}
  </div>
}

/** A chip that is on or off by itself. */
export function ToggleChip({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return <button type="button" className="chip" aria-pressed={on} onClick={() => onChange(!on)}>{children}</button>
}

/** A longer list of choices, shaped like a chip. Yellow while it is narrowing the list. */
export function SelectChip({ label, options, value, onChange }: { label: string; /** The first is "no filter". */ options: readonly Option[]; value: string; onChange: (value: string) => void }) {
  return <select className={value ? 'chip select-chip on' : 'chip select-chip'} aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
    {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
  </select>
}

/** Filters used less often, behind one chip. Closes on Escape or a click elsewhere. */
export function FilterMenu({ label, active, children }: { label: string; active: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) ref.current?.removeAttribute('open')
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  return <details ref={ref} className="filter-menu" onKeyDown={e => {
    if (e.key === 'Escape') { e.preventDefault(); ref.current?.removeAttribute('open'); ref.current?.querySelector('summary')?.focus() }
  }}>
    <summary className={active ? 'chip on' : 'chip'}>{label}{active && <span className="sr-only"> (on)</span>}</summary>
    <div className="filter-menu-panel">{children}</div>
  </details>
}

/** Two or three views of one page, as the phone's tabs. */
export function Segmented({ label, options, value, onChange }: { label: string; options: readonly Option[]; value: string; onChange: (value: string) => void }) {
  const name = useId()
  return <div className="segmented" role="radiogroup" aria-label={label}>
    {options.map(([v, text]) => <label key={v} className={value === v ? 'on' : undefined}><input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />{text}</label>)}
  </div>
}
