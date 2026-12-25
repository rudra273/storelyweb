import { expect, test, vi } from 'vitest'
import type { Product, ProductPage } from '../products/queries'
import { catalogPage, resolveAdds } from './editor'

const page = (...names: string[]): ProductPage => ({
  items: names.map((name, i) => ({ name, uuid: String(i), selling_price: '25', unit_name: 'pack' } as Product)),
  next_cursor: null,
  total: names.length,
})
const resolve = (found: ProductPage) => resolveAdds([], 0, [{ op: 'add', op_id: 'm', mention: 'दूध', quantity: '1', unit: 'pack' }], [found])

test('prefers exact local names and never guesses between duplicate exact matches', async () => {
  const search = vi.fn(async () => page('दूध', 'दूध'))
  const result = resolve(await catalogPage('दूध', search))
  expect(search).toHaveBeenCalledOnce()
  expect(result.results[0]?.status).toBe('needs_choice')
  expect(result.next).toHaveLength(0)
})

test('Hindi input falls back to an exact English name only when no exact Hindi match exists', async () => {
  const search = vi.fn(async (name: string) => name === 'milk' ? page('Milk powder', 'Milk') : page())
  expect(resolve(await catalogPage('दूध', search)).next[0]?.product.name).toBe('Milk')
  expect(search.mock.calls).toEqual([['दूध'], ['milk']])
  expect(resolve(page('Milk powder')).results[0]?.status).toBe('needs_choice')
})

test('adds an out-of-stock item, but not one without a price', () => {
  const milk = (change: object) => ({ ...page(), items: [{ ...page('Milk').items[0]!, track_stock: true, quantity: '0', ...change } as Product] })
  expect(resolve(milk({}))).toMatchObject({ results: [{ status: 'applied' }], next: [{ quantity: '1' }] })
  expect(resolve(milk({ selling_price: null }))).toMatchObject({ results: [{ status: 'unavailable' }], next: [] })
})
