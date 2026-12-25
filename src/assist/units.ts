const NAMES: Record<string, string[]> = {
  kg: ['kg', 'kgs', 'kilo', 'kilogram', 'किलो'],
  g: ['g', 'gm', 'gram', 'ग्राम'],
  l: ['l', 'ltr', 'litre', 'liter', 'लीटर'],
  pcs: ['', 'pc', 'pcs', 'piece', 'pieces', 'unit', 'nos'],
  pack: ['packs', 'pack', 'packet', 'packets', 'pkt', 'pkts', 'पैकेट'],
  dozen: ['dozen', 'doz', 'darjan', 'दर्जन'],
}
const unitName = (raw: string) => {
  const unit = raw.trim().toLowerCase()
  return Object.keys(NAMES).find(name => NAMES[name]!.includes(unit)) ?? unit
}

/** The same amount in two units: grams in a kilo, pieces in a dozen. */
const SIZES: Record<string, { kind: 'weight' | 'count'; size: number }> = {
  g: { kind: 'weight', size: 1 }, kg: { kind: 'weight', size: 1000 },
  pcs: { kind: 'count', size: 1 }, dozen: { kind: 'count', size: 12 },
}

/** A quantity (in thousandths) in the unit an item is sold in, and whether it is the same
 *  amount. The same rules as the phone and the server: `units` in the matching cases.
 *  No unit said is `catalog`, or empty in a match. */
export function amountIn(amount: number, said: string, soldIn: string): { amount: number; same: boolean } {
  const a = unitName(said), b = unitName(soldIn)
  if (said === 'catalog' || said === '' || a === b) return { amount, same: true }
  const from = SIZES[a], to = SIZES[b]
  if (from && from.kind === to?.kind) {
    const total = amount * from.size
    const next = Math.max(1, Math.round(total / to.size))
    return next < 1_000_000_000 ? { amount: next, same: next * to.size === total } : { amount, same: false }
  }
  // A part of a kilo is never a part of a packet.
  if (from?.kind === 'weight') return { amount: amount * from.size % 1_000_000 ? 1000 : amount * from.size / 1000, same: false }
  return { amount, same: false }
}
