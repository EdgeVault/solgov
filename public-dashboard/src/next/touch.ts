// Fingers. A drawing can be explored by sliding across it, what was touched stays lit after the finger lifts,
// and scrolling the page from inside a drawing still scrolls the page.
import { useEffect, useRef } from 'react'
import type { MouseEvent, PointerEvent } from 'react'

const REGION = '.sg-fig, .sg-flow, .sg-wal, .sg-prac > li, .sg-chart'

// For a drawing whose parts light up. "keep" leaves the finger with the drawing when it strays outside.
export function useHold(clear: () => void, keep = false) {
  const last = useRef(clear)
  const off = useRef<(() => void) | null>(null)
  const finger = useRef(false)
  useEffect(() => { last.current = clear })
  useEffect(() => () => off.current?.(), [])
  return {
    onPointerDown: (e: PointerEvent<Element>) => {
      finger.current = e.pointerType !== 'mouse'
      if (!finger.current) return
      const t = e.target as Element
      // A finger belongs to what it first touched. Letting go of that lets the next part light up as it arrives.
      if (!keep && t.hasPointerCapture?.(e.pointerId)) t.releasePointerCapture(e.pointerId)
      const box = e.currentTarget.closest(REGION) ?? e.currentTarget
      off.current?.()
      const away = (p: globalThis.PointerEvent) => {
        if (box.contains(p.target as Node)) return
        off.current?.()
        last.current()
      }
      document.addEventListener('pointerup', away)
      off.current = () => { document.removeEventListener('pointerup', away); off.current = null }
    },
    onPointerLeave: (e: PointerEvent<Element>) => { if (e.pointerType === 'mouse') last.current() },
    // The page took over the movement to scroll.
    onPointerCancel: () => { off.current?.(); last.current() },
    // Resting a finger on a drawing reads it. The browser's own menu stays for links made of words.
    onContextMenu: (e: MouseEvent<Element>) => { if (finger.current && ((e.target as Element).closest('.sg-logo') || !(e.target as Element).closest('a'))) e.preventDefault() },
  }
}

// Swiping sideways steps to the next or the one before. The content gives a little under the finger.
export function useSwipe(step: (by: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number; id: number } | null>(null)
  const give = (el: Element, x: number | null) => {
    const s = (el as HTMLElement).style
    s.transition = x === null ? 'translate 220ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none'
    s.translate = x === null ? '' : `${x}px 0`
  }
  const end = (e: PointerEvent<Element>, done: boolean) => {
    const f = from.current
    if (!f || f.id !== e.pointerId) return
    from.current = null
    give(e.currentTarget, null)
    const dx = e.clientX - f.x, dy = e.clientY - f.y
    if (done && Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1)
  }
  return {
    onPointerDown: (e: PointerEvent<Element>) => {
      // The edges of the screen belong to the browser's own back and forward swipe.
      if (e.pointerType === 'mouse' || !e.isPrimary || e.clientX < 24 || e.clientX > window.innerWidth - 24) return
      from.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
    },
    onPointerMove: (e: PointerEvent<Element>) => {
      const f = from.current
      if (!f || f.id !== e.pointerId) return
      const dx = e.clientX - f.x
      if (Math.abs(dx) > 8 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) give(e.currentTarget, Math.sign(dx) * Math.min(28, (Math.abs(dx) - 8) * 0.3))
    },
    onPointerUp: (e: PointerEvent<Element>) => end(e, true),
    onPointerCancel: (e: PointerEvent<Element>) => end(e, false),
  }
}
