// Things that open and close. Closing runs the same movement as opening, a little quicker, and what was
// open stays on the page until it has finished.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const CLOSE = 260

export type RowState = 'open' | 'closing' | null

export function useRows(initial?: Iterable<string>, remember?: (open: Set<string>) => void) {
  const [rows, setRows] = useState<Map<string, RowState>>(() => new Map([...(initial ?? [])].map((x) => [x, 'open'])))
  const timers = useRef(new Map<string, number>())
  const keep = useRef(remember)
  useEffect(() => {
    const all = timers.current
    return () => all.forEach((t) => window.clearTimeout(t))
  }, [])
  const toggle = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id))
    setRows((was) => {
      const now = new Map(was)
      if (was.get(id) !== 'open') now.set(id, 'open')
      else if (still()) now.delete(id)
      else now.set(id, 'closing')
      return now
    })
    timers.current.set(
      id,
      window.setTimeout(() => setRows((was) => {
        if (was.get(id) !== 'closing') return was
        const now = new Map(was)
        now.delete(id)
        return now
      }), CLOSE + 20),
    )
  }, [])
  useEffect(() => {
    keep.current?.(new Set([...rows].filter(([, s]) => s === 'open').map(([id]) => id)))
  }, [rows])
  return { toggle, state: (id: string): RowState => rows.get(id) ?? null }
}

// Holds a list whose length changes, and moves to its new height when "on" changes.
export function Grow({ on, children }: { on: unknown; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null)
  const height = useRef(0)
  const last = useRef(on)
  useEffect(() => {
    const box = el.current
    if (!box) return
    const ro = new ResizeObserver(() => {
      if (!box.getAnimations().length) height.current = box.offsetHeight
    })
    ro.observe(box)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    const box = el.current
    if (!box || last.current === on) return
    last.current = on
    const from = height.current
    box.getAnimations().forEach((a) => a.cancel())
    const to = box.offsetHeight
    height.current = to
    if (from && from !== to && !still()) {
      box.animate([{ height: `${from}px`, overflow: 'clip' }, { height: `${to}px`, overflow: 'clip' }], { duration: 320, easing: 'cubic-bezier(0.4, 0, 0.15, 1)' })
    }
  }, [on])
  return <div ref={el}>{children}</div>
}
