// Who relies on who: one graph for the protocol pages and the map, from the checked list in data/connections.ts.
import { ABOUT, CLOSING, TEAM_SAID } from '../data/about'
import { CONNECTIONS, PAST_CONNECTIONS, type ConnectionBasis, type ConnectionKind } from '../data/connections'
import { PROTOCOLS } from '../data/protocols'

export interface Edge {
  user: string // relies on ...
  source: string // ... this one
  type: ConnectionKind
  detail: string
  basis: string
  caveat: string | null
}

export const LINK_LABEL: Record<ConnectionKind, string> = { prices: 'Prices', collateral: 'Tokens', deposits: 'Deposits', swaps: 'Swaps', 'built-on': 'Built on' }
export const LINK_ORDER: ConnectionKind[] = ['prices', 'collateral', 'deposits', 'swaps', 'built-on']

const BASIS: Record<ConnectionBasis, string> = {
  chain: 'Read on-chain',
  live: 'From its own live data',
  docs: 'From its documents',
  news: 'From a public statement',
}

const all: Edge[] = Object.entries(CONNECTIONS).flatMap(([user, list]) =>
  list.map((c) => ({ user, source: c.on, type: c.kind, detail: c.what, basis: BASIS[c.basis], caveat: c.note ?? null })),
)
const group = (f: (e: Edge) => string) => {
  const m = new Map<string, Edge[]>()
  for (const e of all) m.set(f(e), [...(m.get(f(e)) ?? []), e])
  return m
}
const byUser = group((e) => e.user), bySource = group((e) => e.source)

export const usesOf = (name: string): Edge[] => byUser.get(name) ?? []
export const usersOf = (name: string): Edge[] => bySource.get(name) ?? []
export const links = (name: string): number => new Set([...usesOf(name).map((e) => e.source), ...usersOf(name).map((e) => e.user)]).size

export interface Ended { user: string; source: string; detail: string }
const ended: Ended[] = Object.entries(PAST_CONNECTIONS).flatMap(([user, list]) => list.map((c) => ({ user, source: c.on, detail: c.what })))
export const endedOf = (name: string): Ended[] => ended.filter((e) => e.user === name || e.source === name)

// Protocols on the map: every one solgov reads, and every other one with a description. Price networks and
// stablecoins that solgov does not read have no page of their own, and show only next to who uses them.
const named = new Set<string>([...PROTOCOLS.map((p) => p.name), ...Object.keys(ABOUT)])
export const ENTITIES: string[] = [...named]
export const isEntity = (name: string): boolean => named.has(name)

export interface Reached { name: string; step: number; from: Edge[] }
// Steps outward from one protocol: who relies on it, who relies on those, and so on.
export function reach(start: string): Reached[] {
  const seen = new Map<string, Reached>([[start, { name: start, step: 0, from: [] }]])
  let front = [start]
  for (let step = 1; front.length; step++) {
    const next: string[] = []
    for (const name of front) {
      for (const e of usersOf(name)) {
        const hit = seen.get(e.user)
        if (!hit) {
          seen.set(e.user, { name: e.user, step, from: [e] })
          next.push(e.user)
        } else if (hit.step === step) hit.from.push(e)
      }
    }
    front = next
  }
  seen.delete(start)
  return [...seen.values()]
}

export const describe = (name: string): string | null => ABOUT[name] ?? null
export const closing = (name: string): string | null => CLOSING[name] ?? null
export const disclosed = (name: string): string | null => TEAM_SAID[name] ?? null

export interface InRange { total: number; counted: number; names: number; parts: { step: number; names: number; tvl: number }[] }

// The TVL of a protocol added to the TVL of everything that relies on it, or of everything it relies on.
// It is the most that could be in range, not an estimate of a loss.
export function inRange(site: { tvl: Record<string, number> }, name: string, mode: 'reach' | 'uses' = 'reach'): InRange {
  const at = new Map<string, number>([[name, 0]])
  if (mode === 'reach') for (const x of reach(name)) at.set(x.name, Math.min(x.step, 3))
  else for (const e of usesOf(name)) at.set(e.source, 1)
  const all = [...at], sum = (l: [string, number][]) => l.reduce((n, [k]) => n + (site.tvl[k] ?? 0), 0)
  const steps = [...new Set(all.map(([, s]) => s))].sort()
  return {
    total: sum(all), counted: all.filter(([k]) => site.tvl[k] > 0).length, names: all.length,
    parts: steps.map((step) => { const l = all.filter(([, s]) => s === step); return { step, names: l.length, tvl: sum(l) } }),
  }
}
