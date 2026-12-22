// The chain reaction: one protocol loses a share of its value and the measured links carry it outward, a step
// at a time. Each loss is treated as shared evenly by everyone in the protocol it lands on. An example to
// explore and never a forecast: a lender's borrowers or its reserves can absorb part of it first.
import { exposureOf, measured, tied } from './exposure'
import { reach } from './graph'
import type { LiveExposure } from '../hooks/useLiveData'

interface Site { live: { liveExposure: LiveExposure | null }; tvl: Record<string, number> }

export interface Hit { name: string; usd: number; state: 'amount' | 'none' | 'unread' | 'moneyless'; least: boolean; share: number | null; whole: number }
export interface Wave { step: number; hits: Hit[]; usd: number; least: boolean; moneyless: number; unread: number }

// What a loss is spread over. The largest known figure, so the share passed on is never overstated.
function size(site: Site, name: string): number {
  const x = exposureOf(site)
  const supply = x?.tokens.filter((t) => t.source === name).reduce((n, t) => n + t.supplyUsd, 0) ?? 0
  // Without a TVL or a supply only part of it is known, and a share of that would be too high.
  return site.tvl[name] || supply ? Math.max(site.tvl[name] ?? 0, x?.holds[name] ?? 0, supply) : 0
}

export function chain(site: Site, start: string, lost: number): Wave[] {
  const all = reach(start), share = new Map<string, number>([[start, lost]])
  const out: Wave[] = []
  for (let step = 1; ; step++) {
    const at = all.filter((x) => x.step === step)
    if (!at.length) return out
    const hits = at.map((x): Hit => {
      let sum = 0, least = false
      const states = x.from.map((e) => {
        const m = measured(site, e), s = share.get(e.source)
        if (m.state !== 'amount') return m.state
        if (s === undefined) return 'unread' as const
        sum += m.link.usd * s
        least ||= !!m.link.least
        return 'amount' as const
      })
      const state = sum >= 1 ? 'amount' : states.includes('unread') ? 'unread' : states.every((s) => s === 'moneyless') ? 'moneyless' : 'none'
      return { name: x.name, usd: sum >= 1 ? sum : 0, state, least, share: null, whole: 0 }
    })
    for (const h of hits) {
      const whole = size(site, h.name)
      if (h.state === 'amount' && whole) {
        h.whole = whole
        share.set(h.name, (h.share = Math.min(1, h.usd / whole)))
      } else if (h.state !== 'amount' && h.state !== 'unread') share.set(h.name, 0)
    }
    hits.sort((a, b) => b.usd - a.usd || a.name.localeCompare(b.name))
    // A staked token held elsewhere is already inside the pool behind it, so the first step counts that once.
    const direct = step === 1 ? tied(site, start) : null
    out.push({
      step, hits, usd: direct ? direct.total * lost : hits.reduce((n, h) => n + h.usd, 0), least: hits.some((h) => h.least),
      moneyless: hits.filter((h) => h.state === 'moneyless').length, unread: hits.filter((h) => h.state === 'unread').length,
    })
  }
}
