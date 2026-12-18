import { useEffect, useState } from 'react'
import { Link, Outlet, useNavigate } from 'react-router'
import { subscribeUpgradeNeeded } from '../api/shopAccessEvents'
import { Alert } from '../components/ui/ui'
import { Modal } from '../components/ui/Modal'
import { Button, PageHeader } from '../components/ui/workspace'
import { buttonClass } from '../components/ui/buttonClass'
import { useShopAccess } from './context'

/** How often the free plan's upgrade card comes back while the web is open. */
export const UPGRADE_NUDGE_MS = 60_000

const UPGRADE_PATH = '/request-premium'

/** Free plan: a line above every page saying the web is view-only. */
export function ReadOnlyBanner() {
  const { readOnly } = useShopAccess()
  if (!readOnly) return null
  return (
    <div className="read-only-banner" role="status">
      <strong>Free plan: view only.</strong> You can see your shop here; changes are made on your phone.{' '}
      <Link to={UPGRADE_PATH}>Upgrade to Premium</Link> to edit on the web.
    </div>
  )
}

/**
 * Free plan: the upgrade card. It opens every minute while the web is open, and
 * at once when the server refuses a change (the web is read-only until Premium).
 */
export function UpgradeNudge() {
  const { readOnly } = useShopAccess()
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  useEffect(() => {
    if (!readOnly) return
    const timer = setInterval(() => setOpen(true), UPGRADE_NUDGE_MS)
    const stop = subscribeUpgradeNeeded(() => setOpen(true))
    return () => { clearInterval(timer); stop() }
  }, [readOnly])
  if (!readOnly || !open) return null
  return (
    <Modal title="Upgrade to Premium" onClose={() => setOpen(false)}>
      <div>
        <p>On the free plan the web is <strong>view only</strong>, and the cloud keeps 100 items and 500 bills per business. You can sign in on one phone at a time. Free accounts need an internet check every 24 hours.</p>
        <p>Premium lets you create and edit on the web, use more phones and staff, and back up everything.</p>
        <div className="actions">
          <Button onClick={() => setOpen(false)}>Not now</Button>
          <Button variant="primary" onClick={() => { setOpen(false); navigate(UPGRADE_PATH) }}>Upgrade to Premium</Button>
        </div>
      </div>
    </Modal>
  )
}

/** Pages that only create things (a new bill, a new purchase) close on the free plan. */
export function RequireWritable() {
  const { readOnly } = useShopAccess()
  if (!readOnly) return <Outlet />
  return (
    <div>
      <PageHeader title="View only on the free plan" />
      <Alert kind="info">On the free plan the web shows your shop but cannot change it. Make this change on your phone, or upgrade to Premium to work here.</Alert>
      <p><Link className={buttonClass('primary')} to={UPGRADE_PATH}>Upgrade to Premium</Link> <Link className={buttonClass('secondary')} to="/">Back to dashboard</Link></p>
    </div>
  )
}
