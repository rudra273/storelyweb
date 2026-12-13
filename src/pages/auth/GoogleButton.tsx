import { startGoogleSignIn } from '../../auth/google'
import { useAction } from '../../components/useAction'
import { Alert } from '../../components/ui/ui'

/** "Continue with Google", then an "or" line above the email form. */
export function GoogleButton({ from }: { from?: string }) {
  const { busy, error, run } = useAction()
  return (
    <div className="auth-google">
      {error && <Alert>{error}</Alert>}
      <button type="button" className="secondary" disabled={busy} onClick={() => void run(() => startGoogleSignIn(from))}>
        {busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      <p className="auth-or"><span>or use email</span></p>
    </div>
  )
}
