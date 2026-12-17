// A timeline of recorded changes. The whole band is the control: click or drag anywhere and it snaps to
// the nearest recorded change. Arrow keys step from change to change, Page Up/Down take larger steps,
// Home and End go to the ends. Spacing is proportional to time.
import { useMemo, useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import type { HistoryState } from './model'
import { fmtDate } from './fmt'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function stateText(s: HistoryState, i: number, n: number): string {
  if (i === n - 1) return s.from ? `Unchanged since ${fmtDate(s.from)}` : 'Now'
  if (!s.from) return s.to ? `Before the first recorded change on ${fmtDate(s.to)}` : 'Before the first recorded change'
  return `${fmtDate(s.from)} to ${fmtDate(s.to)}`
}

export function Scrubber({ states, index, onChange, now }: { states: HistoryState[]; index: number; onChange: (i: number, byKey?: boolean) => void; now: number }) {
  const band = useRef<HTMLDivElement>(null)
  const n = states.length

  const geo = useMemo(() => {
    const first = Date.parse(states[1]?.from ?? '') || now
    const span = Math.max(1, now - first)
    const start = first - span * 0.08
    const total = now - start
    const at = (t: number) => ((t - start) / total) * 100
    // The thumb sits in the middle of the period a state held.
    const bounds = states.map((s, i) => {
      const a = i === 0 ? 0 : at(Date.parse(s.from ?? '') || first)
      const b = i === n - 1 ? 100 : at(Date.parse(s.to ?? '') || now)
      return { a, b, mid: i === n - 1 ? 100 : (a + b) / 2 }
    })
    const months: { x: number; label: string }[] = []
    const d = new Date(start)
    d.setUTCDate(1)
    d.setUTCHours(0, 0, 0, 0)
    d.setUTCMonth(d.getUTCMonth() + 1)
    while (d.getTime() < now) {
      months.push({ x: at(d.getTime()), label: MONTHS[d.getUTCMonth()] })
      d.setUTCMonth(d.getUTCMonth() + 1)
    }
    return { bounds, months, startLabel: fmtDate(new Date(first).toISOString()) }
  }, [states, now, n])

  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const inner = band.current?.firstElementChild as HTMLElement | null
    if (!inner) return
    const r = inner.getBoundingClientRect()
    const x = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100))
    let best = 0
    geo.bounds.forEach((b, i) => {
      if (x >= b.a && x <= b.b) best = i
    })
    if (best !== index) onChange(best)
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const big = Math.max(1, Math.round(n / 10))
    const to =
      e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? index - 1
      : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? index + 1
      : e.key === 'PageDown' ? index - big
      : e.key === 'PageUp' ? index + big
      : e.key === 'Home' ? 0
      : e.key === 'End' ? n - 1
      : null
    if (to === null) return
    e.preventDefault()
    onChange(Math.max(0, Math.min(n - 1, to)), true)
  }

  const cur = geo.bounds[index]
  return (
    <div className="sg-scrub">
      <div className="now">
        <strong aria-live="polite">{stateText(states[index], index, n)}</strong>
        {index < n - 1 ? (
          <button type="button" className="sg-term" style={{ cursor: 'pointer' }} onClick={() => onChange(n - 1)}>
            Back to now
          </button>
        ) : (
          <span className="sg-note">Drag, tap or use the arrow keys to see earlier settings</span>
        )}
      </div>
      <div
        ref={band}
        className="band"
        role="slider"
        tabIndex={0}
        aria-label="Recorded settings over time"
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={index}
        aria-valuetext={`${stateText(states[index], index, n)}${states[index].cause ? `. ${states[index].cause}` : ''}`}
        onKeyDown={onKey}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId)
          fromPointer(e)
        }}
        onPointerMove={(e) => {
          if (e.buttons || e.pointerType === 'touch') fromPointer(e)
        }}
      >
        <div className="in">
          {geo.months.map((m) => (
            <span key={m.x} className="mo" style={{ left: `${m.x}%` }}>
              <span>{m.label}</span>
            </span>
          ))}
          {geo.bounds.slice(1).map((b, i) => (
            <span key={i} className="tick" style={{ left: `${b.a}%` }} />
          ))}
          <span className="held" style={{ left: `${cur.a}%`, width: `${cur.b - cur.a}%` }} />
          <span className="thumb" style={{ left: `${cur.mid}%` }} />
        </div>
      </div>
      <div className="ends">
        <span>First recorded change on {geo.startLabel}</span>
        <span>Now</span>
      </div>
      {states[index].cause && index > 0 ? <p className="sg-note hint">This period began when {states[index].cause}.</p> : null}
    </div>
  )
}
