import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { PricePreview } from '../queries'
import { PriceBreakdown } from './PriceBreakdown'

const base: PricePreview = { selling_price: '118', pre_gst_selling_price: '100', output_gst_amount: '18', purchase_price: '80', purchase_gst_amount: '0', total_cost: '80', cost_known: true, profit_amount: '20', gst_percent: '18', category_name: null, gst_registered: true, cess_percent: '0', tax_type: 'taxable', sales_tax_mode: 'inclusive', purchase_tax_mode: 'exclusive' }

test('the server figures show the cost, the GST in the price and the profit', () => {
  render(<PriceBreakdown preview={base} pending={false} error={null} />)
  expect(screen.getByText('Sales price').closest('div')).toHaveTextContent('₹118.00')
  expect(screen.getByText('In the price: GST (18%)').closest('div')).toHaveTextContent('₹18.00')
  expect(screen.getByText('Profit per unit').closest('div')).toHaveTextContent('₹20.00')
  expect(screen.queryByText(/Margin/)).not.toBeInTheDocument()
})

test('a price without tax says GST is added on bills', () => {
  render(<PriceBreakdown preview={{ ...base, selling_price: '100', sales_tax_mode: 'exclusive' }} pending={false} error={null} />)
  expect(screen.getByText('Added on bills: GST (18%)')).toBeInTheDocument()
  expect(screen.getByText('Sales price').closest('div')).toHaveTextContent('₹100.00 without tax')
})

test('a price with cess shows GST and cess separately, split as billing splits it', () => {
  render(<PriceBreakdown preview={{ ...base, selling_price: '140', output_gst_amount: '40', cost_known: false, profit_amount: null, gst_percent: '28', cess_percent: '12' }} pending={false} error={null} />)
  expect(screen.getByText('In the price: GST (28%)').closest('div')).toHaveTextContent('₹28.00')
  expect(screen.getByText('In the price: Cess (12%)').closest('div')).toHaveTextContent('₹12.00')
})

test('an exempt item says it carries no GST', () => {
  render(<PriceBreakdown preview={{ ...base, tax_type: 'exempt', gst_percent: '0', cost_known: false }} pending={false} error={null} />)
  expect(screen.getByText('Tax exempt: no GST')).toBeInTheDocument()
})
