import addItem from '../../assets/pictures/add-item.webp'
import ask from '../../assets/pictures/ask.webp'
import biller from '../../assets/pictures/biller.webp'
import bills from '../../assets/pictures/bills.webp'
import dayBook from '../../assets/pictures/day-book.webp'
import expenses from '../../assets/pictures/expenses.webp'
import expensesDark from '../../assets/pictures/dark/expenses.webp'
import labels from '../../assets/pictures/labels.webp'
import photo from '../../assets/pictures/photo.webp'
import purchases from '../../assets/pictures/purchases.webp'
import reports from '../../assets/pictures/reports.webp'
import staff from '../../assets/pictures/staff.webp'
import staffDark from '../../assets/pictures/dark/staff.webp'
import reportsDark from '../../assets/pictures/dark/reports.webp'

/** The phone's 3D pictures. A few have their own version for the dark theme. */
const PICTURES = {
  'add-item': [addItem], ask: [ask], biller: [biller], bills: [bills], 'day-book': [dayBook], expenses: [expenses, expensesDark],
  labels: [labels], photo: [photo], purchases: [purchases], reports: [reports, reportsDark], staff: [staff, staffDark],
} satisfies Record<string, [string] | [string, string]>
export type PictureName = keyof typeof PICTURES

/** Decorative: the words beside it say the same thing. */
export function Picture({ name, size }: { name: PictureName; size: number }) {
  const [light, dark] = PICTURES[name] as [string, string?]
  const image = (src: string, only?: string) => <img className={only} src={src} width={size} height={size} alt="" />
  return dark ? <>{image(light, 'light-only')}{image(dark, 'dark-only')}</> : image(light)
}

const files = import.meta.glob<string>('../../assets/pictures/{art,line}/**/*.webp', { eager: true, import: 'default' })
export type ArtName = 'bills' | 'expenses' | 'items' | 'parties' | 'purchases' | 'search' | 'done'
export type LineName = 'day-book' | 'reports' | 'customer-sales' | 'supplier-dues' | 'stock' | 'expiring' | 'purchases' | 'gstr' | 'item-sales'

/** The phone's flat drawings: `art` for empty pages, `line` for report cards. Each has a light and a dark file. */
export function Drawing({ kind, name, width, height }: ({ kind: 'art'; name: ArtName } | { kind: 'line'; name: LineName }) & { width: number; height: number }) {
  const file = (folder: string) => files[`../../assets/pictures/${kind}/${folder}${name}.webp`]
  return <><img className="light-only" src={file('')} width={width} height={height} alt="" /><img className="dark-only" src={file('dark/')} width={width} height={height} alt="" /></>
}
