export interface ShopAccessEvent { shopId: string; membership: boolean; roleOnly?: boolean }
const listeners = new Set<(event: ShopAccessEvent) => void>()
export function subscribeShopAccess(listener: (event: ShopAccessEvent) => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function reportShopAccess(event: ShopAccessEvent) {
  for (const listener of listeners) listener(event)
}

/** The free plan refused a change on the web: show the upgrade card now. */
const upgradeListeners = new Set<() => void>()
export function subscribeUpgradeNeeded(listener: () => void) {
  upgradeListeners.add(listener)
  return () => { upgradeListeners.delete(listener) }
}
export function reportUpgradeNeeded() {
  for (const listener of upgradeListeners) listener()
}
