import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import type { Invite, Member } from '../../api/types'
import { useAuth } from '../../auth/context'
import { day, roleLabel } from '../../components/labels'
import { NavIcon } from '../../components/layout/NavIcon'
import { Avatar } from '../../components/ui/Avatar'
import { useConfirm } from '../../components/ui/confirmContext'
import { Segmented } from '../../components/ui/filters'
import { Modal } from '../../components/ui/Modal'
import { Picture } from '../../components/ui/pictures'
import { ErrorState } from '../../components/ui/states'
import { useToast } from '../../components/ui/toastContext'
import { Alert, Field, Loading } from '../../components/ui/ui'
import { Button, PageHeader } from '../../components/ui/workspace'
import { useAction } from '../../components/useAction'
import { useDirtyClose, useIsDirty, useLeaveGuard } from '../../lib/dirty'
import { JOBS, jobsOf, USUAL_JOBS, type Job } from '../../permissions'
import { useShop } from '../../shops/context'
import { JOB_INFO } from './jobs'

const TABS = [['people', 'People'], ['jobs', 'Who can do what']] as const
const nameOf = (m: Member) => m.full_name?.trim() || m.email
/** "Imran" of Imran Khan; the part before the @ of an address. */
const firstName = (m: Member) => nameOf(m).split(/\s+/)[0]!.split('@')[0]!
const sameJobs = (a: readonly Job[], b: readonly Job[]) => a.length === b.length && a.every(job => b.includes(job))
const LOOK_UP = 'All staff can look up items and customers.'
const OWNER_ALLOWS = 'Only the owner can allow more.'
const ADMIN_CAN = 'Admins can do everything staff can, change shop settings and add staff.'

/** Everyone who can open the shop, what each may do, and the people still to join. As the phone's Staff page. */
export function StaffPage() {
  const { current } = useShop()
  // Keyed by shop so a person or an open form never carries into another shop.
  return <Staff key={current?.shop_id} shop={current?.shop_id ?? ''} owner={current?.role === 'owner'} />
}

function Staff({ shop, owner }: { shop: string; owner: boolean }) {
  const me = useAuth().user?.id
  const client = useQueryClient()
  const confirm = useConfirm()
  const toast = useToast()
  const base = `/v1/shops/${shop}`
  const members = useQuery({ queryKey: ['members', shop], queryFn: () => api.get<Member[]>(`${base}/members`), enabled: !!shop })
  const invites = useQuery({ queryKey: ['invites', shop], queryFn: () => api.get<Invite[]>(`${base}/invites`), enabled: !!shop })
  const cancelling = useAction()
  const [tab, setTab] = useState('people')
  const [selected, setSelected] = useState<string | null>(null)
  /** Ticks not saved yet for the person who is open. Null while there are none. */
  const [draft, setDraft] = useState<readonly Job[] | null>(null)
  const [adding, setAdding] = useState(false)

  // The owner opens anyone but themself; an admin only staff. The server enforces this too.
  const canOpen = (m: Member) => m.user_id !== me && m.role !== 'owner' && (owner || m.role === 'staff')
  const all = members.data ?? []
  const waiting = invites.data ?? []
  const person = all.find(m => m.user_id === selected && canOpen(m))
  const dirty = !!person && !!draft && !sameJobs(draft, jobsOf(person))
  useLeaveGuard(dirty)

  const reload = () => Promise.all(['members', 'invites'].map(key => client.invalidateQueries({ queryKey: [key, shop] })))
  /** Asks first when ticks would be lost. */
  async function leave(then: () => void) {
    if (dirty && !await confirm({ title: 'Discard changes?', body: 'What you changed on this page is not saved.', action: 'Discard', other: 'Keep editing' })) return
    setDraft(null)
    then()
  }
  const open = (id: string) => { if (id !== selected) void leave(() => setSelected(id)) }
  async function cancelInvite(invite: Invite) {
    if (!await confirm({ title: 'Cancel this invite?', body: `${invite.email} will not be able to join your shop with it.`, action: 'Cancel invite', other: 'Keep invite' })) return
    if (await cancelling.run(async () => { await api.delete(`${base}/invites/${invite.id}`); return true })) { toast('Invitation cancelled'); await reload() }
  }

  const managers = all.filter(m => m.role !== 'staff').sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner'))
  const staff = all.filter(m => m.role === 'staff')
  const rows = (list: Member[]) => <ul className="plain row-list">{list.map(m => {
    const name = nameOf(m)
    const row = <>
      <Avatar name={name} />
      <span className="row-who"><strong>{name}{m.user_id === me ? ' (you)' : ''}</strong>{name !== m.email && <small>{m.email}</small>}</span>
      <span className={`badge staff-role ${m.role}`}>{roleLabel(m.role)}</span>
      {canOpen(m) ? <NavIcon name="expand" /> : <span className="staff-gap" />}
    </>
    return <li key={m.user_id}>{canOpen(m)
      ? <button type="button" className="row-button" aria-pressed={m.user_id === person?.user_id} onClick={() => open(m.user_id)}>{row}</button>
      : <div className="row-static">{row}</div>}</li>
  })}</ul>

  return <div className="staff-page">
    <PageHeader title="Staff" actions={<Segmented label="View" options={TABS} value={tab} onChange={next => void leave(() => { setSelected(null); setTab(next) })} />} />
    <section className="staff-hero" aria-label="Your staff">
      <Picture name="staff" size={84} />
      <div><strong>{members.data ? `${all.length} ${all.length === 1 ? 'person' : 'people'}` : 'Your staff'}</strong>
        <span>{waiting.length ? `${waiting.length} more waiting to join` : 'They bill from their own phones'}</span></div>
      <button type="button" className="staff-add" onClick={() => void leave(() => setAdding(true))}><NavIcon name="plus" />Add staff</button>
    </section>
    {members.isPending && <Loading label="Loading staff…" />}
    {members.error && <ErrorState error={members.error} onRetry={() => void members.refetch()} retryLabel="Retry staff" />}
    <div className="split">
      <div className="split-main">
        {members.data && (tab === 'people' ? <>
          <h2 className="row-heading">Owner and admins</h2>{rows(managers)}
          <h2 className="row-heading">Staff</h2>{staff.length ? rows(staff) : <p className="card muted">No staff yet. Add the people who make bills in your shop.</p>}
        </> : <WhoCan people={[...managers.filter(m => m.role !== 'owner'), ...staff]} selected={person?.user_id} canOpen={canOpen} owner={owner} onOpen={open} />)}
        {tab === 'people' && <>
          {invites.error && <ErrorState error={invites.error} onRetry={() => void invites.refetch()} retryLabel="Retry invitations" />}
          {cancelling.error && <Alert>{cancelling.error}</Alert>}
          {waiting.length > 0 && <><h2 className="row-heading">Waiting to join</h2><ul className="plain row-list">{waiting.map(i => <li key={i.id}><div className="row-static">
            <span className="avatar staff-waiting"><NavIcon name="clock" /></span>
            <span className="row-who"><strong>{i.email}</strong><small>{roleLabel(i.role)} · sent {day(i.created_at)}</small></span>
            <button type="button" className="link" aria-label={`Cancel the invitation for ${i.email}`} disabled={cancelling.busy} onClick={() => void cancelInvite(i)}>Cancel</button>
          </div></li>)}</ul></>}
        </>}
      </div>
      {person && <PersonPanel key={person.user_id} base={base} member={person} owner={owner} jobs={draft ?? jobsOf(person)} dirty={dirty} onJobs={setDraft}
        onClose={() => void leave(() => setSelected(null))}
        // Someone else may be open by the time a save ends: only what was saved is cleared.
        onChanged={async (message, gone) => { toast(message); await reload(); setDraft(now => now === draft ? null : now); if (gone) setSelected(now => now === person.user_id ? null : now) }} />}
    </div>
    {adding && <AddStaff base={base} owner={owner} onClose={() => setAdding(false)} onSent={email => { setAdding(false); toast(`Invitation saved for ${email}`); void reload() }} />}
  </div>
}

/** A row for each person, a column for each job. */
function WhoCan({ people, selected, canOpen, owner, onOpen }: { people: Member[]; selected?: string; canOpen: (m: Member) => boolean; owner: boolean; onOpen: (id: string) => void }) {
  if (!people.length) return <p className="card muted">No staff yet. Add the people who make bills in your shop.</p>
  return <>
    <div className="table-wrap"><table className="table staff-table">
      <thead><tr><th scope="col">Person</th>{JOBS.map(job => <th key={job} scope="col">{JOB_INFO[job].title}</th>)}</tr></thead>
      <tbody>{people.map(m => {
        const who = <><Avatar name={nameOf(m)} /><span>{nameOf(m)}</span></>
        const jobs = jobsOf(m)
        return <tr key={m.user_id} className={m.user_id === selected ? 'selected' : undefined}>
          <th scope="row">{canOpen(m) ? <button type="button" className="staff-who" aria-pressed={m.user_id === selected} onClick={() => onOpen(m.user_id)}>{who}</button> : <span className="staff-who">{who}</span>}</th>
          {JOBS.map(job => <td key={job}>{jobs.includes(job) ? <span className="job-mark on"><NavIcon name="check" /><span className="sr-only">Yes</span></span> : <span className="muted"><span aria-hidden="true">–</span><span className="sr-only">No</span></span>}</td>)}
        </tr>
      })}</tbody>
    </table></div>
    <p className="muted">The owner can do everything.{owner ? ' Click a person to change what they can do.' : ''}</p>
  </>
}

/** The jobs, one tick each. Without `onChange` it only shows them. */
function JobChecklist({ title, shown = JOBS, jobs, disabled, onChange }: { title: string; shown?: readonly Job[]; jobs: readonly Job[]; disabled?: boolean; onChange?: (jobs: Job[]) => void }) {
  return <fieldset className="job-list" disabled={disabled || !onChange}>
    <legend className="sr-only">{title}</legend>
    <div className="job-list-head"><strong aria-hidden="true">{title}</strong>
      {onChange && <button type="button" className="link" disabled={jobs.length === JOBS.length} onClick={() => onChange([...JOBS])}>Allow all</button>}</div>
    {shown.map(job => <label key={job}>
      <NavIcon name={JOB_INFO[job].icon} />
      <span className="row-who"><strong>{JOB_INFO[job].title}</strong><small>{JOB_INFO[job].hint}</small></span>
      <input type="checkbox" aria-label={JOB_INFO[job].title} checked={jobs.includes(job)} onChange={e => onChange?.(JOBS.filter(x => x === job ? e.target.checked : jobs.includes(x)))} />
      <span className="job-mark" aria-hidden="true"><NavIcon name="check" /></span>
    </label>)}
    <p className="muted">{LOOK_UP}{onChange ? '' : ` ${OWNER_ALLOWS}`}</p>
  </fieldset>
}

/** One person beside the list: what they may do, their role, and removing them. */
function PersonPanel({ base, member, owner, jobs, dirty, onJobs, onClose, onChanged }: {
  base: string
  member: Member
  owner: boolean
  jobs: readonly Job[]
  dirty: boolean
  onJobs: (jobs: Job[] | null) => void
  onClose: () => void
  onChanged: (message: string, gone?: boolean) => Promise<unknown>
}) {
  const confirm = useConfirm()
  const { run, busy, error } = useAction()
  const heading = useRef<HTMLHeadingElement>(null)
  // On a narrow screen the panel opens under the list; take the reader to it.
  useEffect(() => heading.current?.focus(), [])
  const name = nameOf(member)
  const url = `${base}/members/${member.user_id}`
  const admin = member.role === 'admin'
  const change = (work: () => Promise<unknown>, message: string, gone?: boolean) => run(async () => { await work(); await onChanged(message, gone) })
  async function setRole(role: 'admin' | 'staff') {
    const up = role === 'admin'
    if (!await confirm({ title: up ? `Make ${name} an admin?` : `Make ${name} staff?`, body: up ? ADMIN_CAN : 'They can then only make bills. You can allow more on their page.', action: up ? 'Make admin' : 'Make staff', danger: false })) return
    await change(() => api.patch(url, up ? { role } : { role, permissions: USUAL_JOBS }), `${name} is now ${roleLabel(role)}`)
  }
  async function remove() {
    if (!await confirm({ title: `Remove ${name}?`, body: 'They can no longer open your shop. Bills they made stay.', action: 'Remove from shop' })) return
    await change(() => api.delete(url), `${name} removed`, true)
  }
  return <aside className="detail staff-person" aria-label={name}>
    <div className="staff-person-head"><Avatar name={name} />
      <div className="row-who"><h2 ref={heading} tabIndex={-1}>{name}</h2><small>{name !== member.email && `${member.email} · `}Joined {day(member.created_at)}</small></div>
      <button type="button" className="link" aria-label="Close details" disabled={busy} onClick={onClose}>✕</button></div>
    {admin
      ? <div className="staff-admin"><strong>Admin</strong><p className="muted">{ADMIN_CAN}</p><Button disabled={busy} onClick={() => void setRole('staff')}>Make staff</Button></div>
      : <JobChecklist title={`What can ${firstName(member)} do?`} jobs={jobs} disabled={busy} onChange={owner ? onJobs : undefined} />}
    {error && <Alert>{error}</Alert>}
    {dirty && <div className="actions staff-save"><Button variant="primary" disabled={busy} onClick={() => void change(() => api.patch(url, { permissions: jobs }), `Saved what ${name} can do`)}>{busy ? 'Saving…' : 'Save'}</Button><Button disabled={busy} onClick={() => onJobs(null)}>Undo</Button></div>}
    <div className="staff-person-foot">
      {owner && !admin && <button type="button" className="link" disabled={busy || dirty} onClick={() => void setRole('admin')}>Make admin</button>}
      <button type="button" className="link danger" disabled={busy} onClick={() => void remove()}>Remove from shop</button>
    </div>
  </aside>
}

/** Invites one person by Gmail address. Only the owner chooses the jobs; an admin's invite is for billing. */
function AddStaff({ base, owner, onClose, onSent }: { base: string; owner: boolean; onClose: () => void; onSent: (email: string) => void }) {
  const action = useAction()
  const [email, setEmail] = useState('')
  const [jobs, setJobs] = useState<readonly Job[]>(USUAL_JOBS)
  const [bad, setBad] = useState(false)
  const field = useRef<HTMLFormElement>(null)
  const leave = useDirtyClose(useIsDirty([email, jobs]), onClose)
  async function send(e: FormEvent) {
    e.preventDefault()
    const to = email.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { setBad(true); field.current?.querySelector('input')?.focus(); return }
    if (await action.run(async () => { await api.post(`${base}/invites`, { email: to, role: 'staff', ...(owner ? { permissions: jobs } : {}) }); return true })) onSent(to)
  }
  return <Modal title="Add staff" onClose={leave} canClose={!action.busy}>
    <form ref={field} onSubmit={send} noValidate>
      <Field label="Gmail address" type="email" required autoFocus autoComplete="off" placeholder="name@gmail.com" value={email} disabled={action.busy} onChange={e => { setEmail(e.target.value); setBad(false) }}
        error={bad ? 'Enter a full email address, such as name@gmail.com' : action.fieldErrors.email} hint="They sign in to Storely with this Google account on their own phone and join your shop." />
      <JobChecklist title="What can they do?" shown={owner ? JOBS : USUAL_JOBS} jobs={jobs} disabled={action.busy} onChange={owner ? setJobs : undefined} />
      {action.error && <Alert>{action.error}</Alert>}
      <div className="actions"><Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? 'Sending…' : 'Send invitation'}</Button><Button disabled={action.busy} onClick={leave}>Cancel</Button></div>
    </form>
  </Modal>
}
