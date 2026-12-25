import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { api, ApiError } from '../api/client'
import { Avatar } from '../components/ui/Avatar'
import { Segmented } from '../components/ui/filters'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toastContext'
import { Alert, Card, Field, Loading } from '../components/ui/ui'
import { Badge, Button, type BadgeTone } from '../components/ui/workspace'
import { describeError, useAction } from '../components/useAction'
import { downloadFile } from '../lib/download'
import type { AuditItem, Compared, Note, UserStatus } from './contract'
import { Icon } from './icons'
import { count, date, formatDate, PAGE, RANGES, useRefreshPlatform, words } from './shared'

export function QueryState({ pending, error, retry }: { pending: boolean; error: unknown; retry: () => void }) {
  if (pending) return <Loading />
  if (error) return <><Alert>{describeError(error)}</Alert><Button onClick={retry}>Retry</Button></>
  return null
}
export function Pager({ offset, setOffset, more }: { offset: number; setOffset: (n: number) => void; more: boolean }) {
  if (!offset && !more) return null
  return <div className="platform-pager"><Button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button><span>Page {Math.floor(offset / PAGE) + 1}</span><Button disabled={!more} onClick={() => setOffset(offset + PAGE)}>Next</Button></div>
}
export function Status({ value }: { value: string }) { return <span className={`platform-status status-${value}`}>{value}</span> }

const USER: Record<UserStatus, [string, BadgeTone]> = { new: ['New', 'info'], active: ['Active', 'success'], quiet: ['Quiet', 'warning'], blocked: ['Blocked', 'danger'] }
export function UserBadge({ status }: { status: UserStatus }) { return <Badge tone={USER[status][1]}>{USER[status][0]}</Badge> }
export function PlanBadge({ premium }: { premium: boolean }) { return <Badge tone={premium ? 'accent' : 'neutral'}>{premium ? 'Premium' : 'Free'}</Badge> }

export function RangePicker({ days, setDays }: { days: number; setDays: (value: string) => void }) {
  return <Segmented label="Period" options={RANGES} value={String(days)} onChange={setDays} />
}

export function Stat({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return <div className="card pf-stat"><h2>{label}</h2><strong>{value}</strong>{children && <small className="muted">{children}</small>}</div>
}
/** The change against the period before, or the plain reason there is none. */
export function Change({ current, previous, days, note }: Compared & { days: number; note?: string | null }) {
  if (note) return <>{note}</>
  if (!previous) return <>None in the {days} days before</>
  const percent = Math.round((current - previous) / previous * 100)
  if (!percent) return <>Same as the {days} days before</>
  return <><span className={percent > 0 ? 'pf-up' : 'pf-down'}>{percent > 0 ? '▲' : '▼'} {count(Math.abs(percent))}%<span className="sr-only">{percent > 0 ? ' more' : ' less'}</span></span> from the {days} days before</>
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) { return <Link className="pf-back" to={to}><Icon name="back" />{children}</Link> }
export function Info({ children }: { children: ReactNode }) { return <p className="pf-info"><Icon name="info" /><span>{children}</span></p> }
export function Person({ name, detail, to, square }: { name: string; detail?: ReactNode; to?: string; square?: boolean }) {
  return <span className="pf-person"><Avatar name={name} square={square} /><span>{to ? <Link to={to}><strong>{name}</strong></Link> : <strong>{name}</strong>}{detail && <small>{detail}</small>}</span></span>
}

/** Every change in the panel goes through here: a reason, one save at a time, and what went wrong. */
export function ReasonDialog({ title, body, action, danger, children, blocked, onClose, save, done, reasonLabel = 'Reason', maxReason = 500 }: {
  title: string; body?: ReactNode; action: string; danger?: boolean; children?: ReactNode; blocked?: boolean; reasonLabel?: string; maxReason?: number
  onClose: () => void; save: (reason: string) => Promise<unknown>; done: string
}) {
  const [reason, setReason] = useState('')
  const [stale, setStale] = useState(false)
  const { busy, error, run } = useAction()
  const refresh = useRefreshPlatform()
  const toast = useToast()
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || stale || blocked || !reason.trim()) return
    let conflict = false
    const saved = await run(async () => {
      try { await save(reason.trim()); return true } catch (err) {
        conflict = err instanceof ApiError && err.status === 409
        throw err
      }
    })
    if (conflict) { setStale(true); void refresh() }
    if (!saved) return
    toast(done)
    onClose()
    void refresh()
  }
  return <Modal title={title} onClose={onClose} canClose={!busy}><form onSubmit={submit}>
    {error && <Alert>{error}{stale && ' The latest details are loaded. Close this box and check them before trying again.'}</Alert>}
    {body && <div className="muted">{body}</div>}
    <fieldset className="bare" disabled={busy}>{children}
      <Field label={reasonLabel} hint="Saved in Audit." required maxLength={maxReason} value={reason} onChange={e => setReason(e.target.value)} /></fieldset>
    <div className="actions"><Button disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy || stale || blocked || !reason.trim()}>{busy ? 'Saving…' : action}</Button></div>
  </form></Modal>
}

export function DownloadCsv({ name }: { name: 'users' | 'shops' | 'payments' }) {
  const { busy, error, run } = useAction()
  return <><Button disabled={busy} onClick={() => void run(() => downloadFile(`/v1/platform/export/${name}.csv`, `storely-${name}.csv`))}>{busy ? 'Preparing…' : 'Download CSV'}</Button>{error && <Alert>{error}</Alert>}</>
}

export function Notes({ notes, target }: { notes: Note[]; target: { user_id: string } | { shop_id: string } }) {
  const [text, setText] = useState('')
  const [removing, setRemoving] = useState<Note | null>(null)
  const { busy, error, run } = useAction()
  const refresh = useRefreshPlatform()
  async function add(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || busy) return
    if (await run(async () => { await api.post('/v1/platform/notes', { ...target, text: text.trim() }); return true })) { setText(''); void refresh() }
  }
  return <Card title="Notes">
    {notes.length ? <ul className="pf-rows">{notes.map(n => <li key={n.id}><span className="grow"><span className="pf-note-text">{n.text}</span><small>{n.author_email ?? 'Deleted account'} · {date(n.created_at)}</small></span><Button size="sm" aria-label={`Delete note: ${n.text.slice(0, 40)}`} onClick={() => setRemoving(n)}>Delete</Button></li>)}</ul> : <p className="muted">No notes yet. Only people with this panel can see them.</p>}
    <form className="pf-note-form" onSubmit={add}>{error && <Alert>{error}</Alert>}<label>New note<textarea maxLength={1000} rows={2} value={text} disabled={busy} onChange={e => setText(e.target.value)} /></label><Button type="submit" disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Add note'}</Button></form>
    {removing && <ReasonDialog title="Delete this note?" body={removing.text} action="Delete" danger done="Note deleted" onClose={() => setRemoving(null)} save={reason => api.delete(`/v1/platform/notes/${encodeURIComponent(removing.id)}`, { reason })} />}
  </Card>
}

const show = (value: unknown) => value === null || value === undefined || value === '' ? '—' : typeof value === 'boolean' ? (value ? 'Yes' : 'No')
  : typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) ? date(value) : typeof value === 'object' ? JSON.stringify(value) : String(value)
export function Changes({ changes }: { changes: AuditItem['changes'] }) {
  return changes.length ? <ul className="plain pf-changes">{changes.map((c, i) => <li key={i}><span className="muted">{words(c.field)}:</span> {show(c.before)} → <strong>{show(c.after)}</strong></li>)}</ul> : <>—</>
}
export function History({ items, more }: { items: AuditItem[]; more: string }) {
  return <Card title="Changes made here">
    {items.length ? <ul className="pf-rows">{items.map(a => <li key={a.id}><span className="grow"><strong>{words(a.action)}</strong><small>{a.reason}</small></span><small>{formatDate(a.created_at)}</small></li>)}</ul> : <p className="muted">None yet.</p>}
    <Link to={more}>See all in Audit</Link>
  </Card>
}
