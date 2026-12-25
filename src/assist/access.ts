import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/context'
import { can, accessKey } from '../permissions'
import { useShop } from '../shops/context'
import { useShopAccess } from '../subscriptions/context'
import type { Access } from './contract'
import { readAccess, type AccessV2 } from './v3'

function useAssistShop() {
  const { current, role } = useShop()
  const { user } = useAuth()
  const { active, readOnly, entitlement } = useShopAccess()
  const shop = current?.shop_id
  const enabled = !!user && !!shop && active && can(current, 'products.view') && (!readOnly || role === 'owner')
  const who = accessKey(current)
  const scope = [shop, user?.id, who, readOnly, entitlement?.revision]
  const base = '/v1/shops/' + encodeURIComponent(shop ?? '') + '/ai'
  return { current, who, readOnly, enabled, scope, base, shop: shop ?? '', userId: user?.id ?? '' }
}

/** Access v2, or version 1 from a server that does not have the new agents yet. The version 1
 *  half goes away with the old typed entry and voice (step 4). Once version 2 was seen, a failed
 *  refresh never falls back, so a short outage cannot swap the page under an open chat. */
async function loadAccess(client: QueryClient, queryKey: readonly unknown[], base: string, signal: AbortSignal): Promise<Access | AccessV2> {
  try {
    const reply = await api.get<unknown>(base + '/access?v=2', { signal })
    if (reply && typeof reply === 'object' && 'v' in reply) return readAccess(reply)
  } catch (error) {
    signal.throwIfAborted()
    if (isV2(client.getQueryData(queryKey)) || !(error instanceof ApiError)) throw error
  }
  return api.get<Access>(base + '/access', { signal })
}

const isV2 = (access: unknown): access is AccessV2 => !!access && typeof access === 'object' && 'v' in access && access.v === 2

export interface AssistOffers { /** Storely AI is in the menu. */ listed: boolean; /** Bills can be made by voice here. */ biller: boolean }
const NO_OFFERS: AssistOffers = { listed: false, biller: false }

/** What to show of Storely AI in the menu and on the dashboard: only what the server offers.
 *  Asked once per shop, not polled, because the menu is on every page. */
export function useAssistOffers(): AssistOffers {
  const client = useQueryClient()
  const { enabled, scope, base, current, readOnly } = useAssistShop()
  const queryKey = ['assist-menu', ...scope]
  const { data } = useQuery({
    queryKey, enabled, retry: false, staleTime: Infinity,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: ({ signal }) => loadAccess(client, queryKey, base, signal),
  })
  if (!enabled || !data) return NO_OFFERS
  // A used-up limit comes back tomorrow, so the entry stays.
  if (isV2(data)) {
    const resting = data.reason === 'ai_daily_limit' || data.reason === 'ai_capacity'
    return { listed: data.analyst.available || resting, biller: data.biller.available && !readOnly && can(current, 'billing.create') }
  }
  return { biller: false, listed: data.contract_version === 1 && data.modes.includes('text') && data.features.includes('help') }
}

export function useAssist() {
  const client = useQueryClient()
  const { current, who, readOnly, enabled, scope, base, shop, userId } = useAssistShop()
  const queryKey = ['assist', ...scope]
  const query = useQuery({
    queryKey, enabled, retry: false, gcTime: 0, staleTime: 0, refetchInterval: 60000,
    queryFn: ({ signal }) => loadAccess(client, queryKey, base, signal),
  })
  const refused = query.error instanceof ApiError && [401, 403, 404].includes(query.error.status)
  const agents = enabled && !refused && isV2(query.data) ? query.data : undefined
  const access = enabled && !query.error && query.data && !isV2(query.data) && query.data.contract_version === 1 && query.data.modes.includes('text') ? query.data : undefined
  // Free shops are read-only on the web: answers, but no bills.
  const billing = can(current, 'billing.create')
  const canBill = !readOnly && billing
  return {
    query, access, agents, canBill, /** Their work includes billing, even where the web is read-only. */ billing, reports: can(current, 'reports.view'), queryKey, base, shop, userId, who, readOnly, scope: JSON.stringify(queryKey), enabled,
    bill: canBill && access?.features.includes('bill'),
    help: access?.features.includes('help'),
  }
}

export function accessMessage(access: Access) {
  const left = access.questions_left + (access.questions_left === 1 ? ' question' : ' questions') + ' left today'
  if (access.remaining === null) return 'Premium · ' + left
  return access.remaining + ' of ' + access.limits.daily_trials + ' free trials left across devices · ' + left + ' · Resets ' + resetTime(access.reset_at)
}

export function analystMessage(access: AccessV2) {
  const { questions_left: questions, chats_left: chats } = access.analyst
  const left = questions + (questions === 1 ? ' question' : ' questions') + ' left today'
  return (chats === null ? left : left + ' · ' + chats + (chats === 1 ? ' new chat' : ' new chats') + ' left') + ' · Resets ' + resetTime(access.resets_at)
}

const resetTime = (at: string) => new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' IST'
