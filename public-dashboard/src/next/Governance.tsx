// How many protocols use each governance practice: over time, and today.
import { useState } from 'react'
import type { ReactNode } from 'react'
import { effectiveVoters, meetsSquadsBenchmark } from '../lib/benchmark'
import type { Protocol } from '../data/protocols'
import metricHistory from '../data/metric-history.json'
import tokenSnapshot from '../data/token-circuit-breakers.json'
import { LineChart } from './Chart'
import type { Point } from './Chart'
import { Board } from './Board'
import { Crowd } from './Crowd'
import type { Member } from './Crowd'
import { fmtDate, fmtDateTime, joined } from './fmt'
import { ENTITIES, links } from './graph'
import { setupSay } from './linkText'
import { slugOf } from './model'
import type { Site } from './model'
import { Link, Named } from './ui'

const ADOPTED: { key: string; title: string; note: string; now: (p: Protocol) => boolean }[] = [
  { key: 'timelocks', title: 'A timelock is set', note: 'An approved change has to wait before it can run. Any length of wait counts, and Squads V4 is the only Squads version with the setting.', now: (p) => p.hasTimelock },
  {
    key: 'role-separation', title: 'Signer roles are split', note: 'Different signers suggest, approve and run a change. It needs at least two approvals to count and only Squads V4 has the setting.',
    now: (p) => p.hasRoleSeparation === true && (p.threshold ?? 0) >= 2,
  },
  {
    key: 'high-threshold', title: 'At least half the signers have to approve', note: "It needs at least two approvals to count so 1 of 2 doesn't.",
    now: (p) => !!p.threshold && !!p.totalMembers && p.threshold >= 2 && p.threshold / p.totalMembers >= 0.5,
  },
  { key: 'squads-v4', title: 'The multisig is Squads V4', note: 'This is the current version and older ones have no timelock setting or separate signer roles.', now: (p) => p.version === 'Squads V4' },
]

type Raw = { metrics?: Record<string, { series?: Point[] }> }

// Whichever record runs later: the weekly one from the server, or the copy built into the page.
function history(key: string, live: Raw | undefined): Point[] {
  const a = live?.metrics?.[key]?.series ?? [], b = (metricHistory as unknown as Raw).metrics?.[key]?.series ?? []
  return a.length && a[a.length - 1].t >= (b[b.length - 1]?.t ?? 0) ? a : b
}

interface TokenRow {
  symbol?: string
  protocol?: string
  isToken2022?: boolean
  hasTransferHook?: boolean
  circuitBreakerWrapped?: boolean
  mintAuthority?: { type?: string; m?: number } | null
  freezeAuthority?: { type?: string } | null
}

export default function Governance({ site }: { site: Site }) {
  const list = site.live.protocols
  const integrity = site.live.liveIntegrity as { metricHistory?: Raw; tokenAuthorities?: TokenRow[] } | null
  const [now] = useState(() => Date.now())
  const tokens = integrity?.tokenAuthorities?.length ? integrity.tokenAuthorities : ((tokenSnapshot as { results: unknown[] }).results as TokenRow[])
  const count = (f: (p: Protocol) => boolean) => list.filter(f).length
  const [hot, setHot] = useState<{ key: string; m: Member } | null>(null)
  const who = (f: (p: Protocol) => boolean): Member[] =>
    list
      .map((p) => {
        const v = site.list.find((x) => x.key === p.name)
        return { name: p.name, label: v?.shortName ?? p.name, href: `/p/${slugOf(p.name) ?? ''}`, say: setupSay(site, p.name) ?? "It isn't a multisig.", on: f(p), tvl: v?.tvl ?? 0 }
      })
      .sort((a, b) => b.tvl - a.tvl)
  const pick = (key: string, title: string, note: ReactNode, f: (p: Protocol) => boolean) => ({ key, title, note, on: new Set(list.filter(f).map((p) => p.name)) })
  const nameOf = (t: TokenRow) => (t.symbol ?? t.protocol ?? 'Token').replace(/^\$/, '')
  const trait = (key: string, title: string, says: string, f: (t: TokenRow) => boolean, note: string) => ({ key, title, note, says, on: new Set(tokens.filter(f).map(nameOf)) })
  const month = now - 30 * 86400_000
  const past = history('timelocks', integrity?.metricHistory)
  const last = past[past.length - 1]?.t ?? 0
  const recordEnd = last && now - last > 14 * 86400_000 ? last : 0 // only worth a sentence when the record is behind
  const external = (p: Protocol) => typeof p.configAuthority === 'string' && p.configAuthority.length > 20 && p.configAuthority !== '11111111111111111111111111111111'
  const meets = (p: Protocol) => !['Appchain', 'Signer Groups', 'Guardian Network'].includes(p.version) && !!p.threshold && !!p.totalMembers && meetsSquadsBenchmark(p.threshold, effectiveVoters(p))
  const hubs = new Set(ENTITIES.filter((n) => slugOf(n) && links(n) >= 5))
  const traits = [
    trait('freeze', 'Has a freeze key', 'has a freeze key', (t) => !!t.freezeAuthority?.type && t.freezeAuthority.type !== 'null', 'It can stop transfers for an account to contain an incident or block a holder.'),
    trait('fixed', 'Supply is fixed', 'has a fixed supply', (t) => t.mintAuthority?.type === 'null', "There's no mint key so no more can be created."),
    trait('one', 'One of several keys can mint', 'can be minted by any one of several keys', (t) => t.mintAuthority?.type === 'spl-multisig' && t.mintAuthority.m === 1, 'The mint key is a token multisig that only needs one approval so any one of its signers can mint.'),
    trait('cb', 'Minting is rate limited', 'has a limit on how fast it can be minted', (t) => !!t.circuitBreakerWrapped, "This is Helium, where a program with no private key holds the mint key and limits how fast it can mint. It's open source and was audited by Sec3."),
    trait('t22', 'Uses Token\u20112022', 'uses Token\u20112022', (t) => !!t.isToken2022, 'This is the newer token standard and the only one that supports transfer hooks.'),
    trait('hook', 'Has a transfer hook running', 'has a transfer hook running', (t) => !!t.hasTransferHook, 'This is a program that runs on every transfer and it only counts when one is set.'),
  ]
  const practices = [
    pick('bench', 'Meet the Squads threshold', 'This means at least 4 approvals and at least two thirds of the voting signers, based on the Squads guide as published until December 2026. Only multisigs are counted.', meets),
    pick('upgraded', 'Upgraded a program in the last 30 days', 'This shows how often code changes.', (p) => p.upgradesLast30d > 0 || Date.parse(p.lastUpgrade ?? '') >= month),
    pick('hub', 'Linked to 5 or more others', <>These are counted from the <Link href="/map">map</Link>.</>, (p) => hubs.has(p.name)),
    pick('one', 'Have an upgrade key held by one wallet', "No multisig or on-chain timelock was found, and how the wallet is controlled can't be seen on-chain.", (p) => p.version === 'Single Signer'),
    pick('external', 'Have an external admin key on the multisig', "One address can change the approvals, members or timelock without a vote by the signers, which Squads' documentation says isn't recommended for most uses.", external),
  ]
  return (
    <>
      <section className="sg-hero">
        <h1 className="sg-h1 small">How protocols are governed over time</h1>
        <p className="sg-lede">See how many of the protocols solgov reads use each practice. Past dates come from the on-chain history of each multisig.</p>
      </section>
      <div className="sg-pair first slide">
        {ADOPTED.map((c) => {
          const value = count(c.now)
          const points = [...history(c.key, integrity?.metricHistory), { t: now, v: value }]
          const changes = points.filter((p, i) => i === 0 || p.v !== points[i - 1].v)
          return (
            <figure key={c.key} className="sg-fig tight" aria-labelledby={`go-${c.key}`}>
              <div className="top">
                <h2 className="sg-k" id={`go-${c.key}`}>
                  {c.title}
                </h2>
                <span className="sg-big">{value}</span>
              </div>
              <div className="body">
                <LineChart
                  series={[{ name: c.title, points }]}
                  fmt={(v) => String(Math.round(v))}
                  height={200}
                  step
                  fill
                  label={`${c.title}: ${value} protocols today.`}
                  table={
                    <div>
                      <table className="sg-table">
                        <thead>
                          <tr>
                            <th scope="col">From the week of</th>
                            <th scope="col" className="num">
                              Protocols
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {changes.map((p) => (
                            <tr key={p.t}>
                              <td className="mono">{fmtDate(new Date(p.t).toISOString())}</td>
                              <td className="num">{p.v}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  }
                />
              </div>
              <div className="foot who">
                <Crowd list={who(c.now)} onHot={(m) => setHot(m ? { key: c.key, m } : null)} />
                <span>{hot?.key === c.key ? <><Named name={hot.m.label} say={hot.m.say} /> <span className="touch"><Link href={hot.m.href}>Open its page</Link></span></> : c.note}</span>
              </div>
            </figure>
          )
        })}
      </div>

      <section className="sg-sec" aria-labelledby="go-no">
        <h2 className="sg-h2" id="go-no">
          Who does what today
        </h2>
        <p>Pick one and the protocols it covers light up. The largest by TVL come first.</p>
        <Board picks={practices} cells={who(() => true).map((m) => ({ key: m.name, name: m.label, href: m.href, say: <Named name={m.label} say={m.say} /> }))} label="Practices" none="None of the protocols solgov reads has one." />
      </section>

      <section className="sg-sec" aria-labelledby="go-to">
        <h2 className="sg-h2" id="go-to">
          Who can create or freeze the tokens
        </h2>
        <p>These are tokens used across Solana DeFi such as USDC, JitoSOL and wrapped Bitcoin, along with some of the protocols' own.</p>
        <Board
          picks={traits}
          cells={tokens.map((t) => { const n = nameOf(t), of = traits.filter((x) => x.on.has(n)); return { key: n, name: n, say: <><strong>{n}</strong> {of.length ? `${joined(of.map((x) => x.says))}.` : "doesn't match any of these."}</> } })}
          label="Who can create or freeze tokens"
          none="None of these tokens has one."
        />
      </section>

      <p className="sg-note gap2" style={{ maxWidth: '60em' }}>
        Today's counts come from live on-chain reads{site.asOf ? ` with the latest on ${fmtDateTime(site.asOf)}` : ''}. {recordEnd ? `The weekly record ends on ${fmtDate(new Date(recordEnd).toISOString())} so the last step on each line joins it to today. ` : ''}The past is rebuilt from the earliest on-chain activity that can be verified for
        each multisig and only covers the protocols solgov reads now.
      </p>
    </>
  )
}
