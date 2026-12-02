import { useState } from 'react'
import { Alert, Loading } from '../../../components/ui/ui'
import { describeError } from '../../../components/useAction'
import { useBillingQuery, type BillDetail, type BillPage, type InvoiceSettings } from '../../queries'
import type { Paper } from '../InvoiceDocument'
import { InvoicePages } from '../InvoicePages'
import { PaperSheet } from '../PaperSheet'
import { Segmented } from './rows'

/** The real invoice for the draft settings: the sample bill, or the latest saved bill. */
export function PreviewPanel({ settings, paper, sample }: { settings: InvoiceSettings; paper: Paper; sample: BillDetail }) {
  const [source, setSource] = useState<'sample' | 'latest'>('sample')
  const list = useBillingQuery<BillPage>('bills', 'bills?limit=1&cursor=0&cancelled=false', source === 'latest')
  const latestId = list.data?.items[0]?.uuid
  const latest = useBillingQuery<BillDetail>('bill', `bills/${encodeURIComponent(latestId ?? '')}`, source === 'latest' && !!latestId)
  const bill = source === 'latest' && latest.data ? latest.data : sample
  const loading = source === 'latest' && (list.isPending || (!!latestId && latest.isPending))
  const failed = source === 'latest' && (list.error || latest.error)
  return <aside className="settings-preview" aria-label="Invoice preview">
    <div className="settings-preview-head">
      <strong>Preview</strong>
      <Segmented label="Preview bill" hideLabel name="preview-source" value={source} onChange={setSource} options={[{ value: 'sample', label: 'Sample bill' }, { value: 'latest', label: 'Latest bill' }]} />
    </div>
    {loading && <Loading label="Loading your latest bill…" />}
    {failed && <div className="settings-preview-note"><Alert>{describeError(list.error ?? latest.error)} Showing the sample bill.</Alert></div>}
    {source === 'latest' && list.data && !latestId && <p className="muted settings-preview-note">No bills yet. Showing the sample bill.</p>}
    <PaperSheet paper={paper}><InvoicePages detail={bill} settings={settings} paper={paper} /></PaperSheet>
  </aside>
}
