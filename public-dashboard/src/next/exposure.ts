// The live amounts behind the links on the map, from sentinel/src/exposure-scan.ts. Prices and swaps hold
// no money. A link whose amount could not be read says so, and never shows a guess.
import type { Edge } from './graph'
import { usersOf, usesOf } from './graph'
import type { ExposureLink, LiveExposure, TokenPlaces } from '../hooks/useLiveData'
import { usd } from '../../../solgov-mcp/src/explain'

// The connector reads these too, so this file needs only the live read and not the whole site.
interface Site { live: { liveExposure: LiveExposure | null } }

export type Measured =
  | { state: 'amount'; link: ExposureLink }
  | { state: 'none' }       // every account was read and nothing was there
  | { state: 'unread' }     // solgov has no way to read it yet
  | { state: 'moneyless' }  // a price or a swap

const holdsMoney = (e: Edge) => e.type !== 'prices' && e.type !== 'swaps'
// Programs and stablecoins whose tokens the scan looks for without listing where each one sits.
const SOUGHT = new Set(['Exponent', 'Sanctum', 'SPL Stake Pool', 'USDC', 'USDT'])

export const exposureOf = (site: Site): LiveExposure | null => site.live.liveExposure

export function measured(site: Site, e: Edge): Measured {
  if (!holdsMoney(e)) return { state: 'moneyless' }
  const x = exposureOf(site)
  const link = x?.links[e.user]?.[e.source]
  if (link) return { state: 'amount', link }
  const sought = SOUGHT.has(e.source) || x?.tokens.some((t) => t.source === e.source)
  return x && e.type === 'collateral' && x.read.includes(e.user) && sought ? { state: 'none' } : { state: 'unread' }
}

const KIND: Record<ExposureLink['kind'], string> = { held: 'held now', placed: 'placed now', behind: 'behind it now' }

// "$145.3M held now", for the end of a row.
export function amountText(m: Measured): string | null {
  if (m.state === 'amount') return `${m.link.least ? 'At least ' : ''}${usd(m.link.usd)} ${KIND[m.link.kind]}`
  return m.state === 'none' ? 'None held now' : m.state === 'unread' ? 'Not measured' : null
}

// What the amount is made of, when it is more than one thing.
export function partsText(m: Measured): string | null {
  if (m.state !== 'amount' || m.link.parts.length < 2) return null
  const top = m.link.parts.filter((p) => p.usd >= m.link.usd / 100).slice(0, 3)
  if (top.length < 2 && top[0]?.usd === m.link.usd) return null
  return `Mostly ${top.map((p) => `${p.label} (${usd(p.usd)})`).join(top.length === 2 ? ' and ' : ', ').replace(/, (?=[^,]*$)/, top.length > 2 ? ' and ' : ', ')}.`
}

export interface Tied { total: number; by: { name: string; usd: number; all: number }[]; twice: boolean; kinds: Set<ExposureLink['kind']>; unread: number; least: boolean; readAt: string }

// Everything measured on one side of a protocol. A staked token held elsewhere is already inside the pool
// behind it, so for a stake pool program that part is counted once.
export function tied(site: Site, name: string, mode: 'reach' | 'uses' = 'reach'): Tied | null {
  const x = exposureOf(site)
  if (!x) return null
  const edges = (mode === 'reach' ? usersOf(name) : usesOf(name)).filter(holdsMoney)
  const rows = edges.map((e) => ({ name: mode === 'reach' ? e.user : e.source, m: measured(site, e) }))
  const hits = rows.flatMap((r) => (r.m.state === 'amount' ? [{ name: r.name, link: r.m.link }] : []))
  if (!hits.length) return null
  const by = hits.map((h) => ({ name: h.name, usd: h.link.usd - (mode === 'reach' ? h.link.overlap ?? 0 : 0), all: h.link.usd })).filter((b) => b.usd > 0).sort((a, b) => b.usd - a.usd)
  const sum = by.reduce((n, b) => n + b.usd, 0)
  return {
    // One token can count for two of the protocols it relies on, so that side uses the total the scan added up.
    total: mode === 'uses' && hits.every((h) => h.link.kind !== 'behind') ? x.holds[name] ?? sum : sum,
    by, twice: mode === 'reach' && by.reduce((n, b) => n + b.all, 0) > sum * 1.001, kinds: new Set(hits.map((h) => h.link.kind)), unread: rows.filter((r) => r.m.state === 'unread').length,
    least: hits.some((h) => h.link.least), readAt: hits.map((h) => h.link.readAt).sort()[0],
  }
}

// What to say when a protocol has no amount: the reason, so a price feed never reads as a gap in the data.
export function noAmount(site: Site, name: string): string {
  const e = usersOf(name)
  if (!e.length) return 'None'
  const money = e.filter(holdsMoney)
  if (!money.length) return e.every((x) => x.type === 'prices') ? 'Prices only' : e.every((x) => x.type === 'swaps') ? 'Swaps only' : 'Prices and swaps'
  return money.every((x) => measured(site, x).state === 'none') ? 'None held' : 'Not measured'
}

// The biggest amounts first, then the rest in the order they came.
export const byAmount = (site: Site, e: Edge): number => { const m = measured(site, e); return m.state === 'amount' ? m.link.usd : 0 }

export const tokensOf = (site: Site, name: string): TokenPlaces[] => exposureOf(site)?.tokens.filter((t) => t.source === name && t.places.length) ?? []
