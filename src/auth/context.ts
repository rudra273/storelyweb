import { createContext, useContext } from 'react'
import type { Me } from '../api/types'

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated'

export interface AuthValue {
  status: AuthStatus
  user: Me | null
  /** Why the visitor is signed out, when it was not their own choice. */
  notice: string | null
  clearNotice: () => void
  /** Emails a 6-digit sign-in code; the account is created on first use. */
  sendEmailCode: (email: string) => Promise<void>
  /** Resolves with an `mfaToken` when a second step is needed, otherwise signs in. */
  verifyEmailCode: (email: string, code: string) => Promise<{ mfaToken: string } | null>
  /**
   * Signs in with a Google ID token from the redirect. Throws `link_required` when the
   * email already has an account Google cannot vouch for; repeat with a fresh token and
   * the code emailed by `sendEmailCode` to link it.
   */
  googleLogin: (idToken: string, nonce: string, emailCode?: string) => Promise<{ mfaToken: string } | null>
  completeMfa: (mfaToken: string, code: string) => Promise<void>
  logout: () => Promise<void>
  reloadUser: () => Promise<void>
}

export const AuthContext = createContext<AuthValue | null>(null)

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
