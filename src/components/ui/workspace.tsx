import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { buttonClass, type ButtonSize, type ButtonVariant } from './buttonClass'

/**
 * The one button. `primary` is Storely yellow with ink text: the main action of a screen or dialog.
 * `accent` is the same yellow, kept for the Create bill button.
 */
export function Button({ variant = 'secondary', size = 'md', className = '', type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button {...props} type={type} className={buttonClass(variant, size, className)} />
}

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'accent'

/** The one status label: 20px, square-ish, subtle background with semantic text. */
export function Badge({ tone = 'neutral', className = '', children }: { tone?: BadgeTone; className?: string; children: ReactNode }) {
  return <span className={['badge', tone === 'neutral' ? '' : `badge-${tone}`, className].filter(Boolean).join(' ')}>{children}</span>
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <header className="page-head"><div><h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>{actions && <div className="actions ui-page-actions">{actions}</div>}</header>
}

export function Toolbar({ label, children, className = '', onChange }: { label: string; children: ReactNode; className?: string; onChange?: () => void }) {
  return <div className={`filters ui-toolbar ${className}`} role="search" aria-label={label} onChange={onChange}>{children}</div>
}

export function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <fieldset className="ui-form-section"><legend>{title}</legend>{description && <p className="muted">{description}</p>}<div className="form-grid">{children}</div></fieldset>
}

/** Native disclosure keeps ordinary buttons reachable with Tab; Escape returns to its trigger. */
export function ActionMenu({ label = 'More actions', children }: { label?: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) ref.current?.removeAttribute('open')
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [])
  return <details className="ui-action-menu" ref={ref} onKeyDown={e => {
    if (e.key === 'Escape') { e.preventDefault(); ref.current?.removeAttribute('open'); ref.current?.querySelector('summary')?.focus() }
  }}>
    <summary>{label}<svg className="button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></summary>
    <div className="ui-action-menu-panel" onClick={e => {
      const button = (e.target as HTMLElement).closest('button')
      if (button && !button.disabled) { ref.current?.removeAttribute('open'); ref.current?.querySelector('summary')?.focus() }
    }}>{children}</div>
  </details>
}
