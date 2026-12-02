import { useId, type ReactNode } from 'react'

/** One settings section: a heading the finder can focus, then its rows. */
export function SettingsSection({ id, title, hint, children, className = '' }: { id: string; title: string; hint?: string; children: ReactNode; className?: string }) {
  return <section className={`card wide settings-section ${className}`} aria-labelledby={`section-${id}`}>
    <header className="settings-section-head">
      <h2 id={`section-${id}`} tabIndex={-1} data-settings-section={id}>{title}</h2>
      {hint && <p className="muted">{hint}</p>}
    </header>
    {children}
  </section>
}

/** A show/hide switch: title (and hint) on the left, the switch on the right. */
export function SwitchRow({ title, hint, checked, onChange, disabled }: { title: string; hint?: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return <div className="switch-row">
    <div className="switch-row-text">
      <label htmlFor={id}>{title}</label>
      {hint && <small id={`${id}-hint`} className="hint">{hint}</small>}
    </div>
    <input id={id} type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled} aria-describedby={hint ? `${id}-hint` : undefined} onChange={e => onChange(e.target.checked)} />
  </div>
}

/** One of a few choices as a segmented control. */
export function Segmented<T extends string | number>({ label, name, value, options, onChange, hideLabel = false }: { label: string; name: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; hideLabel?: boolean }) {
  const id = useId()
  return <div className="field segmented-field">
    <span id={id} className={hideLabel ? 'sr-only' : 'field-label'}>{label}</span>
    <div className="segmented" role="radiogroup" aria-labelledby={id}>
      {options.map(o => <label key={String(o.value)} className={o.value === value ? 'on' : undefined}><input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />{o.label}</label>)}
    </div>
  </div>
}
