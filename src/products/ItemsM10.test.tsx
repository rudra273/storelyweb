import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp, type Route } from '../test-utils'

afterEach(() => vi.unstubAllGlobals())

const SHOP = ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }])
const DRINKS = { uuid: 'c2', name: 'Drinks', hsn_code: null, gst_percent: '28', tax_type: 'taxable', cess_percent: '12', product_count: 3 }
const MILK = { uuid: 'c3', name: 'Dairy', hsn_code: null, gst_percent: '0', tax_type: 'exempt', cess_percent: '0', product_count: 0 }
const GRAINS = { uuid: 'c1', name: 'Grains', hsn_code: null, gst_percent: null, tax_type: null, cess_percent: null, product_count: 1 }
const RICE = {
  uuid: 'p1', name: 'Basmati Rice', product_code: 'R1', barcode: '8901', hsn_code: null, category_uuid: 'c1', category_name: 'Grains', unit_uuid: null, unit_name: null,
  selling_price: '25.5', mrp_price: null, gst_percent: null, tax_type: 'taxable', cess_percent: '0', item_type: 'product', quantity: '50', track_stock: true,
  reorder_level: '10', low_stock: false, next_expiry: null, updated_at: '2026-10-01T00:00:10Z', price_mode: 'fixed', purchase_price: '18', overhead_cost: null, profit_margin_percent: null, supplier_uuid: null,
}
const saved = { product: { ...RICE, uuid: 'p9', name: 'Tea' }, movements: [] }

function setup(extra: Route[] = []) {
  return fakeApi([
    ...SIGNED_IN, SHOP,
    ok('GET', '/v1/shops/s1/categories', [GRAINS, DRINKS, MILK]),
    ok('GET', '/v1/shops/s1/units', []),
    ok('GET', '/v1/shops/s1/suppliers', []),
    ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [RICE], total: 1, next_cursor: null }),
    ok('GET', /^\/v1\/shops\/s1\/products\/stock-summary$/, { low: 0, out: 0, expiring: 0, no_code: 0 }),
    ok('POST', '/v1/shops/s1/products', saved),
    ok('GET', '/v1/shops/s1/products/p9', saved),
    ...extra,
  ])
}

async function openForm() {
  renderApp('/products')
  await userEvent.click(await screen.findByRole('button', { name: 'Add item' }))
  return screen.findByRole('dialog', { name: 'Add item' })
}

test('Create item opens as a spacious dedicated view with the quick fields first', async () => {
  setup()
  const form = await openForm()
  expect(form).toHaveClass('full')
  for (const label of ['Item name', 'Product', 'Service', 'Category', 'Selling price (₹)', 'GST rate', 'Item code / Barcode']) {
    expect(within(form).getByLabelText(label)).toBeInTheDocument()
  }
  expect(within(form).getByText(/^More details:/, { selector: 'summary' })).toBeInTheDocument()
})

test('a service hides the stock fields, labels the code SAC and is saved as non-stock', async () => {
  const calls = setup()
  const form = await openForm()
  expect(within(form).getByLabelText('Opening stock')).toBeInTheDocument()
  expect(within(form).getByLabelText('Low-stock alert at')).toBeInTheDocument()
  expect(within(form).getByLabelText('HSN code')).toBeInTheDocument()
  await userEvent.click(within(form).getByLabelText('Service'))
  expect(within(form).queryByLabelText('Opening stock')).not.toBeInTheDocument()
  expect(within(form).queryByLabelText('Low-stock alert at')).not.toBeInTheDocument()
  expect(within(form).queryByLabelText('Track stock for this item')).not.toBeInTheDocument()
  expect(within(form).queryByLabelText('HSN code')).not.toBeInTheDocument()
  expect(within(form).getByLabelText('SAC code')).toBeInTheDocument()
  await userEvent.type(within(form).getByLabelText('Item name'), 'Repair')
  await userEvent.type(within(form).getByLabelText('Selling price (₹)'), '300')
  await userEvent.type(within(form).getByLabelText('SAC code'), '998719')
  await userEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.path === '/v1/shops/s1/products')).toBe(true))
  const body = calls.find(c => c.method === 'POST' && c.path === '/v1/shops/s1/products')!.body as Record<string, unknown>
  expect(body).toMatchObject({ name: 'Repair', item_type: 'service', track_stock: false, reorder_level: null, hsn_code: '998719' })
  expect(body).not.toHaveProperty('opening_quantity')
})

test("picking a category fills in its GST and cess visibly, and the owner can override them", async () => {
  const calls = setup()
  const form = await openForm()
  await userEvent.selectOptions(within(form).getByLabelText('Category'), 'c2')
  expect(within(form).getByLabelText('GST rate')).toHaveValue('gst:28')
  expect(within(form).getByLabelText('Cess')).toHaveValue('12')
  expect(within(form).getByText('Tax filled from Drinks. Change it if this item is different.')).toBeInTheDocument()
  await userEvent.selectOptions(within(form).getByLabelText('GST rate'), 'gst:18')
  expect(within(form).queryByText(/Tax filled from/)).not.toBeInTheDocument()
  await userEvent.type(within(form).getByLabelText('Item name'), 'Cola')
  await userEvent.type(within(form).getByLabelText('Selling price (₹)'), '40')
  await userEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.path === '/v1/shops/s1/products')).toBe(true))
  expect(calls.find(c => c.method === 'POST' && c.path === '/v1/shops/s1/products')!.body).toMatchObject({ category_uuid: 'c2', tax_type: 'taxable', gst_percent: '18', cess_percent: '12' })
})

test('an exempt category makes a new item tax exempt, with no cess', async () => {
  setup()
  const form = await openForm()
  await userEvent.selectOptions(within(form).getByLabelText('Category'), 'c3')
  expect(within(form).getByLabelText('GST rate')).toHaveValue('exempt')
  expect(within(form).queryByLabelText('Cess')).not.toBeInTheDocument()
  expect(within(form).queryByRole('button', { name: '+ Cess' })).not.toBeInTheDocument()
})

test('a category without a default leaves the tax as it was', async () => {
  setup()
  const form = await openForm()
  await userEvent.selectOptions(within(form).getByLabelText('GST rate'), 'gst:5')
  await userEvent.selectOptions(within(form).getByLabelText('Category'), 'c1')
  expect(within(form).getByLabelText('GST rate')).toHaveValue('gst:5')
})

test('cess can be added from presets or a custom rate', async () => {
  const calls = setup()
  const form = await openForm()
  await userEvent.selectOptions(within(form).getByLabelText('GST rate'), 'gst:28')
  await userEvent.click(within(form).getByRole('button', { name: '+ Cess' }))
  await userEvent.selectOptions(within(form).getByLabelText('Cess'), 'custom')
  await userEvent.type(within(form).getByLabelText('Custom cess (%)'), '0')
  await userEvent.clear(within(form).getByLabelText('Custom cess (%)'))
  await userEvent.type(within(form).getByLabelText('Custom cess (%)'), '36')
  await userEvent.type(within(form).getByLabelText('Item name'), 'Cigarettes')
  await userEvent.type(within(form).getByLabelText('Selling price (₹)'), '20')
  await userEvent.click(within(form).getByRole('button', { name: 'Add item' }))
  await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.path === '/v1/shops/s1/products')).toBe(true))
  expect(calls.find(c => c.method === 'POST' && c.path === '/v1/shops/s1/products')!.body).toMatchObject({ tax_type: 'taxable', gst_percent: '28', cess_percent: '36' })
})

test('Generate fills a fresh code and asks before replacing one already typed', async () => {
  const calls = setup([ok('POST', '/v1/shops/s1/products/generate-code', { code: '2000000000015' })])
  const form = await openForm()
  const code = within(form).getByLabelText('Item code / Barcode')
  await userEvent.click(within(form).getByRole('button', { name: 'Generate' }))
  await waitFor(() => expect(code).toHaveValue('2000000000015'))
  expect(within(form).getByText(/Generated 2000000000015/)).toBeInTheDocument()

  await userEvent.clear(code)
  await userEvent.type(code, '8901234')
  const confirm = vi.fn(() => false)
  vi.stubGlobal('confirm', confirm)
  await userEvent.click(within(form).getByRole('button', { name: 'Generate' }))
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('8901234'))
  expect(code).toHaveValue('8901234')
  expect(calls.filter(c => c.path.endsWith('/generate-code'))).toHaveLength(1)

  confirm.mockReturnValue(true)
  await userEvent.click(within(form).getByRole('button', { name: 'Generate' }))
  await waitFor(() => expect(code).toHaveValue('2000000000015'))
  expect(calls.filter(c => c.path.endsWith('/generate-code'))).toHaveLength(2)
})

test('Scan readies the code field for a keyboard scanner, whose Enter never saves the form', async () => {
  const calls = setup()
  const form = await openForm()
  await userEvent.click(within(form).getByRole('button', { name: 'Scan' }))
  const code = within(form).getByLabelText('Item code / Barcode')
  expect(code).toHaveFocus()
  expect(within(form).getByText(/Scanner ready/)).toBeInTheDocument()
  await userEvent.keyboard('8901725133221{Enter}')
  expect(code).toHaveValue('8901725133221')
  expect(within(form).getByText('Scanned 8901725133221.')).toBeInTheDocument()
  expect(calls.some(c => c.method === 'POST' && c.path === '/v1/shops/s1/products')).toBe(false)
})

test('Set GST in the bulk bar changes the picked items in one call', async () => {
  const calls = setup([ok('POST', '/v1/shops/s1/products/bulk-tax', { updated: 1 })])
  renderApp('/products')
  await userEvent.click(await screen.findByLabelText('Select Basmati Rice'))
  await userEvent.click(within(screen.getByRole('region', { name: 'Selected items' })).getByRole('button', { name: 'Set GST' }))
  const dialog = await screen.findByRole('dialog', { name: 'Set GST' })
  expect(within(dialog).getByLabelText('The 1 item you selected')).toBeChecked()
  await userEvent.selectOptions(within(dialog).getByLabelText('New GST'), 'gst:18')
  await userEvent.click(within(dialog).getByRole('button', { name: '+ Cess' }))
  await userEvent.selectOptions(within(dialog).getByLabelText('Cess'), '5')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Set GST 18% + 5% cess on 1 item' }))
  expect(await within(dialog).findByText('Tax updated on 1 item.')).toBeInTheDocument()
  expect(calls.find(c => c.path.endsWith('/bulk-tax'))?.body).toEqual({ ids: ['p1'], tax_type: 'taxable', gst_percent: '18', cess_percent: '5' })
})

test('Set GST can apply to every item in a category', async () => {
  const calls = setup([ok('POST', '/v1/shops/s1/products/bulk-tax', { updated: 3 })])
  renderApp('/products')
  await screen.findByRole('button', { name: 'Basmati Rice' })
  await userEvent.click(screen.getByText('More actions'))
  await userEvent.click(screen.getByRole('button', { name: 'Set GST for a category' }))
  const dialog = await screen.findByRole('dialog', { name: 'Set GST' })
  expect(within(dialog).getByLabelText('Every item in a category')).toBeChecked()
  await userEvent.click(within(dialog).getByRole('button', { name: /^Set GST on/ }))
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Choose the category to change.')
  await userEvent.selectOptions(within(dialog).getByLabelText('Category'), 'c2')
  await userEvent.selectOptions(within(dialog).getByLabelText('New GST'), 'exempt')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Set Tax exempt on every item in Drinks' }))
  expect(await within(dialog).findByText('Tax updated on 3 items.')).toBeInTheDocument()
  expect(calls.find(c => c.path.endsWith('/bulk-tax'))?.body).toEqual({ category_uuid: 'c2', tax_type: 'exempt', gst_percent: '0', cess_percent: '0' })
})

for (const apply of [true, false]) {
  test(`changing a category's default GST asks about existing items (${apply ? 'update them' : 'leave them'})`, async () => {
    const calls = setup([ok('PATCH', '/v1/shops/s1/categories/c2', { ...DRINKS, gst_percent: '18', items_updated: apply ? 3 : null })])
    const confirm = vi.fn(() => apply)
    vi.stubGlobal('confirm', confirm)
    renderApp('/products')
    await screen.findByRole('button', { name: 'Basmati Rice' })
    await userEvent.click(screen.getByText('More actions'))
    await userEvent.click(screen.getByRole('button', { name: 'Categories & units' }))
    const dialog = await screen.findByRole('dialog', { name: 'Categories and units' })
    const row = within(dialog).getByText('Drinks').closest('li')!
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    await userEvent.selectOptions(within(dialog).getByLabelText('Default GST for Drinks'), 'gst:18')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Also update existing items in this category?'))
    await waitFor(() => expect(calls.some(c => c.method === 'PATCH')).toBe(true))
    expect(calls.find(c => c.method === 'PATCH')!.body).toEqual({ name: 'Drinks', tax_type: 'taxable', gst_percent: '18', cess_percent: '12', apply_tax_to_items: apply })
    if (apply) expect(await within(dialog).findByText('Drinks: tax updated on 3 items.')).toBeInTheDocument()
  })
}
