import { useLayoutEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { describeError } from '../components/useAction'
import { Modal } from '../components/ui/Modal'
import { Alert } from '../components/ui/ui'
import { formatMoney } from '../lib/money'
import { useDebounced } from '../lib/useDebounced'
import { useProducts, type Product } from '../products/queries'
import { stockText } from '../billing/checkout/cart'
import { useAssist } from './access'
import { AiNotice } from './AiNotice'
import { itemUnit, quantityText, type BillerItem, type BillerItems } from './billerItems'
import { BillerLive, type BillerStop, type BillerView } from './billerLive'
import { amountIn } from './units'
import { billerCopy as copy } from './billerCopy'
import { LanguagesDialog } from './LanguagesDialog'
import { languagesLabel, savedLanguages, saveLanguages } from './billingLanguages'
import { loadProduct } from './loadProduct'
import { agreeNotice, noticeAgreed } from './notice'
import type { AccessV2 } from './v3'

/** Known codes only. Never show what a provider said. */
function stopText({ end, code }: BillerStop): string {
  if (end === 'user') return ''
  if (code === 'ai_daily_limit') return copy.ends.limit
  if (code === 'ai_capacity') return copy.capacity
  if (code === 'ai_throttled' || code === 'busy') return copy.busy
  if (code === 'ai_unavailable' || code === 'forbidden' || code === 'premium_required' || code === 'free_web_read_only') return copy.unavailable
  return copy.ends[end]
}

export interface BillNote { id: string; text: string; undo?: string }

/** Storely Biller on the open bill: the microphone and what it changed. Only shops that may
 *  create bills on the web see it. */
export function Biller(props: {
  items: BillerItems
  /** The live session while the mic is on, then null. */
  onLive: (session: BillerLive | null) => void
  disabled: boolean
  notes: BillNote[]
  onUndo: (note: BillNote) => void
}) {
  const state = useAssist()
  if (!state.agents || !state.canBill) return null
  return <Mic key={JSON.stringify([state.userId, state.shop, state.role])} {...props} agents={state.agents} base={state.base} userId={state.userId} refresh={() => void state.query.refetch()} />
}

function Mic({ items, onLive, disabled, notes, onUndo, agents, base, userId, refresh }: Parameters<typeof Biller>[0] & { agents: AccessV2; base: string; userId: string; refresh: () => void }) {
  const [view, setView] = useState<BillerView | null>(null)
  const [stopped, setStopped] = useState('')
  const [asking, setAsking] = useState(false)
  const [languages, setLanguages] = useState(() => savedLanguages(userId))
  // Choosing before the first voice bill starts it; a later change only saves.
  const [choosing, setChoosing] = useState<'start' | 'change' | null>(null)
  const active = useRef(true)
  const live = useRef<BillerLive | null>(null)
  const now = useRef({ onLive, refresh })
  useLayoutEffect(() => { now.current = { onLive, refresh } }, [onLive, refresh])
  useLayoutEffect(() => {
    active.current = true
    const leave = () => live.current?.abort()
    window.addEventListener('pagehide', leave)
    return () => { active.current = false; window.removeEventListener('pagehide', leave); leave() }
  }, [])

  function start(spoken = languages) {
    if (live.current || disabled) return
    if (!noticeAgreed(userId, agents.notice_version)) { setAsking(true); return }
    if (!spoken) { setChoosing('start'); return }
    setStopped('')
    let session: BillerLive
    try {
      session = new BillerLive({ base, items, languages: spoken, show: next => { if (active.current) setView(next) } })
    } catch {
      setStopped(copy.ends.unsupported)
      return
    }
    live.current = session
    onLive(session)
    setView({ phase: 'connecting', transcript: '', warning: null })
    void session.run().then(stop => {
      live.current = null
      now.current.onLive(null)
      if (!active.current) return
      setView(null)
      setStopped(stopText(stop))
      now.current.refresh()
    })
  }

  const { available, seconds_left: seconds } = agents.biller
  const blocked = agents.reason === 'ai_unavailable' ? copy.unavailable : agents.reason === 'ai_capacity' ? copy.capacity : seconds === 0 ? copy.ends.limit : available ? '' : copy.unavailable
  // The microphone is allowed only when this page itself was loaded from the server.
  const policy = (document as Document & { featurePolicy?: { allowsFeature: (feature: string) => boolean } }).featurePolicy
  const needsReload = policy?.allowsFeature('microphone') === false
  const phase = view?.phase
  return <section className="card biller" aria-label="Storely Biller">
    <div className="biller-row">
      {phase
        ? <button type="button" className="secondary" disabled={phase === 'stopping'} onClick={() => live.current?.stop()}>{copy.stop}</button>
        : needsReload ? <a className="button" href="/billing/new">{copy.reload}</a>
          : <button type="button" className="primary" disabled={disabled || !!blocked} onClick={() => start()}>{copy.start}</button>}
      <span className={`biller-phase ${phase ?? 'off'}`} role="status">{phase && <><span className="biller-dot" aria-hidden="true" />{copy.phases[phase]}</>}</span>
      {!phase && !blocked && <small className="muted">{copy.timeLeft(Math.floor(seconds / 60))}</small>}
      {!phase && !blocked && languages && <button type="button" className="link" onClick={() => setChoosing('change')}>{copy.languages(languagesLabel(languages))}</button>}
    </div>
    {view?.warning != null && <Alert kind="info">{copy.warning(view.warning)}</Alert>}
    {phase ? <p className="biller-heard muted" dir="auto">{view?.transcript || copy.hint}</p>
      : (stopped || blocked) && <p role="status">{stopped || blocked}</p>}
    {notes.length > 0 && <ul className="plain biller-notes" aria-live="polite">{notes.map(note => <li key={note.id}>
      <span>{note.text}</span>{note.undo && <button type="button" className="link" disabled={disabled} onClick={() => onUndo(note)}>{copy.undo}</button>}
    </li>)}</ul>}
    {asking && <AiNotice onClose={() => setAsking(false)} onAgree={() => { agreeNotice(userId, agents.notice_version); setAsking(false); start() }} />}
    {choosing && <LanguagesDialog initial={languages ?? ['hi']} onClose={() => setChoosing(null)} onSave={chosen => {
      saveLanguages(userId, chosen)
      setLanguages(chosen)
      setChoosing(null)
      if (choosing === 'start') start(chosen)
    }} />}
  </section>
}

const said = (item: BillerItem) => [quantityText(item.thousandths), itemUnit(item)].filter(Boolean).join(' ')

/** What was said but is not on the bill yet. Never counted in the total. */
export function UnclearItems({ items, onChoose, onRemove }: { items: BillerItem[]; onChoose: (item: BillerItem) => void; onRemove: (item: BillerItem) => void }) {
  if (!items.length) return null
  return <section className="unclear-items" id="unclear-items" tabIndex={-1} aria-label={copy.unclearCount(items.length)}>
    <h3>{copy.unclearCount(items.length)}</h3>
    <p className="muted">{copy.unclearNote}</p>
    <ul className="plain">{items.map(item => <li key={item.ref}>
      <span dir="auto"><strong>{item.mention}</strong> · {said(item)}{item.status === 'not_found' && <small className="muted"> · {copy.notFound}</small>}
        {item.outOfStock && <small className="muted"> · {copy.outOfStock(item.options[0]?.name ?? item.mention)}</small>}</span>
      <span className="actions">
        <button type="button" className="secondary" aria-label={`${copy.choose}: ${item.mention}`} onClick={() => onChoose(item)}>{copy.choose}</button>
        <button type="button" className="link" aria-label={`${copy.remove}: ${item.mention}`} onClick={() => onRemove(item)}>{copy.remove}</button>
      </span>
    </li>)}</ul>
  </section>
}

/** The merchant picks the product: one of the likely ones, or any other by search. */
export function ChooseItem({ item, shop, onPick, onClose }: { item: BillerItem; shop: string; onPick: (product: Product) => Promise<string | null>; onClose: () => void }) {
  const client = useQueryClient()
  const [text, setText] = useState(item.options.length ? '' : item.mention)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const term = text.trim()
  const search = useDebounced(term, 200)
  const found = useProducts({ q: search, category: '', low: false, expiring: false, noCode: false, out: false, sort: 'name', dir: 'asc', page: 0 }, !!search)
  const current = !!term && search === term && !found.isPlaceholderData

  async function pick(load: () => Promise<Product>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const problem = await onPick(await load())
      if (problem) setError(problem)
      else onClose()
    } catch (err) { setError(describeError(err)) }
    finally { setBusy(false) }
  }
  const other = (unit: string | null | undefined) => unit && !amountIn(item.thousandths, item.unit, unit).same ? copy.soldIn(unit, itemUnit(item)) : unit ?? ''
  return <Modal title={`${copy.choose}: ${item.mention} · ${said(item)}`} onClose={onClose}>
    {error && <Alert>{error}</Alert>}
    {item.options.length > 0 && <div className="picker"><ul className="plain">{item.options.map(option => <li key={option.product_uuid}>
      <button type="button" className="picker-choice" disabled={busy} onClick={() => void pick(() => client.fetchQuery({
        queryKey: ['biller-product', shop, option.product_uuid], staleTime: 0, gcTime: 0, retry: false,
        queryFn: () => loadProduct(shop, option.product_uuid),
      }))}><span className="picker-name">{option.name}<small className="muted">{other(option.unit)}</small></span></button>
    </li>)}</ul></div>}
    <label className="field">{copy.search}<input type="search" autoComplete="off" value={text} maxLength={100} onChange={e => setText(e.target.value)} /></label>
    {term && (!current || found.isFetching) && !found.error && <p className="muted" role="status">…</p>}
    {found.error && <Alert>{describeError(found.error)}</Alert>}
    {current && found.data && (found.data.items.length
      ? <div className="picker"><ul className="plain">{found.data.items.map(product => <li key={product.uuid}>
        <button type="button" className="picker-choice" disabled={busy} onClick={() => void pick(async () => product)}>
          <span className="picker-name">{product.name}<small className="muted">{[other(product.unit_name), stockText(product)].filter(Boolean).join(' · ')}</small></span>
          <span className="picker-price">{formatMoney(product.selling_price)}</span>
        </button></li>)}</ul></div>
      : <p className="muted">{copy.noMatch}</p>)}
  </Modal>
}
