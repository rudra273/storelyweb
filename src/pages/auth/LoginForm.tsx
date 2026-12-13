import { useState, type FormEvent } from 'react'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/context'
import { useAction } from '../../components/useAction'
import { Alert, Field } from '../../components/ui/ui'
import { MfaStep } from './MfaStep'

/** Email + password, then the second step when the account has two-factor on. */
export function LoginForm({ onNeedsVerification, onDone }: { onNeedsVerification: (email: string) => void; onDone?: () => void }) {
  const { login } = useAuth()
  const { busy, error, run } = useAction()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mfaToken, setMfaToken] = useState<string | null>(null)

  async function submitCredentials(e: FormEvent) {
    e.preventDefault()
    await run(async () => {
      try {
        const next = await login(email.trim(), password)
        if (next) {
          setMfaToken(next.mfaToken)
          setPassword('') // no longer needed; do not keep it around
        } else onDone?.()
      } catch (err) {
        if (err instanceof ApiError && err.code === 'email_not_verified') {
          onNeedsVerification(email.trim())
          return
        }
        throw err
      }
    })
  }

  if (mfaToken) return <MfaStep mfaToken={mfaToken} onDone={onDone} onRestart={() => setMfaToken(null)} />

  return (
    <form onSubmit={submitCredentials} noValidate>
      {error && <Alert>{error}</Alert>}
      <Field label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      <button className="primary" disabled={busy || !email || !password}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  )
}
