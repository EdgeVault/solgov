// Chart parts: a line chart with a crosshair, and ruled bars. Blue carries the main series, grey the one
// it is compared with. Every chart can also be read as a table.
import { useId, useState } from 'react'
import type { PointerEvent as Move, ReactNode } from 'react'
import { fmtDate } from './fmt'
import { useHold } from './touch'
import { useWidth } from './width'

export interface Point { t: number; v: number; name?: string; add?: number }
export interface Series { name: string; points: Point[]; context?: boolean }
export interface Mark { t: number; v: number; text: string }

// Round steps that cover the highest value with three to five gridlines.
function ticks(max: number): number[] {
  const raw = (max || 1) / 4, mag = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag
  return Array.from({ length: Math.ceil((max || 1) / step - 1e-9) + 1 }, (_, i) => +(i * step).toPrecision(6))
}

const year = (t: number) => new Date(t).getUTCFullYear()
const nearest = (p: Point[], t: number) => p.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), p[0])

export function LineChart({ series, fmt, height = 260, step, dots, fill, marks = [], label, when = (t) => fmtDate(new Date(t).toISOString()), table }: {
  series: Series[]
  fmt: (v: number) => string
  height?: number
  step?: boolean              // the value holds until the next point
  dots?: boolean
  fill?: boolean
  marks?: Mark[]
  label: string               // what the chart shows, for screen readers
  when?: (t: number) => string
  table: ReactNode
}) {
  const [ref, w] = useWidth()
  const [at, setAt] = useState<number | null>(null)
  const hold = useHold(() => setAt(null), true)
  const id = `h${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const all = series.flatMap((s) => s.points)
  if (!all.length) return <p className="sg-note">There's no history to show right now.</p>
  const t0 = Math.min(...all.map((p) => p.t)), t1 = Math.max(...all.map((p) => p.t))
  const ys = ticks(Math.max(...all.map((p) => p.v))), top = ys[ys.length - 1]
  const left = Math.max(...ys.map((v) => fmt(v).length)) * 7.4 + 12, right = Math.max(...series.map((s) => fmt(s.points[s.points.length - 1]?.v ?? 0).length)) * 8 + 20, up = 12, down = 28
  const x = (t: number) => left + ((t - t0) / (t1 - t0 || 1)) * (w - left - right)
  const y = (v: number) => up + (1 - v / top) * (height - up - down)
  const line = (p: Point[]) => p.map((d, i) => (i === 0 ? `M${x(d.t)} ${y(d.v)}` : step ? `H${x(d.t)}V${y(d.v)}` : `L${x(d.t)} ${y(d.v)}`)).join('')
  const years = Array.from({ length: year(t1) - year(t0) }, (_, i) => year(t0) + 1 + i)
  const every = Math.max(1, Math.ceil(years.length / Math.max(1, Math.floor((w - left) / 64))))
  const now = at === null ? null : series.map((s) => nearest(s.points, at))
  const move = (e: Move<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    setAt(t0 + ((Math.min(w - right, Math.max(left, px)) - left) / (w - left - right)) * (t1 - t0))
  }
  const tipX = now ? x(now[0].t) : 0
  // The latest value beside the end of each line, moved apart when two end close together.
  const ends = series.map((s) => ({ name: s.name, context: s.context, p: s.points[s.points.length - 1], y: y(s.points[s.points.length - 1].v) })).sort((a, b) => a.y - b.y)
  ends.forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 18) })
  return (
    <div className="sg-chart">
      {series.length > 1 ? (
        <ul className="sg-legend">
          {series.map((s) => (
            <li key={s.name} className={s.context ? 'ctx' : undefined}>
              {s.name}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="plot" ref={ref} style={{ height }}>
        {w > 0 ? (
          <svg width={w} height={height} role="img" aria-label={label} onPointerMove={move} {...hold} onPointerDown={(e) => { hold.onPointerDown(e); move(e) }}>
            {ys.map((v) => (
              <g key={v}>
                <line className={v === 0 ? 'base' : 'grid'} x1={left} x2={w - right} y1={y(v)} y2={y(v)} />
                <text className="tick" x={left - 8} y={y(v) + 4} textAnchor="end">
                  {fmt(v)}
                </text>
              </g>
            ))}
            {years.map((n, i) =>
              i % every ? null : (
                <text key={n} className="tick" x={x(Date.UTC(n, 0, 1))} y={height - 8} textAnchor="middle">
                  {n}
                </text>
              ),
            )}
            <defs>
              <pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line className="hatch" x1="1" x2="1" y1="0" y2="7" />
              </pattern>
            </defs>
            <g className="draw">
              {fill ? <path fill={`url(#${id})`} d={`${line(series[0].points)}V${y(0)}H${x(series[0].points[0].t)}Z`} /> : null}
              {[...series].reverse().map((s) => (
                <path key={s.name} className={s.context ? 'line ctx' : 'line'} d={line(s.points)} />
              ))}
            </g>
            {ends.map((e) => (
              <g key={e.name} className={e.context ? 'end ctx' : 'end'}>
                <circle cx={x(e.p.t)} cy={y(e.p.v)} r="4.5" />
                <text x={x(e.p.t) + 11} y={e.y + 5}>
                  {fmt(e.p.v)}
                </text>
              </g>
            ))}
            {dots ? series[0].points.map((p, i) => <circle key={i} className="dot" r="4" cx={x(p.t)} cy={y(p.v)} />) : null}
            {w > 620
              ? marks.map((m) => {
                  const end = x(m.t) > left + (w - left) * 0.3
                  return (
                    <text key={m.text} className="mark" x={x(m.t) + (end ? -10 : 10)} y={y(m.v) + (end ? -6 : 16)} textAnchor={end ? 'end' : 'start'}>
                      {m.text}
                    </text>
                  )
                })
              : null}
            {now ? (
              <g>
                <line className="cross" x1={tipX} x2={tipX} y1={up} y2={y(0)} />
                {now.map((p, i) => (
                  <circle key={i} className={series[i].context ? 'dot big ctx' : 'dot big'} r="5" cx={x(p.t)} cy={y(p.v)} />
                ))}
              </g>
            ) : null}
          </svg>
        ) : null}
        {now ? (
          <div className="sg-tip" style={tipX > w / 2 ? { right: w - tipX + 12 } : { left: tipX + 12 }}>
            <span className="d">{when(now[0].t)}</span>
            {now.map((p, i) => (
              <span key={i}>
                {p.name ? (
                  <>
                    <strong>{p.name}</strong>
                    {p.add ? ` ${fmt(p.add)}` : ''}
                    <br />
                    {fmt(p.v)} in total
                  </>
                ) : (
                  <>
                    <strong>{fmt(p.v)}</strong>
                    {series.length > 1 ? ` ${series[i].name}` : ''}
                  </>
                )}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <details className="sg-asrows">
        <summary>Show as a table</summary>
        {table}
      </details>
    </div>
  )
}

export function Stats({ items }: { items: [string, string, ReactNode?][] }) {
  return (
    <dl className="sg-stats">
      {items.map(([k, v, n]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>
            {v}
            {n ? <small>{n}</small> : null}
          </dd>
        </div>
      ))}
    </dl>
  )
}
