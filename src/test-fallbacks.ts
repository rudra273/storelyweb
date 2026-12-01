/** Item settings as most tests need them: category GST on, customer prices off. */
export const ITEM_SETTINGS = { category_gst: true, wholesale_price: false, party_wise_price: false, serial_tracking: false, serial_label: 'Serial no.', serial_on_invoice: false }

/** Shop settings most screens read; a test's own route for the same path wins. */
export const FALLBACKS: { method: string; path: RegExp; body: unknown; status?: number }[] = [
  { method: 'GET', path: /^\/v1\/shops\/[^/]+\/item-settings$/, body: ITEM_SETTINGS },
  { method: 'GET', path: /^\/v1\/shops\/[^/]+\/party-settings$/, body: { categories: [], custom_fields: [] } },
  // A customer's Statement with nothing on it.
  { method: 'GET', path: /^\/v1\/shops\/[^/]+\/customers\/[^/]+\/ledger$/, body: { entries: [], opening_balance: '0.00', balance: '0.00' } },
  // One godown: no per-godown stock or godown picker shows.
  { method: 'GET', path: /^\/v1\/shops\/[^/]+\/godowns$/, body: [] },
  { method: 'GET', path: /^\/v1\/shops\/[^/]+\/products\/[^/]+\/godown-stock$/, body: [] },
]
