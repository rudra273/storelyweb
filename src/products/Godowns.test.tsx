import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp, type Route } from '../test-utils'
import { ITEM_SETTINGS } from '../test-fallbacks'

afterEach(() => vi.unstubAllGlobals())

const shop = (role: string) => ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role }])
const MAIN = { uuid: 'g1', name: 'Main godown', is_default: true }
const BACK = { uuid: 'g2', name: 'Back store', is_default: false }
const RICE = {
  uuid: 'p1', name: 'Basmati Rice', product_code: 'R1', barcode: null, hsn_code: null, category_uuid: null, category_name: null, unit_uuid: null, unit_name: 'kg',
  selling_price: '25.5', mrp_price: null, gst_percent: null, tax_type: 'taxable', cess_percent: '0', item_type: 'product', quantity: '50', track_stock: true,
  reorder_level: null, low_stock: false, next_expiry: null, updated_at: '2026-10-01T00:00:10Z', purchase_price: '18', supplier_uuid: null,
}
const TRANSFER_OUT = { uuid: 'm2', type: 'transfer', quantity_delta: '-5', reason: null, notes: null, batch_no: null, expiry_date: null, created_at: '2026-10-02T10:00:00', godown_uuid: 'g1' }

function catalogue(extra: Route[] = [], role = 'owner') {
  return fakeApi([
    ...SIGNED_IN, shop(role),
    ok('GET', '/v1/shops/s1/categories', [{ uuid: 'c1', name: 'Grains', hsn_code: null, gst_percent: '5', tax_type: 'taxable', cess_percent: '0', product_count: 2 }]),
    ok('GET', '/v1/shops/s1/units', []),
    ok('GET', '/v1/shops/s1/suppliers', []),
    ok('GET', /^\/v1\/shops\/s1\/products\?/, { items: [RICE], total: 1, next_cursor: null }),
    ok('GET', /^\/v1\/shops\/s1\/products\/stock-summary$/, { low: 0, out: 0, expiring: 0, no_code: 0 }),
    ...extra,
  ])
}

test('item settings show the phone’s switches and save the whole set at once', async () => {
  const calls = catalogue([ok('PUT', '/v1/shops/s1/item-settings', (_: string, body: unknown) => body)])
  renderApp('/products/settings')
  expect(await screen.findByRole('heading', { name: 'Item settings' })).toBeInTheDocument()
  await screen.findByRole('switch', { name: /Wholesale price/ })
  for (const name of ['Wholesale price', 'Party-wise item price', 'Category GST', 'Serial no. tracking']) expect(screen.getByRole('switch', { name: new RegExp(name) })).toBeInTheDocument()
  // Category GST is on in the fallback: each category's GST is listed.
  expect(within(screen.getByRole('list', { name: 'Category GST' })).getByText('Grains')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('switch', { name: /Serial no\. tracking/ }))
  await waitFor(() => expect(calls.some(c => c.method === 'PUT')).toBe(true))
  expect(calls.find(c => c.method === 'PUT')!.body).toEqual({ ...ITEM_SETTINGS, serial_tracking: true })
  expect(await screen.findByRole('switch', { name: /Show on invoice/ })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Rename' }))
  const dialog = await screen.findByRole('dialog', { name: 'Rename' })
  await userEvent.clear(within(dialog).getByLabelText('Name'))
  await userEvent.type(within(dialog).getByLabelText('Name'), 'IMEI')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.filter(c => c.method === 'PUT')).toHaveLength(2))
  expect(calls.filter(c => c.method === 'PUT')[1]!.body).toMatchObject({ serial_tracking: true, serial_label: 'IMEI' })
  expect(await screen.findByRole('switch', { name: /IMEI tracking/ })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/products/godowns')
})

test('a failed save flips the switch back, and staff see the settings read-only', async () => {
  catalogue([ok('PUT', '/v1/shops/s1/item-settings', { error: { code: 'x', message: 'Server is down' } }, 500)])
  renderApp('/products/settings')
  const wholesale = await screen.findByRole('switch', { name: /Wholesale price/ })
  await userEvent.click(wholesale)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save')
  await waitFor(() => expect(screen.getByRole('switch', { name: /Wholesale price/ })).not.toBeChecked())
})

test('staff cannot change item settings', async () => {
  catalogue([], 'staff')
  renderApp('/products/settings')
  expect(await screen.findByRole('switch', { name: /Wholesale price/ })).toBeDisabled()
  expect(screen.getByText('Only the owner or an admin can change these.')).toBeInTheDocument()
})

test('godowns: add, make default and delete follow the phone', async () => {
  const calls = catalogue([
    ok('GET', '/v1/shops/s1/godowns', [MAIN, BACK]),
    ok('POST', '/v1/shops/s1/godowns', { uuid: 'g3', name: 'Van', is_default: false }, 201),
    ok('POST', '/v1/shops/s1/godowns/g2/make-default', { ...BACK, is_default: true }),
    ok('DELETE', '/v1/shops/s1/godowns/g2', undefined, 204),
  ])
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  renderApp('/products/godowns')
  const list = await screen.findByRole('list', { name: 'Godowns' })
  expect(within(list).getByText('Sales and purchases use this')).toBeInTheDocument()
  // The default can be renamed but never made default again or deleted.
  expect(screen.queryByRole('button', { name: 'Delete Main godown' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Add godown' }))
  const dialog = await screen.findByRole('dialog', { name: 'Add godown' })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  expect(within(dialog).getByText('Enter a name')).toBeInTheDocument()
  await userEvent.type(within(dialog).getByLabelText('Godown name'), 'Van')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.path === '/v1/shops/s1/godowns')).toBe(true))
  expect(calls.find(c => c.method === 'POST' && c.path === '/v1/shops/s1/godowns')!.body).toEqual({ name: 'Van' })
  await userEvent.click(screen.getByRole('button', { name: 'Make Back store the default' }))
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/g2/make-default'))).toBe(true))
  await userEvent.click(screen.getByRole('button', { name: 'Delete Back store' }))
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('"Back store" must have no stock left.'))
  await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true))
})

test('the item shows stock by godown and transfers between them', async () => {
  const stock = [{ ...MAIN, quantity: '45' }, { ...BACK, quantity: '5' }]
  const calls = catalogue([
    ok('GET', '/v1/shops/s1/products/p1', { product: RICE, movements: [TRANSFER_OUT] }),
    ok('GET', '/v1/shops/s1/products/p1/godown-stock', stock),
    ok('POST', '/v1/shops/s1/products/p1/stock-transfers', { transfer_uuid: 't1', stock }),
  ])
  renderApp('/products/p1')
  const section = await screen.findByRole('region', { name: 'Stock by godown' })
  expect(within(section).getByText('Main godown (default)')).toBeInTheDocument()
  expect(within(section).getByText('5 kg')).toBeInTheDocument()
  // History rows name the godown when there is more than one, as on the phone.
  expect(screen.getByText(/Transfer out · Main godown/)).toBeInTheDocument()
  await userEvent.click(within(section).getByRole('button', { name: 'Transfer' }))
  const dialog = await screen.findByRole('dialog', { name: 'Transfer stock' })
  // The godown holding the most stock is the likeliest source.
  expect(within(dialog).getByLabelText('From')).toHaveValue('g1')
  expect(within(dialog).getByLabelText('To')).toHaveValue('g2')
  expect(within(within(dialog).getByLabelText('From')).getByRole('option', { name: 'Main godown · 45 kg' })).toBeInTheDocument()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Transfer' }))
  expect(within(dialog).getByText('Enter a quantity')).toBeInTheDocument()
  await userEvent.selectOptions(within(dialog).getByLabelText('To'), 'g1')
  await userEvent.type(within(dialog).getByLabelText('Quantity'), '2.5')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Transfer' }))
  expect(within(dialog).getByText('Pick two different godowns')).toBeInTheDocument()
  await userEvent.selectOptions(within(dialog).getByLabelText('To'), 'g2')
  await userEvent.type(within(dialog).getByLabelText('Note (optional)'), 'rush')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Transfer' }))
  await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.path.endsWith('/stock-transfers'))).toBe(true))
  const sent = calls.find(c => c.method === 'POST' && c.path.endsWith('/stock-transfers'))!.body as Record<string, unknown>
  expect(sent).toMatchObject({ from_godown_uuid: 'g1', to_godown_uuid: 'g2', quantity: '2.5', note: 'rush' })
  expect(sent.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Transfer stock' })).not.toBeInTheDocument())
})

test('adjusting stock in a shop with godowns records the godown picked', async () => {
  const calls = catalogue([
    ok('GET', '/v1/shops/s1/products/p1', { product: RICE, movements: [] }),
    ok('GET', '/v1/shops/s1/products/p1/godown-stock', [{ ...MAIN, quantity: '45' }, { ...BACK, quantity: '5' }]),
    ok('POST', '/v1/shops/s1/products/p1/stock-adjustments', { quantity: '48' }),
  ])
  renderApp('/products/p1')
  await userEvent.click(await screen.findByRole('button', { name: 'Adjust stock' }))
  const dialog = await screen.findByRole('dialog', { name: /Adjust stock/ })
  await userEvent.selectOptions(within(dialog).getByLabelText('Godown'), 'g2')
  await userEvent.type(within(dialog).getByLabelText('Quantity'), '2')
  expect(within(dialog).getByText('Back store becomes 3 kg')).toBeInTheDocument()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Adjust stock' }))
  await waitFor(() => expect(calls.some(c => c.path.endsWith('/stock-adjustments'))).toBe(true))
  expect(calls.find(c => c.path.endsWith('/stock-adjustments'))!.body).toMatchObject({ delta: '-2', godown_uuid: 'g2' })
})
