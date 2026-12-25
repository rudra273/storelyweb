import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Modal } from '../../components/ui/Modal'
import { ErrorState } from '../../components/ui/states'
import { Alert, Card, Field, Loading } from '../../components/ui/ui'
import { Badge, Button, PageHeader } from '../../components/ui/workspace'
import { useAction } from '../../components/useAction'
import { taxLabel } from '../../lib/tax'
import { useItemSettings, type ItemSettings } from '../../parties/queries'
import { can } from '../../permissions'
import { useShop } from '../../shops/context'
import { Labels } from '../components/Labels'
import { ListsManager } from '../components/ListsManager'
import { saveItemSettings, useCategories, type Category } from '../queries'
import './settings.css'

/** The phone's serial name field takes up to 24 characters. */
const SERIAL_LABEL_MAX = 24

const hasTaxDefault = (c: Category) => c.tax_type != null || c.gst_percent != null || (c.cess_percent != null && Number(c.cess_percent) > 0)

/** One switch with its explanation, read-only for staff. */
function SettingSwitch({ title, subtitle, checked, disabled, onChange }: { title: string; subtitle: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  return <li>
    <label className="check item-setting">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <span><span className="item-setting-title">{title}</span><small className="muted">{subtitle}</small></span>
    </label>
  </li>
}

function SettingRow({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return <li><span><span className="item-setting-title">{title}</span>{subtitle && <small className="muted">{subtitle}</small>}</span><span className="row-actions">{children}</span></li>
}

/**
 * Shop-wide item settings, as on the phone: pricing and tracking switches, category GST, and
 * the item masters (godowns, labels, units). Every change is saved at once; owner / admin only.
 */
export function ItemSettingsPage() {
  const { current } = useShop()
  const shop = current?.shop_id ?? ''
  const canEdit = can(current, 'shop.settings')
  const canEditLists = can(current, 'products.edit')
  const settings = useItemSettings()
  const categories = useCategories()
  const client = useQueryClient()
  const action = useAction()
  const [dialog, setDialog] = useState<null | 'serial' | 'lists' | 'labels'>(null)
  const s = settings.data

  /** Shows the change straight away; if saving fails it flips back. */
  async function update(next: ItemSettings) {
    const key = ['item-settings', shop]
    const previous = client.getQueryData<ItemSettings>(key)
    client.setQueryData(key, next)
    const saved = await action.run(() => saveItemSettings(shop, next))
    client.setQueryData(key, saved ?? previous)
  }
  const off = !canEdit || action.busy

  return <div className="item-settings">
    <p className="crumbs"><Link to="/products">Items</Link></p>
    <PageHeader title="Item settings" />
    {settings.isPending && <Loading />}
    {settings.error && <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />}
    {action.error && <Alert>Could not save: {action.error}</Alert>}
    {!canEdit && s && <p className="muted">Only the owner or an admin can change these switches.</p>}
    {s && <>
      <Card title="Pricing">
        <ul className="item-settings-list">
          <SettingSwitch title="Wholesale price" subtitle="A separate price for bulk buyers" checked={s.wholesale_price} disabled={off} onChange={value => void update({ ...s, wholesale_price: value })} />
          <SettingSwitch title="Party-wise item price" subtitle="Remember a price for each customer" checked={s.party_wise_price} disabled={off} onChange={value => void update({ ...s, party_wise_price: value })} />
        </ul>
      </Card>
      <Card title="Tax">
        <ul className="item-settings-list">
          <SettingSwitch title="Category GST" subtitle="New items take the GST of their category" checked={s.category_gst} disabled={off} onChange={value => void update({ ...s, category_gst: value })} />
        </ul>
        {s.category_gst && <>
          {categories.isPending && <Loading />}
          {categories.error && <ErrorState error={categories.error} onRetry={() => void categories.refetch()} />}
          {categories.data?.length === 0 && <p className="muted">No categories yet. Add them from Categories &amp; units.</p>}
          {!!categories.data?.length && <ul className="item-settings-list nested" aria-label="Category GST">
            {categories.data.map(c => <li key={c.uuid}><span>{c.name}</span>{hasTaxDefault(c)
              ? <Badge>{taxLabel(c.tax_type ?? (c.gst_percent != null ? 'taxable' : null), c.gst_percent, c.cess_percent)}</Badge>
              : <span className="muted">Not set</span>}</li>)}
          </ul>}
          {canEditLists && <Button onClick={() => setDialog('lists')}>Edit category GST</Button>}
        </>}
      </Card>
      <Card title="Tracking">
        <ul className="item-settings-list">
          <SettingSwitch title={`${s.serial_label} tracking`} subtitle="Track each unit by its own number" checked={s.serial_tracking} disabled={off} onChange={value => void update({ ...s, serial_tracking: value })} />
          {s.serial_tracking && <>
            <SettingRow title="Name" subtitle="Ex: IMEI, Serial no., Chassis no.">
              <strong>{s.serial_label}</strong>
              {canEdit && <button type="button" className="link" disabled={action.busy} onClick={() => setDialog('serial')}>Rename</button>}
            </SettingRow>
            <SettingSwitch title="Show on invoice" subtitle={`Print the ${s.serial_label} on bills`} checked={s.serial_on_invoice} disabled={off} onChange={value => void update({ ...s, serial_on_invoice: value })} />
          </>}
        </ul>
      </Card>
      <Card title="Manage">
        <ul className="item-settings-list">
          <SettingRow title="Godowns"><Link to="/products/godowns">Open</Link></SettingRow>
          <SettingRow title="Item labels"><button type="button" className="link" onClick={() => setDialog('labels')}>Open</button></SettingRow>
          {canEditLists && <SettingRow title="Units"><button type="button" className="link" onClick={() => setDialog('lists')}>Open</button></SettingRow>}
        </ul>
      </Card>
    </>}
    {dialog === 'serial' && s && <SerialLabelDialog initial={s.serial_label} onClose={() => setDialog(null)} onSave={label => { setDialog(null); if (label !== s.serial_label) void update({ ...s, serial_label: label }) }} />}
    {dialog === 'lists' && <ListsManager onClose={() => setDialog(null)} />}
    {dialog === 'labels' && <Labels scope={{ filter: { low_stock: false, no_code: false, out_of_stock: false } }} onClose={() => setDialog(null)} />}
  </div>
}

function SerialLabelDialog({ initial, onClose, onSave }: { initial: string; onClose: () => void; onSave: (label: string) => void }) {
  const [label, setLabel] = useState(initial)
  const [problem, setProblem] = useState<string | null>(null)
  function submit(e: FormEvent) {
    e.preventDefault()
    const value = label.trim()
    if (!value) { setProblem('Enter a name'); return }
    onSave(value)
  }
  return <Modal title="Rename" onClose={onClose}>
    <form onSubmit={submit} noValidate>
      <Field label="Name" autoFocus maxLength={SERIAL_LABEL_MAX} placeholder="Ex: IMEI" value={label} onChange={e => { setLabel(e.target.value); setProblem(null) }} error={problem ?? undefined} />
      <div className="actions"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></div>
    </form>
  </Modal>
}
