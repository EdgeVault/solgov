// Who does it: the logos of the protocols a chart counts.
import { useRef } from 'react'
import { Logo } from './Logo'
import { Link } from './ui'
import { useHold } from './touch'

export interface Member { name: string; label: string; href: string; say: string; on: boolean }

export function Crowd({ list, onHot }: { list: Member[]; onHot: (m: Member | null) => void }) {
  const on = list.filter((m) => m.on)
  const hold = useHold(() => onHot(null))
  // A finger reads the name first. The line beside the circles then leads to the page.
  const finger = useRef(false)
  return (
    <ul className="sg-crowd" {...hold} onPointerDown={(e) => { finger.current = e.pointerType !== 'mouse'; hold.onPointerDown(e) }} onClickCapture={(e) => { if (finger.current) e.preventDefault() }}>
      {on.map((m) => (
        <li key={m.name} onPointerEnter={() => onHot(m)}>
          <Link href={m.href} aria-label={m.label} onFocus={() => onHot(m)} onBlur={() => onHot(null)}>
            <Logo name={m.name} size={24} />
          </Link>
        </li>
      ))}
    </ul>
  )
}
