import { ok, SIGNED_IN } from '../test-utils'
import type { AiUsage, AppControl, AuditItem, Dashboard, Health, PremiumSummary, ShopDetail, UsageReport, UserDetail } from './contract'

/** Made-up answers for the admin panel tests. */
export const stamp = '2026-10-28T10:00:00Z'
export const access = ok('GET', '/v1/platform/access', { platform_admin: true })
const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10))
export const dashboard: Dashboard = {
  as_of: stamp, recorded_from: '2026-08-01', from: '2026-10-01', to: '2026-10-30',
  active_people: { current: 62, previous: 46 }, billing_shops: { current: 50, previous: 40 }, new_accounts: { current: 21, previous: 10 }, new_shops: { current: 14, previous: 0 },
  premium_shops: 19, total_shops: 58, total_accounts: 77,
  daily: days(30).map((day, i) => ({ day, active_people: i + 1, new_accounts: i % 2, new_shops: 0, billing_shops: 3, ai: { analyst: 1, biller: 2, stocker: 0 } })),
  ai: { uses: 90, previous_uses: 80, cost: '465.20', cost_complete: false },
  features: [{ key: 'bills', shops: 58 }, { key: 'ai', shops: 30 }], versions: [{ version: '1.1.0', people: 52 }, { version: null, people: 10 }],
  attention: { open_requests: 3, oldest_request_at: stamp, premium_ending_7d: 6, near_free_limit: 12, ai_enabled: true, ai_limit_used_pct: 20, errors_yesterday: 0 },
}
export const auditItem: AuditItem = { id: 'e1', created_at: stamp, actor_email: 'dev@example.com', action: 'subscription_changed', target: { kind: 'user', id: 'u-9', label: 'asha@example.com' }, reason: 'Renewal approved', changes: [{ field: 'status', before: 'expired', after: 'active' }] }
export const person: UserDetail = {
  user_id: 'u-9', name: 'Asha Rao', email: 'asha@example.com', created_at: stamp, status: 'active', shop_count: 1, premium: true, last_active_at: stamp, app_version: '1.1.0',
  email_verified: true, sign_in: ['google'], is_developer: false, blocked: null, shops: [{ shop_id: 's-1', name: 'Asha Store', role: 'owner', jobs: [], plan: 'premium' }],
  devices: [{ id: 'd1', kind: 'android', label: 'Redmi Note 13', app_version: '1.1.0', last_used_at: stamp }], active_days: [], recorded_from: null,
  security_events: [{ event: 'login_success', created_at: stamp }], notes: [], history: [auditItem],
}
export const row = { ...person, shops: [{ shop_id: 's-1', name: 'Asha Store', role: 'owner' }] }
export const shop: ShopDetail = {
  shop_id: 's-1', name: 'Asha Store', created_at: stamp, plan: 'free', status: 'free', effective_status: 'free', starts_at: null, ends_at: null, revision: 3, device_count: 1, last_sync_at: null,
  owner_user_id: 'u-9', owner_email: 'asha@example.com', owner_name: 'Asha Rao', item_count: 84, bill_count: 410, people_count: 2, ai_uses_30d: 12,
  limits: { items_used: 86, items_max: 100, bills_used: 412, bills_max: 500 }, bills_30d: 40, purchases_count: 3, active_days: [], recorded_from: '2026-08-01',
  people: [{ user_id: 'u-9', name: 'Asha Rao', email: 'asha@example.com', role: 'owner', jobs: [], status: 'active' }, { user_id: 'u-10', name: 'Ravi', email: 'ravi@example.com', role: 'staff', jobs: ['billing', 'items'], status: 'blocked' }],
  devices: [{ label: 'A1', registered_at: stamp, last_seen_at: null, retired: false }], ai_30d: { analyst: 2, biller: 9, stocker: 1, failed: 1 }, notes: [{ id: 'n1', text: 'Called about Premium', author_email: 'dev@example.com', created_at: stamp }], history: [],
}
export const premium: PremiumSummary = {
  active: 19, scheduled: 1, expired: 2, suspended: 0, ending: [{ user_id: 'u-9', name: 'Asha Rao', email: 'asha@example.com', shop_names: ['Asha Store'], ends_at: '2026-11-01T10:00:00Z', days_left: 4 }],
  income: { current_month: '1497.00', previous_month: '499.50' }, renewed_30d: 3, ended_30d: 1,
}
export const usage: UsageReport = {
  recorded_from: '2026-10-20', daily: days(30).map(day => ({ day, people: day >= '2026-10-20' ? 5 : 0, android: 4, web: 2, shops: 3 })), weekly_people: 40, monthly_people: 62,
  retention: [{ week_start: '2026-10-19', new_people: 4, returned_7d: 2, returned_30d: null }], features: dashboard.features, versions: dashboard.versions, setup: { new_accounts: 20, made_first_bill_7d: 13 },
}
export const aiUsage: AiUsage = {
  recorded_from: '2026-08-01', daily: days(30).map(day => ({ day, analyst: 1, biller: 2, stocker: 1, failed: 0 })), previous_uses: 100, shops_using: 30,
  by_agent: [{ agent: 'analyst', uses: 30, failed: 1 }, { agent: 'biller', uses: 60, failed: 2 }, { agent: 'stocker', uses: 30, failed: 0 }],
  by_model: [{ model: 'gemini-3.5-flash-lite', calls: 30, unmeasured: 0, input_tokens: 64000, output_tokens: 1500, cost: '12.40' }, { model: 'gemini-3.8-live', calls: 18, unmeasured: 18, input_tokens: 0, output_tokens: 0, cost: null }],
  cost: '12.40', previous_cost: null, cost_complete: false, limits_today: { questions_used: 6, questions_max: 200, voice_used: 28, voice_max: 30, reads_used: 4, reads_max: 200, voice_seconds_used: 60, voice_seconds_max: 3600 },
  budget: { daily_limit: null, spent_today: '4.10', spent_complete: false, reached: false, revision: 2 },
}
export const health: Health = {
  errors_daily: days(7).map((day, i) => ({ day, server_errors: i === 6 ? 5 : 0, sync_refused: 0 })), top_routes: [{ route: '/v1/shops/{shop_id}/sync', status: 503, calls: 5 }],
  email_daily: days(7).map(day => ({ day, sent: 10, failed: 1 })), jobs: { waiting: 2, failed: 1, oldest_waiting_at: stamp }, database: { size_bytes: 52428800, connections: 7, version: '18.1', migration: '0012' },
}
export const appControl: AppControl = { latest_version: '1.1.0', min_version: null, mode: 'none', message_en: 'New things are ready.', message_hi: '', notice_en: '', notice_hi: '', maintenance: false, revision: 4, updated_at: stamp }

/** Signed in as a developer, with an answer for the menu's request count. */
export const ADMIN = [...SIGNED_IN, access, ok('GET', /^\/v1\/platform\/dashboard\?/, dashboard)]
export const list = (items: unknown[], extra = {}) => ({ items, total: items.length, ...extra })
