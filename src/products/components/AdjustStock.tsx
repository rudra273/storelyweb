import { useRef, useState, type FormEvent } from 'react'
import { useToast } from '../../components/ui/toastContext'
import { Button } from '../../components/ui/workspace'
import { Modal } from '../../components/ui/Modal'
import { Alert, Field } from '../../components/ui/ui'
import { useAction } from '../../components/useAction'
import { formatQty, isAmount } from '../../lib/money'
import { adjustStock, godownChoice, REASONS, useGodownStock, useProductMutation, type Product } from '../queries'
import { useDirtyClose, useIsDirty } from '../../lib/dirty'

export function AdjustStock({ product, onClose }: { product: Product; onClose: () => void }) {
  const sending = useRef(false)
  const close = () => { if (!sending.current) onClose() }
  const save = useProductMutation(adjustStock)
  const toast = useToast()
  const { busy, error, run, setError } = useAction()
  // Nothing can go out of an empty shelf, so start on "Stock came in" there.
  const [direction, setDirection] = useState<'add' | 'remove'>(Number(product.quantity ?? 0) > 0 ? 'remove' : 'add')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState<string>(direction === 'remove' ? 'damage' : 'return')
  const [note, setNote] = useState('')
  // A shop with more than one godown picks where the stock came in or went out (the default first).
  const godowns = useGodownStock(product.uuid, product.track_stock).data ?? []
  const [picked, setPicked] = useState<string | null>(null)
  const godown = godowns.length > 1 ? godowns.find(g => g.uuid === picked) ?? godowns[0] : null
  const leave = useDirtyClose(useIsDirty([direction, amount, reason, note, picked]), close)
  // What the shelf will hold afterwards, shown before anything is saved. The server checks it again.
  const now = Number(product.quantity ?? 0)
  const change = isAmount(amount) ? Number(amount) * (direction === 'remove' ? -1 : 1) : null
  const after = change === null ? null : Math.round((now + change) * 10000) / 10000
  const belowZero = after !== null && after < 0
  const reasons = REASONS.filter((r) => (direction === 'remove' ? r.removes || r.value === 'count' || r.value === 'other' : !r.removes))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending.current) return
    if (!isAmount(amount) || Number(amount) === 0) {
      setError('Enter how many to add or remove, like 3 or 2.5.')
      return
    }
    if (belowZero) {
      setError(`Only ${formatQty(product.quantity)} ${product.unit_name ?? ''} is on the shelf, so that many cannot be taken out.`.replace('  ', ' '))
      return
    }
    sending.current = true
    try {
      const done = await run(() => save.mutateAsync({ id: product.uuid, delta: direction === 'remove' ? `-${amount.trim()}` : amount.trim(), reason, note: note.trim() || null, godown: godown?.uuid ?? null }))
      if (done) { onClose(); toast('Stock updated') }
    } finally { sending.current = false }
  }

  return (
    <Modal title={`Adjust stock · ${product.name}`} onClose={leave} canClose={!busy}>
      <form onSubmit={submit} noValidate aria-busy={busy}>
        <p className="muted">
          Now in stock: <strong>{formatQty(product.quantity)}</strong> {product.unit_name ?? ''}
        </p>
        {error && <Alert>{error}</Alert>}
        <fieldset disabled={busy}><div className="field">
          <label htmlFor="adj-dir">What happened</label>
          <select
            id="adj-dir"
            value={direction}
            onChange={(e) => {
              const next = e.target.value as 'add' | 'remove'
              setDirection(next)
              setReason(next === 'remove' ? 'damage' : 'return')
            }}
          >
            <option value="remove">Stock went out</option>
            <option value="add">Stock came in</option>
          </select>
        </div>
        <Field label="Quantity" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        {after !== null && <p className={`stock-review${belowZero ? ' bad' : ''}`} role="status">
          {belowZero
            ? <>That would take stock below zero: only <strong>{formatQty(product.quantity)}</strong> is on the shelf.</>
            : <>On the shelf: <strong>{formatQty(product.quantity)}</strong> now, <strong>{formatQty(String(after))}</strong> after this {direction === 'remove' ? 'goes out' : 'comes in'}{product.unit_name ? ` (${product.unit_name})` : ''}. It will be recorded in the stock history with the reason below.</>}
        </p>}
        {godown && <div className="field">
          <label htmlFor="adj-godown">Godown</label>
          <select id="adj-godown" value={godown.uuid} onChange={(e) => setPicked(e.target.value)}>
            {godowns.map(g => <option key={g.uuid} value={g.uuid}>{godownChoice(g, product.unit_name)}</option>)}
          </select>
          {change !== null && <small className="hint">{godown.name} becomes {formatQty(String(Math.round((Number(godown.quantity) + change) * 10000) / 10000))}{product.unit_name ? ` ${product.unit_name}` : ''}</small>}
        </div>}
        <div className="field">
          <label htmlFor="adj-reason">Reason</label>
          <select id="adj-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
            {reasons.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </fieldset><div className="actions">
          <Button disabled={busy} onClick={leave}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || belowZero}>{busy ? 'Saving…' : 'Adjust stock'}</Button>
        </div>
      </form>
    </Modal>
  )
}
