// A section of a protocol page that shows its title and one line, and opens for the rest. The browser's own
// element does the work, so find-in-page and links to a section still reach what is inside.
import type { MouseEvent, ReactNode } from 'react'

const native = typeof CSS !== 'undefined' && CSS.supports('interpolate-size', 'allow-keywords')

// Browsers that cannot animate to the height of the content get the same movement from here.
function move(e: MouseEvent<HTMLElement>) {
  const box = e.currentTarget.closest('details')
  if (native || !box || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  e.preventDefault()
  const from = box.offsetHeight
  const closing = box.open && box.dataset.closing === undefined
  box.getAnimations().forEach((a) => a.cancel())
  box.open = true
  const to = closing ? e.currentTarget.offsetHeight : box.offsetHeight
  if (closing) box.dataset.closing = ''
  else delete box.dataset.closing
  const run = box.animate([{ height: `${from}px`, overflow: 'clip' }, { height: `${to}px`, overflow: 'clip' }], { duration: closing ? 260 : 320, easing: 'cubic-bezier(0.4, 0, 0.15, 1)' })
  run.onfinish = () => {
    if (!closing) return
    box.open = false
    delete box.dataset.closing
  }
}

export function Fold({ id, title, sum, children }: { id: string; title: ReactNode; sum?: ReactNode; children: ReactNode }) {
  return (
    <details className="sg-fold">
      <summary onClick={move}>
        <h2 className="sg-h2" id={id}>
          {title}
        </h2>
        {sum ? <span className="sum">{sum}</span> : null}
        <span className="pm" aria-hidden="true" />
      </summary>
      <div className="in">{children}</div>
    </details>
  )
}
