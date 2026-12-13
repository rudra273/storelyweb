import { useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/context'
import { useAction } from '../../components/useAction'
import { Alert, Field } from '../../components/ui/ui'

/** The second sign-in step when the account has two-factor on (password or Google). */
export function MfaStep({ mfaToken, onDone, onRestart }: { mfaToken: string; onDone?: () => void; onRestart: () => void }) {
  const { completeMfa } = useAuth()
  const { busy, error, run } = useAction()
  const [code, setCode] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    const ok = await run(async () => {
      await completeMfa(mfaToken, code.trim())
      return true
    })
    if (ok) onDone?.()
  }

  return (
    <form onSubmit={submit} noValidate>
      <p>Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
      {error && <Alert>{error}</Alert>}
      <Field label="Code" autoComplete="one-time-code" inputMode="text" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} autoFocus required />
      <button className="primary" disabled={busy || code.trim().length < 6}>
        {busy ? 'Checking…' : 'Verify'}
      </button>
      <button type="button" className="link" onClick={onRestart}>
        Start over
      </button>
    </form>
  )
}
