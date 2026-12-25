import { useState } from 'react'
import { Link } from 'react-router'
import { NavIcon } from '../../components/layout/NavIcon'
import { day as dayText, paymentMethod } from '../../components/labels'
import { ErrorState, Skeleton } from '../../components/ui/states'
import { formatMoney } from '../../lib/money'
import { localDay, rangeFor, today } from '../../reports/periods'
import { useReport, type Kpis } from '../../reports/queries'

const SPANS = [['today', 'Today'], ['week', '7 days'], ['month', 'Month']] as const
type Span = typeof SPANS[number][0]
const ARROW = { up: '↑', down: '↓', flat: '→' } as const

/** The yellow sales card. Every figure is the server's; only bar heights and widths are worked out here. */
export function SalesHero() {
  const [span, setSpan] = useState<Span>('today')
  const query = useReport<Kpis>('kpis', rangeFor(span)!)
  const week = rangeFor('week')!
  const bars = useReport<Kpis>('kpis', week)
  const k = query.data
  const change = k?.comparisons?.revenue
  const retry = () => void query.refetch()
  return <section className="hero" aria-label="Sales">
    <div className="hero-top">
      <div className={query.isPlaceholderData ? 'refreshing' : undefined} aria-busy={query.isFetching}>
        <h2>Sales</h2>
        {k ? <>
          <Link className="hero-amount" to={`/billing?from=${rangeFor(span)!.from}&to=${rangeFor(span)!.to}`}>{formatMoney(k.revenue)}</Link>
          <p className="hero-note"><span>{k.invoices} bill{k.invoices === 1 ? '' : 's'}</span>{change && <span className="hero-change"><span aria-hidden="true">{ARROW[change.direction]}</span> {change.text}</span>}</p>
        </> : !query.error && <div role="status" aria-label="Loading sales…"><Skeleton className="hero-skeleton" /></div>}
      </div>
      <div className="hero-side">
        <div className="hero-spans" role="group" aria-label="Period">{SPANS.map(([value, label]) =>
          <button key={value} type="button" aria-pressed={span === value} onClick={() => setSpan(value)}>{label}</button>)}</div>
        {bars.data && <WeekBars from={week.from} daily={bars.data.daily} />}
      </div>
    </div>
    <div className="hero-panel">
      {!!query.error && <ErrorState error={query.error} onRetry={retry} retryLabel="Retry sales" />}
      {k ? <>
        <Link className="hero-row" to={span === 'today' ? `/reports/day-book?day=${today()}` : `/reports?p=${span}`}><span>Money received</span><strong className="hero-received">{formatMoney(k.collected)}</strong></Link>
        <PaymentSplit methods={k.by_payment_method} />
        <Link className="hero-row" to="/parties?type=customer"><span>To collect <strong className={k.unpaid_count ? 'bad' : undefined}>{formatMoney(k.unpaid_total)}</strong></span><small>{k.unpaid_count} unpaid bill{k.unpaid_count === 1 ? '' : 's'} · all time</small><NavIcon name="expand" /></Link>
      </> : !query.error && <Skeleton className="hero-panel-skeleton" />}
    </div>
  </section>
}

function PaymentSplit({ methods }: { methods: Kpis['by_payment_method'] }) {
  const shown = methods.filter(m => Number(m.total) > 0)
  if (!methods.length) return null
  return <>
    <div className="split-bar" aria-hidden="true">{shown.map((m, i) => <i key={m.method} className={`split-${i % 4}`} style={{ flexGrow: Number(m.total) }} />)}</div>
    <ul className="split-key plain">{methods.map(m => <li key={m.method}><i aria-hidden="true" className={`split-${shown.indexOf(m) % 4}`} />{paymentMethod(m.method)} {formatMoney(m.total)}</li>)}</ul>
  </>
}

/** Sales for the last seven days. A day the server leaves out had no bills. */
function WeekBars({ from, daily }: { from: string; daily: Kpis['daily'] }) {
  const [y, m, d] = from.split('-').map(Number) as [number, number, number]
  const days = Array.from({ length: 7 }, (_, i) => localDay(new Date(y, m - 1, d + i)))
    .map(key => ({ key, revenue: daily.find(point => point.day.slice(0, 10) === key)?.revenue ?? '0' }))
  const top = Math.max(...days.map(x => Number(x.revenue)), 1)
  return <div className="hero-bars" role="img" aria-label={`Sales in the last 7 days. ${days.map(x => `${dayText(x.key)}: ${formatMoney(x.revenue)}`).join(', ')}`}>
    {days.map(x => <i key={x.key} title={`${dayText(x.key)}: ${formatMoney(x.revenue)}`} style={{ height: `${Math.max(6, Number(x.revenue) / top * 100)}%` }} />)}
  </div>
}
