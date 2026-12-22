import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import { useAuth } from '../auth/context'
import { can } from '../permissions'
import { useShop } from '../shops/context'
import { useShopAccess } from '../subscriptions/context'
import type { Access } from './contract'

function useAssistShop() {
  const { current, role } = useShop()
  const { user } = useAuth()
  const { active, readOnly, entitlement } = useShopAccess()
  const shop = current?.shop_id
  const enabled = !!user && !!shop && active && can(role, 'products.view') && (!readOnly || role === 'owner')
  const scope = [shop, user?.id, role, readOnly, entitlement?.revision]
  const base = '/v1/shops/' + encodeURIComponent(shop ?? '') + '/ai'
  return { role, readOnly, enabled, scope, base }
}

/** Whether to list Assist in the menu: only once the server offers typed help. Asked once
 *  per shop, not polled, because the menu is on every page. */
export function useAssistMenu(): boolean {
  const { enabled, scope, base } = useAssistShop()
  const { data } = useQuery({
    queryKey: ['assist-menu', ...scope], enabled, retry: false, staleTime: Infinity,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: ({ signal }) => api.get<Access>(base + '/access', { signal }),
  })
  return enabled && data?.contract_version === 1 && data.modes.includes('text') && data.features.includes('help')
}

export function useAssist() {
  const { role, readOnly, enabled, scope, base } = useAssistShop()
  const queryKey = ['assist', ...scope]
  const query = useQuery({
    queryKey, enabled, retry: false, gcTime: 0, staleTime: 0, refetchInterval: 60000,
    queryFn: ({ signal }) => api.get<Access>(base + '/access', { signal }),
  })
  const access = enabled && !query.error && query.data?.contract_version === 1 && query.data.modes.includes('text') ? query.data : undefined
  return {
    query, access, queryKey, base, readOnly, scope: JSON.stringify(queryKey), enabled,
    bill: !readOnly && can(role, 'billing.create') && access?.features.includes('bill'),
    help: access?.features.includes('help'),
  }
}

export function accessMessage(access: Access) {
  const left = access.questions_left + (access.questions_left === 1 ? ' question' : ' questions') + ' left today'
  if (access.remaining === null) return 'Premium · ' + left
  const reset = new Date(access.reset_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return access.remaining + ' of ' + access.limits.daily_trials + ' free trials left across devices · ' + left + ' · Resets ' + reset + ' IST'
}
