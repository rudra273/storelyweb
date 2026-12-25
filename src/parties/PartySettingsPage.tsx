import { useConfirm } from '../components/ui/confirmContext'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Modal } from '../components/ui/Modal'
import { ErrorState } from '../components/ui/states'
import { Alert, Card, Field, Loading } from '../components/ui/ui'
import { Button, PageHeader } from '../components/ui/workspace'
import { useAction } from '../components/useAction'
import { useShop } from '../shops/context'
import { savePartySettings, usePartySettings, type PartySettings } from './queries'
import './parties.css'

const MAX_FIELDS = 5

type Ask = { title: string; hint: string; initial: string; taken: string[]; done: (name: string) => void }

/** Shop-wide party lists: categories and custom fields. Every change is saved at once. */
export function PartySettingsPage() {
  const shop = useShop().current?.shop_id ?? ''
  const settings = usePartySettings()
  const client = useQueryClient()
  const action = useAction()
  const confirm = useConfirm()
  const [ask, setAsk] = useState<Ask | null>(null)
  const s = settings.data
  async function save(next: PartySettings, renamed: Record<string, string> = {}) {
    const result = await action.run(() => savePartySettings(shop, { categories: next.categories, custom_fields: next.custom_fields, renamed_categories: renamed }))
    if (result) {
      client.setQueryData(['party-settings', shop], result)
      void client.invalidateQueries({ queryKey: ['customers', shop] })
      void client.invalidateQueries({ queryKey: ['suppliers', shop] })
    }
  }
  return <div className="party-settings">
    <p className="crumbs"><Link to="/parties">Parties</Link></p>
    <PageHeader title="Party settings" />
    {settings.isPending && <Loading />}
    {settings.error && <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />}
    {action.error && <Alert>{action.error}</Alert>}
    {s && <div className="settings-grid">
      <Card title="Party categories">
        <p className="muted">Group parties, then filter the list by group.</p>
        <ul className="party-settings-list">{s.categories.map(name => <li key={name}>
          <span>{name}</span>
          <span className="row-actions">
            <button className="link" disabled={action.busy} aria-label={`Rename ${name}`} onClick={() => setAsk({ title: 'Rename category', hint: 'Category name', initial: name, taken: s.categories.filter(c => c !== name), done: next => { if (next !== name) void save({ ...s, categories: s.categories.map(c => (c === name ? next : c)) }, { [name]: next }) } })}>Rename</button>
            <button className="link danger" disabled={action.busy} aria-label={`Delete ${name}`} onClick={async () => { if (await confirm({ title: `Delete “${name}”?`, body: 'Parties in this category stay, with no category.', action: 'Delete' })) void save({ ...s, categories: s.categories.filter(c => c !== name) }) }}>Delete</button>
          </span>
        </li>)}</ul>
        <Button disabled={action.busy} onClick={() => setAsk({ title: 'New category', hint: 'Ex: Retail, Wholesale, Route A', initial: '', taken: s.categories, done: name => void save({ ...s, categories: [...s.categories, name] }) })}>Add category</Button>
      </Card>
      <Card title="Custom fields">
        <p className="muted">Extra details to fill in for each party, up to {MAX_FIELDS}.</p>
        <ul className="party-settings-list">{s.custom_fields.map(field => <li key={field.id ?? field.name}>
          <span>{field.name}</span>
          <span className="row-actions">
            <button className="link" disabled={action.busy} aria-label={`Rename ${field.name}`} onClick={() => setAsk({ title: 'Rename field', hint: 'Field name', initial: field.name, taken: s.custom_fields.filter(f => f.id !== field.id).map(f => f.name), done: next => { if (next !== field.name) void save({ ...s, custom_fields: s.custom_fields.map(f => (f.id === field.id ? { ...f, name: next } : f)) }) } })}>Rename</button>
            <button className="link danger" disabled={action.busy} aria-label={`Delete ${field.name}`} onClick={() => void save({ ...s, custom_fields: s.custom_fields.filter(f => f.id !== field.id) })}>Delete</button>
          </span>
        </li>)}</ul>
        {s.custom_fields.length < MAX_FIELDS && <Button disabled={action.busy} onClick={() => setAsk({ title: 'New custom field', hint: 'Ex: Aadhaar no., Route, Birthday', initial: '', taken: s.custom_fields.map(f => f.name), done: name => void save({ ...s, custom_fields: [...s.custom_fields, { name }] }) })}>Add custom field</Button>}
      </Card>
    </div>}
    {ask && <NameDialog ask={ask} onClose={() => setAsk(null)} />}
  </div>
}

function NameDialog({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [name, setName] = useState(ask.initial)
  const [problem, setProblem] = useState<string | null>(null)
  function submit(e: FormEvent) {
    e.preventDefault()
    const value = name.trim()
    if (!value) { setProblem('Enter a name'); return }
    if (ask.taken.some(t => t.toLowerCase() === value.toLowerCase())) { setProblem('That name is already used'); return }
    ask.done(value)
    onClose()
  }
  return <Modal title={ask.title} onClose={onClose}>
    <form onSubmit={submit} noValidate>
      <Field label="Name" autoFocus maxLength={60} placeholder={ask.hint} value={name} onChange={e => { setName(e.target.value); setProblem(null) }} error={problem ?? undefined} />
      <div className="actions"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></div>
    </form>
  </Modal>
}
