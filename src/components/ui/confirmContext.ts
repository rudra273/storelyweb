import { createContext, useContext, type ReactNode } from 'react'

export interface Question {
  /** The question itself: "Delete this expense?" */
  title: string
  /** What happens if they agree. */
  body: ReactNode
  /** The button that does it, naming the action: "Delete". */
  action: string
  /** The other button, when "Cancel" would not say what it does. */
  other?: string
  /** False when nothing is lost by agreeing. */
  danger?: boolean
}

export const ConfirmContext = createContext<(question: Question) => Promise<boolean>>(() => Promise.resolve(false))

/** Asks in Storely's own dialog. Resolves true only when they press the action; Escape and closing mean no. */
export const useConfirm = () => useContext(ConfirmContext)
