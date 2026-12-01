import { Navigate, useLocation, useParams } from 'react-router'
import { can } from '../permissions'
import { useShop } from '../shops/context'
import { SupplierDetailPage } from '../products/suppliers/SupplierDetailPage'
import { CustomerParty } from './CustomerParty'
import { Empty } from '../components/ui/ui'

/** `/parties/customer/:id` or `/parties/supplier/:id`. */
export function PartyDetailRoute() {
  const { type, id = '' } = useParams()
  const { current, role } = useShop()
  const shop = current?.shop_id
  // Keyed by shop so an open form never carries into another shop.
  if (type === 'customer') return <CustomerParty key={`${shop}/${id}`} id={id} />
  if (type === 'supplier' && can(role, 'products.edit')) return <SupplierDetailPage key={`${shop}/${id}`} id={id} />
  return <Empty title="You do not have access to this page">Ask the shop owner if you need it.</Empty>
}

/** The old Customers and Suppliers addresses open Parties. */
export function LegacyPartyRedirect({ type }: { type: 'customer' | 'supplier' }) {
  const { id } = useParams()
  const { search } = useLocation()
  if (id) return <Navigate replace to={`/parties/${type}/${id}`} />
  const params = new URLSearchParams(search)
  params.delete('owing')
  params.set('type', type)
  return <Navigate replace to={`/parties?${params}`} />
}
