// Signers that a team's own multisigs have in common, as counts. Two wallets held by one person look like
// two signers on-chain, so nothing here is called independent.
import type { IndependenceGroup } from '../hooks/useLiveData'
import { joined } from './fmt'
import { label } from './linkText'
import type { PView, Site } from './model'

export const groupsOf = (site: Site): IndependenceGroup[] => (site.live.liveIndependence?.groups ?? []).filter((g) => g.context === 'live' && g.multisigs.length > 1)

export function groupFor(site: Site, p: PView): IndependenceGroup | null {
  // A multisig shared by two protocols is grouped under the one it is labelled with.
  const taken = new Set(site.list.map((x) => x.key))
  return groupsOf(site).find((g) => g.multisigs.some((m) => m.label === p.key || (!taken.has(m.label) && !!m.address && m.address === p.multisigAddress))) ?? null
}

// "Drift (interim recovery)" beside the team name Drift reads as "interim recovery"; the plain entry is the main one.
export function namesOf(g: IndependenceGroup): Map<string, string> {
  return new Map(
    g.multisigs.map((m) => {
      const inner = /\(([^()]+)\)\s*$/.exec(m.label)?.[1]
      return [m.label, inner && !/^formerly /.test(inner) && m.label.startsWith(g.team.split(' ')[0]) ? inner : m.label === g.team ? 'main' : label(m.label)]
    }),
  )
}

export function sharedText(g: IndependenceGroup): string {
  const n = namesOf(g)
  const some = g.pairwiseOverlap.filter((x) => x.shared > 0)
  const sizes = joined(g.multisigs.map((m) => `${n.get(m.label)} has ${m.memberCount} signers`))
  const pairs = some.length ? joined(some.map((x) => `${x.shared} ${x.shared === 1 ? 'is' : 'are'} on both ${n.get(x.a)} and ${n.get(x.b)}`)) : 'no wallet is on more than one'
  return `${sizes}. Of those ${pairs}.`
}
