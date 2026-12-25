import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ConfirmContext, type Question } from './confirmContext'
import { Modal } from './Modal'
import { Button } from './workspace'

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [question, setQuestion] = useState<Question | null>(null)
  const answer = useRef<((yes: boolean) => void) | null>(null)
  const ask = useCallback((next: Question) => new Promise<boolean>(resolve => {
    answer.current?.(false)
    answer.current = resolve
    setQuestion(next)
  }), [])
  const reply = useCallback((yes: boolean) => {
    answer.current?.(yes)
    answer.current = null
    setQuestion(null)
  }, [])
  return <ConfirmContext.Provider value={ask}>
    {children}
    {question && <ConfirmDialog question={question} reply={reply} />}
  </ConfirmContext.Provider>
}

function ConfirmDialog({ question, reply }: { question: Question; reply: (yes: boolean) => void }) {
  const no = useRef<HTMLButtonElement>(null)
  // Enter must never delete by accident, so the safe button has the focus.
  useEffect(() => no.current?.focus(), [])
  return <Modal title={question.title} onClose={() => reply(false)}>
    <div className="confirm-body">{question.body}</div>
    <div className="actions confirm-actions">
      <button ref={no} type="button" className="ui-button" onClick={() => reply(false)}>{question.other ?? 'Cancel'}</button>
      <Button variant={question.danger === false ? 'primary' : 'danger'} className={question.danger === false ? '' : 'confirm-danger'} onClick={() => reply(true)}>{question.action}</Button>
    </div>
  </Modal>
}
