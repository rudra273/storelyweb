import { useConfirm } from '../../components/ui/confirmContext'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { QRCodeSVG } from 'qrcode.react'
import { AccountHeader } from '../../components/layout/AccountHeader'
import { api } from '../../api/client'
import type { MfaSetup, MfaStatus, SecurityEvent, Session } from '../../api/types'
import { useAuth } from '../../auth/context'
import { ConfirmCodeField } from '../../components/ConfirmCodeField'
import { useAction } from '../../components/useAction'
import { Alert, Card, Field, Loading } from '../../components/ui/ui'
import { when } from '../../components/format'

export function Security() {
  return (
    <div className="settings-page security-page">
      <AccountHeader title="Security" description="Protect your account and stay in control of where you’re signed in." />
      <div className="settings-grid">
      <TwoFactorCard />
      <SessionsCard />
      </div><div className="settings-activity"><ActivityCard /></div>
    </div>
  )
}

function TwoFactorCard() {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: ['mfa'], queryFn: () => api.get<MfaStatus>('/v1/me/mfa') })
  const [setup, setSetup] = useState<MfaSetup | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [code, setCode] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const [disabling, setDisabling] = useState(false)
  const action = useAction()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['mfa'] })

  async function start() {
    const out = await action.run(() => api.post<MfaSetup>('/v1/me/mfa/setup'))
    if (out) setSetup(out)
  }
  async function enable(e: FormEvent) {
    e.preventDefault()
    const out = await action.run(() => api.post<{ recovery_codes: string[] }>('/v1/me/mfa/enable', { code: code.trim() }))
    if (out) {
      setCodes(out.recovery_codes)
      setSetup(null)
      setCode('')
      await refresh()
    }
  }
  async function disable(e: FormEvent) {
    e.preventDefault()
    const ok = await action.run(async () => {
      await api.post('/v1/me/mfa/disable', { email_code: emailCode, code: code.trim() })
      return true
    })
    if (ok) {
      setDisabling(false)
      setEmailCode('')
      setCode('')
      await refresh()
    }
  }

  // Two-step sign-in is for developer accounts (the developer console) only. Shop
  // owners and staff never see it, unless an older account already has it on.
  if (!status.data || (!status.data.available && !status.data.enabled)) return null

  return (
    <Card title="Two-step sign-in">
      <p className="setting-description">Add a second layer of protection with an authenticator app.</p>
      {action.error && <Alert>{action.error}</Alert>}

      {codes && (
        <div>
          <Alert kind="success">Two-step sign-in is on. Save these recovery codes now: each works once if you lose your phone. They will not be shown again.</Alert>
          <pre className="codes" aria-label="Recovery codes">{codes.join('\n')}</pre>
          <button className="primary" onClick={() => setCodes(null)}>I have saved them</button>
        </div>
      )}

      {!codes && !status.data.enabled && !setup && (
        <div>
          <p>Add a second step: a 6-digit code from an authenticator app each time you sign in.</p>
          <button className="primary" onClick={start} disabled={action.busy}>Set up</button>
        </div>
      )}

      {setup && (
        <form onSubmit={enable} noValidate>
          <p>In your authenticator app, add an account and scan this QR code. Then enter the 6-digit code it shows.</p>
          <div className="authenticator-qr">
            <QRCodeSVG value={setup.otpauth_uri} size={224} level="M" marginSize={4} bgColor="#ffffff" fgColor="#000000" role="img" aria-label="Authenticator setup QR code" title="Scan with your authenticator app" />
          </div>
          <p className="muted">Can’t scan? Add a time-based account manually using this setup key.</p>
          <pre className="codes" aria-label="Setup key">{setup.secret}</pre>
          <Field label="6-digit code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus />
          <button className="primary" disabled={action.busy || code.length !== 6}>Turn on</button>
          <button type="button" className="link" onClick={() => { setSetup(null); setCode('') }}>Cancel</button>
        </form>
      )}

      {!codes && status.data.enabled && !disabling && (
        <div>
          <p>Two-step sign-in is <strong>on</strong>. Recovery codes left: {status.data.recovery_codes_remaining}.</p>
          <button className="danger-button" onClick={() => setDisabling(true)}>Turn off</button>
        </div>
      )}

      {disabling && (
        <form onSubmit={disable} noValidate>
          <ConfirmCodeField value={emailCode} onChange={setEmailCode} />
          <Field label="Code from your app (or a recovery code)" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} required />
          <button className="danger-button" disabled={action.busy || emailCode.length !== 6 || code.trim().length < 6}>Turn off two-step sign-in</button>
          <button type="button" className="link" onClick={() => setDisabling(false)}>Cancel</button>
        </form>
      )}
    </Card>
  )
}

function SessionsCard() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { logout } = useAuth()
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.get<Session[]>('/v1/me/sessions') })
  const action = useAction()

  async function revoke(s: Session) {
    const ok = await action.run(async () => {
      await api.delete(`/v1/me/sessions/${s.id}`)
      return true
    })
    if (!ok) return
    if (s.current) {
      await logout()
      navigate('/login')
    } else await queryClient.invalidateQueries({ queryKey: ['sessions'] })
  }

  const confirm = useConfirm()
  async function everywhere() {
    if (!await confirm({ title: 'Sign out of every device?', body: 'This one is included. You sign in again on each device you use.', action: 'Sign out' })) return
    const ok = await action.run(async () => {
      await api.post('/v1/auth/logout-all')
      return true
    })
    if (ok) {
      await logout()
      navigate('/login')
    }
  }

  return (
    <Card title="Where you are signed in">
      {sessions.isPending && <Loading />}
      {sessions.error && <Alert>Could not load your sessions. <button className="link" onClick={() => void sessions.refetch()}>Retry sessions</button></Alert>}
      {action.error && <Alert>{action.error}</Alert>}
      <ul className="plain">
        {sessions.data?.map((s) => (
          <li key={s.id} className="row">
            <span>
              <strong>{s.device_label || (s.client === 'web' ? 'Web browser' : s.client === 'mobile' ? 'Phone app' : s.client)}</strong> {s.current && <span className="badge">this device</span>}
              <br />
              <small className="muted">Last active {when(s.last_used_at)}{s.ip ? ` · ${s.ip}` : ''}</small>
            </span>
            <button className="link danger" onClick={() => revoke(s)} disabled={action.busy}>{s.current ? 'Sign out' : 'Revoke'}</button>
          </li>
        ))}
      </ul>
      <button className="danger-button" onClick={everywhere} disabled={action.busy}>Sign out everywhere</button>
    </Card>
  )
}

function ActivityCard() {
  const events = useQuery({ queryKey: ['my-events'], queryFn: () => api.get<SecurityEvent[]>('/v1/me/security-events') })
  return (
    <Card title="Recent security activity">
      {events.isPending && <Loading />}
      {events.error && <Alert>Could not load activity. <button className="link" onClick={() => void events.refetch()}>Retry activity</button></Alert>}
      {events.data?.length === 0 && <p className="muted">Nothing yet.</p>}
      {!!events.data?.length && (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>When</th><th>What</th><th>From</th></tr></thead>
          <tbody>
            {events.data.map((e) => (
              <tr key={e.id}><td>{when(e.created_at)}</td><td>{e.event.replaceAll('_', ' ')}</td><td>{e.ip ?? '—'}</td></tr>
            ))}
          </tbody>
        </table></div>
      )}
    </Card>
  )
}
