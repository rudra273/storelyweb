import { expect, test } from 'vitest'
import { matchParty } from './partyMatch'

// The phone runs the same table in test/ai/party_match_test.dart.
const saved = ['Rameshwar Traders', 'Ravi', 'Ravi Kumar', 'Ravi Shah', 'Suresh Kumar', 'सुरेश'].map(name => ({ name }))

test.each<[string, string | undefined, string[], boolean]>([
  ['suresh', 'Suresh Kumar', [], false],
  ['Kumar, Suresh', 'Suresh Kumar', [], false],
  ['Ravi Shah', 'Ravi Shah', [], false],
  ['सुरेश', 'सुरेश', [], false],
  ['Ravi', undefined, ['Ravi', 'Ravi Kumar', 'Ravi Shah'], true],
  ['Kumar', undefined, ['Ravi Kumar', 'Suresh Kumar'], false],
  ['Ramesh', undefined, ['Rameshwar Traders'], false],
  ['Ram', undefined, ['Rameshwar Traders'], false],
  ['Mohan', undefined, [], false],
  ['Suresh Gupta', undefined, [], false],
  ['...', undefined, [], false],
])('“%s”', (said, only, options, exact) => {
  const match = matchParty(said, saved)
  expect(match.only?.name).toBe(only)
  expect(match.options.map(o => o.name)).toEqual(options)
  expect(match.exact).toBe(exact)
})
