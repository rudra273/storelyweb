import { useRef, useState, type FormEvent } from 'react'
import { api } from '../../api/client'
import { Button } from '../../components/ui/workspace'
import { Modal } from '../../components/ui/Modal'
import { Alert, Field } from '../../components/ui/ui'
import { useAction } from '../../components/useAction'
import { useProductMutation, type Category, type Unit } from '../queries'
import { categoryTaxBody } from './categoryTax'
import { TaxSelector } from './TaxSelector'
import { NO_TAX_CHOICE, type TaxValue } from './taxValue'

/** Add a category without leaving the item form. Tax and HSN are optional: when set, a new
 * item in the category starts with them (and can still change them). */
export function CategoryEditor({ onClose, onSaved }: { onClose: () => void; onSaved: (category: Category) => void }) {
  const sending = useRef(false)
  const save = useProductMutation((shop: string, body: Record<string, unknown>) => api.post<Category>(`/v1/shops/${shop}/categories`, body))
  const { busy, error, run, setError } = useAction()
  const [form, setForm] = useState({ name: '', hsn: '' })
  const [tax, setTax] = useState<TaxValue>(NO_TAX_CHOICE)
  const close = () => { if (!sending.current) onClose() }
  async function submit(event: FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (sending.current) return
    if (!form.name.trim()) { setError('Enter a category name.'); return }
    const cessProblem = categoryTaxBody(tax).problem
    if (cessProblem) { setError(cessProblem); return }
    sending.current = true
    try {
      const { problem: _problem, ...taxFields } = categoryTaxBody(tax)
      const saved = await run(() => save.mutateAsync({ name: form.name.trim(), ...taxFields, hsn_code: form.hsn.trim() || null }))
      if (saved) onSaved(saved)
    } finally { sending.current = false }
  }
  return <Modal title="New category" onClose={close} canClose={!busy}>
    <form onSubmit={submit} noValidate aria-busy={busy}>
      <fieldset disabled={busy}>
        <Field label="Category name" required autoFocus maxLength={100} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
        <TaxSelector label="Default GST (optional)" defaultLabel="No default" value={tax} onChange={setTax} />
        <small className="hint">New items in this category start with this tax. Each item can still change it.</small>
        <Field label="HSN / SAC code (optional)" maxLength={20} value={form.hsn} onChange={e => setForm({ ...form, hsn: e.target.value })} />
      </fieldset>
      {error && <Alert>{error}</Alert>}
      <div className="actions"><Button disabled={busy} onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Add category'}</Button></div>
    </form>
  </Modal>
}

export function UnitEditor({ onClose, onSaved }: { onClose: () => void; onSaved: (unit: Unit) => void }) {
  const sending = useRef(false)
  const save = useProductMutation((shop: string, name: string) => api.post<Unit>(`/v1/shops/${shop}/units`, { name }))
  const { busy, error, run, setError } = useAction()
  const [name, setName] = useState('')
  const close = () => { if (!sending.current) onClose() }
  async function submit(event: FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (sending.current) return
    if (!name.trim()) { setError('Enter a unit name, like pcs or kg.'); return }
    sending.current = true
    try {
      const saved = await run(() => save.mutateAsync(name.trim()))
      if (saved) onSaved(saved)
    } finally { sending.current = false }
  }
  return <Modal title="New unit" onClose={close} canClose={!busy}>
    <form onSubmit={submit} noValidate aria-busy={busy}>
      <fieldset disabled={busy}>
        <Field label="Unit name" required autoFocus maxLength={30} value={name} onChange={e => setName(e.target.value)} hint="For example: pcs, kg, box." />
      </fieldset>
      {error && <Alert>{error}</Alert>}
      <div className="actions"><Button disabled={busy} onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Add unit'}</Button></div>
    </form>
  </Modal>
}
