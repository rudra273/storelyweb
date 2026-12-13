import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { focusManager, QueryClient } from '@tanstack/react-query'
import { SIGNED_IN, fakeApi, ok, renderApp } from '../../test-utils'

afterEach(() => { vi.unstubAllGlobals(); focusManager.setFocused(undefined) })

const SHOP = (role: string) => ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role }])
const KEYS = ['show_invoice_title', 'show_shop_name', 'show_shop_address', 'show_shop_phone', 'show_shop_email', 'show_shop_gstin', 'show_customer_name', 'show_customer_phone', 'show_customer_address', 'show_customer_gstin', 'show_customer_legal_name', 'show_customer_trade_name', 'show_customer_place_of_supply', 'show_invoice_number', 'show_invoice_date', 'show_invoice_place_of_supply', 'show_invoice_supply_type', 'show_payment_details', 'show_gst_breakdown', 'show_item_serial_column', 'show_item_name_column', 'show_hsn_column', 'show_quantity_column', 'show_rate_column', 'show_gst_percent_column', 'show_gst_amount_column', 'show_amount_column', 'show_subtotal', 'show_discount', 'show_taxable_amount', 'show_cgst_sgst_igst', 'show_gst_total', 'show_grand_total', 'show_footer_text', 'show_upi_qr', 'show_amount_in_words', 'show_hsn_summary']
const SETTINGS = {
  revision: 's1:7',
  shop_name: 'Asha Stores', shop_phone: null, shop_email: null, shop_gstin: '27ABCDE1234F1Z5', shop_address: 'Pune',
  gst_registered: true, gst_scheme: 'regular', invoice_title: 'TAX INVOICE', footer_text: 'Thank you for your business.',
  paper_size: 'a4', upi_id: null, terms_text: null, bank_details: null, round_off_total: true,
  show: Object.fromEntries(KEYS.map(k => [k, true])),
}

test('the preview follows the settings as they are edited, and only changes are saved', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', SETTINGS),
    ok('PATCH', '/v1/shops/s1/invoice-settings', { ...SETTINGS, footer_text: 'Visit again', show: { ...SETTINGS.show, show_hsn_column: false } })])
  renderApp('/settings')
  const preview = await screen.findByRole('complementary', { name: 'Invoice preview' })
  expect(within(preview).getByText('TAX INVOICE')).toBeInTheDocument()
  expect(within(preview).getByText('Rupees Three Hundred Twenty Eight Only')).toBeInTheDocument()
  expect(within(preview).getAllByRole('columnheader', { name: 'HSN/SAC' }).length).toBeGreaterThan(0)
  await userEvent.click(screen.getByRole('tab', { name: 'Invoice' }))
  await userEvent.click(screen.getByLabelText('HSN / SAC'))
  expect(within(within(preview).getByRole('table', { name: '' })).queryByRole('columnheader', { name: 'HSN/SAC' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('tab', { name: 'Pricing & tax' }))
  await userEvent.click(screen.getByLabelText(/Not GST-registered/))
  expect(within(preview).getByText('INVOICE')).toBeInTheDocument()
  expect(screen.getByText(/changes how new bills are taxed/)).toBeInTheDocument()
  await userEvent.click(screen.getByLabelText(/Regular GST/))
  await userEvent.click(screen.getByRole('tab', { name: 'Invoice' }))
  const footer = screen.getByLabelText('Footer text')
  await userEvent.clear(footer)
  await userEvent.type(footer, 'Visit again')
  expect(within(preview).getByText('Visit again')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  expect(await screen.findByText(/Saved. Phones get the new layout/)).toBeInTheDocument()
  await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ footer_text: 'Visit again', show: { show_hsn_column: false }, expected_revision: 's1:7' }))
})

test('thermal paper can be saved as the default and the unsaved state is shown', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', { ...SETTINGS, paper_size: '58mm' }),
    ok('PATCH', '/v1/shops/s1/invoice-settings', { ...SETTINGS, paper_size: '80mm' })])
  renderApp('/settings?tab=printing')
  const roll = await screen.findByLabelText('58 mm')
  expect(roll).toBeChecked()
  expect(screen.getByLabelText('Thermal')).toBeChecked()
  expect(screen.getByRole('heading', { name: 'Print' })).toHaveFocus()
  expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
  await userEvent.click(screen.getByLabelText('80 mm'))
  expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
  const preview = screen.getByRole('complementary', { name: 'Invoice preview' })
  expect(within(preview).getByRole('article', { name: 'Invoice' })).toHaveClass('rcp-80')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ paper_size: '80mm', expected_revision: 's1:7' }))
})

test('stale settings keep typed input and rebase only dirty fields and show keys after explicit review', async () => {
  const latest = { ...SETTINGS, revision: 's1:8', shop_phone: '9876543210', footer_text: 'Remote footer', show: { ...SETTINGS.show, show_item_name_column: false } }
  let changedElsewhere = false
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', () => changedElsewhere ? latest : SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', () => { changedElsewhere = true; return { error: { code: 'settings_changed', message: 'Settings changed elsewhere' } } }, 409)])
  renderApp('/settings?tab=invoice')
  await userEvent.click(await screen.findByRole('tab', { name: 'Invoice' }))
  const footer = screen.getByLabelText('Footer text')
  await userEvent.clear(footer)
  await userEvent.type(footer, 'My footer')
  await userEvent.click(screen.getByLabelText('HSN / SAC'))
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  expect(await screen.findByText('Settings changed elsewhere')).toBeInTheDocument()
  expect(footer).toHaveValue('My footer')
  expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()
  expect(calls.find(call => call.method === 'PATCH')?.body).toEqual({ footer_text: 'My footer', show: { show_hsn_column: false }, expected_revision: 's1:7' })
  await userEvent.click(screen.getByRole('button', { name: 'Review latest settings' }))
  await screen.findByRole('region', { name: 'Latest settings review' })
  expect(footer).toHaveValue('My footer')
  await userEvent.click(screen.getByRole('button', { name: 'Keep my edits with latest settings' }))
  expect(footer).toHaveValue('My footer')
  expect(screen.getByLabelText('HSN / SAC')).not.toBeChecked()
  expect(screen.getByLabelText('Item name')).not.toBeChecked()
  await userEvent.click(screen.getByRole('tab', { name: 'Store profile' }))
  expect(screen.getByRole('textbox', { name: 'Phone' })).toHaveValue('9876543210')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.filter(call => call.method === 'PATCH')).toHaveLength(2))
  expect(calls.filter(call => call.method === 'PATCH')[1]?.body).toEqual({ footer_text: 'My footer', show: { show_hsn_column: false }, expected_revision: 's1:8' })
})

test('a server without aggregate settings revision support cannot receive a settings PATCH', async () => {
  const calls = fakeApi([ok('GET', '/v1/shops/s1/capabilities', { contract_version: 1, shop_id: 's1', role: 'owner', features: {} }), ...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', SETTINGS)])
  renderApp('/settings?tab=printing')
  await userEvent.click(await screen.findByLabelText('Thermal'))
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('cannot confirm safe settings editing')
  expect(screen.getByLabelText('80 mm')).toBeChecked()
  expect(calls.some(call => call.method === 'PATCH')).toBe(false)
})

test('background refetch never advances an edited settings baseline or adds untouched fields to the patch', async () => {
  let remote = false
  const latest = { ...SETTINGS, revision: 's1:8', shop_phone: '9876543210', show: { ...SETTINGS.show, show_item_name_column: false } }
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', () => remote ? latest : SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', { error: { code: 'settings_changed', message: 'Settings changed elsewhere' } }, 409)])
  renderApp('/settings?tab=invoice')
  const footer = await screen.findByLabelText('Footer text')
  await userEvent.clear(footer)
  await userEvent.type(footer, 'My footer')
  remote = true
  act(() => { focusManager.setFocused(false); focusManager.setFocused(true) })
  await waitFor(() => expect(calls.filter(call => call.method === 'GET' && call.path.endsWith('/invoice-settings')).length).toBeGreaterThan(1))
  expect(footer).toHaveValue('My footer')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await screen.findByText('Settings changed elsewhere')
  expect(calls.find(call => call.method === 'PATCH')?.body).toEqual({ footer_text: 'My footer', expected_revision: 's1:7' })
  focusManager.setFocused(undefined)
})

test('leaving settings while capability negotiation is pending never writes from the old editor', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', SETTINGS)])
  const originalFetch = fetch
  let release!: () => void
  let entered!: () => void
  const ready = new Promise<void>(resolve => { entered = resolve })
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => path.endsWith('/capabilities')
    ? new Promise<Response>(resolve => { release = () => resolve(new Response(JSON.stringify({ contract_version: 1, shop_id: 's1', role: 'owner', features: { settings_revision: 1 } }), { status: 200 })); entered() })
    : originalFetch(path, init))
  const view = renderApp('/settings?tab=printing')
  await userEvent.click(await screen.findByLabelText('Thermal'))
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await ready
  view.unmount()
  release()
  await act(async () => { await Promise.resolve() })
  expect(calls.some(call => call.method === 'PATCH')).toBe(false)
})

test('a failed background refresh keeps the mounted settings editor and dirty input', async () => {
  fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', SETTINGS)])
  const originalFetch = fetch
  let unavailable = false
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => unavailable && path.endsWith('/invoice-settings')
    ? Promise.resolve(new Response(JSON.stringify({ error: { code: 'unavailable', message: 'Unavailable' } }), { status: 503 }))
    : originalFetch(path, init))
  renderApp('/settings?tab=invoice')
  const footer = await screen.findByLabelText('Footer text')
  await userEvent.clear(footer)
  await userEvent.type(footer, 'My unsaved footer')
  unavailable = true
  act(() => { focusManager.setFocused(false); focusManager.setFocused(true) })
  expect(await screen.findByText(/Latest settings could not be refreshed/)).toBeInTheDocument()
  expect(screen.getByLabelText('Footer text')).toBe(footer)
  expect(footer).toHaveValue('My unsaved footer')
})

const PRICING_SETTINGS = { ...SETTINGS, default_gst_percent: '18' }
test('an invalid edited default GST is refused locally and retains input', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', PRICING_SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', PRICING_SETTINGS)])
  renderApp('/settings?tab=pricing')
  const input = await screen.findByLabelText('Default GST %')
  await userEvent.clear(input)
  await userEvent.type(input, '7')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'))
  expect(input).toHaveValue('7')
  expect(calls.filter(call => call.method === 'PATCH')).toHaveLength(0)
})

test('margin and overhead defaults are gone: the selling price is always the price entered', async () => {
  fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', PRICING_SETTINGS)])
  renderApp('/settings?tab=pricing')
  expect(await screen.findByLabelText('Default GST %')).toBeInTheDocument()
  expect(screen.queryByLabelText(/margin/i)).not.toBeInTheDocument()
  expect(screen.queryByLabelText(/overhead/i)).not.toBeInTheDocument()
})

test('an untouched legacy default GST stays exact and does not block unrelated settings', async () => {
  const legacy = { ...PRICING_SETTINGS, default_gst_percent: '7.123456789012345678' }
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', legacy), ok('PATCH', '/v1/shops/s1/invoice-settings', { ...legacy, footer_text: 'Legacy values retained' })])
  renderApp('/settings?tab=pricing')
  expect(await screen.findByLabelText('Default GST %')).toHaveValue(legacy.default_gst_percent)
  await userEvent.click(screen.getByRole('tab', { name: 'Invoice' }))
  await userEvent.clear(screen.getByLabelText('Footer text'))
  await userEvent.type(screen.getByLabelText('Footer text'), 'Legacy values retained')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.find(call => call.method === 'PATCH')?.body).toEqual({ footer_text: 'Legacy values retained', expected_revision: 's1:7' }))
})

test('a valid edited default GST keeps its exact text in the guarded request', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', PRICING_SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', { ...PRICING_SETTINGS, revision: 's1:8', default_gst_percent: '0.25' })])
  renderApp('/settings?tab=pricing')
  const input = await screen.findByLabelText('Default GST %')
  await userEvent.clear(input)
  await userEvent.type(input, '0.2500')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.find(call => call.method === 'PATCH')?.body).toEqual({ default_gst_percent: '0.2500', expected_revision: 's1:7' }))
})

test('saving the default GST invalidates cached product calculations and checkout review', async () => {
  fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', PRICING_SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', { ...PRICING_SETTINGS, default_gst_percent: '12', revision: 's1:8' })])
  renderApp('/settings?tab=pricing')
  const gst = await screen.findByLabelText('Default GST %')
  await userEvent.clear(gst)
  await userEvent.type(gst, '12')
  const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries').mockResolvedValue()
  try {
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(3))
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([['bill-preview', 's1'], ['products', 's1'], ['product', 's1']])
  } finally { invalidate.mockRestore() }
})

test('server pricing validation is shown beside the retained edited default', async () => {
  fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', PRICING_SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', { error: { code: 'validation_error', message: 'Check this value', fields: [{ field: 'default_gst_percent', message: 'Use a supported rate.' }] } }, 422)])
  renderApp('/settings?tab=pricing')
  const gst = await screen.findByLabelText('Default GST %')
  await userEvent.clear(gst)
  await userEvent.type(gst, '5')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(gst).toHaveAttribute('aria-invalid', 'true'))
  expect(gst).toHaveValue('5')
})

test('invalid pricing submitted from another tab reveals and focuses the retained default', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', PRICING_SETTINGS)])
  renderApp('/settings?tab=pricing')
  const gst = await screen.findByLabelText('Default GST %')
  await userEvent.clear(gst)
  await userEvent.type(gst, '7')
  await userEvent.click(screen.getByRole('tab', { name: 'Invoice' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(screen.getByRole('tab', { name: 'Pricing & tax' })).toHaveAttribute('aria-selected', 'true'))
  expect(gst).toHaveFocus()
  expect(gst).toHaveValue('7')
  expect(calls.filter(call => call.method === 'PATCH')).toHaveLength(0)
})

const STOCK_SETTINGS = { ...PRICING_SETTINGS, low_stock_threshold: '5' }
for (const invalid of ['', '-0', '.5', '1e1', '10.00001', '1000000000']) {
  test(`invalid low-stock threshold ${JSON.stringify(invalid)} reveals Store profile and retains input`, async () => {
    const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', STOCK_SETTINGS)])
    renderApp('/settings?tab=shop')
    const threshold = await screen.findByLabelText('Default low-stock threshold')
    await userEvent.clear(threshold)
    if (invalid) await userEvent.type(threshold, invalid)
    await userEvent.click(screen.getByRole('tab', { name: 'Pricing & tax' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Store profile' })).toHaveAttribute('aria-selected', 'true'))
    expect(threshold).toHaveFocus()
    expect(threshold).toHaveAttribute('aria-invalid', 'true')
    expect(threshold).toHaveValue(invalid)
    expect(calls.filter(call => call.method === 'PATCH')).toHaveLength(0)
  })
}

test('zero low-stock threshold saves exactly and invalidates scoped inventory and dashboard reports', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', STOCK_SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', { ...STOCK_SETTINGS, revision: 's1:8', low_stock_threshold: '0.0000' })])
  renderApp('/settings?tab=shop')
  const threshold = await screen.findByLabelText('Default low-stock threshold')
  await userEvent.clear(threshold)
  await userEvent.type(threshold, '0')
  const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries').mockResolvedValue()
  try {
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(calls.find(call => call.method === 'PATCH')?.body).toEqual({ low_stock_threshold: '0', expected_revision: 's1:7' }))
    expect(threshold).toHaveValue('0.0000')
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([['bill-preview', 's1'], ['products', 's1'], ['product', 's1'], ['report', 's1']])
  } finally { invalidate.mockRestore() }
})

test('untouched legacy threshold does not block unrelated settings changes', async () => {
  const legacy = { ...STOCK_SETTINGS, low_stock_threshold: '5.123456789012345678' }
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', legacy), ok('PATCH', '/v1/shops/s1/invoice-settings', { ...legacy, footer_text: 'Keep legacy stock threshold' })])
  renderApp('/settings?tab=shop')
  expect(await screen.findByLabelText('Default low-stock threshold')).toHaveValue(legacy.low_stock_threshold)
  await userEvent.click(screen.getByRole('tab', { name: 'Invoice' }))
  await userEvent.clear(screen.getByLabelText('Footer text'))
  await userEvent.type(screen.getByLabelText('Footer text'), 'Keep legacy stock threshold')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.find(call => call.method === 'PATCH')?.body).toEqual({ footer_text: 'Keep legacy stock threshold', expected_revision: 's1:7' }))
})

test('stale low-stock settings keep local value and explicitly rebase only that field', async () => {
  const latest = { ...STOCK_SETTINGS, revision: 's1:8', low_stock_threshold: '15', shop_phone: '9876543210' }
  let remote = false
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', () => remote ? latest : STOCK_SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', () => { remote = true; return { error: { code: 'settings_changed', message: 'Stock settings changed elsewhere' } } }, 409)])
  renderApp('/settings?tab=shop')
  const threshold = await screen.findByLabelText('Default low-stock threshold')
  await userEvent.clear(threshold)
  await userEvent.type(threshold, '10')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await screen.findByText('Stock settings changed elsewhere')
  expect(threshold).toHaveValue('10')
  expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Review latest settings' }))
  const review = await screen.findByRole('region', { name: 'Latest settings review' })
  expect(within(review).getByRole('rowheader', { name: 'Default low-stock threshold' }).closest('tr')).toHaveTextContent('1510')
  await userEvent.click(within(review).getByRole('button', { name: 'Keep my edits with latest settings' }))
  expect(threshold).toHaveValue('10')
  expect(screen.getByRole('textbox', { name: 'Phone' })).toHaveValue('9876543210')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.filter(call => call.method === 'PATCH')).toHaveLength(2))
  expect(calls.filter(call => call.method === 'PATCH')[1]?.body).toEqual({ low_stock_threshold: '10', expected_revision: 's1:8' })
})

test('settings finder opens the existing section while preserving unsaved edits and guarded baseline', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', STOCK_SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', { ...STOCK_SETTINGS, footer_text: 'Keep my draft footer' })])
  renderApp('/settings?tab=invoice')
  const footer = await screen.findByLabelText('Footer text')
  await userEvent.clear(footer)
  await userEvent.type(footer, 'Keep my draft footer')
  const search = screen.getByLabelText('Search settings')
  await userEvent.type(search, '  THERMAL  ')
  const results = screen.getByRole('region', { name: 'Settings search results' })
  await userEvent.click(within(results).getByRole('button', { name: 'Design' }))
  expect(screen.getByRole('tab', { name: 'Invoice' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('heading', { name: 'Design' })).toHaveFocus()
  expect(search).toHaveValue('')
  expect(footer).toHaveValue('Keep my draft footer')
  await userEvent.type(search, 'reorder')
  await userEvent.click(within(screen.getByRole('region', { name: 'Settings search results' })).getByRole('button', { name: 'Stock alerts' }))
  expect(screen.getByRole('tab', { name: 'Store profile' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('heading', { name: 'Stock alerts' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.find(call => call.method === 'PATCH')?.body).toEqual({ footer_text: 'Keep my draft footer', expected_revision: 's1:7' }))
})

test('settings finder is local and literal, excludes saved values, and never submits on Enter', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', { ...STOCK_SETTINGS, footer_text: 'private-footer-token' })])
  renderApp('/settings')
  const search = await screen.findByLabelText('Search settings')
  const before = calls.length
  await userEvent.type(search, 'private-footer-token{Enter}')
  expect(screen.getByText('No settings match. Try a setting name or task.')).toBeInTheDocument()
  expect(calls).toHaveLength(before)
  await userEvent.clear(search)
  await userEvent.type(search, '.*')
  expect(screen.getByText('No settings match. Try a setting name or task.')).toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  expect(search).toHaveValue('')
  expect(screen.queryByRole('region', { name: 'Settings search results' })).not.toBeInTheDocument()
  expect(calls.filter(call => call.method === 'PATCH')).toHaveLength(0)
})

test('staff cannot access the settings finder or request guarded settings', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('staff')])
  renderApp('/settings')
  expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Search settings')).not.toBeInTheDocument()
  expect(calls.some(call => call.path.endsWith('/invoice-settings'))).toBe(false)
})

test('settings finder clears its query when the workspace changes', async () => {
  const calls = fakeApi([...SIGNED_IN, ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }, { shop_id: 's2', name: 'Second Stores', role: 'owner' }]), ok('GET', '/v1/shops/s1/invoice-settings', STOCK_SETTINGS), ok('GET', '/v1/shops/s2/invoice-settings', { ...STOCK_SETTINGS, shop_name: 'Second Stores' })])
  renderApp('/settings?tab=shop')
  const input = await screen.findByLabelText('Search settings')
  await userEvent.type(input, 'thermal')
  expect(screen.getByRole('region', { name: 'Settings search results' })).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Shop' }), 's2')
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Store name' })).toHaveValue('Second Stores'))
  expect(screen.getByLabelText('Search settings')).toHaveValue('')
  expect(screen.queryByRole('region', { name: 'Settings search results' })).not.toBeInTheDocument()
  expect(calls.filter(call => call.method === 'PATCH')).toHaveLength(0)
})

test('design, colour, numbering and print choices are saved as one guarded change, with a real preview', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', SETTINGS), ok('PATCH', '/v1/shops/s1/invoice-settings', (_path: string, body: unknown) => ({ ...SETTINGS, ...(body as object), revision: 's1:8' }))])
  renderApp('/settings')
  const preview = await screen.findByRole('complementary', { name: 'Invoice preview' })
  expect(screen.getByRole('tab', { name: 'Invoice' })).toHaveAttribute('aria-selected', 'true')
  // The gallery is the real designs, scaled down.
  const gallery = screen.getByRole('radiogroup', { name: 'Invoice design' })
  expect(gallery.querySelectorAll('[data-design]').length).toBeGreaterThanOrEqual(5)
  expect(screen.queryByRole('radiogroup', { name: 'Theme colour' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('radio', { name: /^Modern/ }))
  expect(within(preview).getByRole('article', { name: 'Invoice' })).toHaveAttribute('data-design', 'modern')
  await userEvent.click(screen.getByRole('radio', { name: 'Navy' }))
  expect(within(preview).getByRole('article', { name: 'Invoice' }).style.getPropertyValue('--inv-accent')).toBe('#1F3A5F')
  const prefix = screen.getByLabelText('Prefix')
  await userEvent.clear(prefix)
  await userEvent.type(prefix, 'bill')
  expect(screen.getByTestId('next-bill-number-preview').textContent).toMatch(/^BILL\/\d{4}\/0001$/)
  await userEvent.click(screen.getByRole('switch', { name: 'Reset every financial year' }))
  await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Copies' })).getByLabelText('2'))
  expect(within(preview).getByText('ORIGINAL FOR RECIPIENT')).toBeInTheDocument()
  expect(within(preview).getByText('DUPLICATE FOR TRANSPORTER')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('switch', { name: 'Label copies' }))
  expect(within(preview).queryByText('ORIGINAL FOR RECIPIENT')).not.toBeInTheDocument()
  expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({
    invoice_template: 'modern', theme_color: '#1F3A5F', print_copies: 2, copy_labels: false,
    format_template: 'BILL/{FY}/{SEQ}', reset_period: 'never', expected_revision: 's1:7',
  }))
  expect(await screen.findByText(/Saved. Phones get the new layout/)).toBeInTheDocument()
})

test('Default colour clears a saved colour; thermal paper offers receipt styles', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', { ...SETTINGS, invoice_template: 'simple', theme_color: '#2E7D32' }), ok('PATCH', '/v1/shops/s1/invoice-settings', SETTINGS)])
  renderApp('/settings')
  expect(await screen.findByRole('radio', { name: 'Green' })).toHaveAttribute('aria-checked', 'true')
  await userEvent.click(screen.getByRole('radio', { name: 'Default' }))
  await userEvent.click(screen.getByLabelText('Thermal'))
  await userEvent.click(screen.getByRole('radio', { name: /^Advanced/ }))
  expect(within(screen.getByRole('complementary', { name: 'Invoice preview' })).getByRole('article')).toHaveAttribute('data-design', 'thermal-advanced')
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ paper_size: '80mm', thermal_template: 'advanced', theme_color: null, expected_revision: 's1:7' }))
})

test('leaving with unsaved settings asks first and stays when the person keeps editing', async () => {
  fakeApi([...SIGNED_IN, SHOP('owner'), ok('GET', '/v1/shops/s1/invoice-settings', SETTINGS)])
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  try {
    renderApp('/settings')
    await userEvent.type(await screen.findByLabelText('Footer text'), '!')
    await userEvent.click(screen.getAllByRole('link', { name: 'Activity & audit' }).at(-1)!)
    expect(confirm).toHaveBeenCalledWith('Discard your unsaved changes?')
    expect(screen.getByLabelText('Footer text')).toHaveValue('Thank you for your business.!')
  } finally { confirm.mockRestore() }
})
