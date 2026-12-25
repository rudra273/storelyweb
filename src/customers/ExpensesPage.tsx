import { can } from '../permissions'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { api, request } from '../api/client'
import type { components } from '../api/schema'
import { day, dayRange, nearDay, paymentMethod } from '../components/labels'
import { NavIcon } from '../components/layout/NavIcon'
import { useConfirm } from '../components/ui/confirmContext'
import { ErrorState } from '../components/ui/states'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toastContext'
import { useFirstError } from '../components/useFirstError'
import { Alert, Empty, Field, Loading } from '../components/ui/ui'
import { useAction } from '../components/useAction'
import { PageHeader } from '../components/ui/workspace'
import { formatMoney } from '../lib/money'
import { useRetryKey } from '../lib/retryKey'
import { useDebounced } from '../lib/useDebounced'
import { amountProblem, todayIso } from '../lib/validate'
import { useShop } from '../shops/context'
import { ExpenseIcon } from './ExpenseIcon'
import './customers.css'
import { useDirtyClose, useIsDirty } from '../lib/dirty'
import { ACTION } from '../lib/vocabulary'

type S = components['schemas']
type Expense = S['ExpenseOut']
const METHODS = ['cash', 'upi', 'card', 'bank'] as const
const FIRST_DAY = '2020-01-01'
const PAGE = 1000

function monthRange(month: string): { start: string; end: string } {
  const [y = 0, m = 1] = month.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  const end = `${month}-${String(last).padStart(2, '0')}`
  const today = todayIso()
  return { start: `${month}-01`, end: end > today ? today : end }
}

const monthName = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
function stepMonth(month: string, by: number): string {
  const [y = 0, m = 1] = month.split('-').map(Number)
  const next = new Date(y, m - 1 + by, 1)
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`
}

/** Money spent running the shop. Counted in Profit and loss; cash ones lower the day's cash. */
export function ExpensesPage() {
  // Keyed by shop so an open form or chosen filter never carries into another shop.
  return <ExpensesWorkspace key={useShop().current?.shop_id} />
}

function ExpensesWorkspace() {
  const shop = useShop().current?.shop_id ?? ''
  const base = `/v1/shops/${shop}`
  const canManage = can(useShop().current, 'expenses.manage')
  const [url, setUrl] = useSearchParams()
  const currentMonth = todayIso().slice(0, 7)
  const month = url.get('month') ?? currentMonth
  const customStart = url.get('start') ?? ''
  const customEnd = url.get('end') ?? ''
  const category = url.get('category') ?? ''
  const [search, setSearch] = useState(url.get('q') ?? '')
  const q = useDebounced(search.trim(), 250)
  const page = Math.max(0, Number(url.get('page')) || 0)
  const [editing, setEditing] = useState<Expense | 'new' | null>(null)
  const change = (patch: Record<string, string>) => setUrl(prev => {
    const next = new URLSearchParams(prev)
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k)
    if (!('page' in patch)) next.delete('page')
    return next
  }, { replace: true })
  const setPage = (n: number) => change({ page: n ? String(n) : '' })
  const urlQ = url.get('q') ?? ''
  useEffect(() => { if (urlQ !== q) change({ q }) }, [q]) // eslint-disable-line react-hooks/exhaustive-deps
  const hasCustomDates = /^\d{4}-\d{2}-\d{2}$/.test(customStart) && /^\d{4}-\d{2}-\d{2}$/.test(customEnd)
  const range = hasCustomDates ? { start: customStart, end: customEnd } : monthRange(month)
  const params = new URLSearchParams(range)
  if (category) params.set('category', category)
  if (q) params.set('q', q)
  if (page > 0) params.set('offset', String(page * PAGE))
  const validRange = hasCustomDates ? customStart <= customEnd : /^\d{4}-\d{2}$/.test(month)
  const query = useQuery({ queryKey: ['expenses', shop, params.toString()], queryFn: () => api.get<S['ExpensePage']>(`${base}/expenses?${params}`), enabled: !!shop && validRange })
  const client = useQueryClient()
  const refresh = () => {
    for (const key of ['expenses', 'report']) void client.invalidateQueries({ queryKey: [key, shop] })
  }
  // While one category is chosen the server's list covers only that one, so the tiles come from the same period without it.
  const whole = new URLSearchParams(params)
  whole.delete('category'); whole.delete('offset')
  const tiles = useQuery({ queryKey: ['expenses', shop, whole.toString()], queryFn: () => api.get<S['ExpensePage']>(`${base}/expenses?${whole}`), enabled: !!shop && validRange && (!!category || page > 0) })
  const byCategory = (category || page > 0 ? tiles.data : query.data)?.by_category ?? []
  const categories = query.data?.categories ?? []
  const filtered = !!category || !!search || hasCustomDates || month !== currentMonth
  const thisMonth = !hasCustomDates && month === currentMonth
  const toMonth = (value: string) => change({ month: value === currentMonth ? '' : value, start: '', end: '' })
  const shown = hasCustomDates ? customStart.slice(0, 7) : month
  const d = query.data
  return <div className="expenses-page">
    <PageHeader title="Expenses" actions={canManage && <button className="primary" onClick={() => setEditing('new')}>Add expense</button>} />
    <section className="card expense-month" aria-label="Total for this period">
      <div aria-live="polite">
        <span className="muted">{thisMonth ? 'Spent this month' : hasCustomDates ? `Spent ${dayRange(range.start, range.end)}` : `Spent in ${monthName(month)}`}{category ? ` on ${category}` : ''}</span>
        {d ? <><strong className="expense-total">{formatMoney(d.total)}</strong><small className="muted">{d.count} expense{d.count === 1 ? '' : 's'} · {formatMoney(d.cash_total)} paid in cash</small></>
          : <strong className="expense-total"><span aria-hidden="true">—</span><span className="sr-only">Not available</span></strong>}
      </div>
      <div className="month-picker">
        <button type="button" className="icon-button" aria-label="Previous month" disabled={shown <= FIRST_DAY.slice(0, 7)} onClick={() => toMonth(stepMonth(shown, -1))}><NavIcon name="collapse" /></button>
        <input type="month" aria-label="Month" min={FIRST_DAY.slice(0, 7)} max={currentMonth} value={shown} onChange={e => e.target.value && toMonth(e.target.value)} />
        <button type="button" className="icon-button" aria-label="Next month" disabled={shown >= currentMonth} onClick={() => toMonth(stepMonth(shown, 1))}><NavIcon name="expand" /></button>
      </div>
    </section>
    {byCategory.length > 0 && <div className="expense-tiles" role="group" aria-label="Category">
      {byCategory.map(c => <button key={c.category} type="button" aria-pressed={category === c.category} onClick={() => change({ category: category === c.category ? '' : c.category })}>
        <ExpenseIcon category={c.category} /><small>{c.category}</small><strong>{formatMoney(c.amount)}</strong>
      </button>)}
    </div>}
    {tiles.error && <ErrorState error={tiles.error} onRetry={() => void tiles.refetch()} retryLabel="Retry categories" />}
    <div className="list-filters" role="search" aria-label="Find expenses">
      <input type="search" aria-label="Search" placeholder="Search category or note" maxLength={100} value={search} onChange={e => setSearch(e.target.value)} />
      {filtered && <button className="link" onClick={() => { setSearch(''); setUrl({}, { replace: true }) }}>Clear filters</button>}
    </div>
    {query.isPending && validRange && <Loading label="Loading expenses…" />}
    {!validRange && <Alert>Choose a month to see its expenses.</Alert>}
    {query.error && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
    {d && <>
      {d.items.length ? <>
        <ul className="plain row-list" aria-label="Expenses">{d.items.map(e => {
          const row = <>
            <ExpenseIcon category={e.category} />
            <span className="row-who"><strong>{e.category}</strong><small>{nearDay(e.expense_date)}{e.notes ? ` · ${e.notes}` : ''}</small></span>
            <span className="row-amount"><strong>{formatMoney(e.amount)}</strong><small>{paymentMethod(e.payment_method)}</small></span>
          </>
          return <li key={e.uuid}>{canManage ? <button type="button" className="row-button" onClick={() => setEditing(e)}>{row}</button> : <div className="row-button">{row}</div>}</li>
        })}</ul>
        {d.has_more && <p className="muted">Showing the latest {d.items.length} of {d.count} expenses. The totals above include all {d.count}. Narrow the month or category to see the rest.</p>}
      </> : filtered
        ? <Empty art="search" title={category ? `No ${category} expenses in this period` : q ? 'No expenses match' : 'No expenses in this period'}>Try another month, category or search.</Empty>
        : <Empty art="expenses" title="No expenses this month">Add rent, salary, tea or transport to see your real profit.</Empty>}
      {(page > 0 || d.has_more) && <div className="pager"><button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><button disabled={!d.has_more} onClick={() => setPage(page + 1)}>Next</button></div>}
    </>}
    {editing && <ExpenseForm current={editing === 'new' ? undefined : editing} categories={categories} close={() => setEditing(null)} saved={() => { setEditing(null); refresh() }} />}
  </div>
}

type Draft = { amount: string; expense_date: string; category: string; payment_method: (typeof METHODS)[number]; notes: string }

function ExpenseForm({ current, categories, close, saved }: { current?: Expense; categories: string[]; close: () => void; saved: () => void }) {
  const shop = useShop().current?.shop_id ?? ''
  const toast = useToast()
  const action = useAction()
  const retryKey = useRetryKey()
  const { ref: formRef, focusFirstError } = useFirstError()
  const [draft, setDraft] = useState<Draft>(() => ({
    amount: current?.amount ?? '', expense_date: current?.expense_date.slice(0, 10) ?? todayIso(),
    category: current?.category ?? 'Other', payment_method: (METHODS as readonly string[]).includes(current?.payment_method ?? '') ? current!.payment_method as Draft['payment_method'] : 'cash',
    notes: current?.notes ?? '',
  }))
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({})
  const leave = useDirtyClose(useIsDirty(draft), close)
  const options = categories.includes(draft.category) ? categories : [...categories, draft.category]
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft({ ...draft, [k]: v })
    if (errors[k]) setErrors({ ...errors, [k]: undefined })
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    const found: Partial<Record<keyof Draft, string>> = {}
    const amount = amountProblem(draft.amount)
    if (amount) found.amount = amount
    if (!draft.expense_date) found.expense_date = 'Choose the date.'
    else if (draft.expense_date > todayIso()) found.expense_date = 'An expense date cannot be in the future.'
    else if (draft.expense_date < FIRST_DAY) found.expense_date = 'Choose a date from 2020 onwards.'
    setErrors(found)
    if (Object.keys(found).length) {
      focusFirstError()
      return
    }
    const body = { ...draft, amount: draft.amount.trim(), notes: draft.notes.trim() || null }
    const ok = await action.run(async () => {
      if (current) await api.patch(`/v1/shops/${shop}/expenses/${current.uuid}`, body)
      else await request('POST', `/v1/shops/${shop}/expenses`, { body, idempotencyKey: retryKey(body) })
      return true
    })
    if (ok) {
      toast(current ? 'Expense saved' : 'Expense added')
      saved()
    }
  }
  const confirm = useConfirm()
  async function remove() {
    if (!current || !await confirm({ title: 'Delete this expense?', body: `${current.category}, ${formatMoney(current.amount)} on ${day(current.expense_date)}. This cannot be undone.`, action: 'Delete' })) return
    if (await action.run(async () => { await api.delete(`/v1/shops/${shop}/expenses/${current.uuid}`); return true })) {
      toast('Expense deleted')
      saved()
    }
  }
  const err = (k: keyof Draft) => errors[k] ?? action.fieldErrors[k]
  return <Modal title={current ? 'Edit expense' : 'Add expense'} onClose={leave} canClose={!action.busy}>
    <form ref={formRef} onSubmit={submit} noValidate><fieldset disabled={action.busy}>
      <p className="muted form-legend">Fields marked <span className="required-mark" aria-hidden="true">*</span> are required.</p>
      <Field label="Amount (₹)" required inputMode="decimal" autoFocus placeholder="0.00" value={draft.amount} onChange={e => set('amount', e.target.value)} error={err('amount')} />
      <Field label="Date" required type="date" min={FIRST_DAY} max={todayIso()} value={draft.expense_date} onChange={e => set('expense_date', e.target.value)} error={err('expense_date')} />
      <label>Category<select value={draft.category} onChange={e => set('category', e.target.value)}>{options.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>Paid by<select value={draft.payment_method} onChange={e => set('payment_method', e.target.value as Draft['payment_method'])}>{METHODS.map(m => <option key={m} value={m}>{paymentMethod(m)}</option>)}</select></label>
      <label className="field-block">Notes<textarea rows={2} maxLength={300} placeholder="What it was for" value={draft.notes} onChange={e => set('notes', e.target.value)} /></label>
    </fieldset>
    {action.error && <Alert>{action.error}</Alert>}
    <div className="actions">{current && <button type="button" className="ui-button danger-button push-left" disabled={action.busy} onClick={() => void remove()}>Delete</button>}<button className="primary" disabled={action.busy}>{action.busy ? 'Saving…' : current ? ACTION.saveChanges : 'Add expense'}</button><button type="button" onClick={leave} disabled={action.busy}>Cancel</button></div>
    </form>
  </Modal>
}
