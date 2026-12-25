import type { MouseEvent } from 'react'
import { day } from '../../components/labels'
import { NavIcon } from '../../components/layout/NavIcon'
import { Avatar } from '../../components/ui/Avatar'
import { formatMoney, formatQty } from '../../lib/money'
import type { Product } from '../queries'

/** One catalogue row: the whole row opens the item, where it is edited. Nothing is typed into the table. */
export function ProductRow({ p, selected, picked, pickLocked, canRestock, seeCost, onPick, onOpen, onRestock }: {
  p: Product
  selected: boolean
  picked: boolean
  /** True while "all matching products" is selected: rows follow it until it is cleared. */
  pickLocked: boolean
  canRestock: boolean
  seeCost: boolean
  onPick: () => void
  onOpen: () => void
  /** Opens the purchase composer with this product filled in (low and out-of-stock rows). */
  onRestock: () => void
}) {
  // The name is the real button; clicking elsewhere in the row is a shortcut for the mouse.
  const openRow = (e: MouseEvent) => {
    if (!(e.target as HTMLElement).closest('button, input, a, label') && !window.getSelection()?.toString()) onOpen()
  }
  const stock = `${formatQty(p.quantity)} ${p.unit_name ?? ''}`.trim()
  const out = Number(p.quantity ?? 0) <= 0
  return <tr className={selected ? 'selected product-row' : 'product-row'} onClick={openRow}>
    <td><input type="checkbox" aria-label={`Select ${p.name}`} checked={picked} disabled={pickLocked} title={pickLocked ? 'Clear the selection to choose products one by one' : undefined} onChange={onPick} /></td>
    <td><div className="item-name-cell">
      <Avatar name={p.name} square />
      <span><button className="link row-link" onClick={onOpen}>{p.name}</button><small className="muted">{[p.product_code, p.barcode].filter(Boolean).join(' · ')}</small></span>
    </div></td>
    <td className="hide-sm">{p.category_name ?? '—'}</td>
    <td>{formatMoney(p.selling_price)}</td>
    {seeCost && <td className="hide-sm">{formatMoney(p.purchase_price)}</td>}
    <td>{p.track_stock ? <>
      {p.low_stock ? <span className={out ? 'badge badge-danger' : 'badge warn'}>{stock} · {out ? 'Out' : 'Low'}</span> : stock}
      {canRestock && p.low_stock && <button type="button" className="link restock-link" aria-label={`Restock ${p.name}`} onClick={onRestock}>Restock</button>}
    </> : <span className="muted">not tracked</span>}</td>
    <td className="hide-sm">{p.reorder_level ? formatQty(p.reorder_level) : '—'}</td>
    <td className="hide-sm">{p.next_expiry ? day(p.next_expiry) : '—'}</td>
    <td className="row-arrow" aria-hidden="true"><NavIcon name="expand" /></td>
  </tr>
}
