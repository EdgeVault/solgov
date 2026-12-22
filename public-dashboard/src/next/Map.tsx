// The map: every protocol solgov reads, placed on orbits by how many others it is linked to. Centre it on
// one protocol and the same discs move to show who relies on it, step by step, or what it relies on.
import { useEffect, useMemo, useState } from 'react'
import { Orbits } from './Orbits'
import type { Line, Ring } from './Orbits'
import { CONNECTIONS_CHECKED } from '../data/connections'
import { describe, disclosed, ENTITIES, isEntity, LINK_LABEL, LINK_ORDER, links, reach, usersOf, usesOf } from './graph'
import type { Edge } from './graph'
import { basisText, inRange, label, linkText, mapHref, mapSlug, setupOf, setupSay } from './linkText'
import { slugOf } from './model'
import type { PView, Site } from './model'
import { sentence } from './ChangePath'
import { Ended } from './Ended'
import { Fold } from './Fold'
import { Logo } from './Logo'
import { ConnectionFlow } from './Diagrams'
import { SharedWallets } from './Wallets'
import { groupFor } from './shared'
import { fmtDate, fmtTvl, joined, plain, tvlSay } from './fmt'
import { Link, pathOf, Rest, SOME, useNarrow } from './ui'

type Mode = 'reach' | 'uses'

const BY_SLUG = new Map(ENTITIES.map((n) => [mapSlug(n), n]))

const byLinks = (a: string, b: string) => links(b) - links(a) || a.localeCompare(b)

// Heaviest first would put every large protocol on one side, so the order alternates around the ring.
function mix(names: string[]): string[] {
  const s = [...names].sort(byLinks), step = Math.max(1, Math.ceil(s.length / 4)), out: string[] = []
  for (let k = 0; k < step; k++) for (let i = k; i < s.length; i += step) out.push(s[i])
  return out
}

const OVERVIEW: Ring[] = [
  { title: '7 links or more', short: '7 or more', names: mix(ENTITIES.filter((n) => links(n) >= 7)) },
  { title: '2 to 6 links', short: '2 to 6', names: mix(ENTITIES.filter((n) => links(n) >= 2 && links(n) < 7)) },
  { title: '0 or 1 link', short: '0 or 1', names: mix(ENTITIES.filter((n) => links(n) < 2)) },
]

const stepText = (n: number) => (n === 1 ? '1 step away' : `${n} steps away`)

// The ones with the most behind them go to the sides, where the rings are widest.
function balance(names: string[], weight: (n: string) => number): string[] {
  const out: string[] = new Array(names.length)
  const side = (i: number) => Math.min(Math.abs((i + 0.5) / names.length - 0.25), Math.abs((i + 0.5) / names.length - 0.75))
  const slots = names.map((_, i) => i).sort((a, b) => side(a) - side(b) || b - a)
  // sort() keeps equal weights in the order they came
  ;[...names].sort((a, b) => weight(b) - weight(a)).forEach((n, k) => (out[slots[k]] = n))
  return out
}

function ringsFor(centre: string, mode: Mode): Ring[] {
  if (mode === 'reach') {
    const r = reach(centre)
    const top = Math.max(0, ...r.map((x) => x.step))
    const behind = (n: string): number => r.filter((x) => x.from[0].source === n).reduce((s, x) => s + 1 + behind(x.name), 0)
    const at = (i: number) => r.filter((x) => x.step === i + 1).map((x) => x.name)
    return Array.from({ length: top }, (_, i) => ({ title: stepText(i + 1), short: i ? `${i + 1} steps` : '1 step', names: i ? at(i) : balance(at(i), behind), from: Object.fromEntries(r.filter((x) => x.step === i + 1).map((x) => [x.name, x.from[0].source])) }))
  }
  const u = usesOf(centre)
  return LINK_ORDER.map((t) => ({ title: LINK_LABEL[t], short: LINK_LABEL[t], names: u.filter((e) => e.type === t).map((e) => e.source) })).filter((r) => r.names.length)
}

function edgesFor(centre: string | null, mode: Mode, hot: string | null): Line[] {
  if (!centre) {
    if (!hot) return []
    return [...usesOf(hot).filter((e) => isEntity(e.source)).map((e) => ({ key: `${e.user}>${e.source}`, a: hot, b: e.source, hot: true, step: 0 })), ...usersOf(hot).map((e) => ({ key: `${e.user}>${e.source}`, a: hot, b: e.user, hot: true, step: 0 }))]
  }
  if (mode === 'uses') return usesOf(centre).map((e) => ({ key: `${e.user}>${e.source}`, a: centre, b: e.source, hot: hot === centre || e.source === hot, step: 1 }))
  const r = reach(centre)
  const path = new Set<string>()
  for (let at = r.find((x) => x.name === hot); at; at = r.find((x) => x.name === at!.from[0]?.source)) path.add(`${at.name}>${at.from[0].source}`)
  // One line per protocol keeps four steps readable; the lists below name every link.
  return r.map((x) => ({ key: `${x.name}>${x.from[0].source}`, a: x.from[0].source, b: x.name, hot: hot === centre || path.has(`${x.name}>${x.from[0].source}`), step: x.step }))
}

function Name({ name }: { name: string }) {
  return isEntity(name) ? <Link href={mapHref(name)}>{label(name)}</Link> : <>{label(name)}</>
}

// The same links in words, for small screens, keyboards and screen readers.
function UsesList({ site, name }: { site: Site; name: string }) {
  const u = usesOf(name)
  const said = disclosed(name)
  return (
    <Fold id="mp-us" title={`What ${label(name)} relies on`} sum={u.length ? `${new Set(u.map((e) => e.source)).size} with how each one was checked` : 'Nothing found'}>
      {u.length === 0 ? <p>solgov found no protocol, price source or stablecoin that it relies on.</p> : null}
      {LINK_ORDER.map((t) => [t, u.filter((e) => e.type === t)] as const)
        .filter(([, l]) => l.length)
        .map(([t, l]) => (
          <div key={t} className="sg-day">
            <h3>{LINK_LABEL[t]}</h3>
            <ul className="sg-list two">
              {l.map((e) => (
                <EdgeRow key={e.source} e={e} name={e.source} site={site} />
              ))}
            </ul>
          </div>
        ))}
      {said ? <p className="gap2">{plain(said)}</p> : null}
      <Ended name={name} />
    </Fold>
  )
}

function EdgeRow({ e, name, site, lead }: { e: Edge; name: string; site: Site; lead?: string }) {
  const setup = setupOf(site, name)
  return (
    <li>
      <span className="who">
        <Logo name={name} />
        <Name name={name} />
      </span>
      <span>
        {lead ? `${lead} ` : ''}
        {linkText(e)}
        <span className="psub">
          {setup ? `${setup}. ` : ''}
          {basisText(e)}
        </span>
      </span>
    </li>
  )
}

function ReachList({ site, name }: { site: Site; name: string }) {
  const r = reach(name)
  const top = Math.max(0, ...r.map((x) => x.step))
  return (
    <Fold id="mp-re" title={`Who relies on ${label(name)}`} sum={r.length ? `${r.filter((x) => x.step === 1).length} directly and ${r.length} in all` : 'Nobody found'}>
      <p>{r.length === 0 ? 'solgov found no protocol that relies on it.' : 'The ones that use it directly come first and then the ones that use those.'}</p>
      {Array.from({ length: top }, (_, i) => i + 1).map((s) => {
        const l = r.filter((x) => x.step === s)
        const body = (
          <ul className="sg-list two">
            {l.map((x) => (
              <EdgeRow key={x.name} e={x.from[0]} name={x.name} site={site} lead={s > 1 ? `This is through ${joined(x.from.map((f) => label(f.source)))}.` : undefined} />
            ))}
          </ul>
        )
        return s === 1 ? (
          <div key={s} className="sg-day">
            <h3>{stepText(s)}</h3>
            {body}
          </div>
        ) : (
          <details key={s} className="sg-day">
            <summary>
              {stepText(s)} ({l.length})
            </summary>
            {body}
          </details>
        )
      })}
    </Fold>
  )
}

function Caption({ name, centre, mode, site }: { name: string | null; centre: string | null; mode: Mode; site: Site }) {
  if (!name) return <>{centre ? (mode === 'reach' ? 'Each line runs from a protocol to one that relies on it and you can pick another to move there.' : 'The rings group what it relies on by kind and you can pick one to move there.') : 'Pick a protocol to see how far a change there could travel.'}</>
  const u = usesOf(name).length, b = usersOf(name).length
  const e = centre ? (mode === 'uses' ? usesOf(centre).find((x) => x.source === name) : reach(centre).find((x) => x.name === name)?.from[0]) : null
  const setup = setupSay(site, name)
  return (
    <>
      <strong>{label(name)}{e ? '.' : ''}</strong> {e ? linkText(e) : `relies on ${u || 'none'} and ${b === 1 ? '1 other relies' : `${b || 'no'} others rely`} on it.`}
      {setup ? ` ${setup}` : ''}{site.tvl[name] ? ` It has ${fmtTvl(site.tvl[name])} in TVL.` : ''}
      {name !== centre && isEntity(name) ? <span className="touch"><Link href={mapHref(name)}>Centre on {label(name)}</Link></span> : null}
    </>
  )
}

const PART: Record<Mode, string[]> = {
  reach: ['Itself', '1 step away', '2 steps away', 'Further away'],
  uses: ['Itself', 'What it relies on'],
}

// The TVL of everything in range added up, with a bar for how much sits at each step.
function Worst({ site, name, mode }: { site: Site; name: string; mode: Mode }) {
  const r = inRange(site, name, mode)
  if (!r.total) return null
  const missing = r.names - r.counted
  return (
    <div className="sg-worst">
      <div className="n">
        <h2 className="sg-k">{mode === 'reach' ? 'Worst case by TVL' : 'With what it relies on'}</h2>
        <strong>{fmtTvl(r.total)}</strong>
      </div>
      <div className="p">
        <div className="bar" aria-hidden="true">
          {r.parts.map((x) => (x.tvl ? <i key={x.step} className={`s${x.step}`} style={{ flexGrow: x.tvl }} /> : null))}
        </div>
        <ul>
          {r.parts.map((x) => (
            <li key={x.step}>
              <i className={`s${x.step}`} aria-hidden="true" />
              {PART[mode][x.step]}
              {x.step ? ` (${x.names})` : ''} <b>{fmtTvl(x.tvl)}</b>
            </li>
          ))}
        </ul>
      </div>
      <p className="sg-note">
        {mode === 'reach' ? `This adds up the full TVL of ${label(name)} and everything that relies on it.` : `This adds up the full TVL of ${label(name)} and everything it relies on.`} Only part of each one is usually tied to the others so what's really exposed would be lower.
        {missing ? ` ${missing} of the ${r.names} ${missing === 1 ? 'has' : 'have'} no TVL figure and ${missing === 1 ? "isn't" : "aren't"} counted.` : ''} TVL is {tvlSay(site.tvlSource)}.
      </p>
    </div>
  )
}

function Everything({ site }: { site: Site }) {
  const rows = [...ENTITIES].sort(byLinks)
  const compact = useNarrow(1179)
  const [all, setAll] = useState(false)
  const some = compact && !all
  return (
    <section className="sg-sec" aria-labelledby="mp-al">
      <table className="sg-table maplist">
        <caption>
          <h2 className="sg-h2" id="mp-al">
            The same map as a list
          </h2>
        </caption>
        <thead>
          <tr>
            <th scope="col">Protocol</th>
            <th scope="col">Who can change it</th>
            <th scope="col" className="num">
              Relies on
            </th>
            <th scope="col" className="num">
              Relied on by
            </th>
            <th scope="col" className="num">
              Directly or through others
            </th>
            <th scope="col" className="num">
              Worst case by TVL
            </th>
          </tr>
        </thead>
        <tbody>
          {(some ? rows.slice(0, SOME) : rows).map((n) => (
            <tr key={n}>
              <th scope="row">
                <Link href={mapHref(n)} className="pname">
                  <Logo name={n} />
                  {label(n)}
                </Link>
              </th>
              <td data-l="Who can change it">{setupOf(site, n) ?? 'Not read by solgov'}</td>
              <td className="num" data-l="Relies on">
                {usesOf(n).length}
              </td>
              <td className="num" data-l="Relied on by">
                {usersOf(n).length}
              </td>
              <td className="num" data-l="Directly or through others">
                {reach(n).length}
              </td>
              <td className="num" data-l="Worst case by TVL">
                {fmtTvl(inRange(site, n).total).replace('Not reported', 'N/A')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {some ? <Rest onClick={() => setAll(true)} /> : null}
    </section>
  )
}

export default function MapPage({ site, slug, go }: { site: Site; slug: string | null; go: (path: string) => void }) {
  const centre = slug ? BY_SLUG.get(slug) ?? site.bySlug(slug)?.key ?? null : null
  const [hot, setHot] = useState<string | null>(null)
  const canReach = centre ? usersOf(centre).length > 0 : false
  const canUse = centre ? usesOf(centre).length > 0 : false
  const [want, setWant] = useState<Mode>('reach')
  const mode: Mode = want === 'reach' ? (canReach || !canUse ? 'reach' : 'uses') : canUse || !canReach ? 'uses' : 'reach'
  const p: PView | null = centre && slugOf(centre) ? site.bySlug(slugOf(centre)!) : null
  useEffect(() => {
    document.title = centre ? `${label(centre)} on the map | solgov` : 'Who relies on who | solgov'
  }, [centre])
  const pick = (n: string) => {
    setHot(null)
    if (n !== centre) go(mapHref(n))
  }
  const text = centre ? describe(centre) : null
  const group = p ? groupFor(site, p) : null
  const rings = useMemo(() => (centre ? ringsFor(centre, mode) : OVERVIEW), [centre, mode])
  return (
    <>
      <section className="sg-hero">
        <h1 className="sg-h1 small">Who relies on who</h1>
        <p className="sg-lede">
          Solana protocols use each other's prices, tokens and pools so a problem at one can reach the others.
        </p>
      </section>
      <figure className="sg-fig tight" aria-labelledby="mp-t">
        <div className="top">
          <label className="sg-mappick">
            <span className="sg-k" id="mp-t">
              Centre on
            </span>
            <select value={centre ?? ''} onChange={(e) => go(e.target.value ? mapHref(e.target.value) : '/map')}>
              <option value="">All protocols</option>
              {[...ENTITIES].sort((a, b) => label(a).localeCompare(label(b))).map((n) => (
                <option key={n} value={n}>
                  {label(n)}
                </option>
              ))}
            </select>
          </label>
          {centre ? (
            <div className="sg-mapctl">
              <div className="sg-seg" role="group" aria-label="Direction">
                <button type="button" aria-pressed={mode === 'reach'} disabled={!canReach} onClick={() => setWant('reach')}>
                  Who relies on it
                </button>
                <button type="button" aria-pressed={mode === 'uses'} disabled={!canUse} onClick={() => setWant('uses')}>
                  What it relies on
                </button>
              </div>
              <Link href="/map">All protocols</Link>
            </div>
          ) : null}
        </div>
        <Orbits
          rings={rings}
          rest={OVERVIEW}
          centre={centre}
          lines={edgesFor(centre, mode, hot)}
          hot={hot}
          setHot={setHot}
          nameOf={label}
          onPick={pick}
          canPick={isEntity}
          view={`${centre}-${mode}`}
        />
        <p className="sg-mapline" aria-live="polite">
          {centre && !canReach && !canUse ? `No link with another protocol is recorded for ${label(centre)}.` : <Caption name={hot} centre={centre} mode={mode} site={site} />}
        </p>
        {centre ? <Worst site={site} name={centre} mode={mode} /> : null}
      </figure>
      {centre ? (
        <>
          <section className="sg-sec side" aria-labelledby="mp-ab">
            <h2 className="sg-h2 withlogo" id="mp-ab">
              <Logo name={centre} size={32} />
              {label(centre)}
            </h2>
            <p>{text ? plain(text) : "solgov doesn't have a description for this one."}</p>
            <p className="sg-note gap">
              {p ? (
                <>
                  {sentence(pathOf(p))} {p.tvl ? `It has ${fmtTvl(p.tvl)} in TVL.` : "Its TVL isn't reported."} <Link href={`/p/${p.slug}`}>Open the {p.shortName} page</Link>
                </>
              ) : (
                "solgov doesn't read who can change this one."
              )}
            </p>
          </section>
          {canReach || canUse ? (
            <section className="sg-sec" aria-labelledby="mp-fl">
              <h2 className="sg-h2" id="mp-fl">
                How it connects
              </h2>
              <ConnectionFlow name={centre} site={site} />
            </section>
          ) : null}
          {group ? (
            <section className="sg-sec" aria-labelledby="mp-sh">
              <h2 className="sg-h2" id="mp-sh">
                Signers on more than one multisig
              </h2>
              <SharedWallets site={site} g={group} total={p?.roles.length} />
            </section>
          ) : null}
          <div className="sg-folds">
            <ReachList site={site} name={centre} />
            <UsesList site={site} name={centre} />
          </div>
        </>
      ) : (
        <Everything site={site} />
      )}
      <p className="sg-note gap2" style={{ maxWidth: '60em' }}>
        These were checked on {fmtDate(CONNECTIONS_CHECKED)} against transactions, each protocol's live data or its documents and there can be links solgov hasn't found.{' '}
        <Link href="/drift-2026">See how the Drift exploit of 1 April 2026 spread</Link>.
      </p>
    </>
  )
}
