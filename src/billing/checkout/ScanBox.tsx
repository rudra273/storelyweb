import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ApiError, api } from '../../api/client'
import { describeError } from '../../components/useAction'
import { billCopy as copy } from '../../lib/billCopy'
import { formatMoney } from '../../lib/money'
import { useDebounced } from '../../lib/useDebounced'
import { useProducts, useCategories, type Product, type ProductPage } from '../../products/queries'
import { useShop } from '../../shops/context'
import { outOfStock, stockText } from './cart'
import type { Status } from './scanStatus'

/**
 * The first thing a cashier uses: type to search, or scan a barcode. A keyboard-wedge scanner
 * types the code and presses Enter, so Enter always means "this exact code first": an exact
 * barcode or product code wins over a name search, and a code that matches nothing is never
 * guessed. Pressing Enter on an empty box moves on to payment.
 */
export function ScanBox({ status, onStatus, onProduct, onUnknown, onCreate, onDone, disabled }: {
  /** Held by the parent so something added outside the box (a product just created) can report too. */
  status: Status
  onStatus: (status: Status) => void
  /** Puts the product in the cart and says what happened, so the cashier sees it without looking away. */
  onProduct: (product: Product, how: 'scan' | 'pick') => Status
  onUnknown: (code: string) => void
  onCreate?: (name: string) => void
  onDone: () => void
  disabled: boolean
}) {
  const shop = useShop().current?.shop_id ?? ''
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const scope = useRef({ shop, disabled, generation: 0 })
  useLayoutEffect(() => {
    if (scope.current.shop !== shop || scope.current.disabled !== disabled) {
      scope.current = { shop, disabled, generation: scope.current.generation + 1 }
    }
  }, [shop, disabled])
  const active = (generation: number) => mounted.current && !scope.current.disabled && scope.current.generation === generation
  const inputRevision = useRef(0)
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [category, setCategory] = useState('')
  const setStatus = onStatus
  // Scans are looked up one after another so a fast scanner can never reorder or drop a code.
  const queue = useRef<Promise<void>>(Promise.resolve())
  const term = text.trim()
  const search = useDebounced(term, 200)
  const categories = useCategories(!!term)
  const searchCurrent = !!term && search === term
  const results = useProducts({ q: search, category, low: false, expiring: false, noCode: false, out: false, sort: 'name', dir: 'asc', page: 0 }, searchCurrent && !disabled)
  const matches = searchCurrent && !results.isPlaceholderData ? results.data : undefined

  async function resolve(code: string, raw: string, generation: number, revision: number) {
    if (!active(generation)) return
    const base = `/v1/shops/${shop}/products`
    try {
      const product = await api.get<Product>(`${base}/lookup?code=${encodeURIComponent(code)}`)
      if (active(generation)) setStatus(onProduct(product, 'scan'))
    } catch (error) {
      if (!active(generation)) return
      if (!(error instanceof ApiError) || error.status !== 404) {
        setStatus({ kind: 'error', text: describeError(error) })
        return
      }
      try {
        const found = await api.get<ProductPage>(`${base}?q=${encodeURIComponent(code)}&limit=6`)
        if (!active(generation)) return
        // A partial/fuzzy name is a suggestion, never a scanned identity.
        if (found.items.length === 1 && found.total === 1 && found.items[0]!.name.trim().toLowerCase() === code.toLowerCase()) setStatus(onProduct(found.items[0]!, 'pick'))
        else if (found.items.length > 0) {
          setStatus({ kind: 'warn', text: `${found.total} items match “${code}”. Choose one below.` })
          // Never overwrite text from a later scan or manual entry.
          if (inputRevision.current === revision) setText(code)
        } else { setStatus({ kind: 'warn', text: `No item has the barcode or code ${code}.` }); onUnknown(raw) }
      } catch (searchError) {
        if (active(generation)) setStatus({ kind: 'error', text: describeError(searchError) })
      }
    }
  }

  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!active(scope.current.generation)) return
    if (e.key === 'Escape' && text) { setText(''); setCategory(''); setStatus({ kind: 'ready', text: 'Cleared' }); return }
    if (e.key !== 'Enter') return
    e.preventDefault()
    const code = text.trim()
    // Wait for scans still being looked up, so "scan, scan, Enter" lands on the finished cart.
    if (!code) { const generation = scope.current.generation; queue.current = queue.current.then(() => { if (active(generation)) onDone() }); return }
    setText('')
    setCategory('')
    setStatus({ kind: 'ready', text: `Looking up ${code}…` })
    const generation = scope.current.generation
    const revision = ++inputRevision.current
    queue.current = queue.current.then(() => resolve(code, text, generation, revision))
  }

  function pick(product: Product) {
    if (!active(scope.current.generation)) return
    inputRevision.current++
    setStatus(onProduct(product, 'pick'))
    setText('')
    setCategory('')
    input.current?.focus()
  }

  return <div className="scan-box">
    <div className="scan-entry">
      <label htmlFor={id}>{copy.scanOrSearch}</label>
      <input ref={input} id={id} type="text" autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={disabled}
        placeholder={copy.scanHint} aria-describedby={`${id}-help ${id}-status`}
        value={text} onChange={e => { inputRevision.current++; setText(e.target.value); if (!e.target.value.trim()) setCategory('') }} onKeyDown={keyDown} />
      <span className="scan-mode"><span className="scan-dot" aria-hidden="true" />{copy.scannerReady}</span>
    </div>
    <p id={`${id}-status`} className={`scan-status scan-${status.kind}`} role="status" aria-live="polite">{status.text}</p>
    <details className="scan-help"><summary id={`${id}-help`}>{copy.scannerHelp}</summary>
      <p>Click the box above, then scan. USB and Bluetooth scanners that type like a keyboard work here, and scanning an item again adds one more. Press <kbd>Enter</kbd> on an empty box to go to payment, <kbd>Esc</kbd> to clear it.</p>
    </details>
    {term && !!categories.data?.length && <div className="chip-row" role="group" aria-label="Browse by category">
      <button type="button" className="chip" aria-pressed={category === ''} onClick={() => setCategory('')}>All</button>
      {categories.data?.slice(0, 10).map(c => <button type="button" key={c.uuid} className="chip" aria-pressed={category === c.uuid} onClick={() => setCategory(category === c.uuid ? '' : c.uuid)}>{c.name}</button>)}
    </div>}
    {term && <div className="picker" aria-label={copy.matchingItems}>
      {onCreate && <button type="button" className="picker-create" disabled={disabled} onClick={() => { onCreate(term); setText(''); setCategory('') }}>{copy.addNamedItem(term)}</button>}
      {(!searchCurrent || (results.isFetching && !matches)) && <p className="muted" role="status">{copy.searching}</p>}
      {searchCurrent && results.error && <p className="field-error" role="alert">{describeError(results.error)}</p>}
      {matches && !matches.items.length && <p className="muted">{copy.noItems}</p>}
      {matches && matches.items.length > 0 && <ul className="plain">{matches.items.map(p => <li key={p.uuid}>
        <button type="button" disabled={outOfStock(p)} onClick={() => pick(p)}>
          <span className="picker-name">{p.name}<small className="muted">{[p.barcode || p.product_code, stockText(p)].filter(Boolean).join(' · ')}</small></span>
          <span className="picker-price">{formatMoney(p.selling_price)}</span>
        </button></li>)}</ul>}
      {matches?.next_cursor && <p className="muted">Showing the first {matches.items.length} of {matches.total}. Type more to narrow it.</p>}
    </div>}
  </div>
}
