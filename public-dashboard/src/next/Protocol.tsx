import { useCallback, useEffect, useMemo, useState } from 'react'
import { CONNECTIONS_CHECKED } from '../data/connections'
import { endedOf, usersOf, usesOf } from './graph'
import type { Edge } from './graph'
import { basisText, label, linkText, mapHref, setupOf } from './linkText'
import { GUIDES, slugOf, usd, useHistory } from './model'
import type { EventView, PView, Site } from './model'
import { ChangePath, sentence } from './ChangePath'
import type { PathState } from './ChangePath'
import { Scrubber } from './Scrubber'
import { Term } from './Term'
import { Logo } from './Logo'
import { Ended } from './Ended'
import { Fold } from './Fold'
import { Grow } from './Grow'
import { Glance, usedBy, uses } from './Glance'
import { ConnectionFlow, ControlFlow, hasControl } from './Diagrams'
import { SharedWallets } from './Wallets'
import { groupFor } from './shared'
import { fmtDate, fmtDateTime, fmtTime, fmtTvl, joined, noTimelockName, plain, short, spoken } from './fmt'
import { Corrections, EventText, explorer, Link, Mark, memory, pathOf, Scroll, Notes, setupText, useShortList } from './ui'
import { yieldbayCovers, YieldbayOpen } from './Yieldbay'
import { AllMultisigs, MultisigLine, MultisigSwitch, Published, Signers, Token, Use } from './ProtocolParts'

function EventRow({ e }: { e: EventView }) {
  return (
    <li>
      <span className="d">{fmtDate(e.at)}</span>
      <span>
        <EventText e={e} part={e.part} />
        {e.parts && e.parts.length > 1 ? (
          <details>
            <summary className="sg-note">See the {e.parts.length} recorded steps</summary>
            <ul>
              {e.parts.map((x) => (
                <li key={x.id} className="x">
                  {fmtTime(x.at)} {x.label}
                  {x.detail ? `, ${x.detail}` : ''}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </span>
    </li>
  )
}

function ConnList({ items, of, site }: { items: Edge[]; of: 'source' | 'user'; site: Site }) {
  const [shown, more] = useShortList(items)
  if (items.length === 0) return <p className="none">Nothing recorded</p>
  return (
    <>
    <ul>
      {shown.map((e) => {
        const name = e[of], slug = slugOf(name), setup = setupOf(site, name)
        return (
          <li key={name}>
            <span className="n"><Logo name={name} />{slug ? <Link href={`/p/${slug}`}>{label(name)}</Link> : label(name)}</span>
            <span className="w">{linkText(e)}</span>
            <span className="b">
              {setup ? `${setup}. ` : ''}
              {basisText(e)}
            </span>
          </li>
        )
      })}
    </ul>
    {more}
    </>
  )
}

function Connections({ p, site }: { p: PView; site: Site }) {
  const on = usesOf(p.key), by = usersOf(p.key)
  const ended = endedOf(p.key)
  if (on.length === 0 && by.length === 0 && ended.length === 0) return null
  return (
    <Fold id="sg-co" title="Every connection in words" sum={`Relies on ${uses(p.key)} and used by ${usedBy(p.key)}`}>
      <p>
        This is what {p.shortName} uses and who uses it, with who can change each one underneath. It was checked on {fmtDate(CONNECTIONS_CHECKED)} and you can also <Link href={mapHref(p.key)}>see it on the map</Link>{by.length ? <> or <Link href={`${mapHref(p.key)}?play`}>play out what an exploit here would touch</Link></> : null}.
      </p>
      <div className="sg-links">
        <div className="l">
          <h3>{p.shortName} relies on</h3>
          <ConnList items={on} of="source" site={site} />
        </div>
        <div className="c" aria-hidden="true">
          <i className={on.length ? undefined : 'off'} />
          <strong>{p.shortName}</strong>
          <i className={by.length ? undefined : 'off'} />
        </div>
        <div className="r">
          <h3>These rely on {p.shortName}</h3>
          <ConnList items={by} of="user" site={site} />
        </div>
      </div>
      <Ended name={p.key} />
    </Fold>
  )
}

// Opens or closes every section at once. A link to one section opens that one.
function OpenAll() {
  const [all, setAll] = useState(false)
  useEffect(() => {
    const el = window.location.hash ? document.getElementById(window.location.hash.slice(1)) : null
    const d = el?.closest<HTMLDetailsElement>('.sg-fold')
    if (!d) return
    d.open = true
    d.scrollIntoView({ block: 'start' })
  }, [])
  return (
    <div className="sg-more">
      <span className="sg-k">In more depth</span>
      <button
        type="button"
        className="sg-clear"
        onClick={() => {
          document.querySelectorAll<HTMLDetailsElement>('.sg-fold').forEach((d) => (d.open = !all))
          setAll(!all)
        }}
      >
        {all ? 'Close every section' : 'Open every section'}
      </button>
    </div>
  )
}

const asked = () => new URLSearchParams(window.location.search).get('multisig')

export default function Protocol({ p, site }: { p: PView; site: Site }) {
  // The chosen multisig is kept in the address, so a link opens on the same one.
  const [chosen, setChosen] = useState<{ slug: string; id: string | null }>(() => ({ slug: p.slug, id: asked() }))
  const many = p.multisigs.length > 1
  const ms = (many && chosen.slug === p.slug ? p.multisigs.find((m) => m.id === chosen.id) : undefined) ?? p.multisigs[0]
  const pick = useCallback(
    (id: string) => {
      setChosen({ slug: p.slug, id })
      const main = id === p.multisigs[0].id
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${main ? '' : `?multisig=${id}`}`)
    },
    [p.slug, p.multisigs],
  )
  const h = useHistory(p, ms)
  const n = h.states.length
  const drawn = `${p.slug}/${ms.id}`
  const [at, setAt] = useState<{ slug: string; i: number; byKey: boolean } | null>(null)
  const index = at && at.slug === drawn && at.i < n ? at.i : n - 1
  const past = n > 1 && index < n - 1
  const now = useMemo(() => Date.parse(site.asOf ?? '') || Date.now(), [site.asOf])
  const [more, setMore] = useState(false)
  const [progs, progMore] = useShortList(p.programs)
  const [others, othersMore] = useShortList(p.otherPrograms)
  const [asks, setAsks] = useState(false)

  useEffect(() => {
    document.title = `${p.shortName}: who can change it | solgov`
    memory.slug = p.slug
  }, [p.slug, p.shortName])

  const base = pathOf(p)
  const s: PathState = past
    ? { ...ms.path, threshold: h.states[index].threshold, voters: h.states[index].voters, members: h.states[index].members, timelockSeconds: h.states[index].timelockSeconds }
    : ms.path
  const said = ms.basis === 'disclosed' || ms.basis === 'announced'
  const d = p.details
  // The last update under the main key, when a different key of the team's changed code after it.
  const own = p.programs.filter((x) => x.authority === p.authorityAddress).map((x) => x.lastDeploy?.slice(0, 10) ?? '').sort().at(-1)
  const older = own && p.lastUpgrade && own < p.lastUpgrade ? own : null
  // Before the latest read arrives an empty field is not yet known, so it does not say "not read".
  const group = groupFor(site, p)
  const none = (text: string) => (site.source === 'loading' ? 'Loading' : text)
  const outside = p.configAuthority && p.configAuthority !== 'autonomous' ? p.configAuthority : null
  const events = more ? h.events : h.events.slice(0, 8)
  const cols = [GUIDES.squads.name, GUIDES.stride.name, GUIDES.seal.name]
  return (
    <>
      <div className="sg-crumb">
        <span>
          <Link href="/">Protocols</Link> / {p.shortName}
        </span>
        <span>
          {p.readAt ? `${p.liveRead ? 'Read' : 'Upgrade key read'} on-chain on ${fmtDateTime(p.readAt)}` : site.source === 'loading' ? 'Loading the latest read' : site.asOf ? `The latest read was ${fmtDateTime(site.asOf)}` : 'From the curated entry'}
        </span>
      </div>

      <header className="sg-phead">
        <div className="sg-pname">
          <Logo name={p.key} size={44} />
          <h1 className="sg-h1">{p.name}</h1>
        </div>
        <p className="sg-pmeta">
          {p.category} with {p.tvl ? <>{fmtTvl(p.tvl)} in <Term k="tvl">TVL</Term></> : <>no <Term k="tvl">TVL</Term> reported</>}.{d.tvlNote ? ` ${d.tvlNote}` : ''}
        </p>
        {many ? null : <p className="sg-sentence">{sentence(base)}</p>}
      </header>

      <figure className="sg-fig" aria-labelledby="sg-pf-t">
        <div className="top">
          <span className="sg-k" id="sg-pf-t">
            How a change reaches the code
          </span>
          <span className="sg-note" aria-live="polite">
            {past ? `Back then ${sentence(s).replace(/^(One|Token|The|There|It)\b/, (w) => w.toLowerCase())}` : said ? 'As stated by the team' : 'Current setting'}
          </span>
        </div>
        {many ? <MultisigSwitch list={p.multisigs} shown={ms} onPick={pick} /> : null}
        <div className="body">
          {many ? <MultisigLine m={ms} all={p.multisigs} /> : null}
          <ChangePath
            s={s}
            past={past || said}
            still={!!at?.byKey}
            style={{ viewTransitionName: 'sg-path' }}
            end={ms.main || ms.path.kind === 'dao' ? undefined : 'Then the change runs'}
            note={!ms.main ? 'The change applies to what this multisig controls, which is listed above.' : p.lastUpgrade ? older ? `The code under this key was last updated on ${fmtDate(older)} and code under the team's other keys was updated on ${fmtDate(p.lastUpgrade)}.` : `The code was last updated on ${fmtDate(p.lastUpgrade)} and there ${p.upgradesLast30d === 1 ? 'was 1 update' : `were ${p.upgradesLast30d || 'no'} updates`} in the last 30 days.` : "There's no code update on record."}
          />
          {n > 1 ? <Scrubber states={h.states} index={index} onChange={(i, byKey) => setAt({ slug: drawn, i, byKey: !!byKey })} now={now} /> : null}
        </div>
        <div className="foot">
          <span>
            {h.loading
              ? 'Loading the change log.'
              : h.failed
                ? "The change log couldn't be loaded so there's no history to show."
                : n > 1
                  ? `Earlier settings are rebuilt from recorded changes going back to ${fmtDate(h.since)}.`
                  : ms.path.kind === 'multisig'
                    ? "There's no earlier setting in the change log."
                    : `${setupText(p)}.`}
          </span>
        </div>
      </figure>

      <h2 className="sg-vh">The main facts</h2>
      <Glance p={p} site={site} log={h} />

      {hasControl(p, site) ? (
        <section className="sg-sec" aria-labelledby="sg-wh">
          <h2 className="sg-h2" id="sg-wh">
            Who can change what
          </h2>
          <ControlFlow p={p} site={site} />
        </section>
      ) : null}

      {group ? (
        <section className="sg-sec" aria-labelledby="sg-sw">
          <h2 className="sg-h2" id="sg-sw">
            Signers on more than one multisig
          </h2>
          <SharedWallets site={site} g={group} total={p.roles.length} />
        </section>
      ) : null}

      {usesOf(p.key).length || usersOf(p.key).length ? (
        <section className="sg-sec" aria-labelledby="sg-cf">
          <h2 className="sg-h2" id="sg-cf">
            How it connects
          </h2>
          <ConnectionFlow name={p.key} site={site} />
        </section>
      ) : null}

      <OpenAll key={`all-${p.slug}`} />

          <Fold id="sg-pl" title="In plain English" sum="The main points in a few sentences">
            <ul className="sg-plain">
              {p.plain.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </Fold>

          <Fold id="sg-fa" title="The settings" sum="Each one explained with addresses and sources">
            <dl className="sg-facts">
              <div>
                <dt>
                  <Term k="timelock">Timelock</Term>
                </dt>
                <dd>
                  {/^N\/A/i.test(p.timelockText) ? `${noTimelockName(p.version)} has no timelock setting` : p.timelockText}
                  <Notes>
                    {p.kind === 'multisig' && p.timelockSeconds === 0 && d.canAddTimelock ? <small>{p.version} supports one and it can be added by a vote of the multisig.</small> : null}
                    {d.programTimelock ? (
                      <small>
                        The program has a delay of its own {d.programTimelock === 'read' ? 'that solgov read in its code' : "according to the team's documents"}.
                        {p.programTimelockNote ? ` ${plain(p.programTimelockNote)}` : ''}
                      </small>
                    ) : null}
                  </Notes>
                </dd>
              </div>
              <div>
                <dt>Roles</dt>
                <dd>{p.rolesText}</dd>
              </div>
              {d.keyUse ? (
                <div>
                  <dt>What the key is for</dt>
                  <dd>
                    {d.keyUse.label}
                    <Notes>
                      {d.keyUse.note ? <small>{plain(d.keyUse.note)}</small> : null}
                    </Notes>
                  </dd>
                </div>
              ) : null}
              {p.kind === 'multisig' && p.configAuthority ? (
                <div>
                  <dt>Who can change the multisig</dt>
                  <dd>
                    {outside ? 'A key outside the multisig' : 'Only its own vote'}
                    <Notes>
                      {outside ? (
                        <small>
                          <a className="mono" href={explorer(outside)} title={outside}>
                            {short(outside)}
                          </a>{' '}
                          can change its signers, approvals and timelock without a vote of the multisig.
                        </small>
                      ) : null}
                    </Notes>
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>
                  <Term k="circuitBreaker">Circuit breaker</Term>
                </dt>
                <dd>
                  {p.breaker.label}
                  <Notes>
                    <small>
                      {plain(p.breaker.summary)}
                      {p.breaker.readAt ? ` This was read on ${fmtDate(p.breaker.readAt)}.` : ''}
                    </small>
                    {p.breaker.limits.map((l) => (
                      <small key={l} className="mono">
                        {l}
                      </small>
                    ))}
                    {p.breaker.note ? <small>{plain(p.breaker.note)}</small> : null}
                    {p.breaker.controllers.length ? (
                      <details>
                        <summary className="sg-note">Who can change it</summary>
                        {p.breaker.controllers.map((c) => (
                          <small key={c.role}>
                            <strong>{c.role}</strong>: {c.holder}
                            {c.address ? (
                              <>
                                {' '}
                                <a className="mono" href={explorer(c.address)} title={c.address}>
                                  {short(c.address)}
                                </a>
                              </>
                            ) : null}
                            {c.changed ? '. This key changed since the previous weekly read' : ''}.
                          </small>
                        ))}
                      </details>
                    ) : null}
                  </Notes>
                </dd>
              </div>
              <div>
                <dt>
                  <Term k="adminKey">Admin keys</Term>
                </dt>
                <dd>
                  <Notes>
                    <small>{p.admin ? p.admin.text : none("These haven't been read for this protocol.")}</small>
                    {p.admin?.keys.length ? (
                      <details>
                        <summary className="sg-note">Each key</summary>
                        {p.admin.keys.filter((k) => !k.pending || k.handoverProposed).map((k) => (
                          <small key={`${k.account}-${k.label}-${k.pending}`}>
                            <strong>{k.label.charAt(0).toUpperCase() + k.label.slice(1)}</strong>
                            {k.pending ? ' (next holder)' : ''}: {k.holder}.{' '}
                            {k.handoverProposed ? 'A handover has been proposed. ' : ''}
                            {k.lastChange ? `It last changed on ${fmtDate(k.lastChange)}. ` : ''}
                            <a href={explorer(k.account)} title={k.account}>
                              Settings account
                            </a>
                          </small>
                        ))}
                        {p.admin.readAt ? <small className="muted">These were read on {fmtDate(p.admin.readAt)} and solgov has watched all of them for changes since {fmtDate(p.admin.keys.reduce((a, k) => (k.since > a ? k.since : a), p.admin.keys[0].since))}.</small> : null}
                      </details>
                    ) : null}
                  </Notes>
                </dd>
              </div>
              <div>
                <dt>
                  <Term k="verifiedBuild">Verified build</Term>
                </dt>
                <dd>
                  {p.verifiedBuild === true ? 'Found' : p.verifiedBuild === 'partial' ? 'Found for some programs' : p.verifiedBuild === false ? 'None found' : none('Not checked')}
                  <Notes>
                    {p.verifiedBuildNote ? <small>{plain(p.verifiedBuildNote)}</small> : null}
                    {p.buildsCheckedAt && p.verifiedBuild !== null ? <small className="muted">This was checked on {fmtDate(p.buildsCheckedAt)}{p.buildDate ? ` and the build on record is from ${fmtDate(p.buildDate)}` : ''}.</small> : null}
                  </Notes>
                </dd>
              </div>
              <div>
                <dt>Price sources</dt>
                <dd>
                  {d.oracles ? d.oracles.names.join(', ') : none('Not read for this protocol')}
                  <Notes>
                    {d.oracles ? <small>{d.oracles.note}</small> : null}
                    {d.oracles?.source ? <small><a href={d.oracles.source}>Source</a></small> : null}
                  </Notes>
                </dd>
              </div>
              <div>
                <dt>Insurance</dt>
                <dd>
                  {p.insurance.label}
                  <Notes>
                    {d.insurance?.size ? <small>{plain(d.insurance.size)}</small> : null}
                    {p.insurance.detail ? <small>{plain(p.insurance.detail)}</small> : null}
                    {d.insurance?.record ? <small>{plain(d.insurance.record)}</small> : null}
                    {p.insurance.source ? (
                      <small>
                        <a href={p.insurance.source}>Source</a>
                      </small>
                    ) : null}
                  </Notes>
                </dd>
              </div>
              <div>
                <dt>Audits</dt>
                <dd>
                  {d.audits.label}
                  <Notes>
                    {d.audits.sub ? <small>The {d.audits.sub.replace('latest ', 'latest is from ')}.</small> : null}
                    {d.audits.note ? <small>{d.audits.note}</small> : null}
                    {d.audits.source ? <small><a href={d.audits.source}>Source</a></small> : null}
                  </Notes>
                </dd>
              </div>
              <div>
                <dt>Bug bounty</dt>
                <dd>
                  {d.bounty.label}
                  <Notes>
                    {d.bounty.note ? <small>{d.bounty.note}</small> : null}
                    {d.bounty.source ? <small><a href={d.bounty.source}>Source</a></small> : null}
                  </Notes>
                </dd>
              </div>
              <div>
                <dt>Addresses</dt>
                <dd>
                  <Notes>
                    <small>
                      The multisig is{' '}
                      {p.multisigAddress ? (
                        <a className="mono" href={explorer(p.multisigAddress)} title={p.multisigAddress}>
                          {short(p.multisigAddress)}
                        </a>
                      ) : (
                        'not recorded'
                      )}
                      {' '}and the <Term k="upgradeKey">upgrade key</Term> is{' '}
                      {p.authorityAddress ? (
                        <a className="mono" href={explorer(p.authorityAddress)} title={p.authorityAddress}>
                          {short(p.authorityAddress)}
                        </a>
                      ) : (
                        'not recorded'
                      )}
                      .
                    </small>
                    {d.vaults.map((v) => (
                      <small key={v.address}>
                        {v.label}{' '}
                        <a className="mono" href={explorer(v.address)} title={v.address}>
                          {short(v.address)}
                        </a>
                        . {plain(v.note ?? '')}
                      </small>
                    ))}
                    {d.squadsApp && !d.squadsPrivate ? (
                      <small>
                        <a href={d.squadsApp}>Open in the Squads app</a>
                      </small>
                    ) : null}
                    {d.squadsPrivate ? <small>Its Squads profile is private so the Squads app hides it from non-members, but the settings here are read on-chain where they're public.</small> : null}
                  </Notes>
                </dd>
              </div>
              {p.holdings ? (
                <div>
                  <dt>Held in its vaults</dt>
                  <dd>
                    {usd(p.holdings.usd)}
                    <Notes>
                      <small>
                        This counts SOL and priced tokens and was read on {fmtDate(p.holdings.readAt)}.
                        {d.unpricedTokens ? ` ${d.unpricedTokens} token balance${d.unpricedTokens === 1 ? '' : 's'} with no reliable price ${d.unpricedTokens === 1 ? "isn't" : "aren't"} counted.` : ''}
                        {d.upgradeLinked && d.holdingsSource ? (
                          <>
                            {' '}
                            solgov also calls an upgrade multisig a treasury once it holds $100K, which is where the <a href={d.holdingsSource}>SEAL Medium tier</a> starts.
                          </>
                        ) : null}
                      </small>
                    </Notes>
                  </dd>
                </div>
              ) : null}
            </dl>
          </Fold>

      <Signers p={p} m={ms} many={many} />
      <Use p={p} m={ms} many={many} loading={site.source === 'loading'} />

          <Fold id="sg-hi" title="Recorded changes" sum={h.loading ? 'Loading' : h.failed ? "Couldn't be loaded" : h.events.length ? `${h.events.length} with the last on ${fmtDate(h.events[0].at)}` : 'None recorded'}>
            <p>
              {h.loading
                ? 'Loading.'
                : h.failed
                  ? "The change log couldn't be loaded."
                  : h.events.length === 0
                    ? "There's no change on record for this protocol."
                    : 'These were read on-chain and the newest is first.'}
            </p>
            {events.length > 0 && (
              <Grow on={more}>
                <ul className="sg-list">
                  {events.map((e) => (
                    <EventRow key={e.id} e={e} />
                  ))}
                </ul>
              </Grow>
            )}
            {!more && h.events.length > events.length && (
              <button type="button" className="sg-btn" style={{ marginTop: 16 }} onClick={() => setMore(true)}>
                Show all {h.events.length}
              </button>
            )}
          </Fold>

          {p.pending.length > 0 && (
            <Fold id="sg-pe" title="Proposals waiting" sum={`${p.pending.length} that ${p.pending.length === 1 ? "hasn't" : "haven't"} run yet`}>
              <p>These were proposed on the multisig and haven't run yet.</p>
              <ul className="sg-list" style={{ marginTop: 12 }}>
                {p.pending.map((x) => (
                  <li key={`${x.multisig}-${x.id}`}>
                    <span className="d">{x.date ? fmtDate(x.date) : 'No date'}</span>
                    <span>
                      <span className="t">{x.kind.charAt(0).toUpperCase() + x.kind.slice(1)}</span>
                      <span className="x">
                        {' '}
                        {x.status} with {x.approvals} of {x.needed} approvals{x.status === 'Approved' ? '' : ' so far'} and {x.timelockSeconds > 0 ? `a ${spoken(x.timelockSeconds)} wait once it's approved` : 'no timelock'}.
                        {x.note ? ` ${x.note}` : ''} <a href={explorer(x.account)}>Proposal {x.id}</a>
                      </span>
                      <details>
                        <summary className="sg-note">What it would do</summary>
                        <span className="x">{plain(x.detail)}</span>
                      </details>
                    </span>
                  </li>
                ))}
              </ul>
            </Fold>
          )}

          {p.spendingLimits.length > 0 && (
            <Fold id="sg-sl" title="Spending limits" sum={`${p.spendingLimits.length} set up`}>
              <p>A spending limit lets named wallets send up to a set amount from the multisig without the usual approvals.</p>
              <ul className="sg-list" style={{ marginTop: 12 }}>
                {p.spendingLimits.map((l) => (
                  <li key={l.account}>
                    <span className="d">{l.amount}</span>
                    <span>
                      {l.text.charAt(0).toUpperCase() + l.text.slice(1)}
                      {l.multisig ? ` from ${l.multisig}` : ''}. <a href={explorer(l.account)}>View it</a>
                    </span>
                  </li>
                ))}
              </ul>
            </Fold>
          )}

      <AllMultisigs p={p} site={site} shown={ms.id} onPick={pick} />

          {p.programs.length > 0 && (
            <Fold id="sg-pr" title="Programs" sum={`${p.programs.length}${d.splitAuthority === true ? ' with more than one upgrade key' : d.splitAuthority === false ? ' with one upgrade key' : ''}`}>
              <Scroll label="Programs table">
                <table className="sg-table wide stack">
                  <caption>
                    <p className="ink2">
                      This is the code a change would replace along with the key that can replace it.{d.splitAuthority === true ? " These programs don't all share one upgrade key." : d.splitAuthority === false ? ' They all share one upgrade key.' : ''}
                    </p>
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Program</th>
                      <th scope="col">Upgrade key</th>
                      <th scope="col">Last deploy</th>
                      <th scope="col">Verified build</th>
                    </tr>
                  </thead>
                  <tbody>
                    {progs.map((x) => (
                      <tr key={x.id}>
                        <th scope="row">
                          <span className="t">{x.name}</span>
                          <a className="psub mono" href={explorer(x.id)} title={x.id}>
                            {short(x.id)}
                          </a>
                        </th>
                        <td data-l="Upgrade key">
                          {/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x.authority) ? (
                            <a className="mono" href={explorer(x.authority)} title={x.authority}>
                              {short(x.authority)}
                            </a>
                          ) : x.authority === 'IMMUTABLE' ? (
                            "None so it can't be changed"
                          ) : x.authority && x.authority !== 'N/A' ? (
                            x.authority
                          ) : (
                            'Not recorded'
                          )}
                        </td>
                        <td className="mono" data-l="Last deploy">
                          {x.lastDeploy ? fmtDate(x.lastDeploy) : none('Not recorded')}
                          {x.sizeKB ? <span className="psub">{x.sizeKB.toLocaleString('en-GB')} KB</span> : null}
                        </td>
                        <td data-l="Verified build">{x.verified === true ? x.source ? <>Found with <a href={x.source}>source code</a></> : 'Found' : x.verified === false ? 'None found' : none('Not checked')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
              {progMore}
            </Fold>
          )}

          {p.otherPrograms.length > 0 && (
            <Fold id="sg-op" title="Other programs under the same keys" sum={`${p.otherPrograms.length} more found on-chain`}>
              <Scroll label="Other programs table">
                <table className="sg-table wide stack">
                  <caption>
                    <p className="ink2">
                      These were found by looking up everything {p.shortName}'s keys can replace, and solgov hasn't matched them to a product yet so some may be old or only used for testing.
                      {p.keysSharedWith.length > 0 ? ` One of these keys is shared with ${joined(p.keysSharedWith)} so some may belong there instead.` : ''}
                    </p>
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Program</th>
                      <th scope="col">Upgrade key</th>
                      <th scope="col">Last deploy</th>
                      <th scope="col">Last used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {others.map((x) => (
                      <tr key={x.id}>
                        <th scope="row">
                          <span className={x.name ? 't' : 'muted'}>{x.name ?? 'No published name'}</span>
                          <a className="psub mono" href={explorer(x.id)} title={x.id}>
                            {short(x.id)}
                          </a>
                        </th>
                        <td data-l="Upgrade key">
                          <a className="mono" href={explorer(x.authority)} title={x.authority}>
                            {short(x.authority)}
                          </a>
                        </td>
                        <td className="mono" data-l="Last deploy">{x.lastDeploy ? fmtDate(x.lastDeploy) : 'Not recorded'}</td>
                        <td className="mono" data-l="Last used">{x.lastUsed ? fmtDate(x.lastUsed) : 'Not recorded'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
              {othersMore}
            </Fold>
          )}

      <Fold id="sg-gu" title="Against three published guides" sum="Squads, STRIDE and SEAL side by side">
        <table className={asks ? 'sg-table guide asks' : 'sg-table guide'}>
          <caption>
            <p>{p.guides.sharedMinimum.replace(/\.?$/, '.')}</p>
            <button type="button" className="sg-clear sg-asks" aria-expanded={asks} onClick={() => setAsks(!asks)}>
              {asks ? 'Hide what each guide asks' : 'Show what each guide asks'}
            </button>
          </caption>
          <thead>
            <tr>
              <th scope="col">
                What solgov read
              </th>
              {cols.map((c) => (
                <th scope="col" key={c}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.guides.topics.map((t) => (
              <tr key={t.topic}>
                <th scope="row">
                  <span className="t">{t.topic}</span>
                  <span className="psub">{plain(t.onChain)}</span>
                </th>
                {[t.squads, t.stride, t.seal].map((c, i) => (
                  <td key={i} data-l={cols[i]}>
                    <Mark status={c.status} />
                    {c.status}
                    {c.asks ? <span className="psub">{c.asks}</span> : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="sg-note" style={{ marginTop: 12 }}>
          The Squads guide is an archived copy of <a href={GUIDES.squads.url}>Advanced Security Best Practices</a> as published until December 2026. STRIDE is a <a href={GUIDES.stride.url}>framework</a> by Asymmetric Research and SEAL is the Security Alliance with its <a href={GUIDES.seal.url}>multisig pages</a>.
        </p>
      </Fold>

      <Connections p={p} site={site} />

      {d.token ? <Token p={p} t={d.token} key={`token-${p.slug}`} /> : null}

      {p.exploits.length > 0 && (
        <Fold id="sg-ex" title="Recorded exploits" sum={`${p.exploits.length} with the last on ${fmtDate(p.exploits[0].date)}`}>
          <ul className="sg-list">
            {p.exploits.map((x) => (
              <li key={x.id}>
                <span className="d">{fmtDate(x.date)}</span>
                <span>
                  <span className="t">
                    {x.name}, {usd(x.amountUsd)}
                  </span>
                  <span className="x">
                    {' '}
                    {x.role === 'affected' ? `${p.shortName} is listed as affected. ` : ''}
                    {x.categoryLabel}.{x.note ? ` ${plain(x.note).replace(/\.?$/, '.')}` : ''} {x.link ? <a href={x.link}>Source</a> : null}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Fold>
      )}

      {yieldbayCovers(p.key) ? <YieldbayOpen name={p.key} short={p.shortName} key={`yb-${p.key}`} /> : null}

      <Published p={p} />

      <dl className="sg-close">
        <dt>Alerts</dt>
        <dd>
          The Telegram bot at <a href="https://t.me/SolGov_bot">t.me/SolGov_bot</a> sends you a message when a signer, threshold, timelock or upgrade key changes. You just send it /subscribe with the protocol name.
        </dd>
        <dt>Ask your AI</dt>
        <dd>
          Add the solgov connector to Claude, ChatGPT, Cursor or another AI app and ask about {p.shortName} in plain English. <a href="/connector.html">See how to add it</a>.
        </dd>
        <dt>JSON</dt>
        <dd>
          The same data is available through the API and the <a href="/api-docs.html">API reference</a> shows how.
        </dd>
        <dt>Corrections</dt>
        <dd>
          <Corrections />
        </dd>
      </dl>
    </>
  )
}
