import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { SIGNED_IN, fakeApi, ok, renderApp } from '../../test-utils'

afterEach(() => vi.unstubAllGlobals())

const bill = { uuid: 'b1', bill_number: 'INV/2627/A0001', bill_type: 'b2c', document_type: 'invoice', customer_name: 'Ravi', customer_phone: null, customer_gstin: null, customer_address_snapshot: null, place_of_supply_state_code: null, subtotal_amount: '210.00', discount_amount: '21.00', taxable_amount: '180.00', cgst_amount: '4.50', sgst_amount: '4.50', igst_amount: '0.00', cess_amount: '0.00', round_off_amount: '0.00', total_amount: '189.00', paid_amount: '0.00', balance_due: '189.00', payment_status: 'unpaid', payment_method: 'cash', cancelled: false, cancel_reason: null, created_at: '2026-06-05T11:30:00', item_count: 1, lifecycle_status: 'finalized', original_bill_number: null, original_bill_uuid: null }
const detail = { bill, items: [{ uuid: 'i1', product_uuid: 'p1', product_name: 'Rice', quantity: '2', selling_price: '105.00', subtotal: '210.00', taxable_value: '90.00', gst: '4.50', cgst: '2.25', sgst: '2.25', igst: '0', line_taxable_value: '180.00', line_gst: '9.00', amount: '189.00', gst_percent: '5', unit: 'kg' }], payments: [], credit_notes: [], history: [] }
const settings = { paper_size: 'a4', show: {}, invoice_title: 'TAX INVOICE', gst_scheme: 'regular', shop_name: 'Asha Stores', shop_address: '', shop_phone: '', shop_email: '', upi_id: '', shop_logo: null, digital_signature: null, footer_text: '', invoice_template: 'classic', thermal_template: 'simple', theme_color: null, print_copies: 1, copy_labels: true }
const routes = [...SIGNED_IN, ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }]), ok('GET', '/v1/shops/s1/bills/b1', detail), ok('GET', '/v1/shops/s1/invoice-settings', settings)]

test('Invoice options change paper, design and copies for this bill only, and the PDF asks for them', async () => {
  const created = vi.fn(() => 'blob:pdf')
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  const calls = fakeApi([...routes, ok('GET', /\/bills\/b1\/pdf\?/, '%PDF-1.7')])
  try {
    renderApp('/billing/b1')
    const card = await screen.findByRole('region', { name: 'Invoice options' })
    expect(within(card).getByText(/Saved design and copies/)).toBeInTheDocument()
    await userEvent.selectOptions(within(card).getByLabelText('Design'), 'tally')
    await userEvent.click(within(within(card).getByRole('radiogroup', { name: 'Copies' })).getByLabelText('3'))
    const stage = document.querySelector<HTMLElement>('.paper-stage')!
    expect(stage.querySelectorAll('.invoice-copy')).toHaveLength(3)
    expect(within(stage).getByText('TRIPLICATE FOR SUPPLIER')).toBeInTheDocument()
    expect(within(stage).getAllByRole('article', { name: 'Invoice' })[0]).toHaveAttribute('data-design', 'tally')
    expect(within(card).getByText(/For this bill only/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(calls.filter(c => c.path.includes('/pdf')).map(c => c.path)).toEqual(['/v1/shops/s1/bills/b1/pdf?paper=A4&template=tally&copies=3']))
    // Thermal paper offers the receipt styles; going back to saved settings resets everything.
    await userEvent.selectOptions(within(card).getByLabelText('Paper size'), '80mm')
    expect([...within(card).getByLabelText<HTMLSelectElement>('Design').options].map(o => o.value)).toEqual(['compact', 'advanced', 'simple', 'classic'])
    await userEvent.click(within(card).getByRole('button', { name: 'Use saved settings' }))
    expect(stage.querySelectorAll('.invoice-copy')).toHaveLength(1)
    expect(within(card).getByLabelText('Paper size')).toHaveValue('A4')
    expect(calls.some(c => c.method !== 'GET' && !c.path.includes('/auth/'))).toBe(false)
  } finally { click.mockRestore() }
})
