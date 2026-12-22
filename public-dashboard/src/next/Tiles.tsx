// A block map, like the ones used for stock markets: every block is as big as the money in it. A block can be
// split into what it is made of, and groups sit side by side in columns that are as wide as their share.
import type { CSSProperties, ReactNode } from 'react'
import { Logo } from './Logo'
import { usd } from './model'
import { Link, useNarrow } from './ui'

export interface Part { name: string; usd: number; note?: string; empty?: boolean } // empty: drawn as an outline
export interface Tile { key: string; logo: string; name: string; sub?: string; href?: string; usd: number; amount?: string; parts?: Part[]; tone?: 0 | 1 | 2; whole?: string } // whole: what to say when there's no room to split it
export interface TileGroup { key: string; title: string; note: ReactNode; usd: number; tiles: Tile[]; small: Tile[]; rest: string | null }
interface Box { x: number; y: number; w: number; h: number }
type Hot = { hot?: string | null; setHot?: (k: string | null) => void }

// Rows are filled while that keeps the blocks closer to square.
export function squares(values: number[], w: number, h: number): Box[] {
  const total = values.reduce((a, b) => a + b, 0), area = values.map((v) => (v / total) * w * h), out: Box[] = []
  let x = 0, y = 0, i = 0
  while (i < area.length) {
    const rw = w - x, rh = h - y, side = Math.min(rw, rh)
    const worst = (n: number) => { const l = area.slice(i, i + n), s = l.reduce((a, b) => a + b, 0), t = s / side; return Math.max(...l.map((a) => Math.max(t / (a / t), a / t / t))) }
    let n = 1
    while (i + n < area.length && worst(n + 1) <= worst(n)) n++
    const l = area.slice(i, i + n), t = l.reduce((a, b) => a + b, 0) / side
    let at = 0
    for (const a of l) { const len = a / t; out.push(rw >= rh ? { x, y: y + at, w: t, h: len } : { x: x + at, y, w: len, h: t }); at += len }
    if (rw >= rh) x += t
    else y += t
    i += n
  }
  return out
}

const share = (b: Box, w: number, h: number): CSSProperties => ({ left: `${(b.x / w) * 100}%`, top: `${(b.y / h) * 100}%`, width: `${(b.w / w) * 100}%`, height: `${(b.h / h) * 100}%` })

function Parts({ of: list, w, h }: { of: Part[]; w: number; h: number }) {
  const at = squares(list.map((p) => p.usd), w, h)
  return (
    <span className="parts">
      {list.map((p, i) => (
        <span key={p.name} style={share(at[i], w, h)}>
          <span className={p.empty ? 'p empty' : 'p'}><span><i>{p.name}</i><i>{p.note ?? usd(p.usd)}</i></span></span>
        </span>
      ))}
    </span>
  )
}

const HEAD = 116 // the name and amount at the top of a block

// On a phone a block drawn to scale is mostly empty, so there they're cards of one size with the largest first.
export const PHONE = 640
function Cards({ tiles, className }: { tiles: Tile[]; className: string }) {
  return (
    <ul className={`sg-cards ${className}`}>
      {tiles.map((t) => {
        const made = t.whole ? null : t.parts?.slice(0, 3).map((p) => `${p.name} ${usd(p.usd)}`).join(', ')
        const body = <><span>{t.logo ? <Logo name={t.logo} size={20} /> : null}<b>{t.name}</b></span><em>{t.amount ?? usd(t.usd)}</em>{t.whole ?? t.sub ? <small>{t.whole ?? t.sub}</small> : null}{made ? <small>{made}</small> : null}</>
        return <li key={t.key} className={t.tone === undefined ? undefined : `t${t.tone}`}>{t.href ? <Link href={t.href}>{body}</Link> : <div>{body}</div>}</li>
      })}
    </ul>
  )
}

export function Blocks(p: { tiles: Tile[]; w: number; h: number; className?: string } & Hot) {
  const phone = useNarrow(PHONE), small = useNarrow(1150)
  // What fits is worked out for the narrowest the drawing gets at each size of screen.
  return phone ? <Cards tiles={p.tiles} className={p.className ?? ''} /> : <Drawn {...p} w={p.w > 1000 && small ? 800 : p.w} />
}

function Drawn({ tiles, w, h, hot, setHot, className = '' }: { tiles: Tile[]; w: number; h: number; className?: string } & Hot) {
  const narrow = useNarrow(860), at = squares(tiles.map((t) => t.usd), w, h)
  return (
    <div className={`sg-blocks ${className}`} style={{ height: h }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHot?.(null) }}>
      {tiles.map((t, i) => {
        const b = at[i], split = t.parts && b.h > HEAD + 40 && b.w > 120
        const size = b.w >= 116 && b.h >= HEAD && (b.w >= 150 || b.h >= HEAD + 34) ? '' : b.w >= Math.max(74, t.name.length * 7 + 18) && b.h >= 78 ? 'mid' : Math.min(b.w * 0.8, b.h) >= 28 ? 'mini' : 'mini bare'
        const body = <span className="in">{t.logo ? <Logo name={t.logo} size={size ? 20 : 24} /> : null}<b>{t.name}</b>{t.sub ? <small>{split ? t.sub : t.whole ?? t.sub}</small> : null}<em>{t.amount ?? usd(t.usd)}</em>{split ? <Parts of={t.parts!} w={b.w} h={b.h - HEAD} /> : null}</span>
        const p = {
          className: ['tile', size, t.tone === undefined ? '' : `t${t.tone}`, hot === t.key ? 'lit' : ''].filter(Boolean).join(' '), style: { ...share(b, w, h), '--n': i } as CSSProperties,
          onPointerEnter: () => setHot?.(t.key), onFocus: () => setHot?.(t.key), 'aria-label': [t.name, t.sub, t.amount ?? usd(t.usd)].filter(Boolean).join(', '),
        }
        // A finger reads the block first. The line under the drawing has the link.
        return t.href && !narrow ? <Link key={t.key} href={t.href} {...p}>{body}</Link> : setHot ? <button key={t.key} type="button" {...p} onClick={() => setHot(t.key)}>{body}</button> : <div key={t.key} {...p} role="img">{body}</div>
      })}
    </div>
  )
}

export function Small({ list, hot, setHot }: { list: Tile[] } & Hot) {
  return (
    <ul className="sg-small">
      {list.map((t) => (
        <li key={t.key} className={hot === t.key ? 'lit' : undefined} onPointerEnter={() => setHot?.(t.key)}>
          <Logo name={t.logo} size={20} />
          <span>{t.href ? <Link href={t.href}>{t.name}</Link> : t.name}<small>{t.sub}</small></span>
          <b>{t.amount ?? usd(t.usd)}</b>
        </li>
      ))}
    </ul>
  )
}

export function Tiles({ groups, hot, setHot, label }: { groups: TileGroup[]; label: string } & Hot) {
  const narrow = useNarrow(860)
  const drawn = (g: TileGroup) => g.tiles.reduce((m, t) => m + t.usd, 0), all = groups.reduce((n, g) => n + drawn(g), 0)
  const wide = (g: TileGroup) => Math.max(0.18, drawn(g) / all)
  return (
    <div className="sg-tiles" role="group" aria-label={label} style={{ gridTemplateColumns: narrow ? undefined : groups.map((g) => `minmax(0, ${wide(g).toFixed(4)}fr)`).join(' ') }}>
      {groups.map((g) => (
        <section key={g.key}>
          <h3>{g.title}</h3>
          <strong>{usd(g.usd)}</strong>
          <small>{g.note}</small>
          <Blocks className={g.key} tiles={g.tiles} w={narrow ? 580 : 1070 * wide(g)} h={narrow ? Math.max(200, 420 * wide(g)) : 400} hot={hot} setHot={setHot} />
          {g.small.length ? <Small list={g.small} hot={hot} setHot={setHot} /> : null}
          {g.rest ? <p className="sg-note">{g.rest}</p> : null}
        </section>
      ))}
    </div>
  )
}
