import { describe, expect, test } from 'vitest'
import { isCess, splitTax, taxLabel } from './tax'

describe('splitTax follows the API billing math', () => {
  test('inclusive GST + cess: taxable = net / (1 + (gst + cess) / 100), as the API bills ₹140 at 28% + 12%', () => {
    expect(splitTax({ amount: '140', gst: '28', cess: '12' })).toEqual({ taxable: '100.00', gst: '28.00', cess: '12.00', total: '140.00' })
  })

  test('exclusive GST + cess: each rate on the net amount, added on top (₹280 → ₹392)', () => {
    expect(splitTax({ amount: '280', gst: '28', cess: '12', mode: 'exclusive' })).toEqual({ taxable: '280.00', gst: '78.40', cess: '33.60', total: '392.00' })
  })

  test('with GST and cess, the rounding remainder goes to GST', () => {
    // 100 / 1.30 = 76.923 → 76.92; cess 100 × 12 / 130 = 9.2307 → 9.23; GST takes what is left.
    const split = splitTax({ amount: '100', gst: '18', cess: '12' })!
    expect(split).toEqual({ taxable: '76.92', gst: '13.85', cess: '9.23', total: '100.00' })
  })

  test('with cess as the only tax, the rounding remainder goes to cess', () => {
    // 100 / 1.03 = 97.087 → 97.09; cess is the rest.
    expect(splitTax({ amount: '100', gst: '0', cess: '3' })).toEqual({ taxable: '97.09', gst: '0.00', cess: '2.91', total: '100.00' })
  })

  test('GST alone keeps the existing split', () => {
    expect(splitTax({ amount: '118', gst: '18' })).toEqual({ taxable: '100.00', gst: '18.00', cess: '0.00', total: '118.00' })
  })

  test.each(['exempt', 'none'] as const)('%s items carry no GST or cess, whatever rate is stored', taxType => {
    expect(splitTax({ amount: '60', gst: '18', cess: '5', taxType })).toEqual({ taxable: '60.00', gst: '0.00', cess: '0.00', total: '60.00' })
    expect(splitTax({ amount: '60', gst: '18', cess: '5', taxType, mode: 'exclusive' })).toEqual({ taxable: '60.00', gst: '0.00', cess: '0.00', total: '60.00' })
  })

  test('a shop not charging GST charges no tax', () => {
    expect(splitTax({ amount: '140', gst: '28', cess: '12', registered: false })?.total).toBe('140.00')
  })

  test('fractional rates round half away from zero', () => {
    // 0.25% of 10.00 exclusive is 0.025 → 0.03.
    expect(splitTax({ amount: '10', gst: '0.25', mode: 'exclusive' })).toEqual({ taxable: '10.00', gst: '0.03', cess: '0.00', total: '10.03' })
  })

  test('text that is not an amount gives nothing', () => {
    expect(splitTax({ amount: 'abc', gst: '18' })).toBeNull()
  })
})

test('cess must be 0–100 with up to 4 decimals', () => {
  expect(isCess('12')).toBe(true)
  expect(isCess('12.5')).toBe(true)
  expect(isCess('100')).toBe(true)
  expect(isCess('101')).toBe(false)
  expect(isCess('-1')).toBe(false)
  expect(isCess('')).toBe(false)
})

test('tax labels read naturally', () => {
  expect(taxLabel('taxable', '18', '12')).toBe('GST 18% + 12% cess')
  expect(taxLabel('taxable', '5', '0')).toBe('GST 5%')
  expect(taxLabel('exempt', '0', '0')).toBe('Tax exempt')
  expect(taxLabel('none', null, null)).toBe('None (non-GST)')
  expect(taxLabel('taxable', null, null)).toBe('Default GST')
})
