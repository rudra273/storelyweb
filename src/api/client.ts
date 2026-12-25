import type { LoginResult } from './types'
import { reportShopAccess, reportUpgradeNeeded } from './shopAccessEvents'

/**
 * The only module that talks to the API. Two rules live here:
 *  - the short-lived access token stays in memory (never localStorage/sessionStorage,
 *    so a script injected into the page cannot read it back later);
 *  - the long-lived refresh token is an httpOnly cookie the browser handles by itself.
 */

export const DEFAULT_READ_TIMEOUT_MS = 15_000
export const DEFAULT_WRITE_TIMEOUT_MS = 30_000

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly retryAfter: number | null
  readonly fields: { field: string; message: string }[]
  readonly requestId: string | null
  /** The address a `link_required` answer names (Google sign-in for an existing account). */
  readonly email: string | null

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfter: number | null = null,
    fields: { field: string; message: string }[] = [],
    requestId: string | null = null,
    email: string | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryAfter = retryAfter
    this.fields = fields
    this.requestId = requestId
    this.email = email
  }
}

// Sent on every request. A page on another site cannot add a custom header without
// our permission, which is what protects the cookie-based refresh from CSRF.
const WEB_HEADER = { 'X-Requested-With': 'storely-web' }

let accessToken: string | null = null
let onSessionLost: (() => void) | null = null
let refreshing: Promise<boolean> | null = null

export function setSessionLostHandler(handler: (() => void) | null): void {
  onSessionLost = handler
}

export function hasAccessToken(): boolean {
  return accessToken !== null
}

export function clearAccessToken(): void {
  accessToken = null
}

export function setAccessToken(token: string): void {
  accessToken = token
}

export function storeLogin(result: LoginResult): boolean {
  if (result.access_token) {
    accessToken = result.access_token
    return true
  }
  return false
}

async function parseError(response: Response): Promise<ApiError> {
  let code = `http_${response.status}`
  let message = 'Something went wrong. Please try again.'
  let fields: { field: string; message: string }[] = []
  let bodyRequestId: string | null = null
  let email: string | null = null
  try {
    const body = (await response.json()) as {
      error?: { code?: string; message?: string; fields?: typeof fields; request_id?: string; email?: unknown }
      detail?: unknown
      email?: unknown
    }
    // Guards that answer before the routes (busy, body_too_large) may send the bare
    // `{"detail": "<code>"}` shape instead of the usual `{"error": {...}}` envelope.
    if (!body.error && typeof body.detail === 'string' && /^[a-z_]+$/.test(body.detail)) code = body.detail
    code = body.error?.code ?? code
    message = body.error?.message ?? message
    fields = body.error?.fields ?? []
    bodyRequestId = body.error?.request_id ?? null
    const named = body.error?.email ?? body.email
    email = typeof named === 'string' && named.includes('@') ? named : null
  } catch {
    // not JSON (a proxy error page, say): keep the generic message
  }
  const headerId = response.headers.get('X-Request-ID')
  const requestId = bodyRequestId || (headerId ? headerId.trim() : null) || null
  const retry = Number(response.headers.get('Retry-After'))
  return new ApiError(response.status, code, message, Number.isFinite(retry) && retry > 0 ? retry : null, fields, requestId, email)
}

async function send(
  method: string,
  path: string,
  body: unknown,
  withToken: boolean,
  idempotencyKey?: string,
  callerSignal?: AbortSignal,
  timeoutMs?: number,
): Promise<Response> {
  if (callerSignal?.aborted) {
    throw callerSignal.reason ?? new DOMException('Request was cancelled.', 'AbortError')
  }
  const headers: Record<string, string> = { ...WEB_HEADER }
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
  const raw = body instanceof Blob // a file goes up as it is, everything else as JSON
  if (body !== undefined) headers['Content-Type'] = raw ? 'application/octet-stream' : 'application/json'
  if (withToken && accessToken) headers.Authorization = `Bearer ${accessToken}`
  const isRead = method === 'GET' || method === 'HEAD'
  const budget = timeoutMs ?? (isRead ? DEFAULT_READ_TIMEOUT_MS : DEFAULT_WRITE_TIMEOUT_MS)
  const controller = new AbortController()
  let timedOut = false
  const onCallerAbort = () => controller.abort(callerSignal?.reason)
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true })
  const timer = globalThis.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, budget)
  try {
    return await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
  } catch (err) {
    if (callerSignal?.aborted) {
      throw err instanceof Error ? err : new DOMException('Request was cancelled.', 'AbortError')
    }
    if (timedOut) {
      throw new ApiError(
        408,
        'timeout',
        isRead
          ? 'The server took too long to answer. Please try again.'
          : 'The request timed out before confirmation. Check whether it saved before retrying.',
      )
    }
    throw new ApiError(0, 'network', 'Cannot reach the server. Check your connection and try again.')
  } finally {
    globalThis.clearTimeout(timer)
    callerSignal?.removeEventListener('abort', onCallerAbort)
  }
}

/**
 * Trades the refresh cookie for a new access token. Calls made at the same moment share
 * one request, because every refresh rotates the cookie and a second one would race it.
 * Returns false only when the server says the session is over; a dropped connection
 * throws instead, so a bad network never signs anyone out.
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= doRefresh().finally(() => {
    refreshing = null
  })
  return refreshing
}

async function doRefresh(): Promise<boolean> {
  const response = await send('POST', '/v1/auth/refresh', {}, false)
  if (response.ok) {
    accessToken = ((await response.json()) as { access_token: string }).access_token
    return true
  }
  if (response.status === 401 || response.status === 403 || response.status === 400) {
    accessToken = null
    return false
  }
  throw await parseError(response)
}

export async function request<T>(
  method: string,
  path: string,
  options: { body?: unknown; auth?: boolean; as?: 'json' | 'blob'; idempotencyKey?: string; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T> {
  const withToken = options.auth !== false
  let response = await send(method, path, options.body, withToken, options.idempotencyKey, options.signal, options.timeoutMs)
  if (response.status === 401 && withToken) {
    // The access token expired (or was revoked): try the cookie once, then repeat.
    if (await refreshSession()) {
      response = await send(method, path, options.body, true, options.idempotencyKey, options.signal, options.timeoutMs)
    } else {
      onSessionLost?.()
    }
  }
  if (!response.ok) {
    const error = await parseError(response)
    const match = /^\/v1\/shops\/([^/]+)\/(?!entitlement(?:\?|$))/.exec(path)
    if (match?.[1] && (error.code === 'premium_required' || error.code === 'shop_suspended' || error.code === 'forbidden' || error.code === 'cost_hidden' || (error.status === 404 && error.message === 'No such shop.'))) {
      reportShopAccess({ shopId: decodeURIComponent(match[1]), membership: error.code !== 'premium_required' && error.code !== 'shop_suspended', roleOnly: error.code === 'forbidden' || error.code === 'cost_hidden' })
    }
    if (error.code === 'free_web_read_only') reportUpgradeNeeded()
    throw error
  }
  if (response.status === 204) return undefined as T
  if (options.as === 'blob') return (await response.blob()) as T
  return (await response.json()) as T
}

export async function requestDownload(path: string, signal?: AbortSignal): Promise<{ blob: Blob; filename: string | null }> {
  let response = await send('GET', path, undefined, true, undefined, signal)
  if (response.status === 401) {
    if (await refreshSession()) {
      response = await send('GET', path, undefined, true, undefined, signal)
    } else {
      onSessionLost?.()
    }
  }
  if (!response.ok) throw await parseError(response)
  const disposition = response.headers.get('content-disposition') ?? ''
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
  const plainMatch = /filename="([^"]+)"|filename=([^;\s]+)/i.exec(disposition)
  let filename: string | null = null
  if (utf8Match?.[1]) {
    try { filename = decodeURIComponent(utf8Match[1].trim()) } catch { filename = utf8Match[1].trim() }
  } else if (plainMatch) {
    filename = (plainMatch[1] ?? plainMatch[2] ?? '').trim() || null
  }
  return { blob: await response.blob(), filename }
}

export const api = {
  get: <T>(path: string, options?: { signal?: AbortSignal; timeoutMs?: number }) => request<T>('GET', path, options),
  post: <T>(path: string, body?: unknown, auth = true) => request<T>('POST', path, { body: body ?? {}, auth }),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, { body }),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, { body }),
  delete: <T>(path: string, body?: unknown) => request<T>('DELETE', path, { body }),
}
