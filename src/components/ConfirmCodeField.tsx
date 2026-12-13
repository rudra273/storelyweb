import { useState } from 'react'
import { api } from '../api/client'
import { useAction } from './useAction'
import { Alert, Field } from './ui/ui'

/**
 * Proof for a sensitive change (delete account, change email, turn off two-step):
 * a code emailed to the account's own address. Replaces asking for a password.
 */
export function ConfirmCodeField({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const send = useAction()
  const [sent, setSent] = useState(false)

  async function sendCode() {
    const ok = await send.run(async () => {
      await api.post('/v1/me/reauth-code')
      return true
    })
    if (ok) setSent(true)
  }

  return (
    <div className="confirm-code">
      {send.error && <Alert>{send.error}</Alert>}
      {sent ? (
        <>
          <Alert kind="info">We emailed you a 6-digit code. It works for 10 minutes.</Alert>
          <Field label="Code from your email" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} required />
        </>
      ) : (
        <p className="setting-description">To confirm it is you, we will email you a code.</p>
      )}
      <button type="button" className="secondary" disabled={send.busy} onClick={() => void sendCode()}>
        {send.busy ? 'Sending…' : sent ? 'Send a new code' : 'Email me a code'}
      </button>
    </div>
  )
}
