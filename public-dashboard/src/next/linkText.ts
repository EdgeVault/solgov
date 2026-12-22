// Words for a link between two protocols, shared by the protocol page, the map and the Drift page.
import { displayName } from '../data/displayNames'
import { sentence, shortText } from './ChangePath'
import { plain } from './fmt'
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

// The same in a full sentence.
export function setupSay(site: Site, name: string): string | null {
  const s = slugOf(name)
  const p = s ? site.bySlug(s) : null
  return p ? sentence(pathOf(p)) : null
}
