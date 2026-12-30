// Money on Solana that comes from outside it: the companies and bridges behind the tokens people hold, who can
// create, freeze or take back each one, and what the largest exchanges keep here.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { OUTSIDE, SHARES } from '../data/issuers'
import type { OutsideFacts } from '../data/issuers'
import SNAPSHOT from '../data/issuers-snapshot.json'
import { keySay, oneKey, onExchanges, sharedKeys } from '../lib/issuers'
import type { IssuedToken, Key, LiveIssuers } from '../lib/issuers'
import { Stats } from './Chart'
import { Flow } from './Flow'
import type { FlowCol, FlowLink } from './Flow'
import { fmtDate, fmtDateTime, joined, plural } from './fmt'
import { useRows } from './Grow'
import { Logo } from './Logo'
import { returned, slugOf, usd } from './model'
import type { ExploitView, Site } from './model'
import { Blocks, PHONE, Small } from './Tiles'
import type { Tile } from './Tiles'
import { Brief, explorer, Link, LIST_NAV, Rest, RowPlus, Scroll, SOME, SubNav, useNarrow } from './ui'

type Row = { t: IssuedToken; f: OutsideFacts; usd: number }
const pct = (n: number) => (n >= 0.995 ? 'Almost all' : n >= 0.0995 ? `${Math.round(n * 100)}%` : `${(n * 100).toFixed(1)}%`)
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0)
const lower = (t: string) => (/^(Brazilian|Tether|Zcash) /.test(t) ? t : t.replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase()))

function KeyCell({ k, none }: { k: Key | null; none?: string }) {
  const { v, s } = keySay(k, none)
  return <>{v}{s ? <span className="psub">{s}</span> : null}</>
}

const HOMES: Record<OutsideFacts['home'], string> = { company: 'Held by a company', chain: 'On another chain' }

function Tokens({ s, rows }: { s: LiveIssuers; rows: Row[] }) {
  const [hot, setHot] = useState<string | null>(null)
  const narrow = useNarrow(860), phone = useNarrow(PHONE)
  const all = sum(rows.map((r) => r.usd)), drawn = rows.filter((r) => r.usd >= all / 150).slice(0, phone ? 9 : undefined), small = rows.filter((r) => !drawn.includes(r))
  const tile = ({ t, f, usd: n }: Row): Tile => {
    const at = onExchanges(s, t.symbol).filter((e) => e.usd >= n / 50).slice(0, 3), left = n - sum(at.map((e) => e.usd)), top = at[0]
    return {
      key: t.symbol, logo: t.symbol, name: t.symbol, sub: f.by, usd: n, tone: f.home === 'chain' ? 2 : 1,
      ...(top && top.usd >= n / 10 ? { whole: `${pct(top.usd / n)} is at ${top.name}` } : {}),
      ...(top && top.usd >= n / 4 ? { parts: [...at.map((e) => ({ name: e.name, usd: e.usd, note: pct(e.usd / n) })), { name: 'Elsewhere', usd: left, note: pct(left / n), empty: true }] } : {}),
    }
  }
  const at = rows.find((r) => r.t.symbol === hot), held = at ? onExchanges(s, at.t.symbol)[0] : undefined
  return (
    <figure className="sg-fig tight" aria-labelledby="ou-bl">
      <div className="top">
        <h2 className="sg-k" id="ou-bl">{usd(all)} in {plural(rows.length, 'token')} from outside Solana</h2>
        <span className="sg-note">{phone ? 'The largest ones and who issues them' : 'Each block is as big as the amount on Solana'}</span>
      </div>
      <div className="body">
        <Blocks tiles={drawn.map(tile)} w={narrow ? 580 : 1102} h={narrow ? 620 : 520} hot={hot} setHot={setHot} />
        {small.length && !phone ? <Small list={small.map(tile)} hot={hot} setHot={setHot} /> : null}
      </div>
      <p className="sg-mapline" aria-live="polite">
        {at ? (
          <>
            <strong>{at.t.symbol}</strong> comes from {at.f.by} and what stands behind it is {lower(at.f.behind)}. {held && held.usd >= at.usd / 50 ? `At least ${pct(held.usd / at.usd).toLowerCase()} of what is on Solana sits in ${held.name}'s wallets.` : ''}
          </>
        ) : phone ? `The other ${small.length} are in the list below.` : 'Pick a block to see who issues it and what stands behind it.'}
      </p>
      <ul className="sg-tones foot"><li>What stands behind it</li><li><i className="t1" aria-hidden="true" />{HOMES.company}</li><li><i className="t2" aria-hidden="true" />{HOMES.chain}</li></ul>
    </figure>
  )
}

const names = (rows: Row[], f: (r: Row) => boolean) => rows.filter(f).slice(0, 5).map((r) => ({ id: r.t.symbol, name: r.t.symbol, logo: r.t.symbol, say: <><strong>{r.t.symbol}</strong> comes from {r.f.by}. {r.f.how}</> }))

function Routes({ rows, s }: { rows: Row[]; s: LiveIssuers }) {
  const c = s.circle
  const cols: FlowCol[] = [
    { title: 'What stands behind it', boxes: [
      { id: 'co', title: 'A company off-chain', sub: 'Cash, US debt, gold or bitcoin', say: "The dollars themselves sit in banks and funds or with a custodian, so nothing on Solana can show them and holders rely on the company's reports." },
      { id: 'ch', title: 'Another blockchain', sub: 'Mostly Ethereum', say: 'The original token or what backs it sits on another chain, so a problem there or on the bridge can reach people holding the copy on Solana.' },
    ] },
    { title: 'How it gets here', boxes: [
      { id: 'made', title: 'Made here by the issuer', items: names(rows, (r) => r.f.home === 'company'), say: 'The company creates and destroys the token directly on Solana, so no bridge holds the money.' },
      { id: 'moved', title: 'Destroyed there and made here', sub: "Circle's own bridge", logo: 'USDC', say: c ? `USDC moves between chains by being destroyed on one and made again on the other. ${c.checks.m} of ${c.checks.n} Circle signers approve each message and one transfer can carry up to ${usd(c.perTransfer)}.` : 'USDC moves between chains by being destroyed on one and made again on the other.' },
      { id: 'locked', title: 'Copied by a bridge', items: names(rows, (r) => r.f.home === 'chain'), say: 'The original stays on its own chain and a bridge program makes the copy used on Solana.' },
    ] },
    { title: 'What holders rely on', boxes: [
      { id: 'keys', title: 'The company and its keys', say: 'The company has to hold what it says it holds and keep the keys that create the token safe.' },
      { id: 'both', title: 'The bridge and the other chain', say: 'Both have to work as expected for the copy on Solana to be worth the same as the original.' },
    ] },
  ]
  const links: FlowLink[] = [{ a: 'co', b: 'made' }, { a: 'co', b: 'moved' }, { a: 'ch', b: 'locked' }, { a: 'made', b: 'keys' }, { a: 'moved', b: 'keys' }, { a: 'locked', b: 'both' }]
  return (
    <section className="sg-sec" aria-labelledby="ou-ro">
      <h2 className="sg-h2" id="ou-ro">How the money gets here</h2>
      <p>A dollar token on Solana always points at something held somewhere else, and where that is decides what could go wrong.</p>
      <Flow cols={cols} links={links} label="How money from outside reaches Solana" say="Pick a box to follow it from what stands behind a token to what its holders rely on." />
    </section>
  )
}

function Table({ s, rows }: { s: LiveIssuers; rows: Row[] }) {
  const compact = useNarrow(1023), phone = useNarrow(PHONE)
  const { toggle, state } = useRows()
  const [all, setAll] = useState(false)
  const list = compact && !all ? rows.slice(0, SOME) : rows
  const where = (r: Row) => {
    const at = onExchanges(s, r.t.symbol).filter((e) => e.usd >= r.usd / 50).slice(0, 3)
    return at.length ? joined(at.map((e) => `${pct(e.usd / r.usd)} at ${e.name}`)) : null
  }
  const facts = (r: Row): [React.ReactNode, React.ReactNode][] => {
    const held = where(r), via = r.f.bridge ? slugOf(r.f.bridge) : null
    const keys: [string, Key | null][] = [['Create more', r.t.create], ['Freeze a balance', r.t.freeze], ['Take tokens back', r.t.takeBack], ['Pause all transfers', r.t.pause]]
    const say = (k: Key | null) => { const x = keySay(k); return `${x.v}${x.s ? `, ${x.s}` : ''}` }
    return [
      ['Issued by', r.f.by], ['What stands behind it', r.f.behind],
      ...(r.t.everywhere ? [['On Solana', `${pct(r.usd / r.t.everywhere)} of ${usd(r.t.everywhere)} on every chain`] as [string, string]] : []),
      ...(held ? [['In exchange wallets', held] as [string, string]] : []),
      ...keys.map(([l, k]): [React.ReactNode, React.ReactNode] => [l, k ? <a href={explorer(k.address)}>{say(k)}</a> : 'Nobody']),
      ...(r.t.paused ? [['Right now', 'Transfers are paused'] as [string, string]] : []),
      ...(via ? [['Bridge', <Link href={`/p/${via}`}>{r.f.bridge}</Link>] as [string, React.ReactNode]] : []),
    ]
  }
  return (
    <section className="sg-sec" aria-labelledby="ou-ta">
      <table className={compact ? 'sg-table home short out' : 'sg-table home out'}>
        <caption>
          <h2 className="sg-h2" id="ou-ta">Who controls each token</h2>
          <p className="ink2">{phone ? 'Tap a row to see who can create, freeze or take back the token.' : 'Select a row for what stands behind the token and how it reaches Solana.'} One key means a single ordinary key, and how it is stored or shared inside a company isn't visible on-chain.</p>
        </caption>
        <thead>
          <tr>
            <th scope="col">Token</th><th scope="col" className="num">On Solana</th><th scope="col">Create more</th><th scope="col">Freeze a balance</th><th scope="col">Take tokens back</th><th scope="col">Pause all transfers</th>
            <th scope="col" className="c-pm"><span className="vh">Quick view</span></th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => {
            const st = state(r.t.symbol), on = st === 'open', id = `o-${r.t.symbol}`, flip = () => toggle(r.t.symbol)
            return (
              <Fragment key={r.t.mint}>
                <tr className={on ? 'row on' : 'row'} onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button') && !window.getSelection()?.toString()) flip() }}>
                  <th scope="row">
                    <span className="pline"><span className="pname"><Logo name={r.t.symbol} size={28} />{r.t.symbol}</span></span>
                    <span className="psub"><span className="tx">{r.f.by}</span></span>
                  </th>
                  {compact ? <td className="end"><span>{usd(r.usd)}</span></td> : (
                    <>
                      <td className="num c-tvl">{usd(r.usd)}{r.t.everywhere ? <span className="psub">{pct(r.usd / r.t.everywhere)} of its total</span> : null}</td>
                      <td className="c-x"><KeyCell k={r.t.create} /></td>
                      <td className={r.t.freeze ? 'c-x' : 'c-x mut'}><KeyCell k={r.t.freeze} /></td>
                      <td className={r.t.takeBack ? 'c-x' : 'c-x mut'}><KeyCell k={r.t.takeBack} /></td>
                      <td className={r.t.pause ? 'c-x' : 'c-x mut'}><KeyCell k={r.t.pause} /></td>
                    </>
                  )}
                  <RowPlus name={r.t.symbol} on={on} controls={id} toggle={flip} />
                </tr>
                {st ? (
                  <tr className={on ? 'quick' : 'quick closing'} id={id}>
                    <td colSpan={7}>
                      <div className="roll"><div className="in">
                        <p className="say">{r.f.how}</p>
                        <Brief rows={facts(r)} />
                        <div className="end"><a href={`https://solscan.io/token/${r.t.mint}`}>See the token on Solscan</a><a href={r.f.source[1]}>Source: {r.f.source[0]}</a></div>
                      </div></div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      {list.length < rows.length ? <Rest onClick={() => setAll(true)} /> : null}
    </section>
  )
}

// The same company often makes several tokens, which nothing in one token's row would show.
function Shared({ rows }: { rows: Row[] }) {
  const groups = useMemo(() => sharedKeys(rows.map((r) => r.t)), [rows])
  if (!groups.length) return null
  const who = (symbol: string) => rows.find((r) => r.t.symbol === symbol)!.f.by
  const maker = (l: IssuedToken[]) => { const all = l.map((t) => who(t.symbol)), first = all[0].split(/[ ,]/)[0]; return all.every((n) => n.split(/[ ,]/)[0] === first) ? first : all.every((n) => / through /.test(n)) ? all[0].split(' through ')[1] : 'Shared by several issuers' }
  const say = (c: { what: string[]; tokens: IssuedToken[] }, all: number) => `${joined(c.what)}${c.tokens.length === all ? '' : ` ${joined(c.tokens.map((t) => t.symbol))}`}`.replace(/^./, (x) => x.toUpperCase()).replace(/create more (?=\S)/i, (x) => `${x}of `)
  return (
    <section className="sg-sec" aria-labelledby="ou-sh">
      <h2 className="sg-h2" id="ou-sh">Keys that reach several tokens</h2>
      <p>Some companies issue tokens for others and use the same ordinary keys for all of them, so one key can matter to more than one token.</p>
      <Scroll label="Keys that reach several tokens">
        <table className="sg-table money stack">
          <thead><tr><th scope="col">Issued by</th><th scope="col">What they can do</th><th scope="col" className="num">In these tokens</th><th scope="col">Tokens</th></tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.keys[0]}>
                <th scope="row">{maker(g.tokens)}<span className="psub">{g.keys.map((k, i) => <Fragment key={k}>{i ? ' and ' : ''}<a href={explorer(k)}>{k.slice(0, 4)}...{k.slice(-4)}</a></Fragment>)}</span></th>
                <td data-l="Can">{g.can.map((c, i) => <span key={c.what[0]} className={i ? 'psub' : undefined}>{say(c, g.tokens.length)}</span>)}</td>
                <td className="num" data-l="In these tokens">{usd(sum(g.tokens.map((t) => t.usd ?? 0)))}</td>
                <td data-l="Tokens">{joined(g.tokens.map((t) => t.symbol))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
    </section>
  )
}

function Circle({ s }: { s: LiveIssuers }) {
  const c = s.circle
  if (!c) return null
  const code = keySay(c.bridge)
  return (
    <section className="sg-sec" aria-labelledby="ou-ci">
      <h2 className="sg-h2" id="ou-ci">How Circle is set up</h2>
      <p>USDC is the largest dollar token here, and the same company runs the bridge that moves it between chains.</p>
      <Stats
        items={[
          ['Approvals for a message', `${c.checks.m} of ${c.checks.n}`, 'Circle signers that have to agree before USDC from another chain is made here'],
          ['Most in one transfer', usd(c.perTransfer), 'The limit set on its bridge for each transfer'],
          ['Changing the bridge code', code.v, code.s ?? 'It is an ordinary key with no timelock on-chain'],
          ['Made but not released', usd(c.premint), "Held ready by Circle's bridges and not in circulation"],
        ]}
      />
      <p className="sg-note gap">The amount that isn't released is left out of the USDC figure on this page. Circle makes it ahead of time so that a transfer from another chain can be paid out straight away, and explains it in <a href="https://www.circle.com/blog/cctp-v2-new-pre-mint-address-for-usdc-on-solana">its own post</a>. If those pools were exploited that USDC could be sold like any other and affect the price for everyone holding it. These settings were read on {fmtDateTime(c.readAt)}.</p>
    </section>
  )
}

function Exchanges({ s }: { s: LiveIssuers }) {
  const [hot, setHot] = useState<string | null>(null)
  const narrow = useNarrow(860), phone = useNarrow(PHONE)
  const list = s.exchanges, all = sum(list.map((e) => e.usd)), at = list.find((e) => e.name === hot)
  if (!list.length) return null
  const lent = list.filter((e) => !e.wallets && e.tokens.length)
  const parts = (e: (typeof list)[number]) => {
    const top = e.tokens.filter((t) => t.usd >= e.usd / 12).slice(0, 4), left = e.usd - sum(top.map((t) => t.usd))
    return top.length ? [...top.map((t) => ({ name: t.symbol, usd: t.usd })), ...(left > e.usd / 100 ? [{ name: 'Other', usd: left, empty: true }] : [])] : undefined
  }
  return (
    <section className="sg-sec" aria-labelledby="ou-ex">
      <h2 className="sg-h2" id="ou-ex">What exchanges keep on Solana</h2>
      <p>These are mostly customers' coins held in wallets the exchange controls, so they depend on the exchange rather than on any Solana protocol.</p>
      <figure className="sg-fig tight" aria-labelledby="ou-et">
        <div className="top">
          <h3 className="sg-k" id="ou-et">{usd(all)} at {plural(list.length, 'exchange')}</h3>
          <span className="sg-note">{phone ? 'The largest ones and what they hold' : 'Each block is split by what the exchange holds'}</span>
        </div>
        <div className="body"><Blocks tiles={list.map((e) => ({ key: e.name, logo: e.name, name: e.name, sub: e.wallets ? plural(e.wallets, 'published wallet') : undefined, usd: e.usd, tone: 1 as const, parts: parts(e) }))} w={narrow ? 580 : 1102} h={narrow ? 620 : 500} hot={hot} setHot={setHot} /></div>
        <p className="sg-mapline" aria-live="polite">
          {at ? <><strong>{at.name}</strong> has {usd(at.usd)} on Solana{at.tokens.length ? ` and its largest holdings are ${joined(at.tokens.slice(0, 4).map((t) => `${usd(t.usd)} of ${t.symbol}`))}` : ''}.</> : phone ? 'Tap one to read more.' : 'Pick an exchange to see its largest holdings.'}
        </p>
      </figure>
      <p className="sg-note gap">The totals are from DefiLlama and leave out each exchange's own token. The split is read on-chain from {plural(sum(list.map((e) => e.wallets ?? 0)), 'wallet')} that the exchanges list themselves{lent.length ? `, and for ${joined(lent.map((e) => e.name))} it is DefiLlama's own split` : ''}. Anything that wasn't matched is shown as other. DefiLlama has no Solana figure for some large exchanges, including Coinbase, Kraken and Upbit, so the real total is higher.</p>
    </section>
  )
}

function Hacks({ list, updated }: { list: ExploitView[]; updated: string }) {
  const [all, setAll] = useState(false)
  const here = list.filter((x) => x.solanaUsd), shown = all ? list : list.slice(0, 8)
  return (
    <section className="sg-sec" aria-labelledby="ou-ha">
      <h2 className="sg-h2" id="ou-ha">When these companies were hacked</h2>
      <p>{plural(list.length, 'theft')} of $1M or more took {usd(sum(list.map((x) => x.amountUsd)))} from exchanges and issuers named on solgov, and {joined([...new Set(here.map((x) => x.name))])} lost {usd(sum(here.map((x) => x.solanaUsd)))} of it on Solana. <Link href="/charts#companies">Read what happened in each one</Link></p>
      <Scroll label="Hacks at exchanges and issuers">
        <table className="sg-table money stack">
          <thead><tr><th scope="col">Company</th><th scope="col">Date</th><th scope="col" className="num">Taken</th><th scope="col" className="num">On Solana</th><th scope="col">What was used</th><th scope="col">Returned or repaid</th><th scope="col">Report</th></tr></thead>
          <tbody>
            {shown.map((x) => (
              <tr key={x.id}>
                <th scope="row"><span className="pname"><Logo name={x.name} />{x.name}</span></th>
                <td data-l="Date" className="nowrap">{fmtDate(x.date)}</td>
                <td className="num" data-l="Taken">{usd(x.amountUsd)}{x.estimated ? <span className="psub">Estimate</span> : null}</td>
                <td className={x.solanaUsd ? 'num' : 'num mut'} data-l="On Solana">{x.solanaUsd ? usd(x.solanaUsd) : /other|not given/i.test(x.chain) ? 'Not given' : 'None'}</td>
                <td data-l="What was used">{x.categoryLabel}</td>
                <td data-l="Returned or repaid">{returned(x)}</td>
                <td data-l="Report">{x.link ? <a href={x.link}>Source</a> : 'No link'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      {all ? null : <Rest onClick={() => setAll(true)} />}
      <p className="sg-note gap"><Link href="/p/wormhole">Wormhole</Link>, which makes several of the tokens above, was exploited in February 2022 and that is on the <Link href="/charts">Solana list</Link>. Disputed claims and thefts from single customers aren't included. The list was last updated on {fmtDate(updated)}.</p>
    </section>
  )
}

function Others({ s }: { s: LiveIssuers }) {
  const by = (l: string) => SHARES.find((x) => x.symbol === l)
  return (
    <section className="sg-sec" aria-labelledby="ou-ot">
      <h2 className="sg-h2" id="ou-ot">Exchange staking and shares</h2>
      <p>Some exchanges stake their customers' SOL through a pool on Solana, and several companies issue tokens that follow the price of listed shares.</p>
      <Scroll label="Exchange staking pools">
        <table className="sg-table money stack">
          <thead><tr><th scope="col">Staked SOL</th><th scope="col">Exchange</th><th scope="col" className="num">In the pool</th><th scope="col">Who manages the pool</th></tr></thead>
          <tbody>{[...s.pools].sort((a, b) => b.usd - a.usd).map((p) => { const k = keySay(p.manager); return <tr key={p.symbol}><th scope="row"><span className="pname"><Logo name={p.exchange} />{p.symbol}</span></th><td data-l="Exchange">{p.exchange}</td><td className="num" data-l="In the pool">{usd(p.usd)}</td><td data-l="Managed by">{k.v}{k.s ? `, ${k.s}` : ''}</td></tr> })}</tbody>
        </table>
      </Scroll>
      <Scroll label="Tokenised shares">
        <table className="sg-table money stack">
          <thead><tr><th scope="col">Shares</th><th scope="col">Create more</th><th scope="col">Freeze</th><th scope="col">Take back</th><th scope="col">Pause</th></tr></thead>
          <tbody>{s.shares.map((t) => <tr key={t.mint}><th scope="row"><a href={by(t.symbol)?.source[1]} className="pname"><Logo name={t.symbol} />{t.symbol}</a></th>{[t.create, t.freeze, t.takeBack, t.pause].map((k, i) => <td key={i} data-l={['Create more', 'Freeze', 'Take back', 'Pause'][i]} className={k ? undefined : 'mut'}><KeyCell k={k} /></td>)}</tr>)}</tbody>
        </table>
      </Scroll>
      <p className="sg-note gap">One token was read for each family of shares. The amounts aren't shown because many of these tokens are made before anyone buys them, so the supply on-chain is larger than what people hold.</p>
    </section>
  )
}

export default function Outside({ site }: { site: Site }) {
  useEffect(() => { document.title = 'Money from outside Solana | solgov' }, [])
  const s = site.live.liveIssuers ?? (SNAPSHOT as unknown as LiveIssuers)
  const rows = useMemo(() => s.tokens.flatMap((t): Row[] => { const f = OUTSIDE.find((x) => x.symbol === t.symbol); return f && t.usd ? [{ t, f, usd: t.usd }] : [] }).sort((a, b) => b.usd - a.usd), [s])
  const of = (h: OutsideFacts['home']) => rows.filter((r) => r.f.home === h), all = sum(rows.map((r) => r.usd))
  const alone = rows.filter((r) => oneKey(r.t.create))
  return (
    <>
      <SubNav items={LIST_NAV} at="/outside" label="Protocols" />
      <section className="sg-hero">
        <h1 className="sg-h1 small">Money from outside Solana</h1>
        <p className="sg-lede">Most dollars on Solana come from companies and other chains, so this shows who issues them, who can create or freeze them and where they sit.</p>
      </section>
      <Stats
        items={[
          ['On Solana', usd(all), `Across ${rows.length} tokens issued from outside`],
          ['Held by a company', usd(sum(of('company').map((r) => r.usd))), `${pct(sum(of('company').map((r) => r.usd)) / all)} has cash, bonds, gold or bitcoin off-chain`],
          ['On another chain', usd(sum(of('chain').map((r) => r.usd))), 'Reaches Solana over a bridge'],
          ['Can be made by one key', `${alone.length} of ${rows.length}`, 'One approval on-chain is enough to create more'],
        ]}
      />
      <Tokens s={s} rows={rows} />
      <Table s={s} rows={rows} />
      <Shared rows={rows} />
      <Routes rows={rows} s={s} />
      <Circle s={s} />
      <Exchanges s={s} />
      <Hacks list={site.companyHacks} updated={site.companyHacksUpdated} />
      <Others s={s} />
      <p className="sg-note gap2" style={{ maxWidth: '60em' }}>Keys and exchange wallets were read on-chain on {fmtDateTime(s.scannedAt)} and are read again every 6 hours. Stablecoin amounts are from DefiLlama, which leaves out tokens an issuer has made but not released. Smaller issuers aren't listed yet.</p>
    </>
  )
}
