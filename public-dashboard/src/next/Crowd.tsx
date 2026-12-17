// Who does it and who does not: one circle for each protocol, with the logos of those that do first.
// And the same question for tokens, as a grid with a column for each token.
import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { joined } from './fmt'
import { Logo } from './Logo'
import { Link, Named } from './ui'
import { useHold } from './touch'
import { useWidth } from './width'

export interface Member { name: string; label: string; href: string; say: string; on: boolean }

export function Crowd({ list, rest = true, hot, onHot }: { list: Member[]; rest?: boolean; hot?: string; onHot: (m: Member | null) => void }) {
  const on = list.filter((m) => m.on)
  const hold = useHold(() => onHot(null))
  // A finger reads the name first. The line beside the circles then leads to the page.
  const finger = useRef(false)
  return (
    <ul className="sg-crowd" {...hold} onPointerDown={(e) => { finger.current = e.pointerType !== 'mouse'; hold.onPointerDown(e) }} onClickCapture={(e) => { if (finger.current) e.preventDefault() }}>
      {on.map((m) => (
        <li key={m.name} className={m.name === hot ? 'lit' : undefined} onPointerEnter={() => onHot(m)}>
          <Link href={m.href} aria-label={m.label} onFocus={() => onHot(m)} onBlur={() => onHot(null)}>
            <Logo name={m.name} size={24} />
          </Link>
        </li>
      ))}
      {rest ? list.filter((m) => !m.on).map((m) => <li key={m.name} className={m.name === hot ? 'off lit' : 'off'} aria-hidden="true" onPointerEnter={() => onHot(m)} />) : null}
    </ul>
  )
}

// One practice: its name and count, what it means, and the circles.
export function Practice({ title, note, list }: { title: string; note: ReactNode; list: Member[] }) {
  const [hot, setHot] = useState<Member | null>(null)
  const n = list.filter((m) => m.on).length
  return (
    <li>
      <div className="w">
        <h3>
          <span className="sg-big">{n}</span> {title}
        </h3>
        <p>{hot ? <><Named name={hot.label} say={hot.say} />{hot.on ? '' : " It isn't counted here."} <span className="touch"><Link href={hot.href}>Open its page</Link></span></> : note}</p>
      </div>
      <Crowd list={list} hot={hot?.name} onHot={setHot} />
    </li>
  )
}

export interface Trait { key: string; title: string; note: string; has: boolean[] }

export function TokenGrid({ names, rows }: { names: string[]; rows: Trait[] }) {
  const [hot, setHot] = useState<number | null>(null)
  const hold = useHold(() => setHot(null))
  const [ref, w] = useWidth()
  const n = names.length, H = w && w < 420 ? 62 : 46, W = Math.min(30, w / n), R = Math.min(7, W * 0.36)
  // Tokens with the same answers sit side by side.
  const order = names.map((_, i) => i).sort((a, b) => rows.map((r) => Number(r.has[b])).join('').localeCompare(rows.map((r) => Number(r.has[a])).join('')))
  const of = hot === null ? [] : rows.filter((r) => r.has[hot])
  return (
    <div className="sg-wal tok">
      <div className="g">
        <ul style={{ gridAutoRows: H }}>
          {rows.map((r) => (
            <li key={r.key}>
              <strong>{r.title}</strong>
              <small>
                {r.has.filter(Boolean).length} of {n}
              </small>
            </li>
          ))}
        </ul>
        <div className="d" ref={ref}>
        <svg width={n * W} height={rows.length * H} aria-hidden="true" {...hold}>
          {rows.map((r, i) => (
            <line key={r.key} className="row" x1={0} x2={n * W} y1={i * H + H / 2} y2={i * H + H / 2} />
          ))}
          {order.map((t, i) => (
            <g key={t} className={hot === t ? 'c lit' : 'c'} onPointerEnter={() => setHot(t)}>
              <rect x={i * W} y={0} width={W} height={rows.length * H} fill="transparent" />
              {rows.map((r, k) => (
                <circle key={r.key} className={r.has[t] ? 'dot' : 'gap'} cx={i * W + W / 2} cy={k * H + H / 2} r={r.has[t] ? R : Math.min(1.5, R / 2)} />
              ))}
            </g>
          ))}
        </svg>
        </div>
      </div>
      <p className="say">
        {hot === null ? 'Each column is a token and you can select one to see its name.' : <><strong>{names[hot]}</strong> {of.length ? `matches ${joined(of.map((r) => `"${r.title.charAt(0).toLowerCase()}${r.title.slice(1)}"`))}.` : "doesn't match any of these."}</>}
      </p>
      <p className="vh">{rows.map((r) => `${r.title}: ${names.filter((_, i) => r.has[i]).join(', ') || 'none'}.`).join(' ')}</p>
    </div>
  )
}
