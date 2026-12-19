import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/context'
import { describeError, useAction } from '../../components/useAction'
import { Alert, Field } from '../../components/ui/ui'

const RESEND_WAIT = 60

function failureText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'invalid_google_token') return 'This Google sign-in has expired. Continue with Google again.'
  if (error instanceof ApiError && error.code === 'code_locked') return describeError(error)
  return `${describeError(error)} Continue with Google to try again.`
}

/**
 * Proves the person owns an existing account before Google is added to it: we email a
 * code to that address and send it with the fresh Google token. The token stays in
 * memory on this page only, and is good for one try.
 */
export function GoogleLinkCode({
  email,
  onSubmit,
  onMfa,
  onDone,
  onFailed,
}: {
  email: string
  onSubmit: (code: string) => Promise<{ mfaToken: string } | null>
  onMfa: (mfaToken: string) => void
  onDone: () => void
  onFailed: (message: string) => void
}) {
  const { sendEmailCode } = useAuth()
  const send = useAction()
  const [checking, setChecking] = useState(false)
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [wait, setWait] = useState(0)
  const started = useRef(false)

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const { run: runSend } = send
  const sendCode = useCallback(async () => {
    const ok = await runSend(async () => {
      await sendEmailCode(email)
      return true
    })
    if (ok) {
      setSent(true)
      setWait(RESEND_WAIT)
    }
  }, [email, runSend, sendEmailCode])

  useEffect(() => {
    if (started.current) return // once, on arrival
    started.current = true
    void sendCode()
  }, [sendCode])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setChecking(true)
    try {
      const next = await onSubmit(code.trim())
      if (next) onMfa(next.mfaToken)
      else onDone()
    } catch (error) {
      // The API uses up the Google token's nonce on every try, right or wrong, so
      // whatever went wrong, only a new trip to Google can try again.
      setChecking(false)
      onFailed(failureText(error))
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {sent ? (
        <p>We sent a 6-digit code to <strong>{email}</strong>. Enter it to add Google sign-in to this account.</p>
      ) : (
        <p>Sending a code to <strong>{email}</strong>…</p>
      )}
      {send.error && <Alert>{send.error}</Alert>}
      <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus />
      <button className="primary" disabled={checking || code.length !== 6}>
        {checking ? 'Checking…' : 'Sign in'}
      </button>
      <button type="button" className="link" disabled={wait > 0 || send.busy} onClick={() => void sendCode()}>
        {wait > 0 ? `Send a new code (${wait}s)` : 'Send a new code'}
      </button>
    </form>
  )
}
