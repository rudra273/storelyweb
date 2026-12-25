import { useState } from 'react'
import { Link, Outlet, useLocation, useSearchParams } from 'react-router'
import { PageHeader } from '../components/ui/workspace'
import { keepPeriod, REPORTS } from './reportList'

export function ReportsLayout() {
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  // Each report puts its own Download and Print buttons here, beside the title.
  const [actions, setActions] = useState<HTMLElement | null>(null)
  const report = REPORTS.find(r => r.to === pathname.replace(/\/$/, ''))
  return (
    <div className="reports-page">
      {report && <nav className="crumbs no-print" aria-label="Breadcrumb"><Link className="back-link" to={{ pathname: '/reports', search: keepPeriod(params) }}>← All reports</Link></nav>}
      <PageHeader title={report?.label ?? 'Reports'} description={report?.about} actions={<div ref={setActions} className="report-actions no-print" />} />
      <Outlet context={actions} />
    </div>
  )
}
