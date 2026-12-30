// Every recorded incident as a circle on a line of time. The area is the amount taken and the filling says
// what was used, so one drawing holds when, how much and how. The bar under it adds the same amounts up.
import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { fmtDate } from './fmt'
import { usd } from './model'
import type { ExploitView } from './model'
import { useHold } from './touch'
import { useWidth } from './width'

const KINDS = [
  { key: 'contract', label: 'Contract code', fill: 'code' },
  { key: 'signer', label: 'Signer or key', fill: 'key' },
  { key: 'oracle', label: 'Prices', fill: 'price' },
  { key: 'other', label: 'Other', fill: 'rest' },
] as const
// The same four fillings for exchanges and issuers, where other things are used.
const COMPANY_KINDS = [
  { key: 'systems', label: 'Company systems', fill: 'code' },
  { key: 'signer', label: 'Signer or key', fill: 'key' },
  { key: 'companywallet', label: 'Company wallet', fill: 'price' },
  { key: 'other', label: 'Other', fill: 'rest' },
] as const
type Fill = (typeof KINDS)[number]['fill']
const fillOf = (x: ExploitView): Fill => [...KINDS, ...COMPANY_KINDS].find((k) => k.key === x.category)?.fill ?? 'rest'

const sum = (l: ExploitView[]) => l.reduce((n, x) => n + x.amountUsd, 0)
const several = (n: number) => `${n} incident${n === 1 ? '' : 's'}`

const THROUGH: Record<string, string> = {
  contract: ' through its contract code', signer: ' through a signer or admin key', wallet: ' through user wallets', oracle: ' through its prices', vote: ' through a token vote', systems: ' through its own systems', companywallet: ' from its own wallets', supplier: ' through a supplier', otherchain: ' through another chain',
}

interface Disc { x: ExploitView; cx: number; cy: number; r: number }
interface Tag { x: ExploitView; left: number; top: number; inside: boolean; end: boolean; lines: string[] }

// The filling is drawn out from the middle of each circle, so a small one is as even as a large one.
function filling(fill: Fill, cx: number, cy: number, r: number) {
  let d = ''
  const put = (n: number) => +n.toFixed(2)
  if (fill === 'code') {
    const gap = r < 12 ? Math.max(3, r / 2.2) : 6
    for (let k = -Math.floor((r - 1) / gap); k * gap < r - 1; k++) {
      const o = k * gap, half = Math.sqrt(r * r - o * o), a = Math.SQRT1_2
      d += `M${put(cx + (o + half) * a)} ${put(cy + (o - half) * a)}L${put(cx + (o - half) * a)} ${put(cy + (o + half) * a)}`
    }
  }
  if (fill === 'price') {
    const gap = r < 6 ? r * 2 : Math.min(6.5, r - 2.8), rows = Math.ceil(r / (gap * 0.866))
    for (let j = -rows; j <= rows; j++)
      for (let i = -rows - 1; i <= rows + 1; i++) {
        const x = (i + (j % 2 ? 0.5 : 0)) * gap, y = j * gap * 0.866
        if (Math.hypot(x, y) <= r - 2.7) d += `M${put(cx + x)} ${put(cy + y)}h0`
      }
  }
  return d ? <path className={fill === 'code' ? 'lines' : 'spots'} d={d} /> : null
}

const CH = 6.7 // a generous average letter width for the labels

function place(list: ExploitView[], w: number, share: (d: string) => number) {
  const most = Math.max(...list.map((x) => x.amountUsd))
  // The circles together fill at most about a quarter of the space, whatever the list.
  const big = Math.min(70, w / 9, Math.sqrt((0.24 * w * 330 * most) / (Math.PI * sum(list))))
  const size = (x: ExploitView) => Math.max(w > 700 ? 4 : 3, big * Math.sqrt(x.amountUsd / most))
  // Room at each end for a large circle near it, so every circle stays on its own date.
  const pad = Math.max(0, ...list.map((x) => size(x) + 1 - share(x.date) * w)), end = Math.max(0, ...list.map((x) => size(x) + 1 - (1 - share(x.date)) * w))
  const discs: Disc[] = []
  // Largest first, each as close to the line as it can sit without touching another.
  for (const x of [...list].sort((a, b) => b.amountUsd - a.amountUsd)) {
    const r = size(x)
    const cx = pad + share(x.date) * (w - pad - end)
    let cy = 0
    for (let k = 0; k < 400; k++) {
      cy = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3
      if (discs.every((d) => Math.hypot(d.cx - cx, d.cy - cy) >= d.r + r + 3)) break
    }
    discs.push({ x, cx, cy, r })
  }
  const tags: Tag[] = []
  const boxes: [number, number, number, number][] = []
  for (const d of discs.slice(0, w > 700 ? 12 : 5)) {
    const name = d.x.name.replace(/ \(.*\)$/, '')
    const wide = Math.max(name.length, 6) * CH
    const words = name.split(' '), half = Math.ceil(words.length / 2)
    const two = [words.slice(0, half).join(' '), words.slice(half).join(' ')].filter(Boolean)
    const fit = wide < d.r * 1.8 && d.r > 22 ? [name] : two.length === 2 && Math.max(...two.map((t) => t.length)) * CH < d.r * 1.6 && d.r > 34 ? two : null
    if (fit) {
      tags.push({ x: d.x, left: d.cx, top: d.cy, inside: true, end: false, lines: fit })
      continue
    }
    if (d.r < 9) continue
    for (const side of [1, -1]) {
      const l = side > 0 ? d.cx + d.r + 7 : d.cx - d.r - 7 - wide
      const b: [number, number, number, number] = [l - 3, d.cy - 17, l + wide + 3, d.cy + 17]
      if (b[0] < 0 || b[2] > w) continue
      const free = discs.every((o) => {
        const nx = Math.max(b[0], Math.min(o.cx, b[2])), ny = Math.max(b[1], Math.min(o.cy, b[3]))
        return o === d || Math.hypot(nx - o.cx, ny - o.cy) >= o.r + 1
      }) && boxes.every((o) => b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3])
      if (!free) continue
      boxes.push(b)
      tags.push({ x: d.x, left: side > 0 ? l : l + wide, top: d.cy, inside: false, end: side < 0, lines: [name] })
      break
    }
  }
  const up = Math.max(70, ...discs.map((d) => d.r - d.cy)), down = Math.max(70, ...discs.map((d) => d.r + d.cy))
  return { discs, tags, up, down, pad, end }
}

export function Incidents({ list, onPick }: { list: ExploitView[]; onPick: (id: string) => void }) {
  const [ref, w] = useWidth()
  const [hot, setHot] = useState<string | null>(null)
  const [kind, setKind] = useState<Fill | null>(null)
  // With a finger the first touch tells and a button below leads on, so sliding across never jumps away.
  const [finger, setFinger] = useState(false)
  const hold = useHold(() => setHot(null))
  const part = useHold(() => setKind(null))
  const y0 = useMemo(() => Number(list.reduce((a, x) => (x.date < a ? x.date : a), '9999').slice(0, 4)), [list])
  const y1 = useMemo(() => Number(list.reduce((a, x) => (x.date > a ? x.date : a), '0000').slice(0, 4)) + 1, [list])
  const t0 = Date.UTC(y0, 0, 1), t1 = Date.UTC(y1, 0, 1)
  const { discs, tags, up, down, pad, end } = useMemo(() => (w ? place(list, w, (d) => (Date.parse(d) - t0) / (t1 - t0)) : { discs: [], tags: [], up: 70, down: 70, pad: 0, end: 0 }), [list, w, t0, t1])
  const at = (t: number) => pad + ((t - t0) / (t1 - t0)) * (w - pad - end)
  const mid = up + 8, H = up + down + 44
  const years = Array.from({ length: y1 - y0 }, (_, i) => y0 + i)
  const every = Math.max(1, Math.ceil(years.length / Math.max(1, Math.floor(w / 56))))
  const total = sum(list)
  const parts = (list[0]?.id.startsWith('Company-') ? COMPANY_KINDS : KINDS).map((k) => ({ ...k, l: list.filter((x) => fillOf(x) === k.fill) })).filter((k) => k.l.length)
  const told = list.find((x) => x.id === hot)
  const dim = (x: ExploitView) => (hot ? x.id !== hot : kind ? fillOf(x) !== kind : false)
  return (
    <>
      <div className="sg-inc" ref={ref} style={{ minHeight: H }}>
        {w > 0 ? (
          <svg width={w} height={H} role="img" aria-label={`${several(list.length)} from ${y0} to ${y1 - 1} with ${usd(total)} taken in all. Each one is in the list further down.`} {...hold} onPointerDown={(e) => { setFinger(e.pointerType !== 'mouse'); hold.onPointerDown(e) }}>
            {years.map((n, i) => (
              <g key={n}>
                <line className="yr" x1={at(Date.UTC(n, 0, 1)) + 0.5} x2={at(Date.UTC(n, 0, 1)) + 0.5} y1={0} y2={H - 26} />
                {i % every ? null : (
                  <text className="tick" x={at(Date.UTC(n, 0, 1)) + 6} y={H - 12}>
                    {n}
                  </text>
                )}
              </g>
            ))}
            <line className="axis" x1={0} x2={w} y1={mid} y2={mid} />
            {discs.map((d, i) => (
              <g key={d.x.id} className={['d', fillOf(d.x), dim(d.x) ? 'dim' : '', d.x.id === hot ? 'lit' : ''].filter(Boolean).join(' ')} onPointerEnter={() => setHot(d.x.id)} onClick={() => (finger ? setHot(d.x.id) : onPick(d.x.id))} style={{ '--i': i } as CSSProperties}>
                <circle cx={d.cx} cy={mid + d.cy} r={Math.max(d.r, 10)} fill="transparent" />
                <g className="pop">
                  <circle className="c" cx={d.cx} cy={mid + d.cy} r={d.r} />
                  {filling(fillOf(d.x), d.cx, mid + d.cy, d.r)}
                </g>
              </g>
            ))}
            {tags.map((t) => (
              <text key={t.x.id} className={['tag', t.inside ? `in ${fillOf(t.x)}` : '', dim(t.x) ? 'dim' : ''].filter(Boolean).join(' ')} textAnchor={t.inside ? 'middle' : t.end ? 'end' : 'start'} x={t.left} y={mid + t.top - 2 - (t.lines.length - 1) * 8}>
                {t.lines[0]}
                {t.lines[1] ? <tspan x={t.left} dy="15">{t.lines[1]}</tspan> : null}
                <tspan className="m" x={t.left} dy="15">
                  {usd(t.x.amountUsd)}
                </tspan>
              </text>
            ))}
          </svg>
        ) : null}
      </div>
      <p className="sg-say">
        {told ? (
          <span>
            <strong>{told.name}</strong> had {usd(told.amountUsd)} taken on {fmtDate(told.date)}{THROUGH[told.category] ?? ''}{told.pledged ? ' and the team has pledged to repay it' : told.recovered === 'full' ? ' and it was returned or repaid in full' : told.recovered === 'partial' ? ' and part of it was returned or repaid' : ''}.
            {finger ? <> <button type="button" className="sg-clear" onClick={() => onPick(told.id)}>Read more</button></> : null}
          </span>
        ) : (
          'Each circle is one incident sized by the amount taken and you can select one to read what was reported.'
        )}
      </p>
      <div className="sg-split" {...part}>
        <div className="band" aria-hidden="true">
          {parts.map((p) => (
            <i key={p.key} className={`${p.fill}${kind && kind !== p.fill ? ' dim' : ''}`} style={{ flexGrow: sum(p.l) }} onPointerEnter={() => setKind(p.fill)} />
          ))}
        </div>
        <ul>
          {parts.map((p) => (
            <li key={p.key} className={kind && kind !== p.fill ? 'dim' : undefined} onPointerEnter={() => setKind(p.fill)}>
              <svg className={p.fill} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <circle className="c" cx="8" cy="8" r="7.4" />
                {filling(p.fill, 8, 8, 7.4)}
              </svg>
              <span>
                <strong>{p.fill === 'rest' && p.l.every((x) => x.categoryLabel === p.l[0].categoryLabel) ? p.l[0].categoryLabel : p.label}</strong>
                <small>
                  {usd(sum(p.l))}, {Math.round((sum(p.l) / total) * 100)}%
                </small>
                <small>{several(p.l.length)}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}
