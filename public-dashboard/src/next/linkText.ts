// Words for a link between two protocols, shared by the protocol page, the map and the Drift page.
import { displayName } from '../data/displayNames'
import { sentence, shortText } from './ChangePath'
import { plain } from './fmt'
import { reach, usesOf } from './graph'
import type { Edge } from './graph'
import { slugify, slugOf } from './model'
import type { Site } from './model'
import { pathOf } from './ui'

export const label = (name: string) => displayName(name).replace(/\s*\(formerly [^)]*\)\s*$/, '')
export const mapSlug = (name: string) => slugOf(name) ?? slugify(name)
export const mapHref = (name: string) => `/map/${mapSlug(name)}`

const stop = (t: string) => plain(t).replace(/\.?$/, '.')

export const linkText = (e: { detail: string }): string => stop(e.detail)
export const basisText = (e: Edge): string => `${e.basis}.${e.caveat ? ` ${stop(e.caveat)}` : ''}`

// Who can change a protocol today, or null when solgov does not read it.
export function setupOf(site: Site, name: string): string | null {
  const s = slugOf(name)
  const p = s ? site.bySlug(s) : null
  return p ? shortText(pathOf(p)) : null
}

export interface InRange { total: number; counted: number; names: number; parts: { step: number; names: number; tvl: number }[] }

// The TVL of a protocol added to the TVL of everything that relies on it, or of everything it relies on.
// It is the most that could be in range, not an estimate of a loss.
export function inRange(site: Site, name: string, mode: 'reach' | 'uses' = 'reach'): InRange {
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

// The same in a full sentence.
export function setupSay(site: Site, name: string): string | null {
  const s = slugOf(name)
  const p = s ? site.bySlug(s) : null
  return p ? sentence(pathOf(p)) : null
}
