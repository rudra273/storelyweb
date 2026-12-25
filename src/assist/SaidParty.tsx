import { CustomerResult, type CustomerRow } from '../billing/checkout/CustomerPanel'
import { billerCopy as copy } from './billerCopy'

/** A name the merchant spoke, and what became of it. */
export interface SaidParty {
  name: string
  options: CustomerRow[]
  canCreate: boolean
  /** Put on the bill without asking; can be undone. */
  added?: CustomerRow
}

const MOST = 5

/** Under the party bar: the parties a spoken name may mean, or the one it was matched with.
 *  Nothing here blocks the mic or the bill. */
export function SaidPartyCard({ said, canSave, busy, onChoose, onCreate, onUndo, onClose }: {
  said: SaidParty
  canSave: boolean
  busy: boolean
  onChoose: (party: CustomerRow) => void
  onCreate: () => void
  onUndo: () => void
  onClose: () => void
}) {
  if (said.added) return <p className="card said-party" role="status">
    <span dir="auto">{copy.partyAdded(said.added.name)}</span>
    <button type="button" className="link" disabled={busy} onClick={onUndo}>{copy.undo}</button>
  </p>
  return <section className="card said-party" aria-label={copy.partySaid(said.name)}>
    <span dir="auto" role="status">{copy.partySaid(said.name)}</span>
    <button type="button" className="link" onClick={onClose}>{copy.remove}</button>
    <ul className="plain">
      {said.options.slice(0, MOST).map(party => <li key={party.uuid}><button type="button" disabled={busy} onClick={() => onChoose(party)}><CustomerResult customer={party} /></button></li>)}
      {said.canCreate && <li><button type="button" disabled={busy} onClick={onCreate}>+ {canSave ? copy.partyCreate(said.name) : copy.partyUseName(said.name)}</button></li>}
    </ul>
    {said.options.length > MOST && <small className="muted">{copy.partyMore(said.options.length - MOST)}</small>}
  </section>
}
