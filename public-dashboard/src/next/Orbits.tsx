// Discs on orbits around a centre, with lines between them. Drawn at two sizes: wide with names, and tall
// with logos only. The discs are one keyed pool, so a new centre moves them instead of swapping pictures.
import { useMemo } from 'react'
import type { CSSProperties } from 'react'
import { roundSrc } from '../lib/logos'
import { useHold } from './touch'

interface Geo { w: number; h: number; cx: number; cy: number; rx: number; ry: number; need: number; gap: number; names: boolean; disc: [number, number, number]; centre: number; clear: [number, number] }
const WIDE: Geo = { w: 1150, h: 700, cx: 575, cy: 340, rx: 522, ry: 304, need: 98, gap: 150, names: true, disc: [19, 16, 13], centre: 32, clear: [84, 60] }
const TALL: Geo = { w: 344, h: 470, cx: 172, cy: 220, rx: 156, ry: 204, need: 30, gap: 84, names: false, disc: [12, 11.5, 10.5], centre: 20, clear: [27, 27] }

export interface Ring { title: string; short: string; names: string[]; from?: Record<string, string> } // from: the disc on the ring inside that each one is linked through
interface Placed { x: number; y: number; r: number }

const around = (rx: number, ry: number) => 2 * Math.PI * Math.sqrt((rx * rx + ry * ry) / 2)

// Ring sizes as shares of the outermost, wide enough for the names on each and never closer than a label's height.
function scales(rings: Ring[], g: Geo): number[] {
  const full = around(g.rx, g.ry) - g.gap
  const apart = rings.length > 3 ? 0.2 : 0.27
  const out: number[] = []
  rings.forEach((r, i) => out.push(Math.max((r.names.length * g.need) / full, i === 0 ? (rings.length === 1 ? 0.7 : 0.36) : out[i - 1] + apart)))
  const top = out[out.length - 1] ?? 1
  if (rings.length === 1) return [Math.min(1, top)]
  // Too many to fit: the inner ring keeps what it needs and the rest share the space left.
  const inner = Math.min(out[0], Math.max(0.5, 1 - 0.16 * (rings.length - 1)))
  return out.map((s) => (top > 1 ? 1 - ((top - s) / (top - out[0] || 1)) * (1 - inner) : s / top))
}

interface Spread { at: number[]; point: (d: number) => [number, number]; from: number; to: number }

// Spaced evenly along the ellipse, starting after the gap kept at the top for the ring's title.
function spread(n: number, rx: number, ry: number, gap: number, turn: number, want?: number[], sep = 0): Spread {
  const N = 720, at: number[] = [0], pt: [number, number][] = []
  for (let i = 0; i <= N; i++) {
    const a = -Math.PI / 2 + (i / N) * 2 * Math.PI
    pt.push([Math.cos(a) * rx, Math.sin(a) * ry])
    if (i) at.push(at[i - 1] + Math.hypot(pt[i][0] - pt[i - 1][0], pt[i][1] - pt[i - 1][1]))
  }
  const full = at[N], room = full - gap
  const near = want && settle(want.map((t) => t * full + turn * 160), Math.min(sep, room / n), gap / 2 + 20, full - gap / 2 - 20)
  const point = (d: number): [number, number] => {
    const i = at.findIndex((v) => v >= Math.min(d, full))
    return pt[i < 0 ? N : i]
  }
  return { at: near || Array.from({ length: n }, (_, k) => gap / 2 + ((k + 0.5 + turn) / n) * room), point, from: gap / 2, to: full - gap / 2 }
}

// How much two discs and the names under them run into each other.
function clash(a: Placed & { wide: number }, b: Placed & { wide: number }, named: boolean): number {
  const dx = Math.abs(a.x - b.x), dy = a.y - b.y
  const over = (w: number, h: number, y: number) => (dx < w && Math.abs(y) < h ? (1 - dx / w) * (1 - Math.abs(y) / h) + 0.3 : 0)
  const room = a.r + b.r + 3, far = Math.hypot(dx, dy)
  let cost = far < room ? 1.3 - far / room : 0
  if (named) {
    cost += over((a.wide + b.wide) / 2 + 8, 15, dy + a.r - b.r)
    cost += over(a.wide / 2 + b.r + 4, b.r + 9, dy + a.r + 11) + over(b.wide / 2 + a.r + 4, a.r + 9, -dy + b.r + 11)
  }
  return cost
}

// The share of the way round the ring, clockwise from the top, of a point on any of the ellipses.
function share(x: number, y: number, rx: number, ry: number): number {
  const a = Math.atan2(y / ry, x / rx) + Math.PI / 2
  return ((a + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI)
}

// As near as possible to where each one wants to be, in order, with room between them.
function settle(want: number[], sep: number, lo: number, hi: number): number[] {
  const blocks: { sum: number; n: number }[] = []
  want.forEach((w, i) => {
    blocks.push({ sum: w - i * sep, n: 1 })
    while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].n > blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n) {
      const b = blocks.pop()!, a = blocks[blocks.length - 1]
      a.sum += b.sum
      a.n += b.n
    }
  })
  const flat = blocks.flatMap((b) => Array.from({ length: b.n }, () => b.sum / b.n))
  const end = hi - (want.length - 1) * sep
  return flat.map((v, i) => Math.min(end, Math.max(lo, v)) + i * sep)
}

const TURNS = Array.from({ length: 17 }, (_, i) => (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.06)

function layout(rings: Ring[], g: Geo, centre: string | null, nameOf: (n: string) => string) {
  const s = scales(rings, g)
  const pos = new Map<string, Placed & { wide: number }>()
  const named = g.names || (!!centre && rings.reduce((n, x) => n + x.names.length, 1) <= 9)
  const wide = (n: string) => nameOf(n).length * 6.3
  if (centre) pos.set(centre, { x: g.cx, y: g.cy, r: g.centre, wide: wide(centre) })
  const orbits = rings.map((ring, i) => {
    const rx = g.rx * s[i], ry = g.ry * s[i]
    const to = (n: string) => {
      const p = pos.get(ring.from?.[n] ?? '')
      return p ? share(p.x - g.cx, p.y - g.cy, rx, ry) : 0
    }
    const order = ring.from && i ? [...ring.names].sort((a, b) => to(a) - to(b)) : ring.names
    const want = ring.from && i ? order.map(to) : undefined
    // Each ring is turned a little until its discs and names sit clear of the rings inside it.
    const before = [...pos.values()]
    const r = g.disc[Math.min(i, 2)]
    const tries: { at: Spread; cost: number }[] = []
    for (const turn of TURNS) {
      const at = spread(ring.names.length, rx, ry, Math.min(g.gap, around(rx, ry) / 3.4), turn, want, g.need * 1.25)
      let cost = Math.abs(turn) * 0.1
      for (const [x, y] of at.at.map(at.point)) for (const p of before) {
        const dx = Math.abs(g.cx + x - p.x) / g.clear[0], dy = Math.abs(g.cy + y - p.y) / g.clear[1]
        if (dx < 1 && dy < 1) cost += (1 - dx) * (1 - dy) + 0.2
      }
      tries.push({ at, cost })
    }
    // From the best few, any that still touch another slide a little way along the ring.
    let chosen: Placed[] = [], least = Infinity
    for (const t of tries.sort((a, b) => a.cost - b.cost).slice(0, 4)) {
      if (least < 0.5) break
      const { at, point, from, to } = t.at
      const put = (k: number, d: number) => {
        const [x, y] = point(d)
        return { x: g.cx + x, y: g.cy + y, r, wide: wide(order[k]) }
      }
      const slot = (to - from) / at.length
      const now = at.map((d, k) => ({ d, p: put(k, d) }))
      const costAt = (k: number, d: number) => {
        const p = put(k, d)
        let cost = Math.abs(d - at[k]) / 400
        if (named && Math.abs(p.x - g.cx) + p.wide / 2 > g.w / 2) cost += 0.6
        for (const q of before) cost += clash(p, q, named)
        now.forEach((q, j) => { if (j !== k) cost += clash(p, q.p, named) })
        return cost
      }
      for (let pass = 0; pass < 6; pass++) now.forEach((_, k) => {
        let d = now[k].d, low = costAt(k, d)
        if (low < 0.29) return
        for (let s = -20; s <= 20; s++) {
          const next = Math.min(to, Math.max(from, at[k] + (s / 20) * Math.min(slot, 160)))
          const c = costAt(k, next)
          if (c < low) { low = c; d = next }
        }
        now[k] = { d, p: put(k, d) }
      })
      const left = now.reduce((n, q, k) => n + costAt(k, q.d), 0)
      if (left < least) { least = left; chosen = now.map((q) => q.p) }
    }
    chosen.forEach((q, k) => pos.set(order[k], { ...q, wide: wide(order[k]) }))
    return { rx, ry, title: g.names ? ring.title : ring.short }
  })
  return { pos, orbits, named }
}

export interface Line { key: string; a: string; b: string; hot: boolean; step: number }
// A chain reaction part way through: who has been hit and whether money went with it, who is next and how long
// the loss takes to reach it, with an amount and a share for each disc.
export interface Reaction { hit: Map<string, boolean>; last: string | null; firing: string | null; gap: number; notes: Record<string, string>; shares: Record<string, number> }

export interface OrbitsProps {
  rings: Ring[]
  centre: string | null
  lines: Line[]
  hot: string | null
  setHot: (n: string | null) => void
  nameOf: (n: string) => string
  onPick?: (n: string) => void
  canPick?: (n: string) => boolean
  rest?: Ring[]          // where the discs sit when they are not in use, so they can glide back in
  reaction?: Reaction | null
  view: string           // changes when the drawing shows something else
}

export function Orbits(p: OrbitsProps) {
  return (
    <div className="body map">
      <div className="wide">
        <Drawing g={WIDE} {...p} />
      </div>
      <div className="tall">
        <Drawing g={TALL} {...p} />
      </div>
    </div>
  )
}

function Latest({ name, note }: { name: string; note?: string }) {
  return (
    <g className="latest">
      <text className="name" x="4" y="16">{name}</text>
      {note ? <text className="note" x="4" y="36">{note}</text> : null}
    </g>
  )
}

function Drawing({ g, rings, centre, lines, hot, setHot, nameOf, onPick, canPick, rest, reaction, view }: OrbitsProps & { g: Geo }) {
  const hold = useHold(() => setHot(null))
  const { pos, orbits, named: names } = useMemo(() => layout(rings, g, centre, nameOf), [rings, g, centre, nameOf])
  const home = useMemo(() => layout(rest ?? [], g, null, nameOf).pos, [rest, g, nameOf])
  const ringOf = useMemo(() => new Map(rings.flatMap((r, i) => r.names.map((n) => [n, i + 1] as const))), [rings])
  const all = useMemo(() => [...new Set([...home.keys(), ...pos.keys()])], [home, pos])
  const near = new Set(lines.filter((e) => e.hot).flatMap((e) => [e.a, e.b]))
  return (
    <svg className={reaction ? 'sg-map hot react' : hot ? 'sg-map hot' : 'sg-map'} viewBox={`0 0 ${g.w} ${g.h}`} aria-hidden="true" focusable="false" {...hold}>
      {orbits.map((o, i) => (
        <ellipse key={`${view}-${i}`} className="orbit" cx={g.cx} cy={g.cy} rx={o.rx} ry={o.ry} style={{ '--i': i } as CSSProperties} />
      ))}
      {lines.map((e) => {
        const a = pos.get(e.a), b = pos.get(e.b)
        if (!a || !b) return null
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1
        const at = (p: Placed, q: Placed, sign: number) => [p.x + (sign * (q.x - p.x) * (p.r + 3)) / d, p.y + (sign * (q.y - p.y) * (p.r + 3)) / d]
        const [x1, y1] = at(a, b, 1), [x2, y2] = at(b, a, 1)
        return (
          <g key={`${view}-${e.key}`}>
            <line className={reaction?.hit.has(e.b) ? 'link burnt' : e.hot ? 'link on' : 'link'} x1={x1} y1={y1} x2={x2} y2={y2} style={{ '--i': e.step } as CSSProperties} />
            {reaction?.firing === e.b ? <line className="fire" pathLength="1" x1={x1} y1={y1} x2={x2} y2={y2} style={{ '--gap': `${reaction.gap}ms` } as CSSProperties} /> : null}
            {/* From the one relied on to the one that relies on it. */}
            {e.hot ? <line className={e.key.startsWith(`${e.a}>`) ? 'go back' : 'go'} x1={x1} y1={y1} x2={x2} y2={y2} /> : null}
          </g>
        )
      })}
      {orbits.map((o, i) => (
        <text key={`t-${view}-${i}`} className="ring" x={g.cx} y={g.cy - o.ry + 4} textAnchor="middle">
          {o.title}
        </text>
      ))}
      {all.map((n) => {
        const p = pos.get(n) ?? home.get(n)
        if (!p) return null
        const on = pos.has(n)
        const src = roundSrc(n)
        const cls = ['node', on ? '' : 'off', n === centre ? 'mid' : '', n === hot || near.has(n) ? 'lit' : '', reaction ? (n === centre || reaction.hit.get(n) ? 'burn' : reaction.hit.has(n) ? 'reached' : '') : ''].filter(Boolean).join(' ')
        const open = !!onPick && (canPick?.(n) ?? true)
        return (
          <g
            key={n}
            className={cls}
            style={{ transform: `translate(${p.x}px, ${p.y}px)`, '--i': ringOf.get(n) ?? 0, cursor: open ? 'pointer' : 'default' } as CSSProperties}
            onPointerEnter={() => on && setHot(n)}
            onClick={() => (on && open ? onPick(n) : on ? setHot(n) : undefined)}
          >
            <circle className="hit" r={Math.max(p.r + 6, 16)} />
            <g style={{ transform: `scale(${p.r / 20})` }} className="disc">
              <circle r="20" className={src ? 'plate' : 'plate none'} />
              {src ? <image href={src} x="-20" y="-20" width="40" height="40" preserveAspectRatio="xMidYMid slice" /> : <text className="ini" textAnchor="middle" y="6">{nameOf(n).charAt(0)}</text>}
              {reaction && (n === centre || reaction.hit.get(n)) ? <><circle r="20" className="heat" /><circle r="20" className="burst" /></> : null}
              <circle r="20" className="rim" vectorEffect="non-scaling-stroke" />
              {reaction?.shares[n] && (n === centre || reaction.hit.has(n)) ? <circle r={20 + 90 / p.r} className="lost" pathLength="100" strokeWidth={80 / p.r} strokeDasharray={reaction.shares[n] >= 0.995 ? 'none' : `${Math.max(1.5, reaction.shares[n] * 100)} 100`} transform="rotate(-90)" /> : null}
            </g>
            {names ? (
              <text className="name" textAnchor="middle" y={p.r + (reaction ? 19 : 15)}>
                {nameOf(n)}
              </text>
            ) : null}
            {names && reaction?.notes[n] ? <text className="note" textAnchor="middle" y={p.r + 34}>{reaction.notes[n]}</text> : null}
          </g>
        )
      })}
      {/* With no room for every name, the corner says who was just reached. */}
      {!names && reaction?.last ? <Latest key={reaction.last} name={nameOf(reaction.last)} note={reaction.notes[reaction.last]} /> : null}
    </svg>
  )
}
