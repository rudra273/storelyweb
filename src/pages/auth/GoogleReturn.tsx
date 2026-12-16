import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/context'
import { readGoogleReturn, startGoogleSignIn } from '../../auth/google'
import { describeError, useAction } from '../../components/useAction'
import { AuthLayout } from '../../components/layout/AuthLayout'
import { Alert, Loading } from '../../components/ui/ui'
import { GoogleLinkCode } from './GoogleLinkCode'
import { MfaStep } from './MfaStep'

type Step =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'mfa'; token: string; from: string }
  /** The email already has an account: go to Google again, this time to link it. */
  | { kind: 'link'; email: string; from: string; notice: string | null }
  /** Back from that second trip: the emailed code finishes the link. */
  | { kind: 'code'; email: string; idToken: string; nonce: string; from: string }

/** Google sends the browser back here with an ID token in the URL fragment. */
export function GoogleReturn() {
  const navigate = useNavigate()
  const { googleLogin } = useAuth()
  const [step, setStep] = useState<Step>({ kind: 'loading' })
  const started = useRef(false)
  const google = useAction()

  useEffect(() => {
    if (started.current) return
    started.current = true
    const result = readGoogleReturn(window.location.hash)
    // The token must not stay in the address bar or history.
    window.history.replaceState(null, '', window.location.pathname)
    void (async () => {
      if (!result.ok) {
        setStep({ kind: 'error', message: result.message })
        return
      }
      if (result.link) {
        setStep({ kind: 'code', email: result.link, idToken: result.idToken, nonce: result.nonce, from: result.from })
        return
      }
      try {
        const next = await googleLogin(result.idToken, result.nonce)
        if (next) setStep({ kind: 'mfa', token: next.mfaToken, from: result.from })
        else navigate(result.from, { replace: true })
      } catch (e) {
        if (e instanceof ApiError && e.code === 'link_required' && e.email) {
          setStep({ kind: 'link', email: e.email, from: result.from, notice: null })
        } else {
          setStep({ kind: 'error', message: describeError(e) })
        }
      }
    })()
  }, [googleLogin, navigate])

  if (step.kind === 'mfa') {
    return (
      <AuthLayout title="Sign in">
        <MfaStep mfaToken={step.token} onDone={() => navigate(step.from, { replace: true })} onRestart={() => navigate('/login', { replace: true })} />
      </AuthLayout>
    )
  }
  if (step.kind === 'link') {
    return (
      <AuthLayout title="Add Google sign-in">
        {step.notice && <Alert>{step.notice}</Alert>}
        {google.error && <Alert>{google.error}</Alert>}
        <p>
          <strong>{step.email}</strong> already has a Storely account. To sign in to it with Google, continue with
          Google once more, then enter the code we email you.
        </p>
        <button type="button" className="primary" disabled={google.busy} onClick={() => void google.run(() => startGoogleSignIn(step.from, step.email))}>
          {google.busy ? 'Opening Google…' : 'Continue with Google'}
        </button>
        <p className="links"><Link to="/login">Back to sign in</Link></p>
      </AuthLayout>
    )
  }
  if (step.kind === 'code') {
    return (
      <AuthLayout title="Add Google sign-in">
        <GoogleLinkCode
          email={step.email}
          onSubmit={(code) => googleLogin(step.idToken, step.nonce, code)}
          onMfa={(token) => setStep({ kind: 'mfa', token, from: step.from })}
          onDone={() => navigate(step.from, { replace: true })}
          onFailed={(message) => setStep({ kind: 'link', email: step.email, from: step.from, notice: message })}
        />
        <p className="links"><Link to="/login">Back to sign in</Link></p>
      </AuthLayout>
    )
  }
  if (step.kind === 'error') {
    return (
      <AuthLayout title="Sign in">
        <Alert>{step.message}</Alert>
        <p className="links"><Link to="/login">Back to sign in</Link></p>
      </AuthLayout>
    )
  }
  return <Loading label="Signing in with Google…" />
}
