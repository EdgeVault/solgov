// Where the money sits: every measured amount between protocols in one drawing, who the most money depends on,
// how much of each token is in one place and what the team multisigs hold.
import { useMemo, useState } from 'react'
import { Bands } from './Bands'
import type { Band, Side } from './Bands'
import { Stats } from './Chart'
import { Blocks, PHONE, Small, Tiles } from './Tiles'
import type { Tile, TileGroup } from './Tiles'
import { exposureOf, tied } from './exposure'
import type { Tied } from './exposure'
import { fmtDateTime, fmtTvl, plural } from './fmt'
import { ENTITIES, inRange, isEntity, reach } from './graph'
import { Fold } from './Fold'
import { label, mapHref } from './linkText'
import { Logo } from './Logo'
import { apart, moneySay, tokensIn, usd } from './model'
import type { MultisigView, PView, Site } from './model'
import { Link, Scroll, useNarrow } from './ui'

const LEFT = 10, RIGHT = 8
const playHref = (n: string) => `${mapHref(n)}?play`
const pct = (n: number) => (n >= 0.0995 ? `${Math.round(n * 100)}%` : `${(n * 100).toFixed(1)}%`)

// What a protocol has placed in a bridge is its own token locked there, so the bridge is where it sits.
const BRIDGES = new Set(['Chainlink CCIP', 'Wormhole'])

// Tokens and deposits only. A staked token that already sits inside the pool behind it is left out of that pool.
function bandsOf(site: Site): { bands: Band[]; total: number } {
  const x = exposureOf(site)
  if (!x) return { bands: [], total: 0 }
  const all = Object.entries(x.links).flatMap(([to, l]) => Object.entries(l).filter(([, v]) => v.kind !== 'behind').map(([from, v]) => ({ ...(v.kind === 'placed' && BRIDGES.has(from) ? { from: to, to: from } : { from, to }), usd: v.usd - (v.overlap ?? 0) }))).filter((b) => b.usd >= 1)
  const biggest = (k: 'from' | 'to', n: number) => {
    const m = new Map<string, number>()
    for (const b of all) m.set(b[k], (m.get(b[k]) ?? 0) + b.usd)
    const s = [...m].sort((a, b) => b[1] - a[1]).map(([name]) => name)
    return { keep: new Set(s.length > n + 1 ? s.slice(0, n) : s), rest: `${Math.max(0, s.length - n)} others` }
  }
  const f = biggest('from', LEFT), t = biggest('to', RIGHT), sum = new Map<string, Band>()
  for (const b of all) {
    const from = f.keep.has(b.from) ? b.from : f.rest, to = t.keep.has(b.to) ? b.to : t.rest, k = `${from}>${to}`
    sum.set(k, { from, to, usd: (sum.get(k)?.usd ?? 0) + b.usd })
  }
  return { bands: [...sum.values()], total: all.reduce((n, b) => n + b.usd, 0) }
}

const isRest = (n: string) => /^\d+ others$/.test(n)

function Between({ site }: { site: Site }) {
  const { bands, total } = useMemo(() => bandsOf(site), [site])
  const [hot, setHot] = useState<Side | null>(null)
  const mine = hot ? bands.filter((b) => b[hot.side] === hot.name).sort((a, b) => b.usd - a.usd) : [], sum = mine.reduce((n, b) => n + b.usd, 0)
  const other = hot?.side === 'from' ? 'to' : 'from', name = (n: string) => (isRest(n) ? n : label(n))
  return (
    <figure className="sg-fig tight" aria-labelledby="mo-be">
      <div className="top">
        <h2 className="sg-k" id="mo-be">{usd(total)} of tokens and deposits sit inside other protocols</h2>
        <span className="sg-note">Whose tokens on the left and where they sit on the right</span>
      </div>
      <Bands bands={bands} hot={hot} setHot={setHot} nameOf={name} money={usd} />
      <p className="sg-mapline" aria-live="polite">
        {hot && mine.length ? (
          <>
            <strong>{name(hot.name)}</strong> {hot.side === 'from' ? `${isRest(hot.name) ? 'have' : 'has'} ${usd(sum)} in other protocols and ${mine.length === 1 ? 'all' : pct(mine[0].usd / sum)} of it is in ${name(mine[0][other])}.` : `${isRest(hot.name) ? 'hold' : 'holds'} ${usd(sum)} from other protocols and ${mine.length === 1 ? 'all' : pct(mine[0].usd / sum)} of it comes from ${name(mine[0][other])}.`}
            {isRest(hot.name) ? null : <span className="touch"><Link href={mapHref(hot.name)}>See it on the map</Link></span>}
          </>
        ) : 'Each band is as wide as the money in it and you can pick a name to follow it.'}
      </p>
    </figure>
  )
}

// "62% is in Jupiter Lend", or "92% is Jito" where the whole protocol is built on it.
function biggestSay(site: Site, n: string, t: Tied): string {
  const top = t.by[0], where = `${exposureOf(site)?.links[top.name]?.[n]?.kind === 'behind' ? '' : 'in '}${label(top.name)}`
  return t.by.length === 1 ? `All of it is ${where}` : `${pct(top.usd / t.by.reduce((s, b) => s + b.usd, 0))} is ${where}`
}

const TONES = ['Under half', 'Half to three quarters', 'Over three quarters']
const HALF = 0.5, MOST = 0.75

// Every protocol others have money in, as a market map.
function Index({ site }: { site: Site }) {
  const [hot, setHot] = useState<string | null>(null)
  const [by, setBy] = useState<'now' | 'worst'>('now')
  const narrow = useNarrow(860), phone = useNarrow(PHONE)
  const rows = useMemo(() => [...new Set([...ENTITIES, ...Object.values(exposureOf(site)?.links ?? {}).flatMap((l) => Object.keys(l))])].flatMap((n) => {
    const t = tied(site, n)
    return t ? [{ n, t, top: t.by[0].usd / t.by.reduce((s, b) => s + b.usd, 0), worst: inRange(site, n).total }] : []
  }).sort((a, b) => b.t.total - a.t.total), [site])
  const size = (r: (typeof rows)[number]) => (by === 'now' ? r.t.total : r.worst)
  const order = [...rows].sort((a, b) => size(b) - size(a)), all = rows.reduce((n, r) => n + size(r), 0), large = order.filter((r) => size(r) >= all / 500), drawn = phone ? large.slice(0, 9) : large
  const at = rows.find((r) => r.n === hot)
  return (
    <section className="sg-sec" aria-labelledby="mo-in">
      <h2 className="sg-h2" id="mo-in">Who the most money depends on</h2>
      <p>{phone ? 'The largest come first and you can tap one to play out what an exploit there would touch.' : 'The bigger the block the more depends on it. Pick one to play out what an exploit there would touch.'}</p>
      <figure className="sg-fig tight" aria-label="Money tied to each protocol">
        <div className="top">
          <div className="sg-seg" role="group" aria-label="Size by">
            <button type="button" aria-pressed={by === 'now'} onClick={() => setBy('now')}>Measured now</button>
            <button type="button" aria-pressed={by === 'worst'} onClick={() => setBy('worst')}>Worst case by TVL</button>
          </div>
          <span className="sg-note">{by === 'now' ? `${phone ? 'W' : 'Sized by w'}hat other protocols have tied to it` : `${phone ? 'I' : 'Sized by i'}ts TVL and that of everything relying on it`}</span>
        </div>
        <div className="body">
          <Blocks
            w={narrow ? 580 : 1102} h={narrow ? 420 : 460} hot={hot} setHot={setHot}
            tiles={drawn.map(({ n, t, top, worst }) => ({ key: n, logo: n, name: label(n), sub: biggestSay(site, n, t), href: isEntity(n) ? playHref(n) : undefined, usd: by === 'now' ? t.total : worst, tone: top > MOST ? 2 : top >= HALF ? 1 : 0 }))}
          />
        </div>
        <p className="sg-mapline" aria-live="polite">
          {at ? (
            <>
              <strong>{label(at.n)}</strong> has {at.t.least ? 'at least ' : ''}{usd(at.t.total)} tied to it and {biggestSay(site, at.n, at.t).replace(/^All/, 'all')}. The worst case by TVL is {fmtTvl(at.worst)}.
              {isEntity(at.n) ? <span className="touch"><Link href={playHref(at.n)}>Play the chain reaction</Link></span> : null}
            </>
          ) : phone ? `The other ${rows.length - drawn.length} are in the exact figures below.` : 'Pick a block to see where most of that money is and what the worst case would be.'}
        </p>
        <ul className="sg-tones foot"><li>How much is in one place</li>{TONES.map((t, i) => <li key={t}><i className={`t${i}`} aria-hidden="true" />{t}</li>)}</ul>
      </figure>
      <div className="sg-folds">
        <Fold id="mo-ex" title="The exact figures" sum={plural(rows.length, 'protocol')}>
          <Scroll label="Money tied to each protocol">
            <table className="sg-table money">
              <thead><tr><th scope="col">Protocol</th><th scope="col" className="num">Measured now</th><th scope="col">Where most of it is</th><th scope="col" className="num">Can be reached</th><th scope="col" className="num">Worst case by TVL</th></tr></thead>
              <tbody>
                {rows.map(({ n, t, worst }) => (
                  <tr key={n}>
                    <th scope="row">{isEntity(n) ? <Link href={mapHref(n)} className="pname"><Logo name={n} />{label(n)}</Link> : <span className="pname"><Logo name={n} />{label(n)}</span>}</th>
                    <td className="num">{t.least ? 'At least ' : ''}{usd(t.total)}</td><td>{biggestSay(site, n, t)}</td><td className="num">{reach(n).length}</td><td className="num">{fmtTvl(worst)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
          <p className="sg-note gap">One dollar can count for two protocols when a token relies on both, so these shouldn't be added together. Protocols that only share prices or swaps have no money to measure and aren't listed.</p>
        </Fold>
      </div>
    </section>
  )
}

const PLACES = 4
function Tokens({ site }: { site: Site }) {
  const [hot, setHot] = useState<string | null>(null)
  const narrow = useNarrow(860), phone = useNarrow(PHONE)
  const rows = useMemo(() => (exposureOf(site)?.tokens ?? []).filter((t) => t.places.length && t.supplyUsd > 0).map((t) => ({ t, by: [...t.places].sort((a, b) => b.usd - a.usd) })).sort((a, b) => b.t.supplyUsd - a.t.supplyUsd), [site])
  const all = rows.reduce((n, r) => n + r.t.supplyUsd, 0), drawn = rows.filter((r) => r.t.supplyUsd >= all / 50), small = rows.slice(drawn.length)
  const place = (p: { name: string; kind: string }) => (p.kind === 'bridge' ? p.name : label(p.name))
  const tile = ({ t, by }: (typeof rows)[number]): Tile => {
    const top = by.filter((p, i) => !i || p.usd >= t.supplyUsd / 50).slice(0, PLACES), left = t.supplyUsd - top.reduce((n, p) => n + p.usd, 0)
    return {
      key: t.symbol, logo: t.source, name: t.symbol, sub: label(t.source), whole: `${pct(by[0].usd / t.supplyUsd)} is in ${place(by[0])}`, href: mapHref(t.source), usd: t.supplyUsd,
      parts: [...top.map((p) => ({ name: place(p), usd: p.usd, note: pct(p.usd / t.supplyUsd) })), ...(left > t.supplyUsd / 100 ? [{ name: 'Elsewhere', usd: left, note: pct(left / t.supplyUsd), empty: true }] : [])],
    }
  }
  const at = rows.find((r) => r.t.symbol === hot)
  return (
    <section className="sg-sec" aria-labelledby="mo-to">
      <h2 className="sg-h2" id="mo-to">Where each token sits</h2>
      <p>The more of a token that sits in one protocol, the more that protocol has riding on it.</p>
      <figure className="sg-fig tight" aria-label="Where each token sits">
        <div className="top">
          <span className="sg-k">{plural(rows.length, 'token')} worth {usd(all)}</span>
          <span className="sg-note">{phone ? 'All there is of each token and where most of it sits' : 'Each block is all there is of a token and is split by where it sits'}</span>
        </div>
        <div className="body">
          <Blocks tiles={drawn.map(tile)} w={narrow ? 580 : 1102} h={narrow ? 720 : 620} hot={hot} setHot={setHot} />
          {small.length ? <Small list={small.map((r) => ({ ...tile(r), sub: `${pct(r.by[0].usd / r.t.supplyUsd)} is in ${place(r.by[0])}` }))} hot={hot} setHot={setHot} /> : null}
        </div>
        <p className="sg-mapline" aria-live="polite">
          {at ? (
            <>
              <strong>{at.t.symbol}</strong> comes from {label(at.t.source)} and {pct(at.by[0].usd / at.t.supplyUsd)} of it is {at.by[0].kind === 'bridge' ? `locked in the ${at.by[0].name.replace(/ bridge$/, '')} bridge while a copy is used on another chain` : `in ${label(at.by[0].name)}`}. All of it is worth {usd(at.t.supplyUsd)}.
              <span className="touch"><Link href={mapHref(at.t.source)}>See it on the map</Link></span>
            </>
          ) : phone ? 'The rest of each one is spread across other protocols and wallets.' : 'Elsewhere means wallets and places solgov has not named. Pick a block to read more.'}
        </p>
      </figure>
    </section>
  )
}

interface Held { p: PView; m: MultisigView; usd: number }
const BIG = 0.1, LISTED = 4 // of everything held to be drawn as a block, and how many of the smaller ones are named

function Treasuries({ site }: { site: Site }) {
  const [hot, setHot] = useState<string | null>(null), phone = useNarrow(PHONE)
  const list = useMemo(() => {
    const seen = new Set<string>(), out: Held[] = []
    for (const p of site.list) for (const m of p.multisigs) {
      if (!m.address || !m.money || seen.has(m.address)) continue
      seen.add(m.address)
      out.push({ p, m, usd: m.money.usd })
    }
    return out.sort((a, b) => b.usd - a.usd)
  }, [site])
  const sum = (l: Held[]) => l.reduce((n, h) => n + h.usd, 0), total = sum(list)
  if (!total) return null
  const v4 = (h: Held) => h.m.path.version === 'Squads V4'
  const group = (key: string, title: string, l: Held[]): TileGroup | null => {
    if (sum(l) < 1) return null
    const large = l.filter((h) => h.usd >= total * BIG), big = large.length ? large : l.slice(0, 1), after = l.filter((h) => h.usd >= 1 && !big.includes(h)), listed = after.filter((h) => h.usd >= 1000).slice(0, LISTED), rest = l.filter((h) => !big.includes(h) && !listed.includes(h))
    const one = (h: Held) => ({ key: h.m.address!, logo: h.p.key, name: h.p.shortName, sub: h.m.name, href: href(h), usd: h.usd })
    return {
      key, title, usd: sum(l), note: plural(l.length, 'multisig'),
      tiles: big.map((h) => {
        const top = tokensIn(h.m.money!).filter(([, v]) => v >= h.usd / 50).slice(0, 5).map(([name, v]) => ({ name, usd: v })), left = h.usd - top.reduce((n, x) => n + x.usd, 0)
        return { ...one(h), parts: left >= h.usd / 100 ? [...top, { name: 'Other', usd: left }] : top }
      }),
      small: listed.map(one), rest: rest.length ? `The other ${rest.length} hold ${sum(rest) < 1 ? 'nothing' : usd(sum(rest))}${sum(rest) < 1 ? '' : ' between them'}.` : null,
    }
  }
  const href = (h: Held) => `/p/${h.p.slug}${h.m.main ? '' : `?multisig=${h.m.id}`}`
  const groups = [
    group('none', 'No timelock set', list.filter((h) => v4(h) && !((h.m.path.timelockSeconds ?? 0) > 0))),
    group('wait', 'Behind a timelock', list.filter((h) => v4(h) && (h.m.path.timelockSeconds ?? 0) > 0)),
    group('older', 'Older versions without timelocks', list.filter((h) => !v4(h))),
  ].filter((g): g is TileGroup => !!g).sort((a, b) => b.usd - a.usd)
  const at = list.find((h) => h.m.address === hot)
  return (
    <section className="sg-sec" aria-labelledby="mo-te">
      <h2 className="sg-h2" id="mo-te">What the team multisigs hold</h2>
      <p>A multisig that controls code can be almost empty while another one on the same team holds the treasury, so each one is read on its own.</p>
      <figure className="sg-fig tight" aria-labelledby="mo-ti">
        <div className="top">
          <h3 className="sg-k" id="mo-ti">{usd(total)} in {plural(list.length, 'multisig')}</h3>
          <span className="sg-note">{phone ? 'The largest ones and what is in them' : 'Each block is as big as the money in it and split by token'}</span>
        </div>
        <div className="body"><Tiles groups={groups} hot={hot} setHot={setHot} label="Money held by each team multisig" /></div>
        <p className="sg-mapline" aria-live="polite">
          {at ? (
            <>
              <strong>{at.p.shortName}, {at.m.name}.</strong> {at.m.path.threshold ? `${at.m.path.threshold} of ${at.m.path.voters} have to approve${(at.m.path.timelockSeconds ?? 0) > 0 ? ` and then it waits ${at.m.path.timelockText}` : ''}. ` : ''}{moneySay(at.m.money!)} {apart(at.m, at.p.multisigs) ?? ''}
              <span className="touch"><Link href={href(at)}>Open its page</Link></span>
            </>
          ) : phone ? 'Tap one to see who approves and everything in it.' : 'Pick a block to see who approves and what is in it.'}
        </p>
      </figure>
      <p className="sg-note gap">These are the balances of the multisigs solgov reads and a team can hold more elsewhere. A token's price can move a lot when a large amount is sold, so a treasury in its own token can be worth less than this. The balances were read on {fmtDateTime(list.map((h) => h.m.money!.readAt).sort()[0])}.</p>
    </section>
  )
}

// The figures to read first.
function Lead({ site }: { site: Site }) {
  const { bands, total } = useMemo(() => bandsOf(site), [site])
  const held = new Map<string, number>()
  for (const b of bands) if (!isRest(b.to)) held.set(b.to, (held.get(b.to) ?? 0) + b.usd)
  const [a, b] = [...held].sort((p, q) => q[1] - p[1])
  const seen = new Map(site.list.flatMap((p) => p.multisigs.flatMap((m) => (m.address && m.money ? [[m.address, m.money.usd] as const] : []))))
  const top = ENTITIES.map((n) => ({ n, t: tied(site, n)?.total ?? 0 })).sort((p, q) => q.t - p.t)[0]
  if (!a || !b) return null
  return (
    <Stats
      items={[
        ['In other protocols', usd(total), 'Tokens and deposits from one that sit in another'],
        ['In the two largest', pct((a[1] + b[1]) / total), `${label(a[0])} and ${label(b[0])} hold it`],
        ['Most tied to one', usd(top.t), label(top.n)],
        ['In team multisigs', usd([...seen.values()].reduce((n, v) => n + v, 0)), `Across ${seen.size} of them`],
      ]}
    />
  )
}

export default function Money({ site }: { site: Site }) {
  const x = exposureOf(site)
  return (
    <>
      <section className="sg-hero">
        <h1 className="sg-h1 small">Where the money sits</h1>
        <p className="sg-lede">See how much of each protocol's tokens and deposits sit inside another, how much depends on each one and what the teams' own multisigs hold. Dollars that companies and other chains issue here have <Link href="/outside">their own page</Link>.</p>
      </section>
      {x ? <><Lead site={site} /><Between site={site} /><Index site={site} /><Tokens site={site} /></> : <p className="sg-note gap2">The measured amounts haven't come through yet.</p>}
      <Treasuries site={site} />
      {x ? <p className="sg-note gap2" style={{ maxWidth: '60em' }}>The amounts between protocols were read from their accounts on {fmtDateTime(x.scannedAt)} and are read again every 6 hours. Some links can't be measured yet so the real totals can be higher.</p> : null}
    </>
  )
}
