import { Link } from 'react-router'
import { useAssistOffers } from '../../assist/access'
import { AiMark } from '../../assist/AiMark'
import { useBillingQuery, type BillPage } from '../../billing/queries'
import { NavIcon } from '../../components/layout/NavIcon'
import { Picture, type PictureName } from '../../components/ui/pictures'
import { Alert, Loading } from '../../components/ui/ui'
import { billCopy } from '../../lib/billCopy'
import { can, type Capability } from '../../permissions'
import { useProducts } from '../../products/queries'
import { useShop } from '../../shops/context'
import { useShopAccess } from '../../subscriptions/context'
import { LatestBills } from './LatestBills'
import { NeedsAction } from './NeedsAction'
import { SalesHero } from './SalesHero'

const TILES: { to: string; label: string; picture: PictureName; needs: Capability; writes?: boolean }[] = [
  { to: '/billing', label: 'Bills', picture: 'bills', needs: 'billing.view' },
  { to: '/purchases', label: 'Purchases', picture: 'purchases', needs: 'purchases.manage' },
  { to: '/expenses', label: 'Expenses', picture: 'expenses', needs: 'expenses.view' },
  { to: '/reports/day-book', label: 'Day book', picture: 'day-book', needs: 'reports.view' },
  { to: '/reports', label: 'Reports', picture: 'reports', needs: 'reports.view' },
  { to: '/products/settings', label: 'Labels', picture: 'labels', needs: 'products.edit' },
  { to: '/products?new=1', label: 'Add item', picture: 'add-item', needs: 'products.edit', writes: true },
]

export function Home() {
  const { current } = useShop()
  const { readOnly } = useShopAccess()
  const offers = useAssistOffers()
  const reports = can(current, 'reports.view')
  const tiles = TILES.filter(tile => can(current, tile.needs) && !(tile.writes && readOnly))
  return (
    <div className="home-page">
      <h1 className="sr-only">{billCopy.dashboard}</h1>
      {!readOnly && can(current, 'shop.settings') && <GettingStarted />}
      {(reports || offers.biller) && <div className={reports ? 'home-top' : undefined}>
        {reports && <SalesHero />}
        <div className="home-side">
          {offers.biller && <BillerRow />}
          <NeedsAction />
        </div>
      </div>}
      {tiles.length > 0 && <nav aria-label="Shortcuts"><ul className="plain home-tiles">
        {tiles.map(tile => <li key={tile.label}><Link to={tile.to}><Picture name={tile.picture} size={48} />{tile.label}</Link></li>)}
      </ul></nav>}
      {offers.listed && <Link className="ai-banner" to="/assist">
        <span><small><AiMark size={18} /> Storely Analyst</small><strong>Ask about your shop</strong><span className="ai-banner-go">“Who owes me money?” <NavIcon name="arrow" /></span></span>
        <Picture name="ask" size={104} />
      </Link>}
      {can(current, 'billing.view') && <LatestBills />}
    </div>
  )
}

/** Opens the bill by a full page load: the server allows the microphone only on that page's own address. */
function BillerRow() {
  return <Link className="biller-row-link" to="/billing/new" reloadDocument>
    <Picture name="biller" size={76} />
    <span className="biller-bubble"><strong>Speak, I’ll bill</strong><small>“Ramesh ke liye 2 aloo”</small></span>
    <span className="biller-mic"><NavIcon name="mic" /></span>
  </Link>
}

/** A saved bill, including a voided original, completes the first-invoice milestone. */
function GettingStarted() {
  const active = useBillingQuery<BillPage>('bills', 'bills?kind=invoice&cancelled=false&limit=1')
  const hasInvoice = (page: BillPage | undefined) => page?.items.some(bill => bill.document_type === 'invoice') ?? false
  const completed = hasInvoice(active.data)
  // The existing API exposes active and voided records separately.
  const cancelled = useBillingQuery<BillPage>('bills', 'bills?kind=invoice&cancelled=true&limit=1', !!active.data && !completed && !active.error && !active.isFetching)
  if (completed || hasInvoice(cancelled.data)) return null
  if (active.error || cancelled.error) return <section className="card" aria-label="Setup progress"><Alert>Could not check your first-bill progress. <button type="button" className="link" onClick={() => { void active.refetch(); if (active.data) void cancelled.refetch() }}>Retry setup progress</button></Alert></section>
  if (active.isPending || active.isFetching || cancelled.isPending || cancelled.isFetching) return <section className="card" aria-label="Setup progress"><Loading label="Checking first-bill progress…" /></section>
  return <FirstInvoiceSteps />
}

function FirstInvoiceSteps() {
  const products = useProducts({ q: '', category: '', low: false, expiring: false, noCode: false, out: false, sort: 'name', dir: 'asc', page: 0 })
  if (products.error) return <section className="card" aria-label="Setup progress"><Alert>Could not check your catalog. <button type="button" className="link" onClick={() => void products.refetch()}>Retry setup progress</button></Alert></section>
  if (products.isPending || !products.data) return <section className="card" aria-label="Setup progress"><Loading label="Checking your catalog…" /></section>
  const hasProducts = products.data.items.length > 0
  return <section className="card getting-started" aria-labelledby="start-heading">
    <h2 id="start-heading">Get your shop ready</h2>
    <p className="muted">{hasProducts ? 'Your catalog has items. Check stock and record your first bill.' : 'Start with an item and its selling price. Enter actual opening stock for tracked products, or receive stock before selling.'}</p>
    <p><Link className="button primary" to={hasProducts ? '/billing/new' : '/products?new=1'}>{hasProducts ? 'Create your first bill' : 'Add your first item'}</Link></p>
        <ol>
      <li><Link to="/settings?tab=shop"><strong>Shop identity</strong><span>Name, address, phone and GSTIN, as they print on bills.</span></Link></li>
      <li><Link to="/settings?tab=pricing"><strong>Tax configuration</strong><span>Regular GST, composition or not registered, and default rates.</span></Link></li>
      <li><Link to="/settings?tab=printing"><strong>Bill and printing</strong><span>Choose A4, A5 or a receipt roll and preview the layout.</span></Link></li>
    </ol>
  </section>
}
