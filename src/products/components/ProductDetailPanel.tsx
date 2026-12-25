import { useConfirm } from '../../components/ui/confirmContext'
import { useToast } from '../../components/ui/toastContext'
import { day, stockReason } from '../../components/labels'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '../../components/ui/workspace'
import { Alert, Loading } from '../../components/ui/ui'
import { when } from '../../components/format'
import { describeError, useAction } from '../../components/useAction'
import { taxLabel } from '../../lib/tax'
import { formatMoney, formatQty } from '../../lib/money'
import { AdjustStock } from './AdjustStock'
import { PriceBreakdown } from './PriceBreakdown'
import { Labels } from './Labels'
import { MOVEMENT_KIND, movementTime } from './ledgerLabels'
import { StockLedger } from './StockLedger'
import { ProductForm } from './ProductForm'
import { QuickEdit } from './QuickEdit'
import { removeProduct, useGodownStock, useProduct, useProductMutation } from '../queries'
import { GodownStockSection } from './GodownStock'

const KIND = MOVEMENT_KIND

export function ProductDetailPanel({ id, canEdit, canRestock, canBulk, justAdded = false, onClose }: { id: string; canEdit: boolean; /** May record purchases. */ canRestock: boolean; /** May change several items at once. */ canBulk: boolean; /** Opened straight after Add product: offers the label first. */ justAdded?: boolean; onClose: () => void }) {
  const detail = useProduct(id)
  const navigate = useNavigate()
  const [mode, setMode] = useState<null | 'edit' | 'adjust' | 'labels' | 'ledger'>(null)
  const [bannerGone, setBannerGone] = useState(false)
  const remove = useProductMutation(removeProduct)
  const { error, run, busy } = useAction()
  const toast = useToast()
  const p = detail.data?.product
  const movements = detail.data?.movements ?? []
  const pricing = detail.data?.pricing ?? undefined
  const out = !!p && p.track_stock && Number(p.quantity ?? 0) <= 0
  const tracked = !!p && p.track_stock && p.item_type !== 'service'
  const godownStock = useGodownStock(id, tracked)
  const stockByGodown = godownStock.data ?? []
  // Godown names on history rows only when the shop has more than one (as on the phone).
  const godownNames = stockByGodown.length > 1 ? new Map(stockByGodown.map(g => [g.uuid, g.name])) : null
  const defaultGodown = stockByGodown.find(g => g.is_default)?.uuid
  const godownOf = (uuid: string | null | undefined) => godownNames?.get(uuid ?? defaultGodown ?? '')

  const confirm = useConfirm()
  async function confirmDelete() {
    if (!p || !await confirm({ title: `Delete “${p.name}”?`, body: `It disappears from the shop and from phones after they sync. Any remaining stock will be removed from inventory; past sales will remain in history.`, action: 'Delete' })) return
    const ok = await run(async () => {
      await remove.mutateAsync(p.uuid)
      return true
    })
    if (ok) { onClose(); toast('Item deleted') }
  }

  return (
    <aside className="detail" aria-label="Product details">
      <div className="modal-head">
        <h2>{p?.name ?? 'Item'}</h2>
        <button className="link" onClick={onClose} aria-label="Close details" disabled={busy}>
          ✕
        </button>
      </div>
      {detail.isPending && <Loading />}
      {detail.error && <Alert>{describeError(detail.error)} <button className="link" onClick={() => void detail.refetch()}>Retry item</button></Alert>}
      {error && <Alert>{error}</Alert>}
      {p && justAdded && !bannerGone && (p.barcode || p.product_code) && (
        <Alert kind="info">
          Item added. {p.barcode ? 'It uses its barcode' : 'Its code is'} <strong>{p.barcode || p.product_code}</strong>{p.barcode ? '' : ', made by Storely for your shop'}. {' '}
          <button className="link" onClick={() => setMode('labels')}>Print label</button> · <button className="link" onClick={() => setBannerGone(true)}>Not now</button>
        </Alert>
      )}
      {p && (
        <>
          {canEdit && <QuickEdit key={p.uuid} p={p} onPrintLabel={() => setMode('labels')} />}
          <div className="product-overview"><span>Sales price</span><strong>{formatMoney(p.selling_price)}</strong><div className="product-stock-summary">{p.track_stock ? `${formatQty(p.quantity)} ${p.unit_name ?? ''} in stock` : 'Stock is not tracked'}{out ? <span className="badge warn">Out of stock</span> : p.low_stock && <span className="badge warn">Low stock</span>}</div></div>
          <dl className="facts">
            {p.mrp_price && (
              <>
                <dt>MRP</dt>
                <dd>{formatMoney(p.mrp_price)}</dd>
              </>
            )}
            {p.purchase_price !== undefined && (
              <>
                <dt>Cost price</dt>
                <dd>{formatMoney(p.purchase_price)}</dd>
              </>
            )}
            {p.reorder_level && (
              <>
                <dt>Reorder at</dt>
                <dd>{formatQty(p.reorder_level)}</dd>
              </>
            )}
            <dt>Category</dt>
            <dd>{p.category_name ?? '—'}</dd>
            <dt>Code / barcode</dt>
            <dd>{[p.product_code, p.barcode].filter(Boolean).join(' / ') || '—'}</dd>
            <dt>Sales price</dt>
            <dd>{p.sales_tax_mode === 'exclusive' ? 'Without tax' : 'With tax'}</dd>
            <dt>Type</dt>
            <dd>{p.item_type === 'service' ? 'Service (no stock)' : 'Product'}</dd>
            <dt>GST</dt>
            <dd>{p.tax_type === 'exempt' || p.tax_type === 'none'
              ? taxLabel(p.tax_type, null, null)
              : <>{pricing
                ? `${formatQty(pricing.gst_percent)}%`
                : p.gst_percent ? `${formatQty(p.gst_percent)}%` : 'Category or shop rate'}{Number(p.cess_percent ?? 0) > 0 ? ` + ${formatQty(p.cess_percent)}% cess` : ''}</>}</dd>
            <dt>{p.item_type === 'service' ? 'SAC' : 'HSN'}</dt>
            <dd>{p.hsn_code ?? '—'}</dd>
            {p.next_expiry && (
              <>
                <dt>Next expiry</dt>
                <dd>{day(p.next_expiry)}</dd>
              </>
            )}
            <dt>Last changed</dt>
            <dd>{when(p.updated_at)}</dd>
          </dl>
          {pricing && <section className="detail-pricing" aria-label="How the price is made up"><h3>How the price is made up</h3><PriceBreakdown preview={pricing} pending={false} error={null} /></section>}
          {(p.barcode || p.product_code) && <div className="actions"><Button disabled={busy} onClick={() => setMode('labels')}>Print label</Button></div>}
          {canEdit && !p.barcode && !p.product_code && <Alert kind="info">This item has no barcode or code, so it cannot be scanned or labelled. {canBulk ? 'Select it in the table and choose Assign codes.' : 'Edit it to add one.'}</Alert>}
          {canEdit && (
            <div className="actions">
              <Button variant="primary" disabled={busy} onClick={() => setMode('edit')}>
                Edit
              </Button>
              {canRestock && p.track_stock && <Button disabled={busy} onClick={() => navigate(`/purchases/new?product=${p.uuid}`)}>Restock</Button>}
              <Button disabled={busy} onClick={() => setMode('adjust')}>Adjust stock</Button>
              <Button variant="danger" disabled={busy} onClick={confirmDelete}>
                {busy ? 'Deleting…' : 'Delete'}
              </Button>
            </div>
          )}
          {!canEdit && canRestock && p.track_stock && <div className="actions"><Button onClick={() => navigate(`/purchases/new?product=${p.uuid}`)}>Restock</Button></div>}
          {tracked && <GodownStockSection product={p} stock={stockByGodown} canEdit={canEdit} busy={busy} />}
          <div className="history-head"><h3 className="detail-section-heading">Recent stock history</h3>{p.track_stock && <button type="button" className="link" onClick={() => setMode('ledger')}>See the full history</button>}</div>
          {movements.length === 0 && <p className="muted">No stock movements yet.</p>}
          <ul className="plain history">
            {movements.map((m) => (
              <li key={m.uuid} className="row">
                <span>
                  {m.type === 'transfer' ? (Number(m.quantity_delta) >= 0 ? 'Transfer in' : 'Transfer out') : KIND[m.type] ?? m.type}
                  {m.reason ? ` · ${stockReason(m.reason)}` : ''}
                  {godownOf(m.godown_uuid) ? ` · ${godownOf(m.godown_uuid)}` : ''}
                  <br />
                  {/* A web purchase receipt has a date only; the server stamps it noon shop time. */}
                  <small className="muted">
                    {movementTime(m.created_at, m.type)}
                    {m.notes ? ` · ${m.notes}` : ''}
                    {m.expiry_date ? ` · expires ${day(m.expiry_date)}` : ''}
                  </small>
                </span>
                <strong className={Number(m.quantity_delta) < 0 ? 'neg' : 'pos'}>
                  {Number(m.quantity_delta) > 0 ? '+' : ''}
                  {formatQty(m.quantity_delta)}
                </strong>
              </li>
            ))}
          </ul>
          {mode === 'labels' && <Labels scope={{ ids: [p.uuid] }} onClose={() => setMode(null)} />}
          {mode === 'ledger' && <StockLedger id={p.uuid} name={p.name} unit={p.unit_name ?? null} onClose={() => setMode(null)} />}
          {mode === 'edit' && <ProductForm key={p.uuid} product={p} onClose={() => setMode(null)} onSaved={() => { setMode(null); toast('Changes saved') }} />}
          {mode === 'adjust' && <AdjustStock key={p.uuid} product={p} onClose={() => setMode(null)} />}
        </>
      )}
    </aside>
  )
}
