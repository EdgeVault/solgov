// A term with a plain-English definition in a small panel beside it. Uses the browser's popover and
// anchor positioning where available; without them the definition still opens, in a corner of the screen.
// A mouse opens it by resting on the term, and leaving closes it. A click, a tap or Enter keeps it open.
import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent, ReactNode } from 'react'

const TERMS = {
  multisig: {
    title: 'Multisig',
    text: 'A shared account that needs several people to approve a change, so a "5 of 10" multisig needs five of its ten signers.',
  },
  signer: {
    title: 'Signer',
    text: 'A wallet key that belongs to a multisig. The ones with a vote can approve or reject a proposed change.',
  },
  threshold: {
    title: 'Approvals needed',
    text: 'How many voting signers have to approve before a change can go ahead, which is also called the threshold.',
  },
  timelock: {
    title: 'Timelock',
    text: 'How long an approved change has to wait before it can take effect, which gives users time to see what is coming.',
  },
  upgradeKey: {
    title: 'Upgrade key',
    text: 'The key that can replace a program\u2019s code, so whoever controls it can change what the program does. It\u2019s also called the upgrade authority.',
  },
  singleKey: {
    title: 'Single key',
    text: 'One wallet holds the upgrade key on its own so a change only needs one signature.',
  },
  dao: {
    title: 'DAO vote',
    text: 'Token holders propose changes and vote on them through an on-chain governance program instead of a fixed list of signers.',
  },
  guardian: {
    title: 'Guardian',
    text: 'One of the independent operators that watch other chains for Wormhole. Each one has a key, and 13 of the 19 have to sign before Solana accepts a message or a code change.',
  },
  signerGroups: {
    title: 'Signer groups',
    text: 'The signers are split into groups and each group has its own number to reach. Enough groups have to reach theirs before a change can go ahead.',
  },
  appchain: {
    title: 'Appchain',
    text: 'The protocol runs on its own chain with its own validators so its code isn\u2019t changed through a Solana upgrade key.',
  },
  circuitBreaker: {
    title: 'Circuit breaker',
    text: 'An automatic limit on how much can leave a protocol in a set time, which slows withdrawals without anyone having to act.',
  },
  verifiedBuild: {
    title: 'Verified build',
    text: 'A check that the code running on-chain matches source code that anyone can read.',
  },
  squads: {
    title: 'Squads 4/6',
    text: 'Squads\u2019 security guide asked for 4/6 or higher until December 2026. Its current docs give 2/3 and 3/5 as examples for multisigs in general and solgov compares with the higher figure.',
  },
  adminKey: {
    title: 'Admin key',
    text: 'A key that can change settings such as limits, fees or pauses without replacing the program\u2019s code.',
  },
  durableNonce: {
    title: 'Pre-signed transactions',
    text: 'A durable nonce lets a transaction be signed today and sent later because it stays valid until it\u2019s used. Teams use them for hardware wallets and scheduled work.',
  },
  tvl: {
    title: 'TVL',
    text: 'Total value locked is the value of everything deposited in the protocol as reported by DefiLlama.',
  },
} as const

export type TermKey = keyof typeof TERMS

export function Term({ k, children }: { k: TermKey; children?: ReactNode }) {
  const t = TERMS[k]
  return <Tip title={t.title} text={t.text}>{children ?? t.title.toLowerCase()}</Tip>
}

// The same panel for anything else that needs a short explanation beside it.
export function Tip({ title, text, className = 'sg-term', children }: { title: string; text: ReactNode; className?: string; children: ReactNode }) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '')
  const id = `sgt${raw}`
  const anchor = `--sga${raw}`
  const [open, setOpen] = useState(false)
  const pop = useRef<HTMLSpanElement>(null)
  const kept = useRef(false)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const later = (show: boolean) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const el = pop.current
      if (!el?.isConnected || kept.current || el.matches(':popover-open') === show) return
      if (show) el.showPopover()
      else el.hidePopover()
    }, show ? 220 : 160)
  }
  const hover = {
    onPointerEnter: (e: PointerEvent) => e.pointerType === 'mouse' && later(true),
    onPointerLeave: (e: PointerEvent) => e.pointerType === 'mouse' && later(false),
  }
  return (
    <>
      <button
        type="button"
        className={className}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        popoverTarget={id}
        {...hover}
        onClick={(e) => {
          window.clearTimeout(timer.current)
          // Already open from resting on it: the click keeps it open instead of closing it.
          if (open && !kept.current) e.preventDefault()
          kept.current = !open || !kept.current
        }}
        style={{ anchorName: anchor } as CSSProperties}
      >
        {children}
      </button>
      <span
        id={id}
        ref={pop}
        {...hover}
        role="note"
        className="sg-pop"
        popover="auto"
        style={{ positionAnchor: anchor } as CSSProperties}
        onToggle={(e) => {
          setOpen(e.newState === 'open')
          if (e.newState !== 'open') kept.current = false
        }}
      >
        <strong>{title}</strong>
        {text}
      </span>
    </>
  )
}
