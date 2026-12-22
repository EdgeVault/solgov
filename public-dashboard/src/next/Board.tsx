// A board with one block for each protocol or token. Pick a question and the blocks it's true for light up,
// each staying in its own place so two answers can be compared.
import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Logo } from './Logo'
import { PHONE } from './Tiles'
import { Link, useNarrow } from './ui'

export interface Cell { key: string; name: string; href?: string; say: ReactNode }
export interface Pick { key: string; title: string; note: ReactNode; on: Set<string> }

export function Board({ picks, cells, label, none }: { picks: Pick[]; cells: Cell[]; label: string; none: string }) {
  const [k, setK] = useState(picks[0].key), [hot, setHot] = useState<string | null>(null)
  const phone = useNarrow(PHONE), finger = useRef(false)
  const pick = picks.find((p) => p.key === k) ?? picks[0], at = cells.find((c) => c.key === hot)
  // A phone has no room for the ones it isn't true for.
  const shown = phone ? cells.filter((c) => pick.on.has(c.key)) : cells
  return (
    <div className="sg-fig tight sg-board">
      <div className="picks" role="group" aria-label={label}>
        {picks.map((p) => (
          <button key={p.key} type="button" aria-pressed={p === pick} onClick={() => { setK(p.key); setHot(null) }}>
            <strong>{p.on.size}</strong>
            <span>{p.title}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul
          className="cells"
          onPointerDown={(e) => { finger.current = e.pointerType !== 'mouse' }}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHot(null) }}
          onClickCapture={(e) => { if (finger.current) e.preventDefault() }}
        >
          {shown.map((c) => {
            const on = pick.on.has(c.key), body = <><Logo name={c.key} size={20} /><span>{c.name}</span></>
            const p = { onPointerEnter: () => setHot(c.key), onFocus: () => setHot(c.key), 'aria-label': `${c.name}, ${on ? 'counted' : 'not counted'}` }
            return <li key={c.key} className={[on ? 'on' : '', hot === c.key ? 'lit' : ''].filter(Boolean).join(' ') || undefined}>{c.href ? <Link href={c.href} {...p}>{body}</Link> : <button type="button" {...p} onClick={() => setHot(c.key)}>{body}</button>}</li>
          })}
        </ul>
      ) : <p className="nobody">{none}</p>}
      <p className="sg-mapline" aria-live="polite">
        {at ? <>{at.say}{at.href ? <> <span className="touch"><Link href={at.href}>Open its page</Link></span></> : null}</> : pick.note}
      </p>
    </div>
  )
}
