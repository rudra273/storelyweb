import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '../api/schema'
import { api } from '../api/client'
import { can } from '../permissions'
import { useShop } from '../shops/context'

type S = components['schemas']
export type CustomerRow = S['CustomerRow']
export type CustomerDetail = S['CustomerDetail']
export type Supplier = S['SupplierOut']
export type PartyInput = S['PartyIn']
export type PartySettings = S['PartySettingsOut']
export type ItemSettings = S['ItemSettingsOut']
export type ItemPrice = S['ItemPriceOut']
export type PartyType = 'customer' | 'supplier'

/** One row of the Parties list, either type. `balance` is signed: positive is to collect. */
export interface PartyRow {
  type: PartyType
  uuid: string
  name: string
  phone: string | null
  category: string | null
  balance: string
}

const ALL_PAGE = 200
const MAX_PAGES = 25

function useShopId() {
  return useShop().current?.shop_id ?? ''
}

/** Every customer (the accounts list is paged; parties are few enough to load in full). */
export function useAllCustomers() {
  const shop = useShopId()
  return useQuery({
    queryKey: ['customers', shop, 'accounts', 'all'],
    enabled: !!shop,
    queryFn: async ({ signal }) => {
      const all: CustomerRow[] = []
      for (let page = 0; page < MAX_PAGES; page++) {
        const params = new URLSearchParams({ limit: String(ALL_PAGE), offset: String(page * ALL_PAGE) })
        const result = await api.get<S['CustomerPage']>(`/v1/shops/${shop}/customers/accounts?${params}`, { signal })
        all.push(...result.items)
        if (!result.has_more) break
      }
      return all
    },
  })
}

/** Suppliers are purchase-side data: the API serves them to owners and admins only. */
export function usePartySuppliers() {
  const { current, role } = useShop()
  const shop = current?.shop_id ?? ''
  return useQuery({ queryKey: ['suppliers', shop], queryFn: () => api.get<Supplier[]>(`/v1/shops/${shop}/suppliers`), enabled: !!shop && can(role, 'products.edit') })
}

export function usePartySettings() {
  const shop = useShopId()
  return useQuery({ queryKey: ['party-settings', shop], queryFn: () => api.get<PartySettings>(`/v1/shops/${shop}/party-settings`), enabled: !!shop })
}

export function useItemSettings() {
  const shop = useShopId()
  return useQuery({ queryKey: ['item-settings', shop], queryFn: () => api.get<ItemSettings>(`/v1/shops/${shop}/item-settings`), enabled: !!shop })
}

export function useItemPrices(customer: string | null | undefined, enabled = true) {
  const shop = useShopId()
  return useQuery({
    queryKey: ['item-prices', shop, customer],
    queryFn: () => api.get<ItemPrice[]>(`/v1/shops/${shop}/customers/${encodeURIComponent(customer!)}/item-prices`),
    enabled: !!shop && !!customer && enabled,
  })
}

/** Refreshes every view that shows parties after a change. */
export function useRefreshParties() {
  const shop = useShopId()
  const client = useQueryClient()
  return () => Promise.all([
    client.invalidateQueries({ queryKey: ['customers', shop] }),
    client.invalidateQueries({ queryKey: ['suppliers', shop] }),
    client.invalidateQueries({ queryKey: ['supplier-statement', shop] }),
  ])
}

export const savePartySettings = (shop: string, body: S['PartySettingsIn']) => api.put<PartySettings>(`/v1/shops/${shop}/party-settings`, body)

export function partyPath(type: PartyType, uuid: string) {
  return `/parties/${type}/${uuid}`
}

/** "To collect" (positive), "To pay" (negative) or "Settled", as on the phone. */
export function balanceTone(balance: string | number | null | undefined): { label: string; tone: 'good' | 'bad' | undefined } {
  const value = Number(balance ?? 0)
  if (value > 0.005) return { label: 'To collect', tone: 'good' }
  if (value < -0.005) return { label: 'To pay', tone: 'bad' }
  return { label: 'Settled', tone: undefined }
}

/** Statement-<name>.pdf, as the phone names the shared statement. */
export const statementFileName = (name: string) => `Statement-${name.replace(/[^a-zA-Z0-9]+/g, '-')}.pdf`

export const typeLabel = (type: PartyType) => (type === 'customer' ? 'Customer' : 'Supplier')

/** "Opening balance", "Credit 30 days", "Route: North" lines under a party's name. */
export function detailLines(party: Pick<Supplier, 'phone' | 'gstin' | 'address' | 'credit_period_days' | 'credit_limit' | 'custom_fields'>, settings: PartySettings | undefined, money: (v: string) => string, phone: (v: string | null) => string): string[] {
  return [
    party.phone ? phone(party.phone) : null,
    party.gstin ? `GSTIN ${party.gstin}` : null,
    party.address,
    party.credit_period_days != null ? `Credit ${party.credit_period_days} days` : null,
    party.credit_limit != null ? `Limit ${money(String(party.credit_limit))}` : null,
    ...(settings?.custom_fields ?? []).map(f => (f.id && party.custom_fields?.[f.id] ? `${f.name}: ${party.custom_fields[f.id]}` : null)),
  ].filter((x): x is string => !!x)
}
