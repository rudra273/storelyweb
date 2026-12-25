import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router'
import type { components } from '../../api/schema'
import { api } from '../../api/client'
import { useAuth } from '../../auth/context'
import { NavIcon } from '../../components/layout/NavIcon'
import { Alert, Empty, Loading } from '../../components/ui/ui'
import { describeError } from '../../components/useAction'
import { stockText } from '../../billing/checkout/cart'
import { useDebounced } from '../../lib/useDebounced'
import { formatMoney } from '../../lib/money'
import { useShopAccess } from '../../subscriptions/context'
import { can, accessKey, type Access } from '../../permissions'
import { useShop } from '../../shops/context'
import type { Product, ProductPage } from '../../products/queries'
import type { BillPage } from '../../billing/queries'

type CustomerPage = components['schemas']['CustomerPage']
type Customer = CustomerPage['items'][number]
type Bill = BillPage['items'][number]
interface SearchQuery<T> { data?: { items: T[] }; error: Error | null; isPending: boolean; isFetching: boolean; refetch: () => unknown }

/** Search in the top bar of every page. A new account, shop, role or job starts with an empty field. */
export function WorkspaceSearch() {
  const user = useAuth().user?.id ?? ''
  const { current } = useShop()
  const { active } = useShopAccess()
  return <ScopedSearch key={JSON.stringify([user, current?.shop_id, accessKey(current), active])} user={user} shop={current?.shop_id ?? ''} who={current} ready={active} />
}

function ScopedSearch({ user, shop, who, ready }: { user: string; shop: string; who: Access | null; ready: boolean }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  // Opening a result, or any other page, ends the search.
  const [shownAt, setShownAt] = useState(pathname)
  if (shownAt !== pathname) { setShownAt(pathname); setText(''); setOpen(false) }
  const root = useRef<HTMLDivElement>(null)
  const input = text.trim()
  const settled = useDebounced(input, 250)
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const allowed = { products: can(who, 'products.view'), bills: can(who, 'billing.view'), customers: can(who, 'customers.view') }
  const valid = input.length <= 60
  const enabled = ready && !!user && !!shop && input !== '' && input === settled && valid
  const params = new URLSearchParams({ q: input, workspace_search: 'true', limit: '5' })
  const base = `/v1/shops/${encodeURIComponent(shop)}`
  // Raw input in the key detaches/aborts the old observer before debounce completes.
  const scope = ['workspace-search', user, shop, accessKey(who), input]
  const products = useQuery({ queryKey: [...scope, 'products'], queryFn: ({ signal }) => api.get<ProductPage>(`${base}/products?${params}`, { signal }), enabled: enabled && allowed.products, retry: false, staleTime: 0 })
  const bills = useQuery({ queryKey: [...scope, 'bills'], queryFn: ({ signal }) => api.get<BillPage>(`${base}/bills?${params}`, { signal }), enabled: enabled && allowed.bills, retry: false, staleTime: 0 })
  const customers = useQuery({ queryKey: [...scope, 'customers'], queryFn: ({ signal }) => api.get<CustomerPage>(`${base}/customers/accounts?${params}`, { signal }), enabled: enabled && allowed.customers, retry: false, staleTime: 0 })
  const queries = [allowed.products ? products : null, allowed.bills ? bills : null, allowed.customers ? customers : null].filter(query => query !== null)
  const empty = queries.length > 0 && queries.every(query => !query.error && !query.isPending && !query.isFetching && query.data?.items.length === 0)
  function clear() { setText(''); field.current?.focus() }
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', outside)
    document.addEventListener('focusin', outside)
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('focusin', outside) }
  }, [open])
  const showing = open && !!input && valid
  return <div className="top-search" ref={root} onKeyDown={event => { if (event.key === 'Escape' && text) { event.preventDefault(); clear() } }}>
    <form role="search" onSubmit={event => event.preventDefault()}>
      <NavIcon name="search" />
      <input ref={field} type="search" aria-label="Search workspace" placeholder="Search items, bills or parties" maxLength={60} autoComplete="off" value={text}
        onChange={event => { setText(event.target.value); setOpen(true) }} onFocus={() => setOpen(true)} disabled={!ready || !queries.length}
        aria-invalid={!valid || undefined} aria-describedby={valid ? undefined : `${id}-error`} aria-controls={showing ? id : undefined} />
      {text && <button type="button" className="top-search-clear" aria-label="Clear workspace search" onClick={clear}><NavIcon name="close" /></button>}
    </form>
    {open && !valid && <p className="top-search-panel field-error" id={`${id}-error`} role="alert">Search can be up to 60 characters.</p>}
    {showing && <section className="top-search-panel" id={id} aria-label="Workspace search results" aria-live="polite">
      <h2>Search results</h2>
      {input !== settled ? <Loading label="Searching workspace…" /> : empty ? <Empty title="No matching items, bills or parties">Try another name, code or customer detail.</Empty> : <>
        <p className="muted">Up to five matches per area. Choose a record to open it.</p>
        {allowed.products && <SearchSection<Product> name="Items" query={products}>{product => <Link className="row" to={`/products/${encodeURIComponent(product.uuid)}`} state={{ from: pathname }}><span><strong>{product.name}</strong><br /><small>{product.item_type === 'service' ? 'Service' : 'Product'} · {stockText(product) || (product.item_type === 'service' ? 'No stock' : 'Stock not tracked')}</small></span><span>{formatMoney(product.selling_price)}</span></Link>}</SearchSection>}
        {allowed.bills && <SearchSection<Bill> name="Bills" query={bills}>{bill => <Link className="row" to={`/billing/${encodeURIComponent(bill.uuid)}`} state={{ from: pathname }}><span><strong>{bill.bill_number.replace(/^SHOP-LOCAL-local-/, 'INV-')}</strong><br /><small>{bill.document_type === 'credit_note' ? 'Credit note' : 'Bill'} · {bill.customer_name}</small></span><span>{formatMoney(bill.total_amount)}</span></Link>}</SearchSection>}
        {allowed.customers && <SearchSection<Customer> name="Parties" query={customers}>{customer => <Link className="row" to={`/parties/customer/${encodeURIComponent(customer.uuid)}`} state={{ from: pathname }}><span><strong>{customer.name}</strong><br /><small>Customer{customer.phone ? ` · ${customer.phone}` : ''}</small></span><span>Balance due {formatMoney(customer.due)}</span></Link>}</SearchSection>}
      </>}
    </section>}
  </div>
}

function SearchSection<T extends { uuid: string }>({ name, query, children }: { name: string; query: SearchQuery<T>; children: (item: T) => ReactNode }) {
  return <section aria-label={`${name} search results`}>
    <h3>{name}</h3>
    {query.isPending || query.isFetching ? <Loading label={`Searching ${name.toLowerCase()}…`} /> : query.error ? <Alert>{name} search could not be loaded. {describeError(query.error)} <button type="button" className="link" onClick={() => void query.refetch()}>Retry {name.toLowerCase()} search</button></Alert> : !query.data?.items.length ? <p className="muted">No {name.toLowerCase()} match.</p> : <ul className="plain">{query.data.items.map(item => <li key={item.uuid}>{children(item)}</li>)}</ul>}
  </section>
}
