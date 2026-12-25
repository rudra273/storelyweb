import { NavIcon } from '../components/layout/NavIcon'

/** The phone's icon and colour for each expense category; one it does not know gets the plain bill. */
const LOOKS: Record<string, [icon: string, background: string, glyph: string]> = {
  Rent: ['home', '#d6e6fa', '#1f4a94'],
  Salary: ['badge', '#d7eedd', '#0f6238'],
  Electricity: ['bolt', '#ffe7a3', '#6b4e00'],
  Transport: ['suppliers', '#fbe0c6', '#8a4207'],
  'Tea & snacks': ['cup', '#cfeeec', '#0d5f5a'],
  Repairs: ['wrench', '#eadcf7', '#54328c'],
  'Phone & internet': ['phone', '#fad7e5', '#8f1f54'],
}

export function ExpenseIcon({ category }: { category: string }) {
  const [icon, background, color] = LOOKS[category] ?? ['invoice', '#e4e6ea', '#3e4149']
  return <span className="avatar square expense-icon" style={{ background, color }} aria-hidden="true"><NavIcon name={icon} /></span>
}
