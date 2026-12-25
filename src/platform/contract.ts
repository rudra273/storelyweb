/** Friendly names for the admin panel's generated API types (src/api/schema.d.ts). */
import type { components } from '../api/schema'

export type Schemas = components['schemas']
/** `YYYY-MM-DD`, an India day. */
export type Day = string
export type FeatureKey = Schemas['FeatureUse']['key']
export type Feature = Schemas['FeatureUse']
export type Version = Schemas['VersionUse']
export type Compared = Schemas['Compared']
export type AiCounts = Schemas['AiUses']
export type Agent = Schemas['AgentUse']['agent']
export type Dashboard = Schemas['DashboardOut']

export type UserRow = Schemas['PlatformUserOut']
export type UserStatus = UserRow['status']
export type UserDetail = Schemas['PlatformUserDetail']
export type Note = Schemas['NoteOut']
export type ShopRow = Schemas['PlatformShopOut']
export type ShopDetail = Schemas['PlatformShopDetail']

export type PremiumSummary = Schemas['PremiumOut']
export type Payment = Schemas['PaymentOut']
export type PaymentMethod = Payment['method']
export type PaymentIn = Schemas['PremiumPaymentIn']

export type UsageReport = Schemas['UsageOut']
export type Health = Schemas['HealthOut']
export type AiUsage = Schemas['AiUsageOut']
export type AiBudget = Schemas['BudgetUse']
export type AiShops = Schemas['AiShopsOut']
export type AiPrice = Schemas['ModelPrice-Output']
export type AiPrices = Schemas['AiPricesOut']

/** The server always sends every field; the ones with a default are only optional to write. */
export type AppControl = Required<Schemas['AppControlOut']>
export type AppMode = AppControl['mode']

export type AuditItem = Schemas['AuditItem']
export type AuditPage = Schemas['AuditOut']
export type Found = Schemas['PlatformSearchOut']
export interface Page<T> { items: T[]; total: number }
