/** Which saved parties a spoken name may mean. The phone keeps the same rule in
 *  `lib/services/ai/party_match.dart`. */
export interface PartyMatch<T> {
  /** The one party that is certain: added without asking. */
  only?: T
  /** Otherwise the parties to choose from, the exact name first. */
  options: T[]
  /** One of the options has exactly this name, so a new one cannot be made. */
  exact: boolean
}

const words = (name: string) => name.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)

/** Every word of `said` is a whole word of `name`: "Ramesh" fits "Ramesh Kumar", but "Ram" does not. */
export function partyFits(said: string, name: string): boolean {
  const spoken = words(said)
  const saved = new Set(words(name))
  return spoken.length > 0 && spoken.every(word => saved.has(word))
}

/** The word to search saved parties with before `matchParty`. */
export const partySearchWord = (said: string) => words(said).reduce((best, word) => word.length > best.length ? word : best, '')

export function matchParty<T extends { name: string }>(said: string, parties: T[]): PartyMatch<T> {
  const key = words(said).join(' ')
  if (!key) return { options: [], exact: false }
  const plain = (party: T) => words(party.name).join(' ')
  const fits = parties.filter(party => partyFits(said, party.name))
  if (fits.length === 1) return { only: fits[0]!, options: [], exact: false }
  // Part of a word ("Rames"): never certain.
  if (!fits.length) return { options: parties.filter(party => plain(party).includes(key)), exact: false }
  const exact = fits.filter(party => plain(party) === key)
  return { options: [...exact, ...fits.filter(party => !exact.includes(party))], exact: exact.length > 0 }
}
