// The map: every protocol solgov reads, placed on orbits by how many others it is linked to. Centre it on
// one protocol and the same discs move to show who relies on it, step by step, or what it relies on.
import { useEffect, useMemo, useState } from 'react'
import { Orbits } from './Orbits'
import type { Line, Reaction, Ring } from './Orbits'
import { ChainReaction, reactionOf, usePlay } from './ChainReaction'
import { chain } from './chain'
import { CONNECTIONS_CHECKED } from '../data/connections'
import { describe, disclosed, ENTITIES, isEntity, LINK_LABEL, inRange, LINK_ORDER, links, reach, usersOf, usesOf } from './graph'
import type { Edge } from './graph'
import { amountText, byAmount, measured, noAmount, partsText, tied, tokensOf } from './exposure'
import type { Tied } from './exposure'
import { basisText, label, linkText, mapHref, mapSlug, setupOf, setupSay } from './linkText'
import { slugOf, usd } from './model'
import type { PView, Site } from './model'
import { sentence } from './ChangePath'
import { Ended } from './Ended'
import { Fold } from './Fold'
import { Logo } from './Logo'
import { ConnectionFlow } from './Diagrams'
import { SharedWallets } from './Wallets'
import { groupFor } from './shared'
import { fmtDate, fmtDateTime, fmtTvl, joined, plain, tvlSay } from './fmt'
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
  { title: '10 links or more', short: '10 or more', names: mix(ENTITIES.filter((n) => links(n) >= 10)) },
  { title: '3 to 9 links', short: '3 to 9', names: mix(ENTITIES.filter((n) => links(n) >= 3 && links(n) < 10)) },
  { title: 'Up to 2 links', short: 'Up to 2', names: mix(ENTITIES.filter((n) => links(n) < 3)) },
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
  const setup = setupOf(site, name), m = measured(site, e), amount = amountText(m), parts = partsText(m)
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
          {parts ? `${parts} ` : ''}
          {setup ? `${setup}. ` : ''}
          {basisText(e)}
        </span>
      </span>
      <span className={m.state === 'amount' ? 'amt' : 'amt mut'}>{amount}</span>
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
        const l = r.filter((x) => x.step === s).sort((a, b) => byAmount(site, b.from[0]) - byAmount(site, a.from[0]))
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
  if (!name) return <>{centre ? (mode === 'reach' ? 'Each line runs from a protocol to one that relies on it and you can pick another to move there.' : 'The rings group what it relies on by kind and you can pick one to move there.') : 'Pick a protocol to see how far a problem there could travel and play it out one step at a time.'}</>
  const u = usesOf(name).length, b = usersOf(name).length
  const e = centre ? (mode === 'uses' ? usesOf(centre).find((x) => x.source === name) : reach(centre).find((x) => x.name === name)?.from[0]) : null
  const setup = setupSay(site, name), m = e ? measured(site, e) : null
  return (
    <>
      <strong>{label(name)}{e ? '.' : ''}</strong> {e ? linkText(e) : `relies on ${u || 'none'} and ${b === 1 ? '1 other relies' : `${b || 'no'} others rely`} on it.`}
      {m?.state === 'amount' ? ` That's ${amountText(m)!.replace(/^At/, 'at')}.` : ''}{setup ? ` ${setup}` : ''}{site.tvl[name] ? ` It has ${fmtTvl(site.tvl[name])} in TVL.` : ''}
      {name !== centre && isEntity(name) ? <span className="touch"><Link href={mapHref(name)}>Centre on {label(name)}</Link></span> : null}
    </>
  )
}

const PART: Record<Mode, string[]> = {
  reach: ['Itself', '1 step away', '2 steps away', 'Further away'],
  uses: ['Itself', 'What it relies on'],
}

// How the measured amounts are described, by what kinds of link they came from.
const MADE_OF = (name: string, mode: Mode, t: Tied): string => {
  const n = label(name)
  const words = mode === 'reach'
    ? { held: `${n} tokens that other protocols hold`, placed: `the money they've put into ${n}`, behind: `what's built on it` }
    : { held: `the tokens from others that ${n} holds`, placed: `the money it has put into them`, behind: 'everything it has built on them' }
  return joined((['held', 'placed', 'behind'] as const).filter((k) => t.kinds.has(k)).map((k) => words[k]))
}
const NAMED = 5

// What is really tied to it next to the worst case, with what each is made of.
function Money({ site, name, mode }: { site: Site; name: string; mode: Mode }) {
  const t = tied(site, name, mode), r = inRange(site, name, mode)
  if (!t && !r.total) return null
  const missing = r.names - r.counted, rest = t?.by.slice(NAMED) ?? []
  return (
    <div className={t ? 'sg-worth' : 'sg-worth one'}>
      {t ? (
        <div className="now">
          <h2 className="sg-k">Measured now</h2>
          <strong>{t.least ? 'At least ' : ''}{usd(t.total)}</strong>
          <ul>
            {t.by.slice(0, NAMED).map((x) => <li key={x.name}><Logo name={x.name} size={20} />{label(x.name)} <b>{usd(x.all)}</b></li>)}
            {rest.length ? <li><span className="gapx" />{rest.length} more <b>{usd(rest.reduce((n, x) => n + x.all, 0))}</b></li> : null}
          </ul>
          <p className="sg-note">
            This is {MADE_OF(name, mode, t)} and it was read on {fmtDateTime(t.readAt)}.{t.unread ? ` ${t.unread} more ${t.unread === 1 ? "link couldn't" : "links couldn't"} be measured so the real figure can be higher.` : ''}{t.twice ? ' Some of it counts towards two of them and the total only adds it once.' : ''} Prices and swaps hold no money so they aren't counted.
          </p>
        </div>
      ) : null}
      {r.total ? (
        <div className="most">
          <h2 className="sg-k">{mode === 'reach' ? 'Worst case by TVL' : 'With what it relies on'}</h2>
          <strong>{fmtTvl(r.total)}</strong>
          <ul>
            {r.parts.map((x) => <li key={x.step}>{PART[mode][x.step]}{x.step ? ` (${x.names})` : ''} <b>{fmtTvl(x.tvl)}</b></li>)}
          </ul>
          <p className="sg-note">
            {mode === 'reach' ? `This adds up the full TVL of ${label(name)} and everything that relies on it.` : `This adds up the full TVL of ${label(name)} and everything it relies on.`} Only part of each one is usually tied to the others so what's really exposed would be lower.
            {missing ? ` ${missing} of the ${r.names} ${missing === 1 ? 'has' : 'have'} no TVL figure and ${missing === 1 ? "isn't" : "aren't"} counted.` : ''} TVL is {tvlSay(site.tvlSource)}.
          </p>
        </div>
      ) : null}
    </div>
  )
}

// Where a protocol's own token sits, with whatever could not be placed left as one line.
function Tokens({ site, name }: { site: Site; name: string }) {
  const list = tokensOf(site, name)
  if (!list.length) return null
  const total = list.reduce((n, t) => n + t.supplyUsd, 0)
  return (
    <Fold id="mp-to" title={`Where ${joined(list.map((t) => t.symbol))} ${list.length === 1 ? 'is' : 'are'} held`} sum={`${usd(total)} in all`}>
      {list.map((t) => {
        const rows = t.places.filter((p) => p.usd >= t.supplyUsd / 1000), named = rows.reduce((n, p) => n + p.usd, 0), rest = Math.max(0, t.supplyUsd - named)
        return (
          <table key={t.symbol} className="sg-table places">
            <caption>
              <h3 className="sg-h3">{usd(t.supplyUsd)} of {t.symbol}</h3>
            </caption>
            <thead>
              <tr><th scope="col">Where</th><th scope="col" className="num">Amount</th><th scope="col" className="num">Share</th></tr>
            </thead>
            <tbody>
              {[...rows, ...(rest ? [{ name: '', kind: 'other' as const, usd: rest }] : [])].map((p) => (
                <tr key={p.name || 'rest'}>
                  <th scope="row">
                    <span className="who">{p.kind === 'protocol' || slugOf(p.name) ? <><Logo name={p.name} /><Name name={p.name} /></> : p.kind === 'bridge' ? p.name : 'Wallets and places solgov has not named'}</span>
                    {p.kind === 'bridge' ? <span className="psub">Locked here while a copy is used on another chain</span> : null}
                  </th>
                  <td className="num">{usd(p.usd)}</td>
                  <td className="num share"><i aria-hidden="true" style={{ width: `${Math.min(100, (p.usd / t.supplyUsd) * 100)}%` }} />{((p.usd / t.supplyUsd) * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      })}
      <p className="sg-note">The lending protocols are read in full. Pools and bridges come from the 20 largest accounts of each token so smaller ones fall into the last line.</p>
    </Fold>
  )
}

type Order = 'links' | 'now' | 'worst'
const ORDERS: [Order, string][] = [['links', 'Links'], ['now', 'Measured now'], ['worst', 'Worst case']]

function Everything({ site }: { site: Site }) {
  const [order, setOrder] = useState<Order>('links')
  const now = useMemo(() => new Map(ENTITIES.map((n) => [n, tied(site, n)])), [site])
  const worst = useMemo(() => new Map(ENTITIES.map((n) => [n, inRange(site, n).total])), [site])
  const by = (n: string) => (order === 'now' ? now.get(n)?.total ?? 0 : worst.get(n) ?? 0)
  const rows = [...ENTITIES].sort((a, b) => (order === 'links' ? 0 : by(b) - by(a)) || byLinks(a, b))
  const amounts = [...now.values()].some(Boolean)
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
          <div className="sg-seg" role="group" aria-label="Order by">
            {ORDERS.filter(([k]) => k !== 'now' || amounts).map(([k, t]) => (
              <button key={k} type="button" aria-pressed={order === k} onClick={() => setOrder(k)}>{t}</button>
            ))}
          </div>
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
            {amounts ? <th scope="col" className="num">Measured now</th> : null}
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
              {amounts ? <td className="num" data-l="Measured now">{now.get(n) ? usd(now.get(n)!.total) : noAmount(site, n)}</td> : null}
              <td className="num" data-l="Worst case by TVL">
                {fmtTvl(worst.get(n) ?? 0).replace('Not reported', 'N/A')}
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
  const [lost, setLost] = useState(1)
  const waves = useMemo(() => (centre && mode === 'reach' && canReach ? chain(site, centre, lost) : []), [site, centre, mode, canReach, lost])
  const play = usePlay(centre && waves.length ? centre : null, waves)
  const reaction = useMemo<Reaction | null>(() => (centre && play.on ? reactionOf(centre, play, waves, lost) : null), [centre, play, waves, lost])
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
          lines={edgesFor(centre, mode, reaction ? null : hot)}
          reaction={reaction}
          hot={hot}
          setHot={setHot}
          nameOf={label}
          onPick={pick}
          canPick={isEntity}
          view={`${centre}-${mode}`}
        />
        {centre && mode === 'reach' && canReach ? <ChainReaction site={site} name={centre} play={play} waves={waves} lost={lost} lose={setLost} /> : null}
        {play.on ? null : <p className="sg-mapline" aria-live="polite">
          {centre && !canReach && !canUse ? `No link with another protocol is recorded for ${label(centre)}.` : <Caption name={hot} centre={centre} mode={mode} site={site} />}
        </p>}
        {centre && !play.on ? <Money site={site} name={centre} mode={mode} /> : null}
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
            <Tokens site={site} name={centre} />
          </div>
        </>
      ) : (
        <Everything site={site} />
      )}
      <p className="sg-note gap2" style={{ maxWidth: '60em' }}>
        The links were last checked in full on {fmtDate(CONNECTIONS_CHECKED)} against transactions, each protocol's live data or its documents and there can be some solgov hasn't found.{' '}
        <Link href="/charts/money">See where the money sits</Link> or <Link href="/drift-2026">see how the Drift exploit of 1 April 2026 spread</Link>.
      </p>
    </>
  )
}
