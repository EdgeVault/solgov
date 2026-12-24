// Activity: which proposals are open, what just changed, and how each multisig has been used. A row opens for
// the rest of its counts. The signers that teams share between their own multisigs are drawn at the end.
import { Fragment, useEffect, useMemo, useState } from 'react'
import type { GovActivityEntry, IndependenceGroup } from '../hooks/useLiveData'
import { fmtDate, hours, joined, plural } from './fmt'
import { times } from '../lib/eventWords'
import { Fold } from './Fold'
import { Logo } from './Logo'
import { label } from './linkText'
import { keyOf } from './model'
import { groupsOf } from './shared'
import type { EventView, PView, Site } from './model'
import { UseFacts } from './ProtocolParts'
import { Grow, useRows } from './Grow'
import { Pending } from './Pending'
import { Term } from './Term'
import { Brief, CHANGES_NAV, explorer, Link, Rest, RowPlus, SOME, SubNav, useNarrow, usePhone } from './ui'
import { SharedWallets } from './Wallets'

type Key = 'changes' | 'name' | 'created' | 'active' | 'speed' | 'proposers'
interface Row { p: PView; u: GovActivityEntry; members: number; last: string | null }

const ORDER: Record<Key, (a: Row, b: Row) => number> = {
  changes: (a, b) => b.u.configChanges - a.u.configChanges,
  name: (a, b) => a.p.shortName.localeCompare(b.p.shortName),
  created: (a, b) => (a.u.created ?? '9').localeCompare(b.u.created ?? '9'),
  active: (a, b) => (b.u.activeVoters90d ?? -1) / (b.members || 1) - (a.u.activeVoters90d ?? -1) / (a.members || 1),
  speed: (a, b) => (a.u.executionSamples ? a.u.avgExecuteTimeH : Infinity) - (b.u.executionSamples ? b.u.avgExecuteTimeH : Infinity) || 0,
  proposers: (a, b) => b.u.proposers - a.u.proposers,
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

// One dot for each, the filled ones first.
export function Dots({ n, of }: { n: number; of: number }) {
  return (
    <span className="sg-dots" aria-hidden="true">
      {Array.from({ length: of }, (_, i) => (
        <i key={i} className={i < n ? 'on' : undefined} />
      ))}
    </span>
  )
}

function Waiting({ site }: { site: Site }) {
  const [all, setAll] = useState(false)
  const items = site.list.flatMap((p) => p.pending.map((x) => ({ p, x }))).sort((a, b) => (b.x.date ?? '').localeCompare(a.x.date ?? ''))
  return (
    <section className="sg-latest" aria-labelledby="us-pe">
      <div className="h">
        <h2 className="sg-k" id="us-pe">
          Open proposals
        </h2>
        {items.length > 6 ? (
          <button type="button" className="sg-clear" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `All ${items.length}`}
          </button>
        ) : null}
      </div>
      {items.length ? (
        <Grow on={all}>
        <ul className={all ? undefined : 'few'}>
          {(all ? items : items.slice(0, 6)).map(({ p, x }) => (
            <li key={x.account}>
              <span className="d">{x.date ? fmtDate(x.date).replace(/ \d{4}$/, '') : 'No date'}</span>
              <Logo name={p.key} size={20} />
              <span>
                <Link href={`/p/${p.slug}`}>{p.shortName}</Link>
                <small>
                  {cap(x.kind)} in <a href={explorer(x.account)}>proposal {x.id}</a>
                </small>
              </span>
              <span className="ap">
                <Dots n={x.approvals} of={x.needed} />
                <small>{x.status === 'Approved' ? 'Approved' : `${x.approvals}/${x.needed} so far`}</small>
              </span>
            </li>
          ))}
        </ul>
        </Grow>
      ) : (
        <p className="sg-note">{site.source === 'loading' ? 'Loading the latest read.' : 'Nothing is waiting on the multisigs solgov reads.'}</p>
      )}
    </section>
  )
}

// "Code of DLMM and Zap updated". One program can be updated twice in a day, so each is named once.
function codeUpdated(parts: string[]): string {
  const names = [...new Set(parts)]
  const n = names.length === 1 && parts.length > 1 ? ` ${times(parts.length)}` : ''
  if (names.includes('')) return `Code updated${n}`
  return names.length > 3 ? `Code of ${names.length} programs updated` : `Code of ${joined(names)} updated${n}`
}

export function Latest({ site, n = 5 }: { site: Site; n?: number }) {
  const list = useMemo(() => {
    const out: { e: EventView; parts: string[] }[] = []
    for (const e of site.events) {
      if (e.group === 'activity') continue
      const last = out[out.length - 1]
      // Several programs updated by one protocol on one day share a line.
      if (last && e.group === 'code' && last.e.group === 'code' && e.slug && last.e.slug === e.slug && last.e.at.slice(0, 10) === e.at.slice(0, 10)) last.parts.push(e.part ?? '')
      else if (out.length === n) break
      else out.push({ e, parts: [e.part ?? ''] })
    }
    return out
  }, [site.events, n])
  const today = new Date().toISOString().slice(0, 10)
  return (
    <section className="sg-latest" aria-labelledby="sg-la">
      <div className="h">
        <h2 className="sg-k" id="sg-la">
          Latest activity
        </h2>
        <Link href="/changes">Full feed</Link>
      </div>
      {list.length ? (
        <ul className="few">
          {list.map(({ e, parts }) => (
            <li key={e.id}>
              {e.at.slice(0, 10) === today ? <span className="d new">Today</span> : <span className="d">{fmtDate(e.at).replace(/ \d{4}$/, '')}</span>}
              <Logo name={(e.slug && keyOf(e.slug)) ?? e.name} size={20} />
              <span>
                {e.slug ? <Link href={`/p/${e.slug}`}>{site.bySlug(e.slug)?.shortName ?? e.name}</Link> : <strong>{e.name}</strong>}
                <small>
                  {e.group === 'code' ? codeUpdated(parts) : `${e.label}${e.part ? ` on ${e.part}` : ''}`}
                </small>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sg-note">{site.source === 'loading' ? 'Loading the latest read.' : 'Nothing has changed in the recent record.'}</p>
      )}
    </section>
  )
}

function Shared({ site }: { site: Site }) {
  const groups = [...groupsOf(site)].sort((a, b) => a.independencePct - b.independencePct)
  if (!groups.length) return null
  const link = (g: IndependenceGroup) => {
    const p = site.list.find((v) => g.multisigs.some((m) => m.label === v.key)) ?? site.list.find((v) => v.key === g.team)
    return <><Logo name={p?.key ?? g.team} size={24} /> {label(g.team)}</>
  }
  const some = groups.filter((g) => g.uniqueSigners < g.totalSignerPositions)
  return (
    <section className="sg-sec" aria-labelledby="us-sh">
      <h2 className="sg-h2" id="us-sh">
        Are the same people on every multisig?
      </h2>
      <p>
        Some teams run several multisigs with the same wallets on each so a few keys can cover all of them, and {some.length} of the {groups.length} teams solgov compares have wallets in common. Each column is a wallet and a hollow dot is a signer without a vote. One person can hold more than one wallet and that can't be seen on-chain.
      </p>
      <div className="sg-folds">
        {groups.map((g) => (
          <Fold key={g.team} id={`sh-${g.team.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} title={link(g)} sum={g.uniqueSigners < g.totalSignerPositions ? `${g.totalSignerPositions} signers held by ${g.uniqueSigners} wallets` : `${g.uniqueSigners} wallets with none shared`}>
            <SharedWallets site={site} g={g} note={false} />
          </Fold>
        ))}
      </div>
    </section>
  )
}

const KEYS: [Key, string][] = [['changes', 'Most setting changes'], ['active', 'Most signers active'], ['speed', 'Fastest to run'], ['created', 'Oldest first'], ['proposers', 'Most proposers'], ['name', 'Name from A to Z']]

export default function UsePage({ site }: { site: Site }) {
  const [sort, setSort] = useState<Key>('changes')
  const { toggle, state } = useRows()
  useEffect(() => {
    document.title = 'Activity | solgov'
  }, [])
  const rows = useMemo<Row[]>(
    () =>
      site.list
        .flatMap((p) => {
          const u = p.multisigs[0]?.use
          return u ? [{ p, u, members: p.members ?? u.totalMembers ?? 0, last: [...u.configDates].sort().pop() ?? null }] : []
        })
        .sort((a, b) => ORDER[sort](a, b) || a.p.shortName.localeCompare(b.p.shortName)),
    [site.list, sort],
  )
  const without = site.list.filter((p) => p.kind === 'multisig' && !p.multisigs[0]?.use)
  const head = (k: Key, text: string, num = true) => (
    <th scope="col" className={num ? 'num' : undefined} aria-sort={sort === k ? (k === 'name' || k === 'created' || k === 'speed' ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => setSort(k)}>
        {text}
      </button>
    </th>
  )
  const phone = usePhone(), compact = useNarrow(1199)
  const [whole, setWhole] = useState(false)
  const some = compact && !whole && rows.length > SOME
  const read = site.live.liveGovActivity?.generatedAt
  return (
    <>
      <SubNav items={CHANGES_NAV} at="/activity" label="Activity" />
      <section className="sg-hero">
        <h1 className="sg-h1 small">Activity</h1>
        <p className="sg-lede">See which changes have been proposed, what changed lately and how busy each multisig is.</p>
        <p className="sg-note">This used to be called GovWatch</p>
      </section>
      <div className="sg-pair watch">
        <Waiting site={site} />
        <Latest site={site} n={6} />
      </div>
      <section className="sg-sec" aria-labelledby="us-ta">
        <div className="sg-headrow">
          <div>
            <h2 className="sg-h2" id="us-ta">
              Every multisig
            </h2>
            <p>Select a row to see the rest of its history or a name for its page.</p>
          </div>
          <label className="sg-sort">
            Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value as Key)}>
              {KEYS.map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
        {rows.length ? (
          <table className={compact ? 'sg-table use short' : 'sg-table use'}>
            <caption className="vh">Use of each main multisig</caption>
            <thead>
              <tr>
                {head('name', 'Protocol', false)}
                {head('created', 'Created')}
                {head('changes', 'Setting changes')}
                {head('active', 'Signers active in 90 days', false)}
                {head('speed', 'Time to run')}
                {head('proposers', 'Proposers')}
                <th scope="col">Verified build</th>
                <th scope="col">
                  <Term k="durableNonce">Pre-signed</Term>
                </th>
                <th scope="col" className="c-pm"><span className="vh">Quick view</span></th>
              </tr>
            </thead>
            <tbody>
              {(some ? rows.slice(0, SOME) : rows).map(({ p, u, members, last }) => {
                const st = state(p.slug)
                const on = st === 'open'
                return (
                  <Fragment key={p.slug}>
                    <tr
                      className={on ? 'row on' : 'row'}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return
                        toggle(p.slug)
                      }}
                    >
                      <th scope="row">
                        <span className="pline">
                          <Link href={`/p/${p.slug}`} className="pname">
                            <Logo name={p.key} size={24} />
                            <span>{p.shortName}</span>
                          </Link>
                          <Pending p={p} mini={phone} />
                        </span>
                        {compact ? <span className="psub">{u.activeVoters90d == null ? 'Activity not recorded' : `${u.activeVoters90d}/${members} signers active`}</span> : null}
                      </th>
                      {compact ? (
                        <td className="end">
                          {sort === 'created' ? <><span>{u.created ? fmtDate(u.created) : 'Not recorded'}</span><small>created</small></>
                            : sort === 'speed' ? <><span>{u.executionSamples > 0 ? hours(u.avgExecuteTimeH) : 'Not measured'}</span><small>time to run</small></>
                            : sort === 'proposers' ? <><span>{u.proposers}</span><small>{u.proposers === 1 ? 'proposer' : 'proposers'}</small></>
                            : <><span>{u.configChanges}</span><small>{u.configChanges === 1 ? 'change' : 'changes'}</small></>}
                        </td>
                      ) : (
                        <>
                      <td className="num" data-l="Created">
                        {u.created ? fmtDate(u.created) : 'Not recorded'}
                      </td>
                      <td className="num" data-l="Setting changes">
                        {u.configChanges}
                        {last ? <span className="psub">Last {fmtDate(last)}</span> : null}
                      </td>
                      <td data-l="Signers active in 90 days">
                        {u.activeVoters90d == null ? 'Not recorded' : <><Dots n={u.activeVoters90d} of={members} /> <span className="mono">{u.activeVoters90d}/{members}</span></>}
                      </td>
                      <td className="num" data-l="Time to run">
                        {u.executionSamples > 0 ? hours(u.avgExecuteTimeH) : 'Not measured'}
                      </td>
                      <td className="num" data-l="Proposers">
                        {u.proposers}
                      </td>
                      <td data-l="Verified build">{p.verifiedBuild === true ? 'Found' : p.verifiedBuild === 'partial' ? 'Some programs' : p.verifiedBuild === false ? 'None found' : 'Not checked'}</td>
                      <td data-l="Pre-signed">{p.details.nonceSigners == null ? 'Not checked' : p.details.nonceSigners ? plural(p.details.nonceSigners, 'signer') : 'None seen'}</td>
                        </>
                      )}
                      <RowPlus name={p.shortName} on={on} toggle={() => toggle(p.slug)} />
                    </tr>
                    {st ? (
                      <tr className={on ? 'quick' : 'quick closing'}>
                        <td colSpan={9}>
                          <div className="roll">
                            <div className="in">
                              <div className="pad">
                                {compact ? (
                                  <Brief rows={[
                                    ['Created', <>{u.created ? fmtDate(u.created) : 'Not recorded'}</>],
                                    ['Setting changes', <>{u.configChanges}{last ? ` with the last on ${fmtDate(last)}` : ''}</>],
                                    ['Time to run', <>{u.executionSamples > 0 ? hours(u.avgExecuteTimeH) : 'Not measured'}</>],
                                    ['Proposers', <>{u.proposers}</>],
                                    ['Verified build', <>{p.verifiedBuild === true ? 'Found' : p.verifiedBuild === 'partial' ? 'Some programs' : p.verifiedBuild === false ? 'None found' : 'Not checked'}</>],
                                    ['Pre-signed', <>{p.details.nonceSigners == null ? 'Not checked' : p.details.nonceSigners ? plural(p.details.nonceSigners, 'signer') : 'None seen'}</>],
                                  ]} />
                                ) : null}
                                {phone ? null : <UseFacts p={p} m={p.multisigs[0]} u={u} />}
                              </div>
                              <div className="end">
                                <Link href={`/p/${p.slug}`} className="sg-btn solid">
                                  Open the {p.shortName} page
                                </Link>
                                <Link href={`/changes?protocol=${p.slug}`}>Its activity</Link>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        ) : (
          <p className="gap2">{site.source === 'loading' ? 'Loading the latest read.' : 'The counts are not available right now.'}</p>
        )}
        {some ? <Rest onClick={() => setWhole(true)} /> : null}
        <p className="sg-note gap" style={{ maxWidth: '60em' }}>
          {read ? `These were counted on ${fmtDate(read)} over the full history of each protocol's main multisig. ` : ''}Time to run is the average from a change being proposed to it running.
          {without.length && rows.length ? <> {without.map((p, i) => <Fragment key={p.slug}>{i ? (i === without.length - 1 ? ' and ' : ', ') : ''}<Link href={`/p/${p.slug}`}>{p.shortName}</Link></Fragment>)} {without.length === 1 ? "hasn't" : "haven't"} been counted yet.</> : null}
        </p>
      </section>
      <Shared site={site} />
    </>
  )
}
