// Small shared pieces: in-app links and the place the last opened protocol is remembered, so a row can
// open into its page and the page can close back into the same row.
import { isBlank } from './fmt'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react'
import type { Go } from './NextEntry'
import { CORRECTIONS } from './model'
import { pageAt, warm } from './parts'
import type { EventView, PView } from './model'
import type { PathState } from './ChangePath'

export const GoContext = createContext<Go>(() => {})

// Wide tables scroll sideways on narrow screens. Only then does the wrapper take keyboard focus, so a
// table that fits adds no extra stop.
function useOver() {
  const ref = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    // The edge fades while there is more to the side.
    const look = () => {
      const can = getComputedStyle(el).overflowX !== 'visible'
      setOver(can && el.scrollWidth > el.clientWidth + 1)
      el.toggleAttribute('data-more', can && el.scrollWidth - el.clientWidth - el.scrollLeft > 4)
    }
    const ro = new ResizeObserver(look)
    el.addEventListener('scroll', look, { passive: true })
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => { ro.disconnect(); el.removeEventListener('scroll', look) }
  }, [])
  return { ref, over }
}

// A row of choices. Phones get one line that slides sideways, with the chosen one always in sight.
export function Strip({ className, label, at, children }: { className: string; label: string; at: unknown; children: ReactNode }) {
  const { ref } = useOver()
  const first = useRef(true)
  useEffect(() => {
    const box = ref.current, on = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (first.current || !box || !on) { first.current = false; return }
    const a = box.getBoundingClientRect(), b = on.getBoundingClientRect()
    if (b.left < a.left + 16 || b.right > a.right - 40) box.scrollBy({ left: b.left - a.left - (a.width - b.width) / 2, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [at, ref])
  return <div ref={ref} className={`${className} strip`} role="group" aria-label={label}>{children}</div>
}

// The plus at the right end of a row that opens. It has a column of its own, so it lines up down the list
// however long the names are. Where the name is already the button, this is only the drawing.
export function RowPlus({ name, on, toggle, controls }: { name?: string; on: boolean; toggle?: () => void; controls?: string }) {
  const mark = <span className="pm" aria-hidden="true" />
  return (
    <td className="c-pm">
      {toggle ? (
        <button type="button" className="pmb" aria-label={`Quick view of ${name}`} aria-expanded={on} aria-controls={on ? controls : undefined} onClick={toggle}>{mark}</button>
      ) : (
        <span className="pmb">{mark}</span>
      )}
    </td>
  )
}

// The sheet under a short row: one fact to a line, so the whole of it fits on a phone.
export function Brief({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="sg-brief">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd className={isBlank(v) ? 'mut' : undefined}>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Scroll({ label, children }: { label: string; children: ReactNode }) {
  const { ref, over } = useOver()
  return (
    <div ref={ref} className="sg-scroll" {...(over ? { tabIndex: 0, role: 'region', 'aria-label': label } : {})}>
      {children}
    </div>
  )
}

// `open` holds the rows whose quick view was open, so coming back finds the table as it was left.
export const memory: { slug: string | null; picked: string | null; open: Set<string>; all: boolean; view: 'control' | 'money' } = { slug: null, picked: null, open: new Set(), all: false, view: 'control' }

const plainClick = (e: MouseEvent) => !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)

export function Link({ href, children, before, ...rest }: { href: string; children: ReactNode; before?: (e: MouseEvent<HTMLAnchorElement>) => void } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const go = useContext(GoContext)
  return (
    <a
      href={href}
      onPointerEnter={() => warm(pageAt(href))}
      onFocus={() => warm(pageAt(href))}
      {...rest}
      onClick={(e) => {
        if (!plainClick(e)) return
        e.preventDefault()
        before?.(e)
        go(href)
      }}
    >
      {children}
    </a>
  )
}

// Phones get short rows in the long lists, held either way. The rest of each row is in its quick view.
const PHONE = '(max-width: 640px), (max-width: 1023px) and (max-height: 500px)'
const onPhone = (tell: () => void) => {
  const m = window.matchMedia(PHONE)
  m.addEventListener('change', tell)
  return () => m.removeEventListener('change', tell)
}
export const usePhone = () => useSyncExternalStore(onPhone, () => window.matchMedia(PHONE).matches)

// Notes show their first lines on a phone, with a button for the rest.
export function Notes({ children, kind = '' }: { children: ReactNode; kind?: string }) {
  const phone = usePhone()
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    setLong(!!el && phone && !open && el.scrollHeight > el.clientHeight + 2)
  }, [phone, open, children])
  return (
    <>
      {/* Opening something inside a shortened note has to show it, so that opens the whole note. */}
      <div ref={ref} className={`sg-notes${kind ? ` ${kind}` : ''}${phone && !open ? (long ? ' clip fade' : ' clip') : ''}`} onClick={(e) => { if (long && (e.target as Element).closest('summary')) setOpen(true) }}>
        {children}
      </div>
      {long ? (
        <button type="button" className="sg-clear sg-morenote" onClick={() => setOpen(true)}>
          More
        </button>
      ) : null}
    </>
  )
}

// Long lists show their first few on a phone, with a button for the rest.
export function useShortList<T>(items: T[], keep = 6): [T[], ReactNode] {
  const phone = usePhone()
  const [all, setAll] = useState(false)
  if (!phone || all || items.length <= keep + 2) return [items, null]
  return [
    items.slice(0, keep),
    <button type="button" className="sg-btn sg-all" onClick={() => setAll(true)}>
      Show all {items.length}
    </button>,
  ]
}

// Tablets get the same short rows as phones wherever the full table would not fit.
export function useNarrow(px: number): boolean {
  const q = `(max-width: ${px}px)`
  const on = useCallback((tell: () => void) => {
    const m = window.matchMedia(q)
    m.addEventListener('change', tell)
    return () => m.removeEventListener('change', tell)
  }, [q])
  return useSyncExternalStore(on, () => window.matchMedia(q).matches)
}

// The first rows of a long list, until the rest are asked for.
export const SOME = 15
export function Rest({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="sg-btn rest" onClick={onClick}>
      Show the rest
    </button>
  )
}

export const LIST_NAV = [
  { href: '/', label: 'Solana protocols' },
  { href: '/outside', label: 'Money from outside' },
  { href: '/staked', label: 'Staked SOL' },
]

export const CHANGES_NAV = [
  { href: '/activity', label: 'Overview' },
  { href: '/changes', label: 'Full feed' },
]

// Pages that belong together, at the top of each of them.
export function SubNav({ items, at, label }: { items: { href: string; label: string }[]; at: string; label: string }) {
  return (
    <nav className="sg-subnav" aria-label={label}>
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.href === at ? 'page' : undefined}>
          <span data-t={i.label}>{i.label}</span>
        </Link>
      ))}
    </nav>
  )
}

export const pathOf = (p: PView): PathState => ({
  kind: p.kind,
  threshold: p.threshold,
  voters: p.voters,
  members: p.members,
  timelockSeconds: p.timelockSeconds,
  timelockText: p.timelockText,
  version: p.version,
  council: p.council,
  groups: p.groups,
})

// "Squads V4 multisig", and never "Serum Multisig multisig".
export const setupText = (p: PView): string => (p.kind === 'multisig' ? (/multisig/i.test(p.version) ? p.version : `${p.version} multisig`) : p.kind === 'dao' ? p.version : KIND_LABEL[p.kind])

export const KIND_LABEL: Record<PView['kind'], string> = {
  multisig: 'Multisig',
  'single-key': 'Single wallet',
  dao: 'DAO vote',
  groups: 'Signer groups',
  guardians: 'Guardians',
  appchain: 'Appchain',
  immutable: 'Immutable',
}

export function Mark({ status }: { status: string }) {
  const c = /^Meets/.test(status) ? 'meets' : /^Part/.test(status) ? 'partly' : /^Below/.test(status) ? '' : 'none'
  return <span className={`sg-mark ${c}`} aria-hidden="true" />
}

// A program upgrade carries the program address as its detail: show it once, in mono, after the label.
// `part` names the piece of the protocol it happened on, for pages that already show the protocol itself.
export function EventText({ e, part }: { e: Pick<EventView, 'type' | 'label' | 'detail' | 'does'>; part?: string | null }) {
  const on = part ? <span className="x"> on {part}</span> : null
  if (e.type === 'ProgramUpgrade' && e.detail && e.detail.startsWith('Program ')) {
    return (
      <>
        <span className="t">{e.label}</span>
        {on}
        {e.does ? (
          <span className="x">. This program {e.does} (<span className="mono">{e.detail.slice(8)}</span>)</span>
        ) : (
          <> <span className="mono x">{e.detail.slice(8)}</span></>
        )}
      </>
    )
  }
  return (
    <>
      <span className="t">{e.label}{e.detail && !on ? '.' : ''}</span>
      {on}{e.detail && on ? '.' : null}
      {e.detail ? <span className="x"> {e.detail}</span> : null}
    </>
  )
}

// The corrections sentence comes from the shared data; the handle becomes the link and the bare address is dropped.
export function Corrections() {
  const raw = '@SolGov_ (https://x.com/SolGov_)'
  const i = CORRECTIONS.indexOf(raw)
  if (i < 0) return <>{CORRECTIONS}</>
  return (
    <>
      {CORRECTIONS.slice(0, i)}
      <a href="https://x.com/SolGov_">@SolGov_</a>
      {CORRECTIONS.slice(i + raw.length)}
    </>
  )
}

export const explorer = (key: string) => `https://solscan.io/account/${key}`

export function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      aria-label={`Copy address ${text}`}
      className={done ? 'done' : undefined}
      onClick={() => {
        try {
          void navigator.clipboard.writeText(text).then(() => {
            setDone(true)
            window.setTimeout(() => setDone(false), 1500)
          })
        } catch {
          // Clipboard is not available here. The full address is in the link.
        }
      }}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  )
}

// "On Kamino 5 of 10 voting signers have to approve a change", from a sentence that also stands on its own.
export function Named({ name, say, the }: { name: string; say: string; the?: boolean }) {
  if (/^It /.test(say)) return <><strong>{name}</strong> {say.slice(3)}</>
  return <>On {the ? 'the ' : ''}<strong>{the ? name.replace(/^./, (c) => c.toLowerCase()) : name}</strong> {say.replace(/^[A-Z]/, (c) => c.toLowerCase())}</>
}
