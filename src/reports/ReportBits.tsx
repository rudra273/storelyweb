import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useOutletContext } from 'react-router'
import { dayRange } from '../components/labels'
import { Segmented } from '../components/ui/filters'
import { Alert } from '../components/ui/ui'
import { ActionMenu, Button } from '../components/ui/workspace'
import { describeError } from '../components/useAction'
import { PRESETS, type Preset } from './periods'
import type { Period } from './usePeriod'

export function PeriodPicker({ period }: { period: Period }) {
  return (
    <div className="period no-print">
      <Segmented label="Period" options={PRESETS.map(p => [p.value, p.label] as const)} value={period.preset} onChange={v => period.set(v as Preset)} />
      {period.preset === 'custom' && (
        <>
          <div className="field">
            <label htmlFor="from">From</label>
            <input id="from" type="date" value={period.from} max={period.to} onChange={(e) => period.set('custom', e.target.value, period.to)} />
          </div>
          <div className="field">
            <label htmlFor="to">To</label>
            <input id="to" type="date" value={period.to} min={period.from} onChange={(e) => period.set('custom', period.from, e.target.value)} />
          </div>
        </>
      )}
      <p className="muted period-text">
        {dayRange(period.from, period.to)}
      </p>
    </div>
  )
}

/** Shown beside the page title: download as CSV or Excel, or print the page (the browser can save a print as PDF). */
export function DownloadBar({ save, excelOnly = false }: { save: (format: 'csv' | 'xlsx') => Promise<void>; excelOnly?: boolean }) {
  const slot = useOutletContext<HTMLElement | null>()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function go(format: 'csv' | 'xlsx') {
    setBusy(true)
    setError(null)
    try {
      await save(format)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setBusy(false)
    }
  }
  const buttons = <>
    <ActionMenu label={busy ? 'Preparing…' : 'Download'}>
      {!excelOnly && <Button disabled={busy} onClick={() => void go('csv')}>Download CSV</Button>}
      <Button disabled={busy} onClick={() => void go('xlsx')}>Download Excel</Button>
    </ActionMenu>
    <Button title="Your browser can also save the print as a PDF" onClick={() => window.print()}>Print</Button>
  </>
  return <>
    {slot && createPortal(buttons, slot)}
    {error && <div className="no-print"><Alert>{error}</Alert></div>}
  </>
}

export { Kpi as Tile } from '../components/ui/Kpi'
