// A flow chart read from left to right: boxes joined by lines. Pointing at a box lights everything it leads
// to and comes from, and the line under the chart says what it is. On narrow screens the columns stack.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Logo } from './Logo'
import { useHold } from './touch'
import { Link, usePhone } from './ui'

export interface FlowItem { id: string; name: string; logo?: string; href?: string; say?: ReactNode }
export interface FlowBox { id: string; title: ReactNode; sub?: ReactNode; logo?: string; href?: string; say?: ReactNode; items?: FlowItem[]; main?: boolean; art?: ReactNode }
export interface FlowCol { title?: string; boxes: FlowBox[] }
export interface FlowLink { a: string; b: string }

interface Line extends FlowLink { d: string; tip: string }

function follow(start: string, links: FlowLink[]): Set<string> {
  const out = new Set([start])
  for (const [from, to] of [['a', 'b'], ['b', 'a']] as const) {
    let front = [start]
    while (front.length) {
      front = links.filter((l) => front.includes(l[from]) && !out.has(l[to])).map((l) => l[to])
      front.forEach((x) => out.add(x))
    }
  }
  return out
}

export function Flow({ cols: every, links, say, label, className }: { cols: FlowCol[]; links: FlowLink[]; say: ReactNode; label: string; className?: string }) {
  // Phones start with the first few boxes and names. One button shows the rest.
  const phone = usePhone()
  const [all, setAll] = useState(false)
  const cut = phone && !all
  const cols = useMemo(() => (cut ? every.map((c, i) => ({ ...c, boxes: (i === 0 && c.boxes.length > 5 ? c.boxes.slice(0, 4) : c.boxes).map((b) => ((b.items?.length ?? 0) > 7 ? { ...b, items: b.items!.slice(0, 6) } : b)) })) : every), [cut, every])
  const hidden = cut && every.some((c, i) => (i === 0 && c.boxes.length > 5) || c.boxes.some((b) => (b.items?.length ?? 0) > 7))
  const ref = useRef<HTMLDivElement>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [hot, setHot] = useState<{ box: string; item?: string } | null>(null)
  const hold = useHold(() => setHot(null))
  const lit = useMemo(() => (hot ? follow(hot.box, links) : null), [hot, links])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const draw = () => {
      const o = el.getBoundingClientRect()
      const at = (id: string) => el.querySelector<HTMLElement>(`[data-box="${CSS.escape(id)}"]`)?.getBoundingClientRect()
      // Lines into one box arrive spread along its side, in the order of the boxes they come from.
      const ports = (id: string, side: 'a' | 'b') => {
        const other = side === 'a' ? 'b' : 'a'
        return links.filter((l) => l[side] === id).map((l) => ({ l, y: at(l[other])?.top ?? 0 })).sort((p, q) => p.y - q.y).map((x) => x.l)
      }
      const y = (id: string, side: 'a' | 'b', l: FlowLink, r: DOMRect) => {
        const p = ports(id, side), n = p.length
        const room = Math.min(r.height - 24, (n - 1) * 14)
        return r.top - o.top + r.height / 2 + (n > 1 ? (p.indexOf(l) / (n - 1) - 0.5) * Math.max(0, room) : 0)
      }
      setLines(links.flatMap((l) => {
        const A = at(l.a), B = at(l.b)
        if (!A || !B || B.left <= A.right) return []
        const x1 = A.right - o.left, x2 = B.left - o.left - 2
        const y1 = y(l.a, 'a', l, A), y2 = y(l.b, 'b', l, B), m = (x2 - x1) / 2
        return [{ ...l, d: `M${x1} ${y1}C${x1 + m} ${y1} ${x2 - m} ${y2} ${x2} ${y2}`, tip: `M${x2 - 6} ${y2 - 4}L${x2} ${y2}L${x2 - 6} ${y2 + 4}` }]
      }))
    }
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(draw)
    ro.observe(el)
    el.querySelectorAll('[data-box]').forEach((b) => ro.observe(b))
    return () => ro.disconnect()
  }, [links, cols])

  const box = cols.flatMap((c) => c.boxes).find((b) => b.id === hot?.box)
  const item = box?.items?.find((i) => i.id === hot?.item)
  const told = item?.say ?? box?.say
  const hub = cols.findIndex((c) => c.boxes.length === 1 && c.boxes[0].main && !c.boxes[0].items && !c.title)
  const on = (l: FlowLink) => !!lit && lit.has(l.a) && lit.has(l.b)
  return (
    <div className={`sg-flow${className ? ` ${className}` : ''}`} role="group" aria-label={label}>
      <div ref={ref} className={hot ? 'cols hot' : 'cols'} style={{ gridTemplateColumns: undefined }} data-n={cols.length} data-hub={hub} {...hold}>
        <svg aria-hidden="true">
          {lines.map((l) => (
            <g key={`${l.a}>${l.b}`} className={on(l) ? 'on' : undefined}>
              <path className="ln" d={l.d} />
              <path className="ln" d={l.tip} />
              {on(l) ? <path className="go" d={l.d} /> : null}
            </g>
          ))}
        </svg>
        {cols.map((c, i) => (
          <div className="col" key={i}>
            {c.title ? <h3 className="sg-k">{c.title}</h3> : null}
            <div className="stack">
              {c.boxes.map((b) => (
                <div
                  key={b.id}
                  data-box={b.id}
                  className={['box', b.main ? 'main' : '', lit && !lit.has(b.id) ? 'dim' : '', hot?.box === b.id ? 'lit' : ''].filter(Boolean).join(' ')}
                  onPointerEnter={() => setHot({ box: b.id })}
                  onFocus={() => setHot((h) => (h?.box === b.id && h.item ? h : { box: b.id }))}
                  onBlur={() => setHot(null)}
                >
                  <div className="t">
                    {b.logo ? <Logo name={b.logo} size={b.main ? 32 : 22} /> : null}
                    <span>
                      <strong>{b.href ? <Link href={b.href}>{b.title}</Link> : b.title}</strong>
                      {b.sub ? <small>{b.sub}</small> : null}
                    </span>
                    {b.art}
                  </div>
                  {b.items?.length ? (
                    <ul>
                      {b.items.map((x) => (
                        <li key={x.id} onPointerEnter={() => setHot({ box: b.id, item: x.id })} onFocus={(e) => { e.stopPropagation(); setHot({ box: b.id, item: x.id }) }}>
                          {x.logo ? <Logo name={x.logo} size={20} /> : null}
                          {x.href ? <Link href={x.href}>{x.name}</Link> : x.name}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {hidden ? <button type="button" className="more" onClick={() => setAll(true)}>Show everything here</button> : null}
      <p className="say">{told ? told : say}</p>
    </div>
  )
}
