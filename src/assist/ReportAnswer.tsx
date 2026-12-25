import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../api/client'
import type { components } from '../api/schema'
import { NavIcon } from '../components/layout/NavIcon'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toastContext'
import { Alert } from '../components/ui/ui'

type Report = components['schemas']['AnswerReport']
const REASONS: [Report['reason'], string][] = [['wrong', 'Wrong information'], ['offensive', 'Offensive or harmful'], ['other', 'Something else']]

/** The server counts whole characters, so an emoji is never cut in half. */
const cut = (text: string, max: number) => [...text].slice(0, max).join('')

/** Under an answer: the quiet report button, or the mark that it was reported. */
export function ReportAnswer({ reported, describedBy, onReport }: { reported: boolean; describedBy: string; onReport: () => void }) {
  const opened = useRef(false)
  const mark = useRef<HTMLSpanElement>(null)
  // The button that had the focus is gone after a report, so its mark takes the focus.
  useEffect(() => { if (reported && opened.current) mark.current?.focus({ preventScroll: true }) }, [reported])
  return reported
    ? <span ref={mark} tabIndex={-1} className="analyst-report"><NavIcon name="flag" />Reported</span>
    : <button type="button" className="link analyst-report" aria-describedby={describedBy} onClick={() => { opened.current = true; onReport() }}><NavIcon name="flag" />Report this answer</button>
}

/** Nothing leaves the page before "Send report" is pressed. */
export function ReportDialog({ base, question, answer, onClose, onSent }: { base: string; question: string; answer: string; onClose: () => void; onSent: () => void }) {
  const toast = useToast()
  const [reason, setReason] = useState<Report['reason']>('wrong')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sending = useRef(false)

  async function send() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const body: Report = { client: 'web', reason, question: cut(question, 2000), answer: cut(answer, 8000), ...(note.trim() ? { note: note.trim() } : {}) }
      await api.post<void>(base + '/reports', body)
      toast('Thank you. Your report was sent.')
      onSent()
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'ai_report_limit'
        ? 'You have sent many reports today. Please try again tomorrow.'
        : 'Could not send. Check your internet and try again.')
      setBusy(false)
      sending.current = false
    }
  }

  return <Modal title="Report this answer" onClose={onClose} canClose={!busy}>
    <form onSubmit={e => { e.preventDefault(); void send() }}>
      <div role="radiogroup" aria-label="What is wrong with this answer">
        {REASONS.map(([value, label]) => <label key={value} className="check"><input type="radio" name="report-reason" value={value} checked={reason === value} disabled={busy} onChange={() => setReason(value)} />{label}</label>)}
      </div>
      <label className="field">Tell us more (optional)<textarea rows={3} maxLength={500} value={note} disabled={busy} onChange={e => setNote(e.target.value)} /></label>
      <p className="muted">This question and answer will be sent to the Storely team.</p>
      {error && <Alert>{error}</Alert>}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
        <button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </form>
  </Modal>
}
