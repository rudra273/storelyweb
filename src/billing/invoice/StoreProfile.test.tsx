import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { focusManager } from '@tanstack/react-query'
import { SIGNED_IN, fakeApi, ok, renderApp } from '../../test-utils'
import { settingsChanges } from './settingsRevision'
import { extraDetailsProblem, panFromGstin, panProblem, pincodeProblem } from './settings/storeProfile'
import { shopFullAddress } from './view/buildInvoiceView'
import type { InvoiceSettings } from '../queries'

afterEach(() => { vi.unstubAllGlobals(); focusManager.setFocused(undefined) })

const SHOP = ok('GET', '/v1/shops', [{ shop_id: 's1', name: 'Asha Stores', role: 'owner' }])
const SETTINGS = {
  revision: 's1:7',
  shop_name: 'Asha Stores', shop_phone: null, shop_email: null, shop_gstin: null, shop_address: '14 Market Road',
  shop_city: 'Pune', shop_state_code: null, shop_pincode: null, shop_pan: null,
  shop_business_types: ['retailer'], shop_industry_type: null, shop_tds_enabled: false, shop_tcs_enabled: false,
  shop_extra_details: [{ name: 'MSME', value: 'UDYAM-1' }],
  gst_registered: false, gst_scheme: 'unregistered', invoice_title: 'TAX INVOICE', footer_text: 'Thank you for your business.',
  paper_size: 'a4', upi_id: null, terms_text: null, bank_details: null, round_off_total: true, show: {},
}

describe('store profile helpers', () => {
  test('checks PAN, pincode and detail rows like the server', () => {
    expect(panProblem('abcde1234f')).toBeNull()
    expect(panProblem('ABCDE12345')).toMatch(/10 characters/)
    expect(pincodeProblem('411001')).toBeNull()
    expect(pincodeProblem('011001')).toMatch(/6 digits/)
    expect(extraDetailsProblem([{ name: 'MSME', value: '' }])).toMatch(/both a name and a value/)
    expect(extraDetailsProblem([{ name: ' ', value: ' ' }])).toBeNull()
    expect(panFromGstin('27abcde1234f1z5')).toBe('ABCDE1234F')
    expect(panFromGstin('27ABCDE1234F1Z')).toBeNull()
  })

  test('full address matches the phone and server', () => {
    expect(shopFullAddress({ shop_address: ' 14  Market Road ', shop_city: 'Pune', shop_pincode: '411001', shop_state_code: '27' }))
      .toBe('14 Market Road, Pune - 411001, Maharashtra')
    expect(shopFullAddress({ shop_address: null, shop_city: null, shop_pincode: null, shop_state_code: '25' })).toBe('Daman and Diu')
    expect(shopFullAddress({ shop_address: null, shop_city: null, shop_pincode: null, shop_state_code: null })).toBeNull()
  })

  test('lists are sent whole only when they really change', () => {
    const base = SETTINGS as unknown as InvoiceSettings
    expect(settingsChanges(base, { ...base, shop_business_types: ['retailer'], shop_extra_details: [{ name: ' MSME ', value: 'UDYAM-1' }, { name: '', value: '' }] })).toEqual({})
    expect(settingsChanges(base, { ...base, shop_business_types: ['services', 'retailer'] })).toEqual({ shop_business_types: ['retailer', 'services'] })
    expect(settingsChanges(base, { ...base, shop_extra_details: [] })).toEqual({ shop_extra_details: [] })
  })
})

test('the Store profile tab edits the new fields and GSTIN fills PAN and state', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, ok('GET', '/v1/shops/s1/invoice-settings', SETTINGS),
    ok('PATCH', '/v1/shops/s1/invoice-settings', SETTINGS)])
  renderApp('/settings')
  await userEvent.click(await screen.findByRole('tab', { name: 'Store profile' }))
  expect(screen.getByRole('textbox', { name: 'City' })).toHaveValue('Pune')
  expect(screen.getByRole('textbox', { name: 'Detail 1 value' })).toHaveValue('UDYAM-1')

  await userEvent.type(screen.getByRole('textbox', { name: 'GSTIN' }), '27abcde1234f1z5')
  expect(screen.getByRole('textbox', { name: 'PAN' })).toHaveValue('ABCDE1234F')
  expect(screen.getByRole('combobox', { name: 'State' })).toHaveValue('27')

  await userEvent.type(screen.getByRole('textbox', { name: 'Pincode' }), '41a1001')
  expect(screen.getByRole('textbox', { name: 'Pincode' })).toHaveValue('411001')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Wholesaler' }))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Industry type' }), 'hardware')
  await userEvent.click(screen.getByRole('switch', { name: 'TCS (tax collected at source)' }))
  await userEvent.click(screen.getByRole('button', { name: 'Remove detail 1' }))
  await userEvent.click(screen.getByRole('button', { name: '+ Add detail' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'Detail 1 name' }), 'Website')
  await userEvent.type(screen.getByRole('textbox', { name: 'Detail 1 value' }), 'asha.example')

  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({
    shop_gstin: '27ABCDE1234F1Z5', shop_pan: 'ABCDE1234F', shop_state_code: '27', shop_pincode: '411001',
    shop_industry_type: 'hardware', shop_tcs_enabled: true,
    shop_business_types: ['retailer', 'wholesaler'], shop_extra_details: [{ name: 'Website', value: 'asha.example' }],
    expected_revision: 's1:7',
  }))
})

test('a half-filled detail or a bad PAN stops the save on the Store profile tab', async () => {
  const calls = fakeApi([...SIGNED_IN, SHOP, ok('GET', '/v1/shops/s1/invoice-settings', SETTINGS)])
  renderApp('/settings')
  await userEvent.click(await screen.findByRole('tab', { name: 'Store profile' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'PAN' }), 'ABC')
  await userEvent.click(screen.getByRole('button', { name: '+ Add detail' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'Detail 2 name' }), 'Website')
  await userEvent.click(screen.getByRole('tab', { name: 'Invoice' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  expect(await screen.findByText(/10 characters, like ABCDE1234F/)).toBeInTheDocument()
  expect(screen.getByText(/both a name and a value/)).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: 'Store profile' })).toHaveAttribute('aria-selected', 'true')
  expect(calls.some(c => c.method === 'PATCH')).toBe(false)
})
