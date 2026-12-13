import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/context'
import { useAction } from '../../components/useAction'
import { Alert, Field } from '../../components/ui/ui'
import { MfaStep } from './MfaStep'

const RESEND_WAIT = 60

/** "Continue with email": the address, then the 6-digit code we email, then two-step if on. */
export function EmailCodeForm({ onDone, onBack }: { onDone?: () => void; onBack: () => void }) {
  const { sendEmailCode, verifyEmailCode } = useAuth()
  const send = useAction()
  const check = useAction()
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [wait, setWait] = useState(0)
  const [mfaToken, setMfaToken] = useState<string | null>(null)

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  async function sendCode(e?: FormEvent) {
    e?.preventDefault()
    const address = (sentTo ?? email).trim()
    const ok = await send.run(async () => {
      await sendEmailCode(address)
      return true
    })
    if (ok) {
      setSentTo(address)
      setWait(RESEND_WAIT)
    }
  }

  async function signIn(e: FormEvent) {
    e.preventDefault()
    if (!sentTo) return
    await check.run(async () => {
      const next = await verifyEmailCode(sentTo, code.trim())
      if (next) setMfaToken(next.mfaToken)
      else onDone?.()
    })
  }

  if (mfaToken) return <MfaStep mfaToken={mfaToken} onDone={onDone} onRestart={onBack} />

  if (!sentTo) {
    return (
      <form onSubmit={sendCode} noValidate>
        {send.error && <Alert>{send.error}</Alert>}
        <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        <button className="primary" disabled={send.busy || !email.trim()}>
          {send.busy ? 'Sending…' : 'Email me a code'}
        </button>
        <button type="button" className="link" onClick={onBack}>Other ways to sign in</button>
      </form>
    )
  }

  return (
    <form onSubmit={signIn} noValidate>
      <p>We sent a 6-digit code to <strong>{sentTo}</strong>. It works for 10 minutes.</p>
      {check.error && <Alert>{check.error}</Alert>}
      {send.error && <Alert>{send.error}</Alert>}
      <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus />
      <button className="primary" disabled={check.busy || code.length !== 6}>
        {check.busy ? 'Checking…' : 'Sign in'}
      </button>
      <button type="button" className="link" disabled={wait > 0 || send.busy} onClick={() => void sendCode()}>
        {wait > 0 ? `Send a new code (${wait}s)` : 'Send a new code'}
      </button>
      <button type="button" className="link" onClick={() => { setSentTo(null); setCode('') }}>Use a different email</button>
    </form>
  )
}
