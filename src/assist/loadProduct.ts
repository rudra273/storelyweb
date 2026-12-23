import { api } from '../api/client'
import type { Product, ProductDetail } from '../products/queries'

/** Today's price and stock. The server's match carries only an ID. */
export async function loadProduct(shop: string, uuid: string): Promise<Product> {
  const { product } = await api.get<ProductDetail>(`/v1/shops/${encodeURIComponent(shop)}/products/${encodeURIComponent(uuid)}`)
  if (product.uuid !== uuid) throw new Error('The catalogue returned a different product.')
  return product
}
