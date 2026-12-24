import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Latest } from './Use'
import { usd } from './model'
import type { Site, PView } from './model'
import { ChangePath, PathGlyph, sentence, shortText } from './ChangePath'
import { useRows } from './Grow'
import { Pending } from './Pending'
import { Term } from './Term'
import { Logo } from './Logo'
import { exploited, Keys, QuickBrief, QuickView } from './Glance'
import { mapHref } from './linkText'
import { fmtDate, fmtDateTime, fmtTvl, isBlank, tvlSay } from './fmt'
import { useSwipe } from './touch'
import { KIND_LABEL, Link, LIST_NAV, Mark, memory, Named, pathOf, Rest, RowPlus, setupText, SOME, Strip, SubNav, useNarrow, usePhone } from './ui'

type SortKey = 'tvl' | 'name' | 'wait' | 'upgrade' | 'audits' | 'bounty'
const SORTS: Record<SortKey, string> = {
  tvl: 'Highest TVL',
  name: 'Name A to Z',
  wait: 'Longest wait',
  upgrade: 'Latest upgrade',
  audits: 'Most audit firms',
  bounty: 'Largest bug bounty',
}

function sorted(list: PView[], key: SortKey): PView[] {
  const a = [...list]
  if (key === 'name') return a.sort((x, y) => x.name.localeCompare(y.name))
  if (key === 'wait') return a.sort((x, y) => (y.timelockSeconds ?? -1) - (x.timelockSeconds ?? -1) || (y.tvl ?? 0) - (x.tvl ?? 0))
  if (key === 'upgrade') return a.sort((x, y) => (y.lastUpgrade ?? '').localeCompare(x.lastUpgrade ?? ''))
  if (key === 'audits' || key === 'bounty') return a.sort((x, y) => y.details[key].rank - x.details[key].rank || (y.tvl ?? 0) - (x.tvl ?? 0))
  return a.sort((x, y) => (y.tvl ?? -1) - (x.tvl ?? -1))
}

const hasWait = (p: PView) => (p.timelockSeconds ?? 0) > 0
const hasBuild = (p: PView) => p.verifiedBuild === true || p.verifiedBuild === 'partial'

// The proposal nearest to running, in a few words: an approved one first, then the newest.
export default function Home({ site }: { site: Site }) {
  const featured = useMemo(() => sorted(site.list, 'tvl').slice(0, 6), [site])
  const [pick, setPick] = useState<string | null>(memory.picked)
  const shown = featured.find((p) => p.slug === pick) ?? featured[0] ?? null

  const [q, setQ] = useState('')
  const [setup, setSetup] = useState('all')
  const [wait, setWait] = useState('all')
  const [breaker, setBreaker] = useState('all')
  const [insured, setInsured] = useState('all')
  const [built, setBuilt] = useState('all')
  const [sort, setSort] = useState<SortKey>('tvl')
  const choices = useMemo(() => {
    const tally = (f: (p: PView) => string | null) => {
      const m = new Map<string, number>()
      for (const p of site.list) {
        const k = f(p)
        if (k) m.set(k, (m.get(k) ?? 0) + 1)
      }
      return [...m].sort((a, b) => b[1] - a[1])
    }
    return {
      versions: tally((p) => (p.kind === 'multisig' ? p.version : null)),
      kinds: tally((p) => (p.kind === 'multisig' ? null : p.kind)) as [PView['kind'], number][],
      breakers: tally((p) => p.breaker.label),
      multisigs: site.list.filter((p) => p.kind === 'multisig').length,
      locked: site.list.filter(hasWait).length,
      built: site.list.filter(hasBuild).length,
      cover: tally((p) => p.insurance.label),
    }
  }, [site.list])
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const f = site.list.filter(
      (p) =>
        (setup === 'all' || p.kind === setup || (p.kind === 'multisig' && p.version === setup)) &&
        (wait === 'all' || hasWait(p) === (wait === 'yes')) &&
        (breaker === 'all' || p.breaker.label === breaker) &&
        (insured === 'all' || p.insurance.label === insured) &&
        (built === 'all' || hasBuild(p) === (built === 'yes')) &&
        (!needle ||
          p.name.toLowerCase().includes(needle) ||
          p.category.toLowerCase().includes(needle) ||
          p.version.toLowerCase().includes(needle) ||
          (p.multisigAddress ?? '').toLowerCase().includes(needle) ||
          (p.authorityAddress ?? '').toLowerCase().includes(needle)),
    )
    return sorted(f, sort)
  }, [site.list, q, setup, wait, breaker, insured, built, sort])
  const filtered = [setup, wait, breaker, insured, built].some((v) => v !== 'all')

  useEffect(() => {
    document.title = 'solgov: see how Solana protocols manage their security'
  }, [])

  // Coming back from a protocol page: put keyboard focus on the row that was opened.
  const table = useRef<HTMLTableElement>(null)
  const find = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input, select, textarea, [contenteditable]')) return
      e.preventDefault()
      find.current?.focus()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  const back = useRef(memory.slug)
  useLayoutEffect(() => {
    const slug = back.current
    if (!slug) return
    const a = table.current?.querySelector<HTMLElement>(`[data-slug="${CSS.escape(slug)}"]`)
    a?.focus({ preventScroll: true })
    const t = window.setTimeout(() => {
      memory.slug = null
      back.current = null
    }, 600)
    return () => window.clearTimeout(t)
  }, [])

  // The small drawing in the row grows into the large one on the page.
  const nameRow = (slug: string) => {
    table.current?.querySelectorAll<HTMLElement>('.sg-glyph').forEach((g) => (g.style.viewTransitionName = ''))
    const g = table.current?.querySelector<HTMLElement>(`tr[data-row="${CSS.escape(slug)}"] .sg-glyph`)
    if (g) g.style.viewTransitionName = 'sg-path'
    memory.slug = slug
  }

  const phone = usePhone(), compact = useNarrow(1199)
  const swipe = useSwipe((by) => {
    const i = featured.findIndex((p) => p.slug === shown?.slug)
    const to = featured[(i + by + featured.length) % featured.length]
    if (!to) return
    memory.picked = to.slug
    setPick(to.slug)
  })
  const [more, setMore] = useState(false)
  const picked = [setup, wait, breaker, insured, built].filter((v) => v !== 'all').length
  const { toggle, state } = useRows(memory.open, (open) => (memory.open = open))
  const [all, setAll] = useState(memory.all)
  const [view, setView] = useState(memory.view)
  const safety = view === 'money' && !compact
  const some = compact && !all && !q.trim() && !filtered && rows.length > SOME

  // Phones get the list first. The latest changes and the large drawing come after it.
  const first = (
    <>
      <Latest site={site} />
      {shown ? (
        <figure className="sg-fig" aria-labelledby="sg-fig-t">
          <div className="top">
            <span className="sg-k" id="sg-fig-t">
              How a change reaches the code
            </span>
            <span className="sg-note">The six largest by TVL</span>
          </div>
          <Strip className="sg-pick" label="Protocol shown in the drawing" at={shown.slug}>
            {featured.map((p) => (
              <button
                key={p.slug}
                type="button"
                aria-pressed={p.slug === shown.slug}
                onClick={() => {
                  memory.picked = p.slug
                  setPick(p.slug)
                }}
              >
                <Logo name={p.key} size={18} />
                {p.shortName}
              </button>
            ))}
          </Strip>
          <div className="body swipe" {...swipe}>
            <p className="sg-sentence" aria-live="polite">
              <Named name={shown.shortName} say={sentence(pathOf(shown))} />
            </p>
            <ChangePath s={pathOf(shown)} />
          </div>
          <div className="foot">
            <span>
              {setupText(shown)}{shown.readAt ?? site.asOf ? ` read on ${fmtDateTime(shown.readAt ?? site.asOf)}` : ''}
            </span>
            <Link href={`/p/${shown.slug}`} before={() => (memory.slug = null)}>
              Open the {shown.shortName} page
            </Link>
          </div>
        </figure>
      ) : null}
    </>
  )
  const read = `${site.source === 'loading' ? 'Loading the latest read.' : `The latest on-chain read was ${fmtDateTime(site.asOf)}.`} TVL is ${tvlSay(site.tvlSource)}.`

  return (
    <>
      <SubNav items={LIST_NAV} at="/" label="Protocols" />
      <section className="sg-hero split">
        <div>
          <h1 className="sg-h1">See how Solana protocols manage their security</h1>
          <p className="sg-lede">Look up any protocol to see its security practices and what it's been doing on-chain.</p>
          <p className="sg-go">
            <a className="sg-btn" href="https://t.me/SolGov_bot">Telegram alerts</a>
            <a className="sg-btn" href="/connector">Ask your AI</a>
            <a className="sg-btn" href="/api-docs.html">API</a>
          </p>
        </div>
        {phone ? null : first}
      </section>

      <section className="sg-sec" aria-labelledby="sg-tab-t">
        <table className={compact ? 'sg-table home short' : 'sg-table home'} ref={table}>
          <caption>
            <h2 className="sg-h2" id="sg-tab-t">
              Protocols solgov reads
            </h2>
            <p className="ink2">
{phone ? 'Tap a row for a quick view or a name for its full page.' : <>Select a row for a quick view or a name for its full page. The filled dots are the <Term k="threshold">approvals needed</Term> and the hatched bar is <Term k="timelock">how long a change waits</Term> out of 24 hours.</>}
</p>
  <div className={more ? 'sg-ctl brief open' : 'sg-ctl brief'}>
    <label className="grow">
      Search
      <span className="sg-find">
        <input ref={find} aria-keyshortcuts="/" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Protocol, category or address" autoComplete="off" spellCheck={false} />
          <kbd aria-hidden="true">/</kbd>
            </span>
              </label>
              <button type="button" className="sg-btn more" aria-expanded={more} onClick={() => setMore(!more)}>
                Filters{picked ? ` (${picked})` : ''}
                <span className="pm" aria-hidden="true" />
              </button>
              <label className="f">
                Setup
                <select value={setup} onChange={(e) => setSetup(e.target.value)}>
                  <option value="all">All setups</option>
                  <option value="multisig">Any multisig ({choices.multisigs})</option>
                  {choices.versions.map(([v, n]) => (
                    <option key={v} value={v}>
                      {v} ({n})
                    </option>
                  ))}
                  {choices.kinds.map(([k, n]) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]} ({n})
                    </option>
                  ))}
                </select>
              </label>
              <label className="f">
                Timelock
                <select value={wait} onChange={(e) => setWait(e.target.value)}>
                  <option value="all">Any</option>
                  <option value="yes">Set ({choices.locked})</option>
                  <option value="no">Not set ({site.list.length - choices.locked})</option>
                </select>
              </label>
              <label className="f">
                Circuit breaker
                <select value={breaker} onChange={(e) => setBreaker(e.target.value)}>
                  <option value="all">Any</option>
                  {choices.breakers.map(([v, n]) => (
                    <option key={v} value={v}>
                      {v} ({n})
                    </option>
                  ))}
                </select>
              </label>
              <label className="f">
                Insurance
                <select value={insured} onChange={(e) => setInsured(e.target.value)}>
                  <option value="all">Any</option>
                  {choices.cover.map(([label, n]) => (
                    <option key={label} value={label}>
                      {label} ({n})
                    </option>
                  ))}
                </select>
              </label>
              <label className="f">
                Verified build
                <select value={built} onChange={(e) => setBuilt(e.target.value)}>
                  <option value="all">Any</option>
                  <option value="yes">Found ({choices.built})</option>
                  <option value="no">Not found ({site.list.length - choices.built})</option>
                </select>
              </label>
              <label>
                Sort by
                <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                  {(Object.keys(SORTS) as SortKey[]).map((k) => (
                    <option key={k} value={k}>
                      {SORTS[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {compact ? null : (
              <div className="sg-seg views" role="group" aria-label="What the table compares">
                {([['control', 'Who controls it'], ['money', 'Money and checks']] as const).map(([v, t]) => (
                  <button key={v} type="button" aria-pressed={view === v} onClick={() => { memory.view = v; setView(v) }}>
                    {t}
                  </button>
                ))}
              </div>
            )}
            <p className="sg-note gap" aria-live="polite">
              {rows.length === site.list.length ? '' : `${rows.length} found.`}{' '}
              {filtered ? (
                <button
                  type="button"
                  className="sg-clear"
                  onClick={() => {
                    setSetup('all')
                    setWait('all')
                    setBreaker('all')
                    setInsured('all')
                    setBuilt('all')
                  }}
                >
                  Clear the filters
                </button>
              ) : null}{' '}
              {phone ? '' : `${read} ${safety ? "Not found means the team's documents were searched and nothing came up, while not checked means they couldn't be opened." : "Where it says not checked or not read solgov hasn't looked yet."}`}
            </p>
          </caption>
          <thead>
            <tr>
              <th scope="col" aria-sort={sort === 'name' ? 'ascending' : undefined}>
                <button type="button" onClick={() => setSort('name')}>
                  Protocol
                </button>
              </th>
              <th scope="col" className="num" aria-sort={sort === 'tvl' ? 'descending' : undefined}>
                <button type="button" onClick={() => setSort('tvl')}>
                  TVL
                </button>
              </th>
              {safety ? (
                <>
                  <th scope="col">Insurance</th>
                  <th scope="col" aria-sort={sort === 'bounty' ? 'descending' : undefined}>
                    <button type="button" onClick={() => setSort('bounty')}>Bug bounty</button>
                  </th>
                  <th scope="col" aria-sort={sort === 'audits' ? 'descending' : undefined}>
                    <button type="button" onClick={() => setSort('audits')}>Audits</button>
                  </th>
                  <th scope="col">Price sources</th>
                  <th scope="col"><Term k="verifiedBuild">Verified build</Term></th>
                  <th scope="col" className="num">Exploits on record</th>
                </>
              ) : (
                <>
              <th scope="col" className="h-path" aria-sort={sort === 'wait' ? 'descending' : undefined}>
                <button type="button" onClick={() => setSort('wait')}>
                  Approvals and wait
                </button>
              </th>
              <th scope="col">
                <Term k="squads">Squads 4/6</Term>
              </th>
              <th scope="col" className="c-x">
                <Term k="circuitBreaker">Circuit breaker</Term>
              </th>
              <th scope="col" className="c-x">
                <Term k="adminKey">Admin keys</Term>
              </th>
              <th scope="col" className="c-y">
                Price sources
              </th>
              <th scope="col" className="num" aria-sort={sort === 'upgrade' ? 'descending' : undefined}>
                <button type="button" onClick={() => setSort('upgrade')}>
                  Last upgrade
                </button>
              </th>
                </>
              )}
              <th scope="col" className="c-pm"><span className="vh">Quick view</span></th>
            </tr>
          </thead>
          <tbody>
            {(some ? rows.slice(0, SOME) : rows).map((p) => {
              const s = pathOf(p)
              const st = state(p.slug)
              const on = st === 'open'
              const src = p.details.oracles?.names ?? []
              const none = site.source === 'loading' ? 'Loading' : 'Not read'
              const { own, hit } = exploited(p)
              return (
                <Fragment key={p.slug}>
                  <tr
                    data-row={p.slug}
                    className={on ? 'row on' : 'row'}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return
                      toggle(p.slug)
                    }}
                  >
                    <th scope="row">
                      <span className="pline">
                        <Link href={`/p/${p.slug}`} className="pname" data-slug={p.slug} before={() => nameRow(p.slug)}>
                          <Logo name={p.key} size={28} />
                          {p.shortName}
                        </Link>
                        <Pending p={p} mini={phone} />
                      </span>
                      <span className="psub">
                        {compact ? <span className="tx">{shortText(s)}</span> : <>{p.name === p.shortName ? '' : 'Formerly Drift. '}{p.category}, {p.kind === 'multisig' || p.kind === 'dao' ? p.version : KIND_LABEL[p.kind].toLowerCase()}</>}
                      </span>
                    </th>
                    {compact ? (
                      <td className="end">
                        <span>{p.tvl ? fmtTvl(p.tvl) : 'N/A'}</span>
                        <PathGlyph s={s} style={memory.slug === p.slug ? { viewTransitionName: 'sg-path' } : undefined} />
                      </td>
                    ) : (
                      <>
                    <td className="num c-tvl" data-l="TVL">{p.tvl ? fmtTvl(p.tvl) : <span title="DefiLlama has no figure">N/A</span>}</td>
                    {safety ? (
                      <>
                    <td className={isBlank(p.insurance.label) ? 'c-x mut' : 'c-x'} data-l="Insurance">{p.insurance.label}</td>
                    <td className={p.details.bounty.blank ? 'c-x mut' : 'c-x'} data-l="Bug bounty">{p.details.bounty.label}</td>
                    <td className={p.details.audits.blank ? 'c-x mut' : 'c-x'} data-l="Audits">
                      {p.details.audits.label}
                      {p.details.audits.sub ? <span className="psub">{p.details.audits.sub.replace('latest ', '')}</span> : null}
                    </td>
                    <td className={src.length && !isBlank(src[0]) ? 'c-y' : 'c-y mut'} data-l="Price sources">
                      {src[0]?.replace(/ \(.*\)$/, '') ?? none}
                      {src.length > 1 ? <span className="psub">and {src.length - 1} more</span> : null}
                    </td>
                    <td className={p.verifiedBuild ? 'c-x' : 'c-x mut'} data-l="Verified build">
                      {p.verifiedBuild === true ? 'Found' : p.verifiedBuild === 'partial' ? 'Some programs' : p.verifiedBuild === false ? 'None found' : 'Not checked'}
                    </td>
                    <td className={hit ? 'num c-up' : 'num c-up mut'} data-l="Exploits on record">
                      {hit ? usd(hit.amountUsd) : 'None'}
                      {hit ? <span className="psub">{own.length ? fmtDate(hit.date) : `at ${hit.name}`}</span> : null}
                    </td>
                      </>
                    ) : (
                      <>
                    <td className="c-path">
                      <span className="gl">
                        <PathGlyph s={s} style={memory.slug === p.slug ? { viewTransitionName: 'sg-path' } : undefined} />
                      </span>
                      <span className="un">
                        {p.kind === 'dao' ? 'DAO vote' : shortText(s)}
                      </span>
                    </td>
                    <td className={/^Not app/.test(p.benchmark.label) ? 'c-bench mut' : 'c-bench'} data-l="Squads 4/6">
                      <span className="mk">
                        <Mark status={p.benchmark.label} />
                        <span>{/^Not app/.test(p.benchmark.label) ? 'N/A' : p.benchmark.label}</span>
                      </span>
                    </td>
                    <td className={isBlank(p.breaker.label) ? 'c-x mut' : 'c-x'} data-l="Circuit breaker">{p.breaker.label}</td>
                    <td className={p.admin || (p.adminNote && !isBlank(p.adminNote.short)) ? 'c-x' : 'c-x mut'} data-l="Admin keys">
                      {p.admin ? p.admin.short.replace('Not linked to', 'Not linked, to').split(', ').map((x, i) => (i ? <span key={x} className="psub">{x}</span> : x)) : p.adminNote?.short ?? none}
                      {p.admin && p.admin.more > 0 ? <span className="psub">and {p.admin.more} more</span> : null}
                    </td>
                    <td className={src.length && !isBlank(src[0]) ? 'c-y' : 'c-y mut'} data-l="Price sources">
                      {src[0]?.replace(/ \(.*\)$/, '') ?? none}
                      {src.length > 1 ? <span className="psub">and {src.length - 1} more</span> : null}
                    </td>
                    <td className={p.lastUpgrade ? 'num c-up' : 'num c-up mut'} data-l="Last upgrade">
                      {p.lastUpgrade ? fmtDate(p.lastUpgrade) : 'Not recorded'}
                      {p.lastUpgrade ? <span className="psub">{p.upgradesLast30d} in 30 days</span> : null}
                    </td>
                      </>
                    )}
                      </>
                    )}
                    <RowPlus name={p.shortName} on={on} controls={`q-${p.slug}`} toggle={() => toggle(p.slug)} />
                  </tr>
                  {st ? (
                    <tr className={on ? 'quick' : 'quick closing'} id={`q-${p.slug}`}>
                      <td colSpan={9}>
                        <div className="roll">
                          <div className="in">
                            {compact ? <p className="kind">{p.name === p.shortName ? '' : 'Formerly Drift. '}{p.category}, {p.kind === 'multisig' || p.kind === 'dao' ? p.version : KIND_LABEL[p.kind].toLowerCase()}</p> : null}
                            {phone ? <QuickBrief p={p} site={site} /> : <QuickView p={p} site={site} />}
                            <div className="end">
                              <Link href={`/p/${p.slug}`} className="sg-btn solid" before={() => nameRow(p.slug)}>
                                Open the {p.shortName} page
                              </Link>
                              <Link href={mapHref(p.key)}>See it on the map</Link>
                              {phone ? null : <Keys p={p} />}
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
        {some ? <Rest onClick={() => { memory.all = true; setAll(true) }} /> : null}
        {phone ? <p className="sg-note gap">{read} The filled dots are the <Term k="threshold">approvals needed</Term> and the hatched bar is <Term k="timelock">how long a change waits</Term> out of 24 hours.</p> : null}
        {rows.length === 0 && <p className="gap2">Nothing matches that search.</p>}
        <p className="sg-note gap">
          Squads' security guide asked for 4/6 or higher until December 2026, which solgov reads as 4 or more approvals from at least 67% of the signers. Its current docs give 2/3 and 3/5 as examples for multisigs in general and solgov compares with the higher figure.
        </p>
      </section>
      {phone ? <div className="sg-after">{first}</div> : null}
    </>
  )
}
