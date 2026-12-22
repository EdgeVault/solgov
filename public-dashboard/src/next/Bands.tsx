// Bands between two columns: whose tokens on the left, where they are held on the right, each band as wide as
// the money. Drawn at two sizes like the map. Pointing at a name lights its bands.
import { useMemo } from 'react'
import { roundSrc } from '../lib/logos'
import { useHold } from './touch'

export interface Band { from: string; to: string; usd: number }
export interface Side { side: 'from' | 'to'; name: string }
interface Geo { w: number; tall: number; slot: number; gap: number; col: number; bar: number; logo: number; two: boolean }
const WIDE: Geo = { w: 1150, tall: 430, slot: 34, gap: 10, col: 236, bar: 8, logo: 24, two: false }
const TALL: Geo = { w: 344, tall: 330, slot: 38, gap: 8, col: 112, bar: 5, logo: 18, two: true }
interface Node { name: string; usd: number; y: number; h: number; mid: number }

function place(list: [string, number][], total: number, g: Geo): { nodes: Node[]; end: number } {
  let y = 0
  const nodes = list.map(([name, usd]) => {
    const h = Math.max(2, (usd / total) * g.tall), slot = Math.max(g.slot, h), n = { name, usd, h, y: y + (slot - h) / 2, mid: y + slot / 2 }
    y += slot + g.gap
    return n
  })
  return { nodes, end: y - g.gap }
}
const totals = (l: Band[], k: 'from' | 'to') => {
  const m = new Map<string, number>()
  for (const b of l) m.set(b[k], (m.get(b[k]) ?? 0) + b.usd)
  return [...m].sort((a, b) => (/^\d+ others/.test(a[0]) ? 1 : 0) - (/^\d+ others/.test(b[0]) ? 1 : 0) || b[1] - a[1])
}

function Drawing({ g, bands, hot, setHot, nameOf, onPick, money }: { g: Geo } & BandsProps) {
  const hold = useHold(() => setHot(null))
  const d = useMemo(() => {
    const total = bands.reduce((n, b) => n + b.usd, 0)
    const l = place(totals(bands, 'from'), total, g), r = place(totals(bands, 'to'), total, g), h = Math.max(l.end, r.end)
    const down = (s: { nodes: Node[]; end: number }) => s.nodes.map((n) => ({ ...n, y: n.y + (h - s.end) / 2, mid: n.mid + (h - s.end) / 2 }))
    const left = down(l), right = down(r), x1 = g.col + g.bar + 2, x2 = g.w - g.col - g.bar - 2, c = (x2 - x1) * 0.5
    const at = new Map<string, number>([...left.map((n) => [`f${n.name}`, n.y] as const), ...right.map((n) => [`t${n.name}`, n.y] as const)])
    const rank = (s: Node[]) => new Map(s.map((n, i) => [n.name, i])), lr = rank(left), rr = rank(right)
    const paths = [...bands].sort((a, b) => lr.get(a.from)! - lr.get(b.from)! || rr.get(a.to)! - rr.get(b.to)!).map((b) => {
      const t = (b.usd / total) * g.tall, a = at.get(`f${b.from}`)!, z = at.get(`t${b.to}`)!
      at.set(`f${b.from}`, a + t); at.set(`t${b.to}`, z + t)
      const w = Math.max(0.75, t)
      return { ...b, d: `M${x1} ${a}C${x1 + c} ${a} ${x2 - c} ${z} ${x2} ${z}V${z + w}C${x2 - c} ${z + w} ${x1 + c} ${a + w} ${x1} ${a + w}Z` }
    })
    return { left, right, h, paths }
  }, [bands, g])
  const lit = (b: Band) => !!hot && b[hot.side] === hot.name
  const near = new Set(hot ? d.paths.filter(lit).map((b) => (hot.side === 'from' ? `t${b.to}` : `f${b.from}`)) : [])
  const node = (n: Node, side: 'from' | 'to') => {
    const right = side === 'to', x = right ? g.w - g.col : g.col, dir = right ? 1 : -1, src = roundSrc(n.name), r = g.logo / 2
    const on = hot?.side === side && hot.name === n.name, cls = ['node', on || near.has(`${right ? 't' : 'f'}${n.name}`) ? 'lit' : ''].join(' ')
    const lx = x + dir * (12 + r), tx = x + dir * (20 + g.logo), anchor = right ? 'start' : 'end'
    return (
      <g key={side + n.name} className={cls} onPointerEnter={() => setHot({ side, name: n.name })} onClick={() => onPick?.({ side, name: n.name })}>
        <rect className="hit" x={right ? x - g.bar : 0} width={g.col + g.bar} y={n.mid - Math.max(g.slot, n.h) / 2} height={Math.max(g.slot, n.h)} />
        <rect className="bar" x={right ? x - g.bar : x} width={g.bar} y={n.y} height={n.h} />
        {src ? <image href={src} x={lx - r} y={n.mid - r} width={g.logo} height={g.logo} style={{ clipPath: `circle(${r}px at ${r}px ${r}px)` }} /> : <circle className="plate" cx={lx} cy={n.mid} r={r} />}
        <text className="name" x={tx} y={n.mid + (g.two ? -2 : 4.5)} textAnchor={anchor}>{nameOf(n.name)}{g.two ? null : <tspan className="amt" dx="8">{right || n.usd ? money(n.usd) : ''}</tspan>}</text>
        {g.two ? <text className="amt" x={tx} y={n.mid + 11} textAnchor={anchor}>{money(n.usd)}</text> : null}
      </g>
    )
  }
  return (
    <svg className={hot ? 'sg-bands hot' : 'sg-bands'} viewBox={`0 0 ${g.w} ${d.h}`} aria-hidden="true" focusable="false" {...hold}>
      {d.paths.map((b, i) => <path key={`${b.from}>${b.to}`} className={lit(b) ? 'band on' : 'band'} d={b.d} style={{ animationDelay: `${i * 18}ms` }} />)}
      {d.left.map((n) => node(n, 'from'))}
      {d.right.map((n) => node(n, 'to'))}
    </svg>
  )
}

export interface BandsProps { bands: Band[]; hot: Side | null; setHot: (s: Side | null) => void; nameOf: (n: string) => string; onPick?: (s: Side) => void; money: (n: number) => string }
export function Bands(p: BandsProps) {
  return (
    <div className="body map">
      <div className="wide"><Drawing g={WIDE} {...p} /></div>
      <div className="tall"><Drawing g={TALL} {...p} /></div>
    </div>
  )
}
