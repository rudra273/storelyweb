import { useState, type FormEvent } from 'react'
import { Modal } from '../../components/ui/Modal'
import { Alert } from '../../components/ui/ui'
import { Button } from '../../components/ui/workspace'
import { useAction } from '../../components/useAction'
import { isCess, taxLabel } from '../../lib/tax'
import { setBulkTax, useProductMutation, type BulkTaxInput, type Category } from '../queries'
import { TaxSelector } from './TaxSelector'
import { NO_TAX_CHOICE, type TaxValue } from './taxValue'

const itemCount = (n: number) => `${n.toLocaleString('en-IN')} item${n === 1 ? '' : 's'}`

/**
 * Set GST (and cess) on many items at once: the items picked in the list, or every item in a
 * category. Past invoices keep the tax they were sold with; only the items change.
 */
export function BulkTaxDialog({ ids, categories, initialCategory = '', onClose, onApplied }: {
  /** The picked items, or null when only a whole category can be chosen. */
  ids: string[] | null
  categories: Category[]
  initialCategory?: string
  onClose: () => void
  onApplied?: (updated: number) => void
}) {
  const apply = useProductMutation((s: string, input: BulkTaxInput) => setBulkTax(s, input))
  const { busy, error, run, setError } = useAction()
  const [scope, setScope] = useState<'selected' | 'category'>(ids?.length ? 'selected' : 'category')
  const [category, setCategory] = useState(initialCategory)
  const [tax, setTax] = useState<TaxValue>(NO_TAX_CHOICE)
  const [done, setDone] = useState<number | null>(null)
  const categoryName = categories.find(c => c.uuid === category)?.name
  const target = scope === 'selected' ? itemCount(ids?.length ?? 0) : categoryName ? `every item in ${categoryName}` : 'a category'

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (scope === 'category' && !category) { setError('Choose the category to change.'); return }
    if (!tax.taxType && !tax.gst) { setError('Choose a GST rate, None or Tax exempt.'); return }
    const untaxed = tax.taxType === 'none' || tax.taxType === 'exempt'
    if (!untaxed && tax.cess && !isCess(tax.cess)) { setError('Cess must be a number from 0 to 100.'); return }
    const body: BulkTaxInput = {
      ...(scope === 'selected' ? { ids: ids ?? [] } : { category_uuid: category }),
      tax_type: untaxed ? tax.taxType as 'none' | 'exempt' : 'taxable',
      gst_percent: untaxed ? '0' : tax.gst,
      cess_percent: untaxed ? '0' : tax.cess || '0',
    }
    const result = await run(() => apply.mutateAsync(body))
    if (result) { setDone(result.updated); onApplied?.(result.updated) }
  }

  return <Modal title="Set GST" onClose={onClose} canClose={!busy}>
    {done === null ? <form onSubmit={submit} noValidate aria-busy={busy}>
      <fieldset disabled={busy}>
        <fieldset className="radio-stack">
          <legend>Change</legend>
          <label className="check"><input type="radio" name="bulk-tax-scope" checked={scope === 'selected'} disabled={!ids?.length} onChange={() => setScope('selected')} />The {ids?.length ? itemCount(ids.length) : 'items'} you selected</label>
          <label className="check"><input type="radio" name="bulk-tax-scope" checked={scope === 'category'} onChange={() => setScope('category')} />Every item in a category</label>
        </fieldset>
        {!ids?.length && <p className="muted">To change only some items, tick them in the list (not “select all matching”) and choose Set GST.</p>}
        {scope === 'category' && <label>Category<select value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">Choose a category</option>
          {categories.map(c => <option key={c.uuid} value={c.uuid}>{c.name}{c.product_count ? ` (${itemCount(c.product_count)})` : ''}</option>)}
        </select></label>}
        <TaxSelector label="New GST" defaultLabel="Choose…" value={tax} onChange={next => { setTax(next); setError(null) }} />
        <p className="muted">Past invoices keep the tax they were sold with.</p>
      </fieldset>
      {error && <Alert>{error}</Alert>}
      <div className="actions"><Button onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : `Set ${tax.taxType || tax.gst ? taxLabel(tax.taxType || 'taxable', tax.gst, tax.cess) : 'GST'} on ${target}`}</Button></div>
    </form> : <div>
      <p role="status">{done === 0 ? 'No items were changed.' : `Tax updated on ${itemCount(done)}.`}</p>
      <div className="actions"><Button variant="primary" onClick={onClose}>Close</Button></div>
    </div>}
  </Modal>
}
