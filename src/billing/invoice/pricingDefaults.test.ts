import { expect, test } from 'vitest'
import type { InvoiceSettings } from '../queries'
import { pricingSettingsProblems } from './pricingDefaults'

const base = { default_gst_percent: '18' } as InvoiceSettings

for (const value of ['0', '0.2500', '.25', '+5', '18.', '-0', '3', '5', '12', '18.000', '28', '40']) {
  test(`valid edited default GST ${value} matches exact write bounds`, () => {
    expect(pricingSettingsProblems(base, { ...base, default_gst_percent: value })).toEqual({})
  })
}
for (const value of ['', '7', 'NaN', '1e1', '-1']) {
  test(`invalid edited default GST ${value} is not rounded or clamped`, () => {
    expect(pricingSettingsProblems(base, { ...base, default_gst_percent: value })).toHaveProperty('default_gst_percent')
  })
}

test('an untouched legacy default is not reinterpreted', () => {
  const legacy = { ...base, default_gst_percent: '7.123456789012345678' }
  expect(pricingSettingsProblems(legacy, { ...legacy })).toEqual({})
})
