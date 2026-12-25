import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { count, formatDay } from '../shared'
import type { Day } from '../contract'
import { niceMax, type Series } from './data'

const HEIGHT = 210, LEFT = 38, RIGHT = 8, TOP = 8, BOTTOM = 26

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(560)
  useEffect(() => {
    const node = ref.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(entries => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0)
      if (next > 0) setWidth(next)
    })
    watch.observe(node)
    return () => watch.disconnect()
  }, [])
  return { ref, width }
}

/** One plot over time: a line, or bars stacked in a fixed order. Pointer, touch and arrow keys read the same values. */
export function TimeChart({ kind, title, labels, series }: { kind: 'line' | 'bars'; title: string; labels: string[]; series: Series[] }) {
  const { ref, width } = useWidth()
  const [at, setAt] = useState<number | null>(null)
  const n = labels.length
  const plotWidth = Math.max(80, width - LEFT - RIGHT), plotHeight = HEIGHT - TOP - BOTTOM
  const step = plotWidth / Math.max(1, n)
  const totals = labels.map((_, i) => kind === 'bars' ? series.reduce((t, s) => t + s.values[i]!, 0) : Math.max(...series.map(s => s.values[i]!)))
  const max = niceMax(Math.max(1, ...totals))
  const x = (i: number) => LEFT + step * (i + 0.5)
  const y = (v: number) => TOP + plotHeight - (v / max) * plotHeight
  const every = Math.ceil(n / Math.max(2, Math.floor(plotWidth / 84)))
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setAt(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - box.left - LEFT) / step))))
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { setAt(null); return }
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!by) return
    e.preventDefault()
    setAt(now => Math.max(0, Math.min(n - 1, now === null ? n - 1 : now + by)))
  }
  const hover = at !== null && at < n ? at : null
  return <div className="pf-plot" ref={ref} role="group" aria-label={`${title} chart. Use the left and right arrow keys to read values, or open the table.`}
    tabIndex={0} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
    <svg viewBox={`0 0 ${width} ${HEIGHT}`} height={HEIGHT} aria-hidden="true">
      {[0, 1, 2, 3, 4].map(k => { const v = max / 4 * k; return <g key={k}><line className="pf-grid" x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} /><text x={LEFT - 8} y={y(v) + 4} textAnchor="end">{count(v)}</text></g> })}
      {labels.map((l, i) => i % every === 0 && x(i) < width - 26 ? <text key={i} x={x(i)} y={HEIGHT - 6} textAnchor="middle">{l.split(' – ')[0]}</text> : null)}
      {kind === 'line'
        ? series.map(s => <polyline key={s.name} points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)
        : labels.map((_, i) => <StackedBar key={i} x={x(i)} width={Math.min(24, Math.max(3, step - 2))} values={series.map(s => s.values[i]!)} colors={series.map(s => s.color)} y={y} dim={hover !== null && hover !== i} />)}
      {kind === 'line' && hover !== null && <><line className="pf-cross" x1={x(hover)} x2={x(hover)} y1={TOP} y2={TOP + plotHeight} />{series.map(s => <circle key={s.name} cx={x(hover)} cy={y(s.values[hover]!)} r="5" fill={s.color} stroke="var(--surface)" strokeWidth="2" />)}</>}
    </svg>
    <div role="status">{hover !== null && <div className="pf-tip" style={x(hover) > width / 2 ? { right: width - x(hover) + 12 } : { left: x(hover) + 12 }}>
      <small>{labels[hover]}</small>
      {series.map(s => <div key={s.name}><i style={{ background: s.color }} /><strong>{count(s.values[hover]!)}</strong> {s.name}</div>)}
    </div>}</div>
  </div>
}

function StackedBar({ x, width, values, colors, y, dim }: { x: number; width: number; values: number[]; colors: string[]; y: (v: number) => number; dim: boolean }) {
  const top = values.reduce((last, v, i) => v ? i : last, -1)
  const bases = values.map((_, i) => values.slice(0, i).reduce((t, v) => t + v, 0))
  return <g opacity={dim ? 0.45 : 1}>{values.map((v, i) => {
    if (!v) return null
    const bottom = y(bases[i]!), height = Math.max(1, bottom - y(bases[i]! + v) - (i < top ? 2 : 0))
    const r = i === top ? Math.min(4, height, width / 2) : 0
    return <path key={i} fill={colors[i]} d={`M${x - width / 2},${bottom}v${-(height - r)}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}v${height - r}Z`} />
  })}</g>
}

/** A chart with its heading, legend and the same numbers as a table. */
export function ChartCard({ title, note, kind, labels, series, first = 'Day', empty }: { title: string; note?: ReactNode; kind: 'line' | 'bars'; labels: string[]; series: Series[]; first?: string; empty?: string }) {
  const nothing = !labels.length || series.every(s => s.values.every(v => !v))
  return <section className="card pf-card">
    <h2>{title}</h2>{note && <p className="pf-sub">{note}</p>}
    {nothing ? <p className="pf-none">{empty ?? 'Nothing in this period.'}</p> : <>
      {series.length > 1 && <div className="pf-legend">{series.map(s => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>}
      <TimeChart kind={kind} title={title} labels={labels} series={series} />
      <details className="pf-values"><summary>Show as a table<span className="sr-only">: {title}</span></summary>
        <div className="table-wrap" role="region" aria-label={`${title} table`} tabIndex={0}><table className="table"><thead><tr><th>{first}</th>{series.map(s => <th key={s.name} className="num">{s.name}</th>)}</tr></thead>
          <tbody>{labels.map((l, i) => <tr key={i}><td>{l}</td>{series.map(s => <td key={s.name} className="num">{count(s.values[i]!)}</td>)}</tr>).reverse()}</tbody></table></div>
      </details></>}
  </section>
}

/** Amounts side by side; every value is written out, so the bars only help the eye. */
export function Bars({ rows, max }: { rows: { label: string; value: number; text?: string }[]; max?: number }) {
  const top = Math.max(1, max ?? Math.max(...rows.map(r => r.value)))
  return <dl className="pf-bars">{rows.map(r => <div key={r.label}><dt>{r.label}</dt><dd className="pf-track" aria-hidden="true"><i style={{ width: `${Math.min(100, r.value / top * 100)}%` }} /></dd><dd><strong>{r.text ?? count(r.value)}</strong></dd></div>)}</dl>
}

export function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const part = max > 0 ? Math.min(100, used / max * 100) : 0
  return <div className="pf-meter"><div><span>{label}</span><strong>{count(used)} of {count(max)}</strong></div>
    <div className={part >= 80 ? 'pf-meter-bar warn' : 'pf-meter-bar'} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(used, max)} aria-valuetext={`${count(used)} of ${count(max)}`}><i style={{ width: `${part}%` }} /></div></div>
}

/** One square a day. Days before counting began are outlined, not shown as inactive. */
export function DayDots({ days, active, recordedFrom }: { days: Day[]; active: Day[]; recordedFrom: Day | null }) {
  const on = new Set(active)
  const counted = days.filter(d => recordedFrom && d >= recordedFrom)
  const total = counted.filter(d => on.has(d)).length
  return <><p className="muted">{counted.length ? `${total} of the last ${counted.length} days` : 'Counting has not started.'}{counted.length > 0 && counted.length < days.length && ` · counting since ${formatDay(counted[0]!, true)}`}</p>
    <div className="pf-dots" aria-hidden="true">{days.map(d => { const known = counted.includes(d); return <i key={d} className={!known ? 'unknown' : on.has(d) ? 'on' : ''} title={`${formatDay(d)}: ${!known ? 'not counted' : on.has(d) ? 'active' : 'not active'}`} /> })}</div></>
}
