import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '../../auth/context'
import { readGoogleReturn } from '../../auth/google'
import { describeError } from '../../components/useAction'
import { AuthLayout } from '../../components/layout/AuthLayout'
import { Alert, Loading } from '../../components/ui/ui'
import { MfaStep } from './MfaStep'

/** Google sends the browser back here with an ID token in the URL fragment. */
export function GoogleReturn() {
  const navigate = useNavigate()
  const { googleLogin } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [mfa, setMfa] = useState<{ token: string; from: string } | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const result = readGoogleReturn(window.location.hash)
    // The token must not stay in the address bar or history.
    window.history.replaceState(null, '', window.location.pathname)
    void (async () => {
      if (!result.ok) {
        setError(result.message)
        return
      }
      try {
        const next = await googleLogin(result.idToken, result.nonce)
        if (next) setMfa({ token: next.mfaToken, from: result.from })
        else navigate(result.from, { replace: true })
      } catch (e) {
        setError(describeError(e))
      }
    })()
  }, [googleLogin, navigate])

  if (mfa) {
    return (
      <AuthLayout title="Sign in">
        <MfaStep mfaToken={mfa.token} onDone={() => navigate(mfa.from, { replace: true })} onRestart={() => navigate('/login', { replace: true })} />
      </AuthLayout>
    )
  }
  if (error) {
    return (
      <AuthLayout title="Sign in">
        <Alert>{error}</Alert>
        <p className="links"><Link to="/login">Back to sign in</Link></p>
      </AuthLayout>
    )
  }
  return <Loading label="Signing in with Google…" />
}
