import { useState } from 'react'
import { startGoogleSignIn } from '../../auth/google'
import { useAction } from '../../components/useAction'
import { Alert } from '../../components/ui/ui'
import { EmailCodeForm } from './EmailCodeForm'

/** The only ways in on the web: Google, or a code sent to the email address. No passwords. */
export function SignInOptions({ from, onDone }: { from?: string; onDone?: () => void }) {
  const google = useAction()
  const [withEmail, setWithEmail] = useState(false)

  if (withEmail) return <EmailCodeForm onDone={onDone} onBack={() => setWithEmail(false)} />

  return (
    <div className="sign-in-options">
      {google.error && <Alert>{google.error}</Alert>}
      <button type="button" className="primary" disabled={google.busy} onClick={() => void google.run(() => startGoogleSignIn(from))}>
        {google.busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      <button type="button" className="secondary" onClick={() => setWithEmail(true)}>
        Continue with email
      </button>
      <p className="muted">New here? Either way creates your account.</p>
    </div>
  )
}
