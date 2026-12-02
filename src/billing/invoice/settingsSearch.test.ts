import { expect, test } from 'vitest'
import { findSettings } from './settingsSearch'

test('settings labels and aliases use trimmed case-insensitive literal substring matching', () => {
  expect(findSettings('  RoUnD oFf  ').map(entry => entry.id)).toEqual(['tax'])
  expect(findSettings('profit margin')).toEqual([])
  expect(findSettings('thermal').map(entry => entry.id)).toEqual(['design'])
  expect(findSettings('reorder').map(entry => entry.id)).toEqual(['stock'])
  expect(findSettings('HSN').map(entry => entry.id)).toEqual(['columns'])
  expect(findSettings('printer').map(entry => entry.id)).toEqual(['print'])
  expect(findSettings('copies').map(entry => entry.id)).toEqual(['print'])
  expect(findSettings('prefix').map(entry => entry.id)).toEqual(['numbering'])
  expect(findSettings('GST scheme').map(entry => entry.id)).toEqual(['tax'])
  expect(findSettings('invoice layout').map(entry => entry.id)).toEqual(['design'])
  expect(findSettings('UPI').map(entry => entry.id)).toEqual(['payment'])
  for (const query of ['', '   ', '.*', '%', '_', '[', 'customer-secret-value']) expect(findSettings(query)).toEqual([])
})
