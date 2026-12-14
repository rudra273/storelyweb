import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import type { Me } from '../api/types'
import { useAuth } from '../auth/context'

/** The signed-in account (GET /v1/me), kept fresh so a Premium change or a new business shows up. */
export function useAccount() {
  const { user } = useAuth()
  return useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/v1/me'), initialData: user ?? undefined, enabled: !!user, staleTime: 60_000 })
}

export interface BusinessAllowance {
  /** Premium on the account, active now. It covers every business the account owns. */
  premium: boolean
  owned: number
  limit: number
  canAdd: boolean
  /** Why another business cannot be added (null when it can). */
  reason: string | null
}

export const PREMIUM_FOR_BUSINESS = 'Adding another business needs Premium on your account.'

/** Premium owners may own up to `business_limit` businesses; the server decides, this only explains. */
export function businessAllowance(me: Me | null | undefined): BusinessAllowance {
  const premium = me?.premium?.plan === 'premium'
  const owned = me?.owned_businesses ?? 0
  const limit = me?.business_limit ?? 5
  const reason = !premium ? PREMIUM_FOR_BUSINESS : owned >= limit ? `You own ${owned} of ${limit} businesses, the most Premium allows.` : null
  return { premium, owned, limit, canAdd: reason === null, reason }
}
