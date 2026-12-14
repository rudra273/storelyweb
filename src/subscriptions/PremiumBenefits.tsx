import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { buttonClass } from '../components/ui/buttonClass'

const REQUEST_PREMIUM_PATH = '/request-premium'

/** What Premium unlocks; the same list the phone shows on Store. */
function premiumBenefits(limit: number): string[] {
  return [
    `Multiple businesses, up to ${limit}`,
    'Unlimited cloud sync, no 100 item or 500 bill limit',
    'Add staff who sign in on their own phones',
    'Use your business on more phones',
    'Add and edit from the web app',
    'And more Premium features as they arrive',
  ]
}

export function PremiumBenefitList({ limit }: { limit: number }) {
  return <ul className="premium-benefits" aria-label="What Premium unlocks">
    {premiumBenefits(limit).map(text => <li key={text}>{text}</li>)}
  </ul>
}

/** Free accounts: what Premium unlocks, with a way to request it. */
export function PremiumUpgradeCard({ limit, title = 'Upgrade to Premium', children, action = true }: { limit: number; title?: string; children?: ReactNode; action?: boolean }) {
  return <section className="card premium-upgrade" aria-labelledby="premium-upgrade-title">
    <h2 id="premium-upgrade-title">{title}</h2>
    <p>{children ?? 'One plan for your account and all your businesses.'}</p>
    <PremiumBenefitList limit={limit} />
    {action && <p><Link className={buttonClass('primary')} to={REQUEST_PREMIUM_PATH}>Upgrade to Premium</Link></p>}
  </section>
}
