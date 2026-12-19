import { request } from '../api/client'
import type { GoogleConfig, GoogleNonce } from '../api/types'

/** Where Google sends the browser back to; register it as a redirect URI in Google Cloud. */
export const GOOGLE_RETURN_PATH = '/auth/google'
const PENDING_KEY = 'storely.googleSignIn'

interface Pending {
  state: string
  /** Issued by the API for this one sign-in (single use, 10 minutes). Not a secret. */
  nonce: string
  from: string
  /** Set when this trip confirms Google for an account that already exists. */
  link?: string
}

export type GoogleReturn =
  | { ok: true; idToken: string; nonce: string; from: string; link: string | null }
  | { ok: false; message: string }

function randomValue(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function safeFrom(from: string | undefined): string {
  return from?.startsWith('/') && !from.startsWith('//') ? from : '/'
}

/**
 * Sends the browser to Google's own sign-in page. No Google script runs on our pages,
 * so the strict Content-Security-Policy stays as it is. Google returns an ID token in
 * the URL fragment (never sent to a server) with our state and the API's nonce. Only the
 * state, nonce and return path wait in sessionStorage across the trip; never a token.
 *
 * `link` is the email of an existing account the person is adding Google to: Google is
 * asked for that account, and the return page asks for an emailed code before signing in.
 */
export async function startGoogleSignIn(from?: string, link?: string): Promise<void> {
  const { client_id: clientId } = await request<GoogleConfig>('GET', '/v1/auth/google/config', { auth: false })
  if (!clientId) throw new Error('Google sign-in is not available right now.')
  const { nonce } = await request<GoogleNonce>('POST', '/v1/auth/google/nonce', { body: {}, auth: false })
  const pending: Pending = { state: randomValue(), nonce, from: safeFrom(from), ...(link ? { link } : {}) }
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending))
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${window.location.origin}${GOOGLE_RETURN_PATH}`,
    response_type: 'id_token',
    scope: 'openid email profile',
    state: pending.state,
    nonce: pending.nonce,
    prompt: 'select_account',
  })
  if (link) params.set('login_hint', link)
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`)
}

/** Reads (and forgets) what Google sent back in the fragment. Use the result once. */
export function readGoogleReturn(hash: string): GoogleReturn {
  const raw = sessionStorage.getItem(PENDING_KEY)
  sessionStorage.removeItem(PENDING_KEY)
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  let pending: Pending | null = null
  try {
    pending = raw ? (JSON.parse(raw) as Pending) : null
  } catch {
    pending = null
  }
  if (params.get('error') === 'access_denied') return { ok: false, message: 'Google sign-in was cancelled.' }
  if (params.get('error')) return { ok: false, message: 'Google sign-in failed. Try again.' }
  const idToken = params.get('id_token')
  if (!pending || !idToken || !pending.nonce || params.get('state') !== pending.state) {
    return { ok: false, message: 'This Google sign-in has expired. Start again.' }
  }
  const link = typeof pending.link === 'string' && pending.link.includes('@') ? pending.link : null
  return { ok: true, idToken, nonce: pending.nonce, from: safeFrom(pending.from), link }
}
