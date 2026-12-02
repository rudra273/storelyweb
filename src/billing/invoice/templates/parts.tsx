// Blocks every page design shares (Android page_kit.dart, page_blocks.dart, page_table.dart).
// Designs only arrange these; every string already sits in the InvoiceView.
import type { CSSProperties, ReactNode } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { tones } from '../designs'
import type { InvoiceColumn, InvoiceColumnKind, InvoiceField, InvoiceParty, InvoiceTable, InvoiceView } from '../view/types'
import { FLEX, isA5, keptColumns, LEFT, metaValue } from './layout'

export interface PageProps { view: InvoiceView }

/** Root of a page design: paper size class and the theme tones as CSS variables. */
export function PageRoot({ view, design, fallback, children }: { view: InvoiceView; design: string; fallback?: string; children: ReactNode }) {
  const t = tones(view.style.accentColor, fallback)
  const style = { '--inv-accent': t.accent, '--inv-accent-ink': t.accentInk, '--inv-tint': t.tint, '--inv-wash': t.wash } as CSSProperties
  return <article className={`inv inv-${design} ${view.paper === 'A5' ? 'inv-a5' : 'inv-a4'}`} style={style} aria-label="Invoice" data-design={design}>
    {view.copyLabel && <p className="inv-copy-label">{view.copyLabel}</p>}
    {children}
  </article>
}

export function Label({ children }: { children: ReactNode }) {
  return <p className="inv-label">{children}</p>
}

export function Logo({ view, size }: { view: InvoiceView; size: number }) {
  if (!view.logo) return null
  return <img className="inv-logo" src={view.logo} alt={`${view.shopName} logo`} style={{ width: `${size}pt`, height: `${size}pt` }} />
}

export function VoidBanner({ view }: PageProps) {
  return view.voidLabel ? <p className="inv-void">{view.voidLabel}</p> : null
}

/** Document title with the composition legend under it. */
export function Title({ view, className = '' }: PageProps & { className?: string }) {
  if (!view.showTitle) return null
  return <div className={`inv-title-block ${className}`}>
    <h2 className="inv-title">{view.document.title}</h2>
    {view.document.legend && <p className="inv-legend">{view.document.legend}</p>}
  </div>
}

export function Seller({ view, joined = false }: PageProps & { joined?: boolean }) {
  const s = view.seller
  if (!s) return null
  return <div className="inv-seller">
    {s.name && <p className="inv-shop-name">{s.name}</p>}
    {joined ? s.details.length > 0 && <p className="inv-seller-line">{s.details.join('  |  ')}</p> : s.details.map(line => <p key={line} className="inv-seller-line">{line}</p>)}
  </div>
}

export function Party({ party, heading, joined = false }: { party: InvoiceParty; heading?: string; joined?: boolean }) {
  return <div className="inv-party">
    <Label>{heading ?? party.heading}</Label>
    {party.name && <p className="inv-party-name">{party.name}</p>}
    {joined ? party.details.length > 0 && <p className="inv-party-line">{party.details.join('  |  ')}</p> : party.details.map(line => <p key={line} className="inv-party-line">{line}</p>)}
  </div>
}

/** Meta fields as label / value rows. */
export function MetaRows({ view, fields = view.meta }: PageProps & { fields?: InvoiceField[] }) {
  if (!fields.length) return null
  return <dl className="inv-meta">
    {fields.map(f => <div key={f.kind}><dt>{f.label}</dt><dd className={f.kind === 'number' ? 'strong' : undefined}>{metaValue(view, f)}</dd></div>)}
  </dl>
}

export interface Trailer { label: string; value: string; bold?: boolean }

/** The item table: chosen columns, optional tax rates under amounts, a totals row or trailer rows. */
export function ItemTable({ view, columns, rows, rates, totals, trailers, maxA5, hide, className = '', labels }: {
  view: InvoiceView; columns: InvoiceColumn[]; rows: string[][]; rates?: (string | null)[][]; totals?: string[]; trailers?: Trailer[]
  maxA5: number; hide?: InvoiceColumnKind[]; className?: string; labels?: Partial<Record<InvoiceColumnKind, string>>
}) {
  const keep = keptColumns(columns, { compact: isA5(view), max: maxA5, hide })
  if (!keep.length) return null
  const flex = keep.map(i => FLEX[columns[i]!.kind] ?? 1)
  const all = flex.reduce((a, b) => a + b, 0)
  const align = (i: number) => (LEFT.has(columns[i]!.kind) ? undefined : 'num')
  const itemAt = keep.findIndex(i => columns[i]!.kind === 'item')
  // A unit column that is hidden or dropped joins the quantity ('20 pcs').
  const qty = columns.findIndex(c => c.kind === 'quantity')
  const unit = columns.findIndex(c => c.kind === 'unit')
  const joinUnit = qty >= 0 && unit >= 0 && !keep.includes(unit)
  const cell = (row: string[], i: number) => (i === qty && joinUnit ? `${row[qty]} ${row[unit]}`.trim() : row[i])
  return <table className={`inv-table ${className}`}>
    <colgroup>{flex.map((f, n) => <col key={n} style={{ width: `${(f / all) * 100}%` }} />)}</colgroup>
    <thead><tr>{keep.map(i => <th key={i} scope="col" className={align(i)}>{labels?.[columns[i]!.kind] ?? columns[i]!.label}</th>)}</tr></thead>
    <tbody>
      {rows.map((row, r) => <tr key={r}>{keep.map(i => {
        const rate = rates?.[r]?.[i]
        return <td key={i} className={align(i)}>{rate ? <><span className="inv-rate">{rate}</span> {row[i]}</> : cell(row, i)}</td>
      })}</tr>)}
      {trailers?.map((t, n) => <tr key={`t${n}`} className={`inv-trailer${t.bold ? ' strong' : ''}`}>
        {keep.map((i, k) => <td key={i} className={k === keep.length - 1 ? 'num' : k === Math.max(0, itemAt) ? 'num' : undefined}>{k === keep.length - 1 ? t.value : k === Math.max(0, itemAt) ? t.label : ''}</td>)}
      </tr>)}
    </tbody>
    {totals && <tfoot><tr>{keep.map(i => <td key={i} className={align(i)}>{totals[i]}</td>)}</tr></tfoot>}
  </table>
}

/** The table a design draws: the GST tax table on a GST bill, else the plain item columns. */
export function Items({ view, maxTax, maxPlain, withTotals = false, withRates = true, hide, className }: { view: InvoiceView; maxTax: number; maxPlain: number; withTotals?: boolean; withRates?: boolean; hide?: InvoiceColumnKind[]; className?: string }) {
  const t = view.taxTable
  return t
    ? <ItemTable view={view} columns={t.columns} rows={t.rows} rates={withRates ? t.rates : undefined} totals={withTotals ? t.totals : undefined} maxA5={maxTax} hide={hide} className={className} />
    : <ItemTable view={view} columns={view.columns} rows={view.rows} maxA5={maxPlain} hide={hide} className={className} />
}

export function HsnTable({ table, className = '' }: { table: InvoiceTable; className?: string }) {
  return <section className="inv-hsn">
    <Label>HSN/SAC summary</Label>
    <table className={`inv-table ${className}`}>
      <thead><tr>{table.headers.map((h, i) => <th key={h} scope="col" className={i === 0 ? 'center' : 'num'}>{h}</th>)}</tr></thead>
      <tbody>{table.rows.map((row, r) => <tr key={r}>{row.map((cell, i) => <td key={i} className={i === 0 ? 'center' : 'num'}>{cell}</td>)}</tr>)}</tbody>
    </table>
  </section>
}

/** Totals as label / amount rows; the grand total bold and larger. */
export function Totals({ view, filled = false, ruled = true }: PageProps & { filled?: boolean; ruled?: boolean }) {
  if (!view.totals.length && !view.mrpSavingText) return null
  return <dl className={`inv-totals${filled ? ' filled' : ''}${ruled ? ' ruled' : ''}`}>
    {view.totals.map(t => <div key={t.kind} className={t.style}><dt>{t.label}</dt><dd>{t.text}</dd></div>)}
    {view.mrpSavingText && <p className="inv-saving">{view.mrpSavingText}</p>}
  </dl>
}

export function AmountInWords({ view, label = 'Amount in words' }: PageProps & { label?: string }) {
  if (!view.amountInWords) return null
  return <div className="inv-words"><Label>{label}</Label><p className="strong">{view.amountInWords}</p></div>
}

export function PaymentLines({ view }: PageProps) {
  const lines = view.payment.lines
  if (!lines.length) return null
  return <dl className="inv-pay">{lines.map(l => <div key={l.label}><dt>{l.label}</dt><dd className={l.bold ? 'strong' : undefined}>{l.value}</dd></div>)}</dl>
}

export function Bank({ view }: PageProps) {
  const bank = view.payment.bankDetails
  if (!bank || !view.document.showsBalance) return null
  return <div className="inv-bank"><Label>Bank details</Label><p>{bank}</p></div>
}

export function UpiQr({ view, size }: PageProps & { size: number }) {
  const upi = view.payment.upi
  if (!upi) return null
  const px = Math.round(size * (isA5(view) ? 0.85 : 1) * (4 / 3))
  return <div className="inv-upi">
    <QRCodeSVG value={upi.link} size={px} level="M" marginSize={0} role="img" aria-label={`UPI QR code: ${upi.caption}`} />
    <p className="strong">{upi.caption}</p>
    <p className="muted">{upi.upiId}</p>
  </div>
}

/** Notes, terms and footer text, stacked. */
export function Remarks({ view, footer = true }: PageProps & { footer?: boolean }) {
  return <>
    {view.notes && <div className="inv-remark"><Label>Notes</Label><p>{view.notes}</p></div>}
    {view.termsText && <div className="inv-remark"><Label>Terms &amp; conditions</Label><p className="muted">{view.termsText}</p></div>}
    {footer && view.footerText && <p className="inv-footer-text">{view.footerText}</p>}
  </>
}

/** 'for SHOP NAME', the signature (or room to sign), 'Authorised Signatory'. */
export function Signatory({ view }: PageProps) {
  return <div className="inv-sign">
    <p className="strong">for {view.shopName}</p>
    <div className="inv-sign-space">{view.signature && <img src={view.signature} alt="Signature" />}</div>
    <p className="muted">Authorised Signatory</p>
  </div>
}
