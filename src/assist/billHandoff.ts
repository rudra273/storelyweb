import type { QueryClient } from '@tanstack/react-query'
import type { Match } from './v3'

/** A draft bill on its way from the Analyst chat to the bill page. In memory only, in the
 *  query cache, so signing out clears it with everything else. */
export interface BillHandoff { customerName?: string; items: Match[] }

const keyOf = (userId: string, shop: string) => ['analyst-bill', userId, shop]
export const offerBill = (client: QueryClient, userId: string, shop: string, bill: BillHandoff) => client.setQueryData<BillHandoff>(keyOf(userId, shop), bill)
export const offeredBill = (client: QueryClient, userId: string, shop: string) => client.getQueryData<BillHandoff>(keyOf(userId, shop))
export const clearOfferedBill = (client: QueryClient, userId: string, shop: string) => client.removeQueries({ queryKey: keyOf(userId, shop), exact: true })
