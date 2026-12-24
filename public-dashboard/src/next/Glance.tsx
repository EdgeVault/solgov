// The quick view: the main facts of one protocol as a short sheet of labels and values. The table opens it
// under a row, and each protocol page starts with it. Longer explanations live on the protocol page.
import type { ReactNode } from 'react'
import { usd, useHistory } from './model'
import type { History, PView, Site } from './model'
import { endedOf, usersOf, usesOf } from './graph'
import { tied } from './exposure'
import { inRange } from './graph'
import { mapHref } from './linkText'
import { Term } from './Term'
import { fmtDate, fmtDuration, fmtTvl, isBlank, plain, plural, short } from './fmt'
import { Brief, explorer, Link, Mark } from './ui'

interface Cell { k: ReactNode; v: ReactNode; s?: ReactNode }

// The first sentence of a longer note. The whole note is on the protocol page.
const first = (t: string) => plain(t).split(/(?<=[a-z0-9%)]\.)\s/)[0]
// "4 of 10" in a note reads "4/10" here, the same as the figures around it.
const ratio = (t: string) => t.replace(/\b(\d+) of (\d+)\b/g, '$1/$2')

const names = (list: { name: string }[]) => new Set(list.map((x) => x.name)).size
export const uses = (key: string) => names(usesOf(key).map((e) => ({ name: e.source })))
export const usedBy = (key: string) => names(usersOf(key).map((e) => ({ name: e.user })))

function approvals(p: PView): Cell {
  const k = p.kind === 'multisig' ? <Term k="threshold">Approvals needed</Term> : 'Who can change it'
  if (p.kind === 'single-key') return { k, v: 'One wallet', s: 'No multisig found' }
  if (p.kind === 'dao') return { k, v: 'Token holder vote', s: p.council ? `Or ${p.council.threshold}/${p.council.seats} council seats` : undefined }
  if (p.kind === 'appchain') return { k, v: 'Its own chain', s: 'No Solana multisig read' }
  if (p.kind === 'immutable') return { k, v: 'Nobody', s: 'The code is fixed' }
  if (p.kind === 'groups' && p.groups) return { k, v: <Term k="signerGroups">{p.groups.need} of {p.groups.sets.length} signer groups</Term>, s: `At least ${p.groups.least} of ${p.groups.signers} signatures` }
  if (p.kind === 'guardians') return { k, v: <Term k="guardian">{p.threshold} of {p.voters} guardians</Term>, s: `${Math.round((100 * (p.threshold ?? 0)) / (p.voters ?? 1))}% of them have to sign` }
  if (!p.threshold || !p.voters) return { k, v: 'Not recorded' }
  const extra = (p.members ?? 0) - p.voters
  return { k, v: `${p.threshold}/${p.voters}`, s: `${Math.round((100 * p.threshold) / p.voters)}% of voters${extra > 0 ? ` and ${extra} more can't vote` : ''}` }
}

function wait(p: PView): Cell {
  const k = <Term k="timelock">Wait before it runs</Term>
  const own = p.details.programTimelock ? 'The program has its own delay' : null
  const t = p.timelockSeconds
  if (t !== null) return { k, v: t > 0 ? fmtDuration(t) : 'None', s: own ?? (p.kind === 'multisig' && t === 0 && p.details.canAddTimelock ? 'Can be added by a vote' : undefined) }
  if (p.kind === 'dao') return { k, v: 'Set by the DAO', s: own }
  if (p.kind !== 'multisig') return { k, v: 'N/A', s: own }
  return { k, v: /^N\/A/i.test(p.timelockText) ? 'No setting' : p.timelockText, s: own ?? (/^N\/A/i.test(p.timelockText) ? `${p.version} has none` : undefined) }
}

// A single key has no proposals to wait for, and a multisig that wasn't read may still have some.
const queued = (p: PView, none: (text: string) => string): string =>
  p.pending.length ? plural(p.pending.length, 'proposal') : p.kind === 'single-key' ? 'N/A' : none(p.pendingRead ? 'None' : 'Not read')

// The protocol's own exploits with the largest to show first, or one elsewhere that affected it.
export function exploited(p: PView) {
  const own = p.exploits.filter((x) => x.role === 'exploited')
  return { own, hit: own.length ? own.reduce((a, b) => (b.amountUsd > a.amountUsd ? b : a)) : p.exploits[0] }
}

// Under a table row the change log is fetched when the row opens. A protocol page already has it.
export function QuickView({ p, site }: { p: PView; site: Site }) {
  return <Glance p={p} site={site} log={useHistory(p, null)} />
}

// The same view on a phone: the main facts only, short enough to see at once.
export function QuickBrief({ p, site }: { p: PView; site: Site }) {
  const none = (text: string) => (site.source === 'loading' ? 'Loading' : text)
  const { own, hit } = exploited(p)
  const n = uses(p.key), m = usedBy(p.key)
  const a = approvals(p), w = wait(p)
  return (
    <Brief
      rows={[
        [a.k, a.v],
        [w.k, w.v],
        [<Term k="squads">Against Squads 4/6</Term>, <><Mark status={p.benchmark.label} />{/^Not app/.test(p.benchmark.label) ? 'N/A' : p.benchmark.label}</>],
        [<Term k="circuitBreaker">Circuit breaker</Term>, p.breaker.label],
        [<Term k="adminKey">Admin keys</Term>, p.admin ? p.admin.short : p.adminNote?.short ?? none('Not read')],
        ['Price sources', p.details.oracles ? p.details.oracles.names.map((x) => x.replace(/ \(.*\)$/, '')).join(', ') : none('Not read')],
        ['Insurance', p.insurance.label],
        ['Audits', <>{p.details.audits.label}{p.details.audits.sub ? `, ${p.details.audits.sub}` : ''}</>],
        ['Bug bounty', p.details.bounty.label],
        ['Last code change', p.lastUpgrade ? fmtDate(p.lastUpgrade) : 'Not recorded'],
        ['Open proposals', queued(p, none)],
        ['Exploits on record', hit ? (own.length > 1 ? `${own.length} with the largest ${usd(hit.amountUsd)}` : own.length ? `${usd(hit.amountUsd)} on ${fmtDate(hit.date)}` : `Affected on ${fmtDate(hit.date)}`) : 'None recorded'],
        ['Connections', n || m ? `Relies on ${n} and used by ${m}` : endedOf(p.key).length ? 'Ended' : 'None recorded'],
      ]}
    />
  )
}

// What the team's multisigs hold between them, and which one most of it is in.
function heldBy(p: PView): { k: string; v: string; s?: string } {
  const read = p.multisigs.filter((m) => m.money).sort((a, b) => b.money!.usd - a.money!.usd)
  if (read.length < 2) return { k: 'Held by the multisig', v: p.holdings ? usd(p.holdings.usd) : p.kind === 'groups' || p.kind === 'guardians' ? 'N/A' : 'Not read', s: p.holdings ? `Read on ${fmtDate(p.holdings.readAt)}` : undefined }
  const [a, b] = read, total = read.reduce((n, m) => n + m.money!.usd, 0)
  return { k: 'Held by its multisigs', v: usd(total), s: total < 1 ? undefined : read.length === 2 ? `${a.name} has ${usd(a.money!.usd)} and ${b.name} has ${b.money!.usd < 1 ? 'nothing' : usd(b.money!.usd)}` : `Most of it is in ${a.name} and ${read.length} were read` }
}

export function Glance({ p, site, log }: { p: PView; site: Site; log: History }) {
  const none = (text: string) => (site.source === 'loading' ? 'Loading' : text)
  const d = p.details
  const set = log.events.find((e) => e.group === 'settings')
  const { own, hit } = exploited(p)
  const n = uses(p.key), m = usedBy(p.key)
  const approved = p.pending.filter((x) => x.status === 'Approved').length
  const worst = m ? inRange(site, p.key).total : 0, now = tied(site, p.key)
  const groups: [string, Cell[]][] = [
    ['Control', [
      approvals(p),
      wait(p),
      { k: <Term k="squads">Against Squads 4/6</Term>, v: <><Mark status={p.benchmark.label} />{p.benchmark.label}</> },
      { k: 'Signer roles', v: p.rolesText },
      { k: 'Who can change the signers', v: !p.configAuthority ? (p.kind === 'multisig' ? 'Not recorded' : 'N/A') : p.configAuthority === 'autonomous' ? 'Only their own vote' : 'A key outside the multisig' },
    ]],
    ['Safeguards', [
      { k: <Term k="circuitBreaker">Circuit breaker</Term>, v: p.breaker.label, s: <>{first(p.breaker.summary)}{p.breaker.controllers[0] ? <small>{p.breaker.controllers[0].role}: {ratio(p.breaker.controllers[0].holder)}</small> : null}</> },
      { k: <Term k="adminKey">Admin keys</Term>, v: p.admin ? p.admin.short : p.adminNote?.short ?? none('Not read'), s: p.admin ? (p.admin.more > 0 ? `and ${plural(p.admin.more, 'more key')}` : undefined) : p.adminNote ? first(p.adminNote.text) : undefined },
      { k: 'Price sources', v: d.oracles ? d.oracles.names.join(', ') : none('Not read') },
      { k: 'Insurance', v: p.insurance.label, s: p.insurance.label !== 'Not found' && p.insurance.detail ? first(p.insurance.detail) : undefined },
      { k: 'Audits', v: d.audits.label, s: d.audits.sub ?? undefined },
      { k: 'Bug bounty', v: d.bounty.label },
      { k: <Term k="verifiedBuild">Verified build</Term>, v: p.verifiedBuild === true ? 'Found' : p.verifiedBuild === 'partial' ? 'Some programs' : p.verifiedBuild === false ? 'None found' : none('Not checked') },
    ]],
    ['Activity', [
      { k: 'Last code change', v: p.lastUpgrade ? fmtDate(p.lastUpgrade) : 'Not recorded', s: p.lastUpgrade ? `${p.upgradesLast30d} in the last 30 days` : undefined },
      { k: 'Last signer, setting or key change', v: set ? fmtDate(set.at) : log.loading ? 'Loading' : log.failed ? 'Could not be loaded' : 'None recorded', s: set ? `${set.label}${set.part ? ` on ${set.part}` : ''}` : undefined },
      { k: 'Open proposals', v: queued(p, none), s: p.pending.length ? `${approved} approved` : undefined },
      { k: 'Exploits on record', v: hit ? `${usd(hit.amountUsd)} on ${fmtDate(hit.date)}` : 'None recorded', s: hit ? [own.length ? null : `It happened at ${hit.name} and this one is listed as affected`, own.length > 1 && own[0] !== hit ? `The latest was ${usd(own[0].amountUsd)} on ${fmtDate(own[0].date)}` : null, p.exploits.length > 1 ? `There are ${p.exploits.length} in total` : null].filter(Boolean).join('. ') || undefined : undefined },
    ]],
    ['Reach', [
      { k: 'What the key is for', v: d.keyUse?.label ?? 'Not recorded' },
      { k: 'Programs and multisigs', v: `${plural(p.programs.length, 'program')}${p.roles.length > 1 ? ` with ${p.roles.length} ${p.kind === 'groups' ? 'routes' : 'multisigs'} and keys` : ''}`, s: d.splitAuthority === true ? 'More than one upgrade key' : undefined },
      heldBy(p),
      { k: 'Connections', v: n || m ? `Relies on ${n} and used by ${m}` : endedOf(p.key).length ? 'Ended' : 'None recorded', s: worst ? <Link href={mapHref(p.key)}>{now ? `${now.least ? 'At least ' : ''}${usd(now.total)} is tied to it now and the worst` : 'Worst'} case by TVL is {fmtTvl(worst)}</Link> : undefined },
    ]],
  ]
  return (
    <div className="sg-glance">
      {groups.map(([title, cells]) => (
        <div key={title}>
          <h3>{title}</h3>
          <dl>
            {cells.map((c, i) => (
              <div key={i}>
                <dt>{c.k}</dt>
                <dd className={isBlank(c.v) ? 'mut' : undefined}>
                  {c.v}
                  {c.s ? <small>{c.s}</small> : null}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  )
}

export function Keys({ p }: { p: PView }) {
  const link = (a: string) => (
    <a className="mono" href={explorer(a)} title={a}>
      {short(a)}
    </a>
  )
  if (!p.multisigAddress && !p.authorityAddress) return null
  return (
    <span className="keys">
      {p.multisigAddress ? <>Multisig {link(p.multisigAddress)}</> : null}
      {p.authorityAddress ? <> <Term k="upgradeKey">Upgrade key</Term> {link(p.authorityAddress)}</> : null}
    </span>
  )
}
