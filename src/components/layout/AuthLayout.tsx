import type { ReactNode } from 'react'
import { AppearanceControl } from '../../theme/AppearanceControl'

/** Signed-out pages: one centered form under the logo. `compact` is kept for callers; both read the same. */
export function AuthLayout({ title, children, compact = false }: { title: string; children: ReactNode; compact?: boolean }) {
  return (
    <main className="auth" data-compact={compact || undefined}>
      <div className="auth-card">
        <p className="brand auth-form-brand"><img className="brand-mark" src="/storely-icon.png" alt="" /><span>Storely</span></p>
        <h1>{title}</h1>
        {children}
        <AppearanceControl />
      </div>
    </main>
  )
}
