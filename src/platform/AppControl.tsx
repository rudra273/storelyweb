import { useState } from 'react'
import { api } from '../api/client'
import { Segmented } from '../components/ui/filters'
import { Card, Field } from '../components/ui/ui'
import { Button, PageHeader } from '../components/ui/workspace'
import { Info, QueryState, ReasonDialog } from './Bits'
import type { AppControl, AppMode } from './contract'
import { usePlatform } from './shared'

const MODES = [['none', 'Off'], ['ask', 'Ask to update'], ['must', 'Must update']] as const
const version = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/

export function PlatformAppControl() {
  const q = usePlatform<AppControl>('/app-control')
  return <><PageHeader title="App control" description="What people see when they open the Storely app." />
    <QueryState pending={q.isPending} error={q.error} retry={() => void q.refetch()} />
    {q.data && !q.error && <Editor key={q.data.revision} live={q.data} />}</>
}

function Editor({ live }: { live: AppControl }) {
  const [draft, setDraft] = useState(live)
  const [asking, setAsking] = useState(false)
  const [hindi, setHindi] = useState('en')
  const set = (part: Partial<AppControl>) => setDraft(d => ({ ...d, ...part }))
  const latest = draft.latest_version?.trim() || null, oldest = draft.min_version?.trim() || null
  const problem = (latest && !version.test(latest)) || (oldest && !version.test(oldest)) ? 'Write versions like 1.1.0.'
    : draft.mode === 'ask' && !latest ? 'Write the latest version, so older apps know to ask.'
      : draft.mode === 'must' && !oldest ? 'Write the oldest version you still allow.'
        : draft.mode !== 'none' && !draft.message_en.trim() ? 'Write the update message in English.' : ''
  const { revision, mode, message_en, message_hi, notice_en, notice_hi, maintenance } = draft
  const body = { latest_version: latest, min_version: oldest, mode, message_en, message_hi, notice_en, notice_hi, maintenance }
  const changed = JSON.stringify({ ...live, revision: 0 }) !== JSON.stringify({ ...draft, latest_version: latest, min_version: oldest, revision: 0 })
  const hi = hindi === 'hi'
  const message = (hi && draft.message_hi) || draft.message_en, notice = (hi && draft.notice_hi) || draft.notice_en
  return <><div className="pf-two">
    <Card title="Update message">
      <Segmented label="Update message" options={MODES} value={draft.mode} onChange={v => set({ mode: v as AppMode })} />
      <div className="form-grid pf-gap"><Field label="Latest version" hint="“Ask to update” shows in older apps." placeholder="1.1.0" value={draft.latest_version ?? ''} onChange={e => set({ latest_version: e.target.value })} />
        <Field label="Oldest version allowed" hint="“Must update” shows in older apps." placeholder="1.0.0" value={draft.min_version ?? ''} onChange={e => set({ min_version: e.target.value })} />
        <label>Message, English<textarea rows={3} maxLength={300} value={draft.message_en} onChange={e => set({ message_en: e.target.value })} /></label>
        <label>Message, Hindi<textarea rows={3} maxLength={300} lang="hi" value={draft.message_hi} onChange={e => set({ message_hi: e.target.value })} /></label></div>
      <h2>Notice for everyone</h2><p className="muted">Shown at the top of Home in the app. Leave it empty for none.</p>
      <div className="form-grid"><Field label="Notice, English" maxLength={200} placeholder="Sync will pause tonight, 11 pm to 12 am" value={draft.notice_en} onChange={e => set({ notice_en: e.target.value })} />
        <Field label="Notice, Hindi" maxLength={200} lang="hi" value={draft.notice_hi} onChange={e => set({ notice_hi: e.target.value })} /></div>
      <label className="check"><input type="checkbox" checked={draft.maintenance} onChange={e => set({ maintenance: e.target.checked })} />Say that Storely is under maintenance</label>
      <Info>“Must update” never stops an owner from billing offline. It only pauses syncing until they update.</Info>
      {problem && <p className="field-error" role="alert">{problem}</p>}
      <div className="actions pf-end"><Button disabled={!changed} onClick={() => setDraft(live)}>Undo changes</Button><Button variant="primary" disabled={!changed || !!problem} onClick={() => setAsking(true)}>Publish</Button></div>
    </Card>
    <Card title="Preview"><Segmented label="Preview language" options={[['en', 'English'], ['hi', 'Hindi']]} value={hindi} onChange={setHindi} />
      <div className="pf-phone" role="img" aria-label={`Phone preview. ${draft.maintenance ? 'Maintenance message. ' : ''}${notice ? `Notice: ${notice}. ` : ''}${draft.mode === 'none' ? 'No update message.' : `Update message: ${message}`}`}>
        <div className="pf-phone-bar">Asha Kirana</div><div className="pf-phone-in">{draft.maintenance && <div className="pf-phone-strip">{hi ? 'Storely की मरम्मत चल रही है' : 'Storely is under maintenance'}</div>}{notice && <div className="pf-phone-strip">{notice}</div>}<i /><i /><i /></div>
        {draft.mode !== 'none' && <div className="pf-phone-sheet"><strong>{draft.mode === 'must' ? (hi ? 'Storely अपडेट करें' : 'Please update Storely') : (hi ? 'नया Storely तैयार है' : 'A new Storely is ready')}</strong><p>{message}</p><b>{hi ? 'अपडेट' : 'Update'}</b>{draft.mode === 'ask' && <span>{hi ? 'बाद में' : 'Later'}</span>}</div>}
      </div></Card>
  </div>
  <p className="muted">Works only in app versions that include this feature. App 1.0.0 cannot show it.</p>
  {asking && <ReasonDialog title="Publish to the app?" body={draft.mode === 'must' ? `Apps older than ${oldest} must update before they can sync. People see it the next time they open Storely with internet.` : 'People see it the next time they open Storely with internet.'} action="Publish" danger={draft.mode === 'must'} done="Published" onClose={() => setAsking(false)} save={reason => api.put('/v1/platform/app-control', { ...body, reason, expected_revision: revision })} />}
  </>
}
