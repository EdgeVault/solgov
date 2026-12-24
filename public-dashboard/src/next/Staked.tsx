// Staked SOL: how much each stake pool holds, what it charges and who can change that.
import { Fragment, useEffect, useMemo, useState } from 'react'
import SNAPSHOT from '../data/stake-pools-snapshot.json'
import { POOL_NAMES, POOL_PROGRAM } from '../data/stake-pools'
import type { PoolName } from '../data/stake-pools'
import { keySay } from '../lib/issuers'
import type { Key } from '../lib/issuers'
import { feeText } from '../lib/stakepools'
import type { LiveStakePools, StakePool } from '../lib/stakepools'
import { Stats } from './Chart'
import { Flow } from './Flow'
import type { FlowCol, FlowLink } from './Flow'
import { fmtDateTime, plural } from './fmt'
import { useRows } from './Grow'
import { Logo } from './Logo'
import { slugOf, usd } from './model'
import type { PView, Site } from './model'
import { Blocks, PHONE, Small } from './Tiles'
import type { Tile } from './Tiles'
import { Brief, explorer, Link, LIST_NAV, Rest, RowPlus, Scroll, SOME, SubNav, useNarrow } from './ui'

type Who = 'dao' | 'multisig' | 'key' | 'program'
type Row = { p: StakePool; f: PoolName; who: Who; v: string; s?: string; by?: string }
const sum = (l: Row[], f: (r: Row) => number) => l.reduce((n, r) => n + f(r), 0)
const sol = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}K`)
const TONE: Record<Who, 0 | 1 | 2> = { dao: 0, program: 0, multisig: 1, key: 2 }

// The key as solgov already knows it: a DAO's account with the council that can act for it, or a multisig
// that runs several pools under one name.
function managed(k: Key, site: Site): Pick<Row, 'who' | 'v' | 's' | 'by'> {
  for (const p of site.list) for (const r of p.roles) {
    if (r.address !== k.address && !r.alsoSignsAs?.includes(k.address)) continue
    const seats = (r.council ?? r.threshold ?? '').replace('/', ' of ')
    return { who: 'dao', v: r.role, s: seats ? `${r.council ? 'a vote or ' : ''}${seats} council seats` : undefined }
  }
  const say = keySay(k)
  return { who: k.kind, ...say }
}

function Pools({ rows, all }: { rows: Row[]; all: number }) {
  const [hot, setHot] = useState<string | null>(null)
  const narrow = useNarrow(860), phone = useNarrow(PHONE)
  const drawn = rows.filter((r) => r.p.usd >= all / 130).slice(0, phone ? 9 : undefined), small = rows.filter((r) => !drawn.includes(r))
  const tile = (r: Row): Tile => ({ key: r.p.mint, logo: r.f.symbol, name: r.f.symbol, sub: r.f.name === r.f.symbol ? undefined : r.f.name, usd: r.p.usd, tone: TONE[r.who], whole: r.who === 'multisig' ? `${r.v} to approve` : r.v })
  const at = rows.find((r) => r.p.mint === hot)
  return (
    <figure className="sg-fig tight" aria-labelledby="st-bl">
      <div className="top">
        <h2 className="sg-k" id="st-bl">{usd(all)} of SOL in {plural(rows.length, 'pool')}</h2>
        <span className="sg-note">{phone ? 'The largest pools and who can change their fees' : 'Each block is as big as the SOL staked through the pool'}</span>
      </div>
      <div className="body">
        <Blocks tiles={drawn.map(tile)} w={narrow ? 580 : 1102} h={narrow ? 620 : 520} hot={hot} setHot={setHot} />
        {small.length && !phone ? <Small list={small.map(tile)} hot={hot} setHot={setHot} /> : null}
      </div>
      <p className="sg-mapline" aria-live="polite">
        {at ? (
          <><strong>{at.f.symbol}</strong> holds {sol(at.p.sol)} SOL and {at.p.fees.rewards ? `keeps ${feeText(at.p.fees.rewards)} of the rewards` : 'keeps none of the rewards'}. {at.who === 'key' ? 'One ordinary key can change that.' : `${at.v}${at.s ? `, ${at.s},` : ''} can change that.`}</>
        ) : phone ? `The other ${small.length} are in the list below.` : 'Pick a block to see what the pool charges and who can change it.'}
      </p>
      <ul className="sg-tones foot"><li>Who can change the fees</li><li><i className="t0" aria-hidden="true" />A DAO or its council</li><li><i className="t1" aria-hidden="true" />A multisig</li><li><i className="t2" aria-hidden="true" />One key</li></ul>
    </figure>
  )
}

function Table({ rows, site }: { rows: Row[]; site: Site }) {
  const compact = useNarrow(1023), phone = useNarrow(PHONE)
  const { toggle, state } = useRows()
  const [all, setAll] = useState(false)
  const list = all ? rows : rows.slice(0, compact ? SOME : 20)
  const facts = (r: Row): [React.ReactNode, React.ReactNode][] => {
    const { p } = r, code = site.list.find((x) => x.key === POOL_PROGRAM[p.program]), own = r.f.protocol ? slugOf(r.f.protocol) : null, n = p.fees.next
    const pick = p.staker ? keySay(p.staker) : null
    return [
      ['SOL in the pool', `${p.sol.toLocaleString('en-GB')} worth ${usd(p.usd)}`],
      ['Kept from staking rewards', feeText(p.fees.rewards)],
      ['Fee to unstake with a wait', feeText(p.fees.delayed)], ['Fee to take SOL straight out', feeText(p.fees.instant)],
      ...(p.fees.deposit ? [['Fee to put SOL in', feeText(p.fees.deposit)] as [string, string]] : []),
      ...(n ? [['Already on its way', Object.entries(n).map(([k, v]) => `${{ rewards: 'rewards fee', delayed: 'unstake fee', instant: 'instant fee' }[k]} to ${feeText(v!)}`).join(' and ')] as [string, string]] : []),
      ['Changes the fees', <a href={explorer(p.manager.address)}>{r.v}{r.s ? `, ${r.s}` : ''}</a>],
      ...(pick ? [['Chooses the validators', <a href={explorer(p.staker!.address)}>{pick.v}{pick.s ? `, ${pick.s}` : ''}</a>] as [string, React.ReactNode]] : []),
      ...(p.instantNeeds ? [['Taking SOL straight out', "Needs the pool's own approval"] as [string, string]] : []),
      ...(code ? [['Changes the program', <Link href={`/p/${code.slug}`}>{who(code)}</Link>] as [string, React.ReactNode]] : []),
      ...(own ? [['On solgov', <Link href={`/p/${own}`}>{r.f.protocol}</Link>] as [string, React.ReactNode]] : []),
    ]
  }
  return (
    <section className="sg-sec" aria-labelledby="st-ta">
      <table className={compact ? 'sg-table home short out' : 'sg-table home out'}>
        <caption>
          <h2 className="sg-h2" id="st-ta">What each pool charges and who can change it</h2>
          <p className="ink2">{phone ? 'Tap a row to see the fees and the keys behind the pool.' : 'Select a row for every fee and for who can change the program the pool runs on.'} One key means a single ordinary key, and how it is stored or shared inside a team isn't visible on-chain.</p>
        </caption>
        <thead>
          <tr>
            <th scope="col">Token</th><th scope="col" className="num">In the pool</th><th scope="col">Kept from rewards</th><th scope="col">Fee to unstake</th><th scope="col">Changes the fees</th><th scope="col">Chooses the validators</th>
            <th scope="col" className="c-pm"><span className="vh">Quick view</span></th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => {
            const { p, f } = r, st = state(p.mint), on = st === 'open', id = `s-${p.mint}`, flip = () => toggle(p.mint), pick = p.staker ? keySay(p.staker) : null
            return (
              <Fragment key={p.mint}>
                <tr className={on ? 'row on' : 'row'} onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button') && !window.getSelection()?.toString()) flip() }}>
                  <th scope="row">
                    <span className="pline"><span className="pname"><Logo name={f.symbol} size={28} />{f.symbol}</span></span>
                    {f.name === f.symbol ? null : <span className="psub"><span className="tx">{f.name}</span></span>}
                  </th>
                  {compact ? <td className="end"><span>{usd(p.usd)}</span></td> : (
                    <>
                      <td className="num c-tvl">{usd(p.usd)}<span className="psub">{sol(p.sol)} SOL</span></td>
                      <td className={p.fees.rewards ? 'c-x' : 'c-x mut'}>{feeText(p.fees.rewards)}</td>
                      <td className={p.fees.delayed ? 'c-x' : 'c-x mut'}>{feeText(p.fees.delayed)}</td>
                      <td className="c-x">{r.v}{r.s ? <span className="psub">{r.s}</span> : null}</td>
                      <td className={pick ? 'c-x' : 'c-x mut'}>{pick ? pick.v : 'Its own program'}{pick?.s ? <span className="psub">{pick.s}</span> : null}</td>
                    </>
                  )}
                  <RowPlus name={f.symbol} on={on} controls={id} toggle={flip} />
                </tr>
                {st ? (
                  <tr className={on ? 'quick' : 'quick closing'} id={id}>
                    <td colSpan={7}>
                      <div className="roll"><div className="in">
                        {f.note ? <p className="say">{f.note}</p> : null}
                        <Brief rows={facts(r)} />
                        <div className="end"><a href={explorer(p.pool)}>See the pool on Solscan</a>{f.source ? <a href={f.source[1]}>Source: {f.source[0]}</a> : null}</div>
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

const who = (p: PView): string => `${p.threshold} of ${p.voters}${p.timelockSeconds ? ' then a wait' : ''}`

function Keys({ site, rows }: { site: Site; rows: Row[] }) {
  const run = rows.filter((r) => r.p.staker), lone = run.filter((r) => r.p.staker!.kind === 'key')
  const spl = site.list.find((p) => p.key === 'SPL Stake Pool'), sanctum = site.list.find((p) => p.key === 'Sanctum')
  const cols: FlowCol[] = [
    { title: 'Who holds a key', boxes: [
      { id: 'm', title: 'The manager', sub: 'The team behind the token or Sanctum', say: 'The manager sets what the pool charges and can hand the pool over to a new manager.' },
      { id: 's', title: 'The staker', sub: `One ordinary key in ${lone.length} of ${run.length} pools`, say: 'The staker moves stake between the validators the pool uses.' },
      { id: 'c', title: 'Whoever can change the program', sub: 'The same people for every pool on it', logo: 'SPL Stake Pool', say: 'Hundreds of pools share one program, so the people who can change its code matter to all of them at once.' },
    ] },
    { title: 'What it can do', boxes: [
      { id: 'fee', title: 'Change the fees', sub: 'And name a new manager', say: 'The part kept from rewards can be set to anything up to all of them, and it only starts two epochs after it was changed.' },
      { id: 'val', title: 'Choose the validators', sub: 'So it affects how much is earned', say: 'Moving stake to a poor validator would cost rewards, but the SOL stays inside the pool.' },
      { id: 'all', title: 'Replace the code', sub: 'Which decides what every key can do', say: 'New code could change any rule, including the ones that keep the staked SOL inside the pool.' },
    ] },
    { title: 'What limits it', boxes: [
      { id: 'no', title: "Can't take the staked SOL", sub: 'Fees to unstake can only rise slowly', say: "Neither key can send the staked SOL anywhere else. A fee to unstake can go up by at most half each time and by no more than half a percentage point." },
      { id: 'ms', title: 'The approvals it needs', sub: spl && sanctum ? `${who(spl)} for the main program and ${who(sanctum)} for Sanctum's` : undefined, say: 'This is the only limit on a change to the code, so how many people have to approve it is the figure to look at.' },
    ] },
  ]
  const links: FlowLink[] = [{ a: 'm', b: 'fee' }, { a: 's', b: 'val' }, { a: 'c', b: 'all' }, { a: 'fee', b: 'no' }, { a: 'val', b: 'no' }, { a: 'all', b: 'ms' }]
  return (
    <section className="sg-sec" aria-labelledby="st-ke">
      <h2 className="sg-h2" id="st-ke">What the keys of a pool can do</h2>
      <p>A stake pool takes SOL from many people and spreads it across validators, and three different keys decide how that works.</p>
      <Flow cols={cols} links={links} label="What each key of a stake pool can do and what limits it" say="Pick a box to follow a key from who holds it to what limits it." />
      <p className="sg-note gap">This was read from <a href="https://github.com/solana-program/stake-pool">the program's published source</a> on 24 December 2026. Marinade runs on a program of its own with different rules.</p>
    </section>
  )
}

// One multisig can run many pools, which nothing on a single pool's page would show.
function Shared({ rows, site }: { rows: Row[]; site: Site }) {
  const by = new Map<string, Row[]>()
  for (const r of rows) by.set(r.p.manager.address, [...(by.get(r.p.manager.address) ?? []), r])
  const groups = [...by.values()].filter((l) => l.length > 1).sort((a, b) => sum(b, (r) => r.p.usd) - sum(a, (r) => r.p.usd))
  if (!groups.length) return null
  const owner = (l: Row[]) => site.list.find((p) => p.multisigs.some((m) => !!m.address && m.address === l[0].p.manager.multisig))
  return (
    <section className="sg-sec" aria-labelledby="st-sh">
      <h2 className="sg-h2" id="st-sh">Pools with the same manager</h2>
      <p>Some teams run pools on behalf of others, so one set of keys can change the fees of several tokens.</p>
      <Scroll label="Pools with the same manager">
        <table className="sg-table money stack">
          <thead><tr><th scope="col">Who has to approve</th><th scope="col" className="num">In these pools</th><th scope="col">Pools</th></tr></thead>
          <tbody>{groups.map((l) => { const o = owner(l); return <tr key={l[0].p.manager.address}><th scope="row"><a href={explorer(l[0].p.manager.address)}>{l[0].v}{o ? ` at ${o.shortName}` : ''}</a>{l[0].s ? <span className="psub">{l[0].s}</span> : null}</th><td className="num" data-l="In these pools">{usd(sum(l, (r) => r.p.usd))}</td><td data-l="Pools"><span style={{ whiteSpace: 'normal' }}>{l.map((r) => r.f.symbol).join(', ')}</span></td></tr> })}</tbody>
        </table>
      </Scroll>
    </section>
  )
}

export default function Staked({ site }: { site: Site }) {
  useEffect(() => { document.title = 'Staked SOL | solgov' }, [])
  const s = site.live.liveStakePools ?? (SNAPSHOT as unknown as LiveStakePools)
  const rows = useMemo(() => s.pools.map((p): Row => ({ p, f: POOL_NAMES.find((x) => x.mint === p.mint) ?? { mint: p.mint, symbol: `${p.mint.slice(0, 6)}...`, name: 'New to this list' }, ...managed(p.manager, site) })).sort((a, b) => b.p.usd - a.p.usd), [s, site])
  const all = sum(rows, (r) => r.p.usd), one = rows.filter((r) => r.who === 'key'), wait = rows.filter((r) => (r.p.manager.wait ?? 0) > 0)
  return (
    <>
      <SubNav items={LIST_NAV} at="/staked" label="Protocols" />
      <section className="sg-hero">
        <h1 className="sg-h1 small">Staked SOL</h1>
        <p className="sg-lede">People swap SOL for tokens like JitoSOL and mSOL to earn staking rewards, so this shows what each pool holds, what it keeps and who can change that.</p>
      </section>
      <Stats
        items={[
          ['Staked through these pools', usd(all), `${sol(sum(rows, (r) => r.p.sol))} SOL in ${rows.length} pools`],
          ['Fees set by one key', `${one.length} of ${rows.length}`, `These hold ${usd(sum(one, (r) => r.p.usd))} and need a single approval`],
          ['With a wait on top', `${wait.length} of ${rows.length}`, 'The multisig has a timelock before a change can go through'],
          ['Kept from rewards', `${feeText(Math.min(...rows.map((r) => r.p.fees.rewards))).replace('None', '0%')} to ${feeText(Math.max(...rows.map((r) => r.p.fees.rewards)))}`, 'What a pool takes out of what the staked SOL earns'],
        ]}
      />
      <Pools rows={rows} all={all} />
      <Table rows={rows} site={site} />
      <Shared rows={rows} site={site} />
      <Keys site={site} rows={rows} />
      <p className="sg-note gap2" style={{ maxWidth: '60em' }}>The pools were read on-chain on {fmtDateTime(s.scannedAt)} and are read again every 6 hours. Pools with less than 30,000 SOL aren't listed, and there are {s.small.count.toLocaleString('en-GB')} of those holding {sol(s.small.sol)} SOL between them. Names come from Jupiter's token list.</p>
    </>
  )
}
