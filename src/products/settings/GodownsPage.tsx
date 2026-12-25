import { useConfirm } from '../../components/ui/confirmContext'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Modal } from '../../components/ui/Modal'
import { ErrorState } from '../../components/ui/states'
import { Alert, Card, Field, Loading } from '../../components/ui/ui'
import { Badge, Button, PageHeader } from '../../components/ui/workspace'
import { useAction } from '../../components/useAction'
import { can } from '../../permissions'
import { useShop } from '../../shops/context'
import { addGodown, deleteGodown, makeDefaultGodown, renameGodown, useGodownMutation, useGodowns, type Godown } from '../queries'
import './settings.css'

type Ask = { title: string; initial: string; done: (name: string) => Promise<unknown> }

/** The shop's godowns: add, rename, make default, delete (empty ones), as on the phone. */
export function GodownsPage() {
  const { current } = useShop()
  const canEdit = can(current, 'products.edit')
  const godowns = useGodowns()
  const add = useGodownMutation(addGodown)
  const rename = useGodownMutation(renameGodown)
  const makeDefault = useGodownMutation(makeDefaultGodown)
  const remove = useGodownMutation(deleteGodown)
  const action = useAction()
  const [ask, setAsk] = useState<Ask | null>(null)

  const confirm = useConfirm()
  async function confirmDelete(g: Godown) {
    if (!await confirm({ title: 'Delete this godown?', body: `“${g.name}” must have no stock left.`, action: 'Delete' })) return
    void action.run(() => remove.mutateAsync(g.uuid))
  }

  return <div className="item-settings">
    <p className="crumbs"><Link to="/products">Items</Link> / <Link to="/products/settings">Item settings</Link></p>
    <PageHeader title="Godowns" actions={canEdit && <Button variant="primary" disabled={action.busy} onClick={() => setAsk({ title: 'Add godown', initial: '', done: name => add.mutateAsync(name) })}>Add godown</Button>} />
    <p className="muted">Stock is tracked per godown. Sales, purchases and imports use the default godown; move stock between godowns from an item.</p>
    {godowns.isPending && <Loading />}
    {godowns.error && <ErrorState error={godowns.error} onRetry={() => void godowns.refetch()} />}
    {action.error && <Alert>{action.error}</Alert>}
    {godowns.data && <Card>
      {godowns.data.length === 0
        ? <p className="muted">No godowns yet. The owner or an admin opening this page adds the first one.</p>
        : <ul className="item-settings-list" aria-label="Godowns">{godowns.data.map(g => <li key={g.uuid}>
          <span><span className="item-setting-title">{g.name} {g.is_default && <Badge tone="accent">Default</Badge>}</span>{g.is_default && <small className="muted">Sales and purchases use this</small>}</span>
          {canEdit && <span className="row-actions">
            <button type="button" className="link" disabled={action.busy} aria-label={`Rename ${g.name}`} onClick={() => setAsk({ title: 'Rename godown', initial: g.name, done: name => (name === g.name ? Promise.resolve() : rename.mutateAsync({ id: g.uuid, name })) })}>Rename</button>
            {!g.is_default && <>
              <button type="button" className="link" disabled={action.busy} aria-label={`Make ${g.name} the default`} onClick={() => void action.run(() => makeDefault.mutateAsync(g.uuid))}>Make default</button>
              <button type="button" className="link danger" disabled={action.busy} aria-label={`Delete ${g.name}`} onClick={() => confirmDelete(g)}>Delete</button>
            </>}
          </span>}
        </li>)}</ul>}
    </Card>}
    {ask && <GodownNameDialog ask={ask} onClose={() => setAsk(null)} />}
  </div>
}

function GodownNameDialog({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [name, setName] = useState(ask.initial)
  const [problem, setProblem] = useState<string | null>(null)
  const { busy, error, run } = useAction()
  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = name.trim()
    if (!value) { setProblem('Enter a name'); return }
    if (await run(async () => { await ask.done(value); return true })) onClose()
  }
  return <Modal title={ask.title} onClose={onClose} canClose={!busy}>
    <form onSubmit={e => void submit(e)} noValidate>
      {error && <Alert>{error}</Alert>}
      <Field label="Godown name" autoFocus maxLength={100} placeholder="Ex: Back store" value={name} onChange={e => { setName(e.target.value); setProblem(null) }} error={problem ?? undefined} />
      <div className="actions"><Button disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
  </Modal>
}
