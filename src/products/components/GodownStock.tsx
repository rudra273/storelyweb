import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Modal } from '../../components/ui/Modal'
import { Alert, Field } from '../../components/ui/ui'
import { useToast } from '../../components/ui/toastContext'
import { Button } from '../../components/ui/workspace'
import { useAction } from '../../components/useAction'
import { useDirtyClose, useIsDirty } from '../../lib/dirty'
import { formatQty } from '../../lib/money'
import { todayIso } from '../../lib/validate'
import { godownChoice, transferStock, useGodownMutation, type GodownStock, type Product } from '../queries'
import '../settings/settings.css'

/** Up to three decimals, as the phone's quantity field allows. */
const QUANTITY = /^\d{1,8}(\.\d{1,3})?$/


/** The item's stock in each godown, with Transfer when there are two or more. */
export function GodownStockSection({ product, stock, canEdit, busy }: { product: Product; stock: GodownStock[]; canEdit: boolean; busy: boolean }) {
  const [transferring, setTransferring] = useState(false)
  if (stock.length === 0) return null
  return <section className="godown-stock" aria-label="Stock by godown">
    <div className="godown-stock-head">
      <h3 className="detail-section-heading">Stock by godown</h3>
      <span className="row-actions">
        {canEdit && stock.length > 1 && <Button size="sm" disabled={busy} onClick={() => setTransferring(true)}>Transfer</Button>}
        <Link to="/products/godowns">Godowns</Link>
      </span>
    </div>
    <ul>{stock.map(g => <li key={g.uuid}>
      <span>{g.is_default ? `${g.name} (default)` : g.name}</span>
      <strong className={Number(g.quantity) < 0 ? 'neg' : undefined}>{formatQty(g.quantity)} {product.unit_name ?? ''}</strong>
    </li>)}</ul>
    {transferring && <TransferStock product={product} stock={stock} onClose={() => setTransferring(false)} />}
  </section>
}

/** Move stock from one godown to another: from, to, quantity, date, note. The item's total stock does not change. */
export function TransferStock({ product, stock, onClose }: { product: Product; stock: GodownStock[]; onClose: () => void }) {
  const sending = useRef(false)
  const close = () => { if (!sending.current) onClose() }
  // The godown holding the most stock is the likeliest source.
  const initialFrom = stock.reduce<GodownStock | null>((best, g) => (best === null || Number(g.quantity) > Number(best.quantity) ? g : best), null)?.uuid ?? ''
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(stock.find(g => g.uuid !== initialFrom)?.uuid ?? initialFrom)
  const [quantity, setQuantity] = useState('')
  const today = todayIso()
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const save = useGodownMutation(transferStock)
  const { busy, error, run, setError } = useAction()
  const toast = useToast()
  const leave = useDirtyClose(useIsDirty([from, to, quantity, date, note]), close)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending.current) return
    const amount = quantity.trim()
    if (!QUANTITY.test(amount) || Number(amount) <= 0) { setError('Enter a quantity'); return }
    if (from === to) { setError('Pick two different godowns'); return }
    sending.current = true
    try {
      const done = await run(() => save.mutateAsync({ id: product.uuid, body: { from_godown_uuid: from, to_godown_uuid: to, quantity: amount, date: date || null, note: note.trim() || null } }))
      if (done) { onClose(); toast('Stock transferred') }
    } finally { sending.current = false }
  }

  return <Modal title="Transfer stock" onClose={leave} canClose={!busy}>
    <form onSubmit={e => void submit(e)} noValidate aria-busy={busy}>
      <p className="muted">{product.name}</p>
      {error && <Alert>{error}</Alert>}
      <fieldset disabled={busy}>
        <div className="field">
          <label htmlFor="transfer-from">From</label>
          <select id="transfer-from" value={from} onChange={e => { setFrom(e.target.value); setError(null) }}>
            {stock.map(g => <option key={g.uuid} value={g.uuid}>{godownChoice(g, product.unit_name)}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="transfer-to">To</label>
          <select id="transfer-to" value={to} onChange={e => { setTo(e.target.value); setError(null) }}>
            {stock.map(g => <option key={g.uuid} value={g.uuid}>{godownChoice(g, product.unit_name)}</option>)}
          </select>
        </div>
        <Field label="Quantity" inputMode="decimal" autoFocus value={quantity} onChange={e => { setQuantity(e.target.value); setError(null) }} hint={product.unit_name ?? undefined} />
        <Field label="Date" type="date" max={today} value={date} onChange={e => setDate(e.target.value)} />
        <Field label="Note (optional)" maxLength={200} value={note} onChange={e => setNote(e.target.value)} />
      </fieldset>
      <div className="actions">
        <Button disabled={busy} onClick={leave}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Transfer'}</Button>
      </div>
    </form>
  </Modal>
}
