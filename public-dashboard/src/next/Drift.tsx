// The Drift exploit of 1 April 2026, as the chain shows it: each multisig that ran the protocol, the dated
// steps, and the protocols that reported a loss. States what was read and what Drift or a named source said.
import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { DRIFT_CASE_STUDY } from '../data/driftCaseStudy'
import type { AffectedProtocol } from '../data/driftCaseStudy'
import { ChangePath, sentence, shortText } from './ChangePath'
import type { PathState } from './ChangePath'
import { Orbits } from './Orbits'
import type { Ring } from './Orbits'
import { isEntity } from './graph'
import { label, mapHref } from './linkText'
import { slugOf } from './model'
import type { Site } from './model'
import { Fold } from './Fold'
import { Logo } from './Logo'
import { WalletGrid } from './Wallets'
import { short } from './fmt'
import { explorer, Link, Named } from './ui'

const KEY = 'A1eC8n2tQBHPodn8sZHsc5XWciunZy9B1VgmcHgK1xhP'
const path = (threshold: number, voters: number, timelockSeconds = 0, members = voters): PathState => ({ kind: 'multisig', threshold, voters, members, timelockSeconds, timelockText: timelockSeconds ? '1h' : 'None', version: 'Squads V4' })

const Account = ({ id }: { id: string }) => (
  <a className="mono" href={explorer(id)} title={id}>
    {short(id)}
  </a>
)

interface Stage { id: string; name: string; when: string; address: string; path: PathState; facts: [string, ReactNode][] }

const STAGES: Stage[] = [
  {
    id: 'first', name: 'Earlier multisig', when: 'April 2024 to 26 March 2026', address: '61ApQqLoWVfTuzua9c22SWMj78RGv77x6Z2kzcJVGNjP', path: path(2, 5),
    facts: [
      ['What it controlled', 'The admin role of Drift Protocol V2'],
      ['Approvals', 'It started at 3 of 5, went down to 2 of 5 on 29 April 2024 and stayed there for the next 23 months.'],
      ['Setting changes', 'There were two in its first 22 days and none after that.'],
      ['External admin key', <>From 13 May 2024 its external admin key was <Account id={KEY} />, and a key in this position can change the approvals needed, the members and the timelock without a vote by the signers. Squads' documentation says this type of multisig isn't recommended for most uses. At the time of the exploit Drift was the only protocol on solgov with one external key in this position.</>],
      ['Signing hours', 'Mostly between 06:00 and 14:00 UTC'],
    ],
  },
  {
    id: 'april', name: 'New multisig', when: '25 March to 1 April 2026', address: '2LW6PSEjp81xSEttWwXDB6Etb1eKdhYPbFEojYbyhx88', path: path(2, 5),
    facts: [
      ['What it controlled', 'The admin role of Drift Protocol V2 after it moved here on 26 March at 01:46 UTC'],
      ['Signers', 'One of the five came from the earlier multisigs and the other four were new.'],
      ['What was executed', 'A change of admin at 16:05 UTC on 1 April that moved the admin role to an address outside these multisigs.'],
      ['Approval to execution', <>It ran 1 second after the second approval. <Account id="39JyWrdbVdRqjzw9yyEjxNtTbTKcTPLdtdCgbz7C7Aq8" /> proposed it and was the signer carried over, while <Account id="6UJbu9ut5VAsFYQFgPEa5xPfoyF5bB5oi4EknFPvu924" /> executed it and was one of the four new ones.</>],
      ['Durable nonces', "These were used in both transactions and they let a transaction be signed now and sent later. The nonce accounts were set up from 23 March according to Drift's post-mortem."],
      ['External admin key', <>This is the same key <Account id={KEY} /></>],
    ],
  },
  {
    id: 'sister', name: 'Sister multisig', when: 'From 25 March 2026', address: 'BBC5gSPh71YB2eUXdCqvkmL6kj6YDkUQJpX997qXUt2Q', path: path(3, 5),
    facts: [
      ['What it controlled', 'The upgrade keys of seven Drift programs, which moved here on 29 March at 17:07 and 17:17 UTC. Drift Protocol V2 moved on to the recovery multisig on 2 April at 01:39 UTC. The other six were Drift Vaults, JIT Proxy, Oracle Receiver, Stake Voter, Competitions and Merkle Distributor.'],
      ['Signers', 'It had the same five signers with every permission each and was created at 17:00 UTC, two minutes after the other one.'],
      ['On 1 April', 'No funds were drained through it. Two approvals were enough for the 2 of 5 on the other multisig but this one needed three.'],
      ['External admin key', <>This is the same key <Account id={KEY} /></>],
    ],
  },
  {
    id: 'recovery', name: 'Recovery multisig', when: '2 April to 26 June 2026', address: 'E44y4Gm693AFdGXk4zir5D3ivHn7jns9aWkm8c5q1NDQ', path: path(3, 5),
    facts: [
      ['What it controlled', "The upgrade key of Drift Protocol V2 until it was handed over on 26 June. It hasn't held one since."],
      ['Signers', 'Two of the five were replaced.'],
      ['Transfers', '13 of its 55 multisig transactions moved about $16.07M in USDC.'],
      ['Setting changes', 'There have been none since it was created.'],
      ['External admin key', <>The same key <Account id={KEY} /> is still set.</>],
    ],
  },
]

const STEPS: [string, string, string][] = [
  ['29 Apr 2024', '', 'Approvals needed on the admin multisig go from 3 of 5 to 2 of 5.'],
  ['13 May 2024', '', `${short(KEY)} becomes its external admin key.`],
  ['23 Mar 2026', '', "The first durable nonce accounts are set up according to Drift's post-mortem."],
  ['25 Mar 2026', '17:00', 'Two new multisigs are created two minutes apart with the same five signers. One needs 2 approvals, the other needs 3 and neither has a timelock.'],
  ['26 Mar 2026', '01:46', 'The admin role of Drift Protocol V2 moves to the one that needs 2.'],
  ['29 Mar 2026', '17:07', 'The upgrade keys of seven programs move in two batches to the one that needs 3.'],
  ['1 Apr 2026', '16:05', 'The admin role moves to an address outside these multisigs 1 second after the second approval and about $285M leaves the protocol.'],
  ['2 Apr 2026', '01:39', 'The upgrade key of Drift Protocol V2 moves to a 3 of 5 recovery multisig.'],
  ['26 Jun 2026', '', 'The upgrade key moves to the multisig in use today.'],
]

// Each key as a line of holders, with the date it moved. The boxes choose what the drawing below shows.
const LANES: { title: string; stops: { id?: string; name: string; sub: string; move?: string }[] }[] = [
  {
    title: 'The admin role that controls the settings',
    stops: [
      { id: 'first', name: 'Earlier multisig', sub: '2/5 with no wait' },
      { id: 'april', name: 'New multisig', sub: '2/5 with no wait', move: '26 Mar 2026' },
      { name: 'An outside address', sub: 'About $285M leaves', move: '1 Apr, 16:05' },
    ],
  },
  {
    title: 'The upgrade key that controls the code',
    stops: [
      { id: 'sister', name: 'Sister multisig', sub: '3/5 with no wait', move: '29 Mar 2026' },
      { id: 'recovery', name: 'Recovery multisig', sub: '3/5 with no wait', move: '2 Apr, 01:39' },
      { id: 'today', name: 'Today', sub: '', move: '26 Jun' },
    ],
  },
]

const HUB = 'Drift'
const nameOf = (n: string) => (n === HUB ? HUB : label(n))
const ALIAS: Record<string, string> = { Vectis: 'Vectis Finance' }
const known = (n: string) => ALIAS[n] ?? n
const millions = (t: string): number => {
  const m = /([\d.]+)\s*([KM])/.exec(t)
  return m ? +m[1] * (m[2] === 'M' ? 1 : 0.001) : 0
}
const lossText = (t: string) => t.replace(/^>/, 'Over ').replace(/^~/, 'About ').replace('Undisclosed', 'Not disclosed')
const stepName = (n: number) => (n === 1 ? 'Direct' : `${n} steps away`)

function Affected({ list }: { list: AffectedProtocol[] }) {
  const [hot, setHot] = useState<string | null>(null)
  const by = useMemo(() => new Map(list.map((a) => [known(a.name), a])), [list])
  const rings = useMemo<Ring[]>(() => [...new Set(list.map((a) => a.chainDepth))].sort((a, b) => a - b).map((d) => ({ title: stepName(d), short: d === 1 ? 'Direct' : `${d} steps`, names: list.filter((a) => a.chainDepth === d).map((a) => known(a.name)) })), [list])
  const given = list.filter((a) => millions(a.loss) > 0)
  const total = Math.round(given.reduce((n, a) => n + millions(a.loss), 0))
  const on = hot ? by.get(hot) : null
  return (
    <section className="sg-sec" aria-labelledby="dr-af">
      <h2 className="sg-h2" id="dr-af">
        Who else was hit
      </h2>
      <p>
        Public reports named {list.length} others. {given.length} of those have a figure and they add up to about ${total}M, while the rest didn't disclose one.
      </p>
      <div className="sg-fig tight">
        <Orbits
          rings={rings}
          centre={HUB}
          lines={list.filter((a) => a.chainDepth === 1).map((a) => ({ key: a.name, a: HUB, b: known(a.name), hot: known(a.name) === hot, step: 1 }))}
          hot={hot}
          setHot={setHot}
          nameOf={nameOf}
          view="drift"
        />
        <p className="sg-mapline" aria-live="polite">
          {on ? (
            <>
              <strong>{label(known(on.name))}</strong> was {on.chainDepth === 1 ? 'linked to Drift directly' : `${stepName(on.chainDepth)} from Drift`} and {/^Und/.test(on.loss) ? "didn't give a figure for its loss" : `its reported loss was ${lossText(on.loss).replace(/^[A-Z]/, (c) => c.toLowerCase())}`}.
            </>
          ) : (
            'The lines join Drift to each protocol that used it directly and you can pick one to see its reported loss.'
          )}
        </p>
      </div>
      <ul className="sg-hit" aria-label="Reported losses">
        {given.map((a) => {
          const k = known(a.name), s = slugOf(k)
          return (
            <li key={a.name} className={hot === k ? 'lit' : undefined} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHot(k) }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHot(null) }}>
              <span className="c" aria-hidden="true"><i style={{ '--s': Math.sqrt(millions(a.loss) / Math.max(...given.map((x) => millions(x.loss)))) } as CSSProperties} /></span>
              <Logo name={k} size={24} />
              <span className="n">
                <strong>{s ? <Link href={`/p/${s}`}>{label(k)}</Link> : isEntity(k) ? <Link href={mapHref(k)}>{a.name}</Link> : a.name}</strong>
                <small>{a.chainDepth === 1 ? '' : `${stepName(a.chainDepth)}, `}{a.source}</small>
              </span>
              <span className="v">{lossText(a.loss)}</span>
            </li>
          )
        })}
      </ul>
      <p className="gap">
        These were named with no figure given:{' '}
        {list.filter((a) => !given.includes(a)).map((a, i) => {
          const s = slugOf(known(a.name))
          return (
            <span key={a.name}>
              {i ? ', ' : ''}
              {s ? <Link href={`/p/${s}`}>{label(known(a.name))}</Link> : a.name} <span className="muted">({a.chainDepth === 1 ? '' : `${stepName(a.chainDepth)}, `}{a.source})</span>
            </span>
          )
        })}
        .
      </p>
    </section>
  )
}

export default function DriftPage({ site }: { site: Site }) {
  useEffect(() => {
    document.title = 'Drift, 1 April 2026 | solgov'
  }, [])
  const now = site.bySlug('velocity')
  const stages = useMemo<Stage[]>(() => {
    const ms = now?.multisigs[0]
    if (!now || !ms?.address) return STAGES
    return [
      ...STAGES,
      {
        id: 'today', name: 'Today', when: 'Since 26 June 2026', address: ms.address, path: ms.path,
        facts: [
          ['What it controls', 'The upgrade key of Drift Protocol V2 and of the Velocity program that followed it'],
          ['Signers', 'None of its signers was on the multisig in use on 1 April, its sister or the recovery multisig.'],
          ['External admin key', now.configAuthority === 'autonomous' ? 'None is set so the settings change by a vote of its signers.' : now.configAuthority ?? 'Not recorded.'],
        ],
      },
    ]
  }, [now])
  const [id, setId] = useState('april')
  const at = stages.find((s) => s.id === id) ?? stages[1]
  return (
    <>
      <section className="sg-hero">
        <h1 className="sg-h1 small">Drift, 1 April 2026</h1>
        <p className="sg-lede">
          About $285M left Drift that day and public reports named 22 others as affected. Drift is now called <Link href="/p/velocity">Velocity</Link>.
        </p>
      </section>

      <figure className="sg-fig" aria-labelledby="dr-ms">
        <div className="top">
          <h2 className="sg-k" id="dr-ms">
            Who held the keys and when
          </h2>
          <span className="sg-note" aria-live="polite">
            {at.when}
          </span>
        </div>
        <div className="sg-lanes">
          {LANES.map((l) => (
            <div key={l.title}>
              <h3 className="sg-k">{l.title}</h3>
              <ol>
                {l.stops.map((s, i) => {
                  const st = stages.find((x) => x.id === s.id)
                  const body = (
                    <>
                      <strong>{s.name}</strong>
                      <small>{s.sub || (st ? shortText(st.path) : '')}</small>
                    </>
                  )
                  return s.id && !st ? null : (
                    <li key={s.name} className={i === 0 && s.move ? 'in' : undefined}>
                      {s.move ? <span className="mv">{s.move}</span> : null}
                      {st ? (
                        <button type="button" className="st" aria-pressed={at.id === st.id} onClick={() => setId(st.id)}>
                          {body}
                        </button>
                      ) : (
                        <span className="st out">{body}</span>
                      )}
                    </li>
                  )
                })}
              </ol>
            </div>
          ))}
        </div>
        <div className="body">
          <div className="sg-msline" aria-live="polite">
            <p className="sg-sentence">
              <Named name={at.name} say={sentence(at.path)} the />
            </p>
            <p className="sg-note">
              This is the Squads V4 multisig <Account id={at.address} />
            </p>
          </div>
          <ChangePath s={at.path} end="Then the change" note="The change applies to what this multisig controlled, which is listed below." />
        </div>
      </figure>
      <dl className="sg-facts plain" key={at.id}>
        {at.facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              <small>{v}</small>
            </dd>
          </div>
        ))}
      </dl>

      <section className="sg-sec" aria-labelledby="dr-si">
        <h2 className="sg-h2" id="dr-si">
          The same five wallets on both
        </h2>
        <p>The two multisigs made on 25 March had ten signers between them but only five different wallets, so the settings and the code came down to the same five keys.</p>
        <WalletGrid named={false} rows={['New multisig', 'Sister multisig'].map((name, i) => ({ name, sub: i ? '3/5 and held the code' : '2/5 and held the settings', keys: [1, 2, 3, 4, 5].map((k) => ({ key: String(k), votes: true })) }))} />
      </section>

      <Affected list={DRIFT_CASE_STUDY.affected} />

      <div className="sg-folds">
      <Fold id="dr-st" title="Every step with its time" sum="April 2024 to June 2026">
        <ul className="sg-list">
          {STEPS.map(([d, t, text]) => (
            <li key={d + t}>
              <span className="d">
                {d}
                {t ? <span className="psub">{t} UTC</span> : null}
              </span>
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <p className="sg-note gap">The times come from the transactions, except for the nonce accounts which come from Drift's post-mortem.</p>
      </Fold>
      </div>

      <p className="sg-note gap2" style={{ maxWidth: '60em' }}>
        solgov only reads settings and transactions so it can't say how any approval was obtained. The loss figures come from the sources named beside them.{' '}
        <Link href="/charts/exploits">All recorded exploits</Link>.
      </p>
    </>
  )
}
