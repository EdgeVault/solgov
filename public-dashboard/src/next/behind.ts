// What sits behind each upgrade key of one protocol: the programs it can replace and the money inside them.
// The balance of a multisig says little on its own, because its vaults can be almost empty while the
// program it controls holds millions. The amounts come from sentinel/src/program-money.ts.
import { holdersOf } from './controls'
import type { Holder } from './controls'
import type { PView, Site } from './model'
import type { LiveProgramMoney, ProgramMoney } from '../lib/programmoney'

export interface Behind { holder: Holder; programs: { id: string; name: string; money: ProgramMoney }[]; usd: number; shared: { name: string; n: number }[]; voters: number }

// Null when there is one key, or when any program on the list has no figure or no known key, so a gap is never drawn as zero.
export function behindOf(p: PView, site: Site, read: LiveProgramMoney): Behind[] | null {
  const holders = holdersOf(p, site).filter((h) => h.powers.includes('code'))
  const out: Behind[] = []
  for (const x of p.programs) {
    if (x.authority === 'IMMUTABLE') continue
    const money = read.programs[x.id], key = money?.key
    const holder = key && holders.find((h) => h.id === key.multisig || h.id === key.address)
    if (!holder) return null
    let row = out.find((b) => b.holder === holder)
    if (!row) out.push((row = { holder, programs: [], usd: 0, shared: [], voters: 0 }))
    // "Stake (StaKE6)" carries the start of its address, which the box has no room for.
    row.programs.push({ id: x.id, name: x.name.replace(/ \((?=\w+[A-Z0-9])\w{5,6}\)$/, ''), money })
    row.usd += money.usd
  }
  if (out.length < 2) return null
  const voters = (b: Behind) => new Set(p.multisigs.find((m) => m.address === b.holder.id)?.signers?.filter((s) => s.canVote).map((s) => s.key) ?? [])
  for (const b of out) {
    const mine = voters(b)
    b.voters = mine.size
    b.shared = out.filter((o) => o !== b).map((o) => ({ name: o.holder.name, n: [...voters(o)].filter((k) => mine.has(k)).length })).filter((s) => s.n)
    b.programs.sort((x, y) => y.money.usd - x.money.usd)
  }
  return out.sort((a, b) => b.usd - a.usd)
}
