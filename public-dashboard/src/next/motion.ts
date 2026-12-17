// Page and theme changes cross-fade where the browser can do it and the visitor has not asked for less
// motion; otherwise they are immediate. The kind lets the stylesheet treat the two differently.
import { flushSync } from 'react-dom'

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function transition(update: () => void, kind: 'page' | 'tab' | 'theme' = 'page', to = '') {
  if (typeof document.startViewTransition !== 'function' || reduced() || document.visibilityState !== 'visible') {
    update()
    return
  }
  const root = document.documentElement
  root.setAttribute('data-vt', kind)
  root.setAttribute('data-to', to)
  // The header only holds still when it was in view; otherwise it would fly in from above the page.
  root.toggleAttribute('data-top', window.scrollY < 40)
  const t = document.startViewTransition(() => flushSync(update))
  t.ready.catch(() => {})
  t.finished.catch(() => {})
}
