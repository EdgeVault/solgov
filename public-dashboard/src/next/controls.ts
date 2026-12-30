// Who holds which power over a protocol: the code, the settings, the withdrawal limits, the pause and the
// treasury. Put together from the multisigs on the entry, the admin keys and the keys behind the circuit
// breaker, with the same address counted once.
import type { GovernanceRole } from '../data/protocols'
import { shortText } from './ChangePath'
import type { PathState } from './ChangePath'
import { plain, short } from './fmt'
import type { PView, Site } from './model'
import type { LiveProgramMoney } from '../lib/programmoney'
import SNAPSHOT from '../data/program-money.json'

export type Power = 'code' | 'settings' | 'limits' | 'pause' | 'treasury'
export const POWERS: Record<Power, { title: string; sub: string }> = {
  code: { title: 'Change the code', sub: 'Replace what a program does' },
  settings: { title: 'Change the settings', sub: 'Fees, caps and other options' },
  limits: { title: 'Change the withdrawal limits', sub: 'How much can leave in a set time' },
  pause: { title: 'Pause it', sub: 'Stop parts of it for a time' },
  treasury: { title: 'Move its own money', sub: 'Treasury and collected fees' },
}
const ORDER = Object.keys(POWERS) as Power[]

// The bundled reading stands in until the live one arrives.
export const moneyRead = (site: Site) => site.live.liveProgramMoney ?? (SNAPSHOT as unknown as LiveProgramMoney)

export interface Holder { id: string; name: string; path: PathState | null; sub: string; say: string; powers: Power[] }

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const stop = (t: string) => plain(t).replace(/\.?$/, '.')
const bare = (t: string) => plain(t).replace(/\s*\(.*\)\s*$/, '')

// Reads the power from the plain wording of the role. A key that only holds settings must not be listed as
// one that can change the code.
export function powersOf(r: Pick<GovernanceRole, 'role' | 'scope'>): Power[] {
  const scope = r.scope
  if (/^treasury$/i.test(r.role)) return /program-admin|settings/i.test(scope) ? ['treasury', 'settings'] : ['treasury']
  if (/\bupgrade (authority|key) (for|over)\b/i.test(scope)) return /\b(owner of|key that sets|admin of)\b/i.test(scope) ? ['code', 'settings'] : ['code']
  const pauses = /^can (only add |lift |pause)|pause keys?\b|emergency council|on and off switches/i.test(scope)
  if (/^(global |operations |config )?admin\b|^owner of|^named as|^decides|^can block|parameter changes|one purpose-specific key/i.test(scope)) return pauses ? ['settings', 'pause'] : ['settings']
  return pauses ? ['pause'] : ['code']
}

// "Squads V4 multisig, 3 of 8, no timelock" holds the figures of a multisig that has no entry of its own.
function pathFrom(text: string): PathState | null {
  const m = /(\d+) of (\d+)(?: signers| voting members)?(?: \((\d+) in total\))?, (?:(no)|(\d+)h)\b/.exec(text)
  if (!m) return null
  const secs = m[5] ? +m[5] * 3600 : 0
  const v3 = /V3/.test(text)
  return { kind: 'multisig', threshold: +m[1], voters: +m[2], members: +(m[3] ?? m[2]), timelockSeconds: v3 ? null : secs, timelockText: v3 ? 'N/A' : secs ? `${m[5]}h` : 'None', version: v3 ? 'Squads V3' : 'Squads V4' }
}

export function holdersOf(p: PView, site: Site): Holder[] {
  const out: Holder[] = []
  // A council can sign through several accounts of its DAO, and all of them belong on its one row.
  const same = new Map(p.roles.flatMap((r) => (r.address ? (r.alsoSignsAs ?? []).map((a) => [a, r.address!] as const) : [])))
  const find = (a: string | null | undefined) => (a ? out.find((h) => h.id === a) : undefined)
  const give = (h: Holder, power: Power, say: string) => {
    if (!h.powers.includes(power)) h.powers.push(power)
    if (!h.say.includes(say)) h.say = `${h.say} ${say}`.trim()
  }
  if (p.kind === 'appchain' || p.kind === 'immutable') return []

  if (p.roles.length) {
    for (const r of p.roles) {
      const v = p.multisigs.find((m) => (r.address ? m.address === r.address : !m.address && plain(r.role).startsWith(m.name)))
      out.push({ id: r.address ?? r.role, name: v?.name ?? bare(r.role), path: v?.path ?? null, sub: v ? shortText(v.path) : r.status === 'disclosed' ? "From the team's documents" : 'Not read', say: stop(r.scope), powers: powersOf(r) })
    }
  } else {
    const m = p.multisigs[0]
    // The guardians reach each program through a key of its own, so all of them are theirs.
    const own = p.programs.filter((x) => (p.kind === 'guardians' ? x.authority !== 'IMMUTABLE' : !x.authority || x.authority === p.authorityAddress)).map((x) => x.name)
    out.push({
      id: m.address ?? p.authorityAddress ?? 'main',
      name: p.kind === 'single-key' ? 'One wallet' : p.kind === 'dao' ? 'DAO vote' : p.kind === 'guardians' ? 'The guardians' : 'Main multisig',
      path: m.path, sub: shortText(m.path), say: `Can replace the code${own.length ? ` of ${own.join(', ')}` : ''}${p.kind === 'guardians' ? ' and change the settings' : ''}.`, powers: p.kind === 'guardians' ? ['code', 'settings'] : ['code'],
    })
    if (p.details.splitAuthority) {
      const vaults = new Set(p.details.vaults.map((v) => v.address))
      for (const x of p.programs) {
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x.authority) || x.authority === p.authorityAddress || vaults.has(x.authority)) continue
        const was = find(x.authority)
        if (was) was.say = was.say.replace(/\.$/, `, ${x.name}.`)
        else out.push({ id: x.authority, name: 'Another upgrade key', path: null, sub: short(x.authority), say: `Can replace the code of ${x.name}.`, powers: ['code'] })
      }
    }
  }

  // A program upgraded by an ordinary key pair that the lists above don't mention.
  const read = moneyRead(site).programs
  for (const x of p.programs) {
    const key = read[x.id]?.key
    if (!key?.wallet || key.address === p.authorityAddress) continue
    const was = find(key.address)
    if (was) give(was, 'code', `Can replace the code of ${x.name}.`)
    else out.push({ id: key.address, name: `${x.name} upgrades`, path: null, sub: 'One wallet', say: `Can replace the code of ${x.name}.`, powers: ['code'] })
  }

  for (const t of site.live.liveAdminWatch?.targets.filter((x) => x.protocol === p.key) ?? []) {
    for (const f of t.fields) {
      if (f.kind !== 'active' || !f.holder || f.holder.kind === 'immutable') continue
      const h = f.holder as { kind: string; address?: string; multisigName?: string; wallet?: boolean; quantum?: boolean; vote?: { by: string; council?: { threshold: number; seats: number } } }
      const council = h.kind === 'dao-treasury' && h.vote?.by === 'council' ? h.vote.council : undefined
      const what = cap(bare(f.label).replace(new RegExp(`^${bare(p.key)}\\s+`, 'i'), ''))
      const power: Power = /fee collection/i.test(f.label) ? 'treasury' : 'settings'
      const say = `Holds the ${what.charAt(0).toLowerCase()}${what.slice(1)}.`
      const id = h.address ?? f.value
      const was = find(id) ?? find(f.value) ?? (council ? find(same.get(id)) : undefined)
      if (was) { give(was, power, say); continue }
      const path = h.kind === 'multisig-vault' ? pathFrom(f.holderText) : null
      out.push({
        id, path, powers: [power], say,
        name: h.kind === 'multisig-vault' && h.multisigName ? `${bare(h.multisigName)} multisig` : h.kind === 'dao-treasury' ? `${p.shortName} DAO${council ? ' council' : ''}` : what,
        sub: path ? shortText(path) : council ? `${council.threshold}/${council.seats} council seats` : h.kind === 'dao-treasury' ? 'Token holder vote' : h.quantum ? 'One quantum-resistant wallet' : h.wallet ? 'One wallet' : 'Not linked to a multisig',
      })
    }
  }

  for (const c of p.breaker.controllers) {
    const powers: Power[] = /replace the pause key/i.test(c.role) ? ['settings'] : p.breaker.kind === 'pause-only' || /council|^pause|^halt/i.test(c.role) ? ['pause'] : /pause/i.test(c.role) ? ['limits', 'pause'] : ['limits']
    const say = stop(c.role)
    const was = p.kind === 'guardians' && !c.address ? out[0] : find(c.address) ?? find(same.get(c.address ?? ''))
    if (was) { powers.forEach((x) => give(was, x, say)); continue }
    const path = /multisig/i.test(c.holder) ? pathFrom(c.holder) : null
    const config = /^Config of/i.test(c.role)
    const one = /single wallet/i.test(c.holder)
    out.push({
      id: c.address ?? `${c.role}/${c.holder}`, path, powers,
      name: config ? (one ? 'One wallet' : 'Keys held by a program') : bare(c.role),
      sub: path ? shortText(path) : one ? 'One wallet' : 'Holder not identified',
      say: `${say} ${stop(c.holder)}`,
    })
  }
  return out.map((h) => ({ ...h, powers: ORDER.filter((x) => h.powers.includes(x)) }))
}

export const powersHeld = (list: Holder[]): Power[] => ORDER.filter((x) => list.some((h) => h.powers.includes(x)))
