// Solana beside EVM chains: what DeFi held, paid out and lost over twelve months.
import { Logo } from './Logo'
import { Fragment, useState } from 'react'
import type { CSSProperties } from 'react'
import built from '../data/chain-risk-snapshot.json'
import { useChainRisk } from '../hooks/useChainRisk'
import type { ChainRisk } from '../hooks/useChainRisk'
import { useLiveChainTvl } from '../hooks/useLiveChainTvl'
import { LineChart } from './Chart'
import { fmtDate, joined } from './fmt'

// The snapshot names the interface each figure was read from. This says the same in plain words.
const YIELD_SOURCE: [RegExp, string][] = [
  [/^DefiLlama fees adapter/, "DefiLlama's record of the fees paid to the people who supply the money"],
  [/^DefiLlama yields API/, "DefiLlama's current rate for each pool as a yearly amount"],
  [/^Solstice Finance YieldVault page/, "the return over 12 months on Solstice's own page at solstice.finance/usx"],
  [/^api\.lulo\.fi/, "Lulo's own current rate for its Protected deposits from api.lulo.fi"],
  [/^Huma Finance Permissionless SDK/, "the target rate Huma sets on-chain for its Classic mode"],
]
const yieldSource = (s?: string): string => (!s ? 'has no source so no figure is shown' : `uses ${YIELD_SOURCE.find(([re]) => re.test(s))?.[1] ?? s}`)
import { label } from './linkText'
import { Fold } from './Fold'
import { slugOf, usd } from './model'
import type { Site } from './model'
import { Blocks, PHONE } from './Tiles'
import { useRows } from './Grow'
import { Brief, Link, RowPlus, Scroll, useNarrow, usePhone } from './ui'

interface ChainRow {
  avgTvl: number; yieldPaid1y: number; grossLoss1y: number; hackCount1y: number
  fullRecoveryCount1y: number; partialRecoveryCount1y: number; noRecoveryCount1y: number
  yieldRate: number; lossRate: number; yieldToLossRatio: number | null
  series: { date: string; yieldRate: number; lossRate: number }[]
  breakdown?: Record<string, { avgTvl: number; yield1y: number }>
}
interface Venue {
  name: string; avgTvl: number; yieldPaid1y: number | null; grossLoss1y: number; yieldRate?: number | null; lossRate: number
  liveApy: { minApy: number; maxApy: number } | null
  cascadeExposure: { incident: string; date: string }[]
  allHacksFullyRecovered: boolean; ageYears: number | null; yieldSource?: string
  allTime: { avgTvl: number; yieldPaid: number | null; grossLoss: number; yieldRate?: number | null; lossRateAnnualised: number } | null
}

const axis = (v: number) => `${Math.round(v * 1000) / 10}%`
const rate = (v: number | null | undefined) => (v == null ? 'Not available' : `${(v * 100).toFixed(2)}%`)
const monthOf = (t: number) => fmtDate(new Date(t).toISOString()).replace(/^\d+ /, '')
const perDollar = (r: number | null) => (r == null ? 'n/a' : `$${r.toFixed(2)}`)

const NAMES = ['Solana', 'EVM chains'] as const
const pct = (n: number) => (n < 0.001 ? 'under 0.1%' : `${n < 0.1 ? (n * 100).toFixed(1) : Math.round(n * 100)}%`)
const times = (x: number) => `${+x.toFixed(x >= 10 ? 0 : 1)} times`

interface Piece { name: string; usd: number; sol: boolean; sub?: string; say?: string }
interface Measure { k: string; tab: string; title: string; total: [number, number]; pieces: Piece[]; did: string; one: string; say: string }

const DRAWN = 9 // EVM chains with a block of their own
const chainName = (n: string) => (n === 'BSC' ? 'BNB Chain' : n)
// Solana as one block and the largest EVM chains as others, with the rest of them put together.
function byChain(sol: number, evm: number, list: { name: string; usd: number }[]): Piece[] {
  const own = [...list].sort((a, b) => b.usd - a.usd).slice(0, DRAWN), rest = evm - own.reduce((n, c) => n + c.usd, 0)
  return [{ name: 'Solana', usd: sol, sol: true }, ...own.map((c) => ({ name: chainName(c.name), usd: c.usd, sol: false })), ...(rest > 0 ? [{ name: 'Other EVM chains', usd: rest, sol: false }] : [])]
}

const BACK = { full: 'It was returned or repaid in full.', partial: 'Part of it was returned or repaid.', none: 'Nothing is recorded as returned or repaid.' }

// Every chain, or every exploit, as a block as big as its amount. Solana is blue.
function Market({ list }: { list: Measure[] }) {
  const [k, setK] = useState<string | null>(null), [hot, setHot] = useState<string | null>(null)
  const narrow = useNarrow(860), phone = useNarrow(PHONE)
  const m = list.find((x) => x.k === k) ?? list[0], i = m.total[0] >= m.total[1] ? 0 : 1, both = m.total[0] + m.total[1]
  const sorted = [...m.pieces].sort((a, b) => b.usd - a.usd), at = sorted.find((p) => p.name === hot), left = phone ? sorted.slice(11) : []
  return (
    <figure className="sg-fig tight sg-two" aria-labelledby="ch-si">
      <div className="top">
        <h2 className="sg-k" id="ch-si">{m.title}</h2>
        <div className="sg-seg" role="group" aria-label="Amount shown">
          {list.map((x) => (
            <button key={x.k} type="button" aria-pressed={x.k === m.k} onClick={() => { setK(x.k); setHot(null) }}>{x.tab}</button>
          ))}
        </div>
      </div>
      <div className="body">
        <dl>
          {NAMES.map((name, j) => (
            <div key={name}>
              <dt><i className={j ? 'evm' : 'sol'} aria-hidden="true" />{name}</dt>
              <dd>{usd(m.total[j])}</dd>
            </div>
          ))}
        </dl>
        <Blocks
          key={m.k} w={narrow ? 580 : 1102} h={narrow ? 420 : 440} hot={hot} setHot={setHot}
          tiles={(phone ? sorted.slice(0, 11) : sorted).map((p) => ({ key: p.name, logo: p.name === 'Other EVM chains' ? '' : p.name, name: p.name.replace(/\s*\(.*\)\s*$/, ''), sub: p.sub, usd: p.usd, tone: p.sol ? 2 : undefined }))}
        />
        {left.length ? <p className="sg-note gap">The other {left.length} come to {usd(left.reduce((n, p) => n + p.usd, 0))} together.</p> : null}
      </div>
      <p className="sg-mapline" aria-live="polite">
        {at ? <><strong>{at.name}</strong> {m.one} {usd(at.usd)}{at.say ? ` ${at.say}` : `, which is ${pct(at.usd / both)} of the two sides together.`}</> : `${NAMES[i]} ${m.did} ${times(m.total[i] / m.total[1 - i])} as much as ${NAMES[1 - i]}. ${m.say}`}
      </p>
    </figure>
  )
}

// What came of every $100: the outline is the $100 and the blocks inside are drawn to its scale.
function Hundred({ name, paid, taken, ratio }: { name: string; paid: number; taken: number; ratio: number | null }) {
  return (
    <div className="hund">
      <span className="box" aria-hidden="true"><i className="paid" style={{ '--s': Math.sqrt(paid) } as CSSProperties} /><i className="taken" style={{ '--s': Math.sqrt(taken) } as CSSProperties} /></span>
      <div>
        <h3>{name}</h3>
        <dl>
          <div><dt><i className="paid" aria-hidden="true" />Paid out</dt><dd>${(paid * 100).toFixed(2)}</dd></div>
          <div><dt><i className="taken" aria-hidden="true" />Taken in exploits</dt><dd>${(taken * 100).toFixed(2)}</dd></div>
        </dl>
        <p>That's {perDollar(ratio)} paid out for every $1 taken.</p>
      </div>
    </div>
  )
}

// The exploits a comparison covers, from the same list as the Exploits page.
const within = (s: ChainRisk, site: Site) => {
  const from = new Date(Date.parse(s.updatedAt) - s.windowDays * 86400_000).toISOString().slice(0, 10)
  return site.exploits.filter((x) => /^(Solana|EVM)-/.test(x.id) && x.date >= from && x.date.slice(0, 10) <= s.updatedAt)
}
// Whether its totals were added up from the list this page has. A new exploit can reach one before the other.
const agrees = (s: ChainRisk, site: Site) => (['Solana', 'EVM'] as const).every((c) =>
  Math.abs(within(s, site).filter((x) => x.id.startsWith(`${c}-`)).reduce((n, x) => n + x.amountUsd, 0) - s.chains[c].grossLoss1y) < 1)

export default function Chains({ site }: { site: Site }) {
  const latest = useChainRisk(), snapshot = agrees(latest, site) ? latest : built, llama = latest.defillama ?? built.defillama
  const sol = snapshot.chains.Solana as unknown as ChainRow, evm = snapshot.chains.EVM as unknown as ChainRow
  const live = useLiveChainTvl()
  const incidents = (r: ChainRow) => `${r.hackCount1y} incidents with ${r.fullRecoveryCount1y} returned in full and ${r.partialRecoveryCount1y} in part`
  const parts = Object.entries(evm.breakdown ?? {})
  const by = (k: 'avgTvl' | 'yield1y') => parts.map(([name, v]) => ({ name, usd: v[k] }))
  const taken = within(snapshot, site).map((x): Piece => ({ name: x.name, usd: x.amountUsd, sol: x.id.startsWith('Solana-'), sub: fmtDate(x.date), say: `on ${fmtDate(x.date)}. ${x.pledged ? 'The team has pledged to repay it.' : x.recovered ? BACK[x.recovered] : ''}`.trim() }))
  const sizes: Measure[] = [
    ...(live.solana != null && live.evm != null ? [{ k: 'now', tab: 'Held now', title: 'Held in DeFi now', total: [live.solana, live.evm] as [number, number], pieces: byChain(live.solana, live.evm, live.chains.map((c) => ({ name: c.name, usd: c.tvl }))), did: 'hold', one: 'holds', say: 'This is everything DefiLlama lists right now.' }] : []),
    { k: 'avg', tab: 'Average', title: 'Held on average over the year', total: [sol.avgTvl, evm.avgTvl], pieces: byChain(sol.avgTvl, evm.avgTvl, by('avgTvl')), did: 'held', one: 'held', say: 'This is the daily average over 12 months.' },
    { k: 'paid', tab: 'Paid out', title: 'Paid to people supplying the money', total: [sol.yieldPaid1y, evm.yieldPaid1y], pieces: byChain(sol.yieldPaid1y, evm.yieldPaid1y, by('yield1y')), did: 'paid out', one: 'paid out', say: "This doesn't count protocol fees or token rewards." },
    { k: 'taken', tab: 'Taken', title: 'Taken in exploits', total: [sol.grossLoss1y, evm.grossLoss1y], pieces: taken, did: 'lost', one: 'lost', say: `This is the amount before anything came back. Solana had ${incidents(sol)}, while EVM chains had ${incidents(evm)}.` },
  ]
  return (
    <>
      <section className="sg-hero">
        <h1 className="sg-h1 small">Solana beside EVM chains</h1>
        <p className="sg-lede">
          See what DeFi held, paid out and lost on each side in the 12 months to {fmtDate(snapshot.updatedAt)}.
        </p>
      </section>
      <Market list={sizes} />
      <section className="sg-sec" aria-labelledby="ch-hu">
        <h2 className="sg-h2" id="ch-hu">For every $100 held</h2>
        <p>Each outline is $100 and the blocks inside it are drawn to the same scale. <Link href="/charts">See each exploit</Link></p>
        <div className="sg-hund">
          <Hundred name="Solana" paid={sol.yieldRate} taken={sol.lossRate} ratio={sol.yieldToLossRatio} />
          <Hundred name="EVM chains" paid={evm.yieldRate} taken={evm.lossRate} ratio={evm.yieldToLossRatio} />
        </div>
      </section>

      <section className="sg-sec" aria-labelledby="ch-ro">
        <h2 className="sg-h2" id="ch-ro">
          Month by month
        </h2>
        <p>Each point covers the 12 months before it.</p>
        <div className="sg-pair slide">
          {([['yieldRate', 'Yield rate'], ['lossRate', 'Loss rate']] as const).map(([k, title]) => (
            <figure key={k} className="sg-fig tight" aria-labelledby={`ch-${k}`}>
              <div className="top">
                <h3 className="sg-k" id={`ch-${k}`}>
                  {title}
                </h3>
              </div>
              <div className="body">
                <LineChart
                  series={[
                    { name: 'Solana', points: sol.series.map((p) => ({ t: Date.parse(p.date), v: p[k] })) },
                    { name: 'EVM chains', points: evm.series.map((p) => ({ t: Date.parse(p.date), v: p[k] })), context: true },
                  ]}
                  fmt={axis}
                  height={240}
                  fill
                  when={monthOf}
                  label={`${title} for Solana and EVM chains by month.`}
                  table={
                    <div>
                      <table className="sg-table">
                        <thead>
                          <tr>
                            <th scope="col">12 months to</th>
                            <th scope="col" className="num">
                              Solana
                            </th>
                            <th scope="col" className="num">
                              EVM chains
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {sol.series.map((p, i) => (
                            <tr key={p.date}>
                              <td className="mono">{monthOf(Date.parse(p.date))}</td>
                              <td className="num">{rate(p[k])}</td>
                              <td className="num">{rate(evm.series[i]?.[k])}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  }
                />
              </div>
            </figure>
          ))}
        </div>
      </section>

      <Venues list={(snapshot as unknown as { venues?: Venue[] }).venues ?? []} />

      <div className="sg-folds">
      <Fold id="ch-me" title="How this is worked out" sum="Where each figure comes from">
        <ul className="sg-fine">
          <li>TVL is DefiLlama's history for each chain averaged over 365 days.</li>
          <li>
            Yield is the fees paid to the people who supply the money rather than to the protocol itself, which DefiLlama calls supply side revenue. Where DefiLlama has no fee record for a protocol it's estimated from current pool rates or the protocol's own published rate, and the table names the source for each one.
          </li>
          <li>
            Losses are the full amount taken before anything came back, with the number of incidents returned in full, in part or not at all shown beside them.
          </li>
          <li>When one exploit affects other protocols the loss is only counted once for the protocol that was exploited and the others are marked by name.</li>
          <li>
            TVL now covers every EVM chain DefiLlama lists. The averages and yield use the {snapshot.methodology.evmChains.length} EVM chains with fee records, which hold about 97% of EVM TVL and are{' '}
            {joined(snapshot.methodology.evmChains)}.
          </li>
          <li>The Solana list holds incidents of any size while the EVM list mostly holds incidents of about $5M and above, so adding the smaller ones would raise the EVM figure.</li>
        </ul>
      </Fold>
      <Fold id="ch-ll" title="Why the total is lower than DefiLlama's" sum={`DefiLlama counts ${usd(llama.total)}`}>
          <ul className="sg-fine">
            <li>
              {usd(llama.exchanges)} of DefiLlama's total was taken from exchanges such as Binance in October 2026 and Bybit in February 2025, and those are left out here because this page is about DeFi.
            </li>
            <li>Its total also has losses from wallets, trading firms and a mining pool which are left out for the same reason.</li>
            <li>
              Chains that are neither Solana nor EVM aren't compared on this page, but the exploits page covers some of them under all chains such as Cetus at $223M on Sui and Osmosis at $5M.
            </li>
            <li>{usd(llama.defi)} of DefiLlama's total was taken from DeFi protocols on every chain, so that's the closest figure to the one here.</li>
            <li>The EVM list here also leaves out exit scams and thefts from a team's own wallets, and it only has a few incidents below $5M.</li>
          </ul>
      </Fold>
      </div>
    </>
  )
}

const age = (y: number | null) => (y == null ? 'Not known' : y < 1 ? `${Math.round(y * 12)} months` : `${y.toFixed(1)} years`)

function Venues({ list }: { list: Venue[] }) {
  const [all, setAll] = useState(false)
  const phone = usePhone()
  const { toggle, state } = useRows()
  if (!list.length) return null
  const figures = (v: Venue) => {
    const a = all && v.allTime ? v.allTime : null
    const paid = a ? a.yieldPaid : v.yieldPaid1y, taken = a ? a.grossLoss : v.grossLoss1y, y = a ? a.yieldRate : v.yieldRate, loss = a ? a.lossRateAnnualised : v.lossRate
    return {
      held: usd(a ? a.avgTvl : v.avgTvl), paid: paid == null ? 'Not tracked' : usd(paid), y: y == null ? 'n/a' : rate(y), taken: taken > 0 ? usd(taken) : 'None', loss: rate(loss), back: v.allHacksFullyRecovered && loss > 0,
      apy: v.liveApy == null ? 'n/a' : v.liveApy.minApy === v.liveApy.maxApy ? rate(v.liveApy.minApy) : `${rate(v.liveApy.minApy)} to ${rate(v.liveApy.maxApy)}`,
    }
  }
  return (
    <section className="sg-sec" aria-labelledby="ch-ve">
      <h2 className="sg-h2" id="ch-ve">
        Where tokenised real-world assets are deposited on Solana
      </h2>
      <p>These protocols take deposits of tokens such as eUSX, ACRED, USDY and BUIDL.</p>
      <div className="sg-chips" role="group" aria-label="Period">
        <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
          Last 12 months
        </button>
        <button type="button" aria-pressed={all} onClick={() => setAll(true)}>
          Since launch, per year
        </button>
      </div>
      {phone ? (
        <table className="sg-table use short">
          <caption className="vh">Protocols that take these deposits</caption>
          <tbody>
            {list.map((v) => {
              const f = figures(v), s = slugOf(v.name), st = state(v.name), on = st === 'open'
              return (
                <Fragment key={v.name}>
                  <tr className={on ? 'row on' : 'row'} onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button')) toggle(v.name) }}>
                    <th scope="row">
                      <span className="pline">
                        {s ? <Link href={`/p/${s}`} className="pname"><Logo name={v.name} />{label(v.name)}</Link> : <span className="pname"><Logo name={v.name} />{v.name}</span>}
                      </span>
                      <span className="psub">{f.apy === 'n/a' ? 'APY not available' : `APY ${f.apy}`}</span>
                    </th>
                    <td className="end"><span>{f.held}</span><small>average held</small></td>
                    <RowPlus name={label(v.name)} on={on} toggle={() => toggle(v.name)} />
                  </tr>
                  {st ? (
                    <tr className={on ? 'quick' : 'quick closing'}>
                      <td colSpan={3}><div className="roll"><div className="in"><div className="pad">
                        <Brief rows={[['Yield rate', f.y], ['Paid to suppliers', f.paid], ['Taken', f.taken], ['Loss rate', f.back ? `${f.loss} and returned in full` : f.loss], ['Age', age(v.ageYears)], ...v.cascadeExposure.map((c): [string, string] => ['Affected by', `${c.incident} on ${fmtDate(c.date)}`])]} />
                      </div></div></div></td>
                    </tr>
                  ) : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      ) : (
      <Scroll label="Deposit protocols table">
        <table className="sg-table wide venues">
          <caption className="vh">Protocols that take these deposits</caption>
          <thead>
            <tr>
              <th scope="col">Protocol</th>
              <th scope="col" className="num">
                Age
              </th>
              <th scope="col" className="num">
                Average TVL
              </th>
              <th scope="col" className="num">
                Paid to suppliers
              </th>
              <th scope="col" className="num">
                Yield rate
              </th>
              <th scope="col" className="num">
                APY now
              </th>
              <th scope="col" className="num">
                Taken
              </th>
              <th scope="col" className="num">
                Loss rate
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map((v) => {
              const f = figures(v), s = slugOf(v.name)
              return (
                <tr key={v.name}>
                  <th scope="row">
                    <span className="t"><Logo name={v.name} />{s ? <Link href={`/p/${s}`}>{label(v.name)}</Link> : v.name}</span>
                    {v.cascadeExposure.map((c) => (
                      <span key={c.incident} className="psub">
                        Affected by the {c.incident} exploit on {fmtDate(c.date)}
                      </span>
                    ))}
                  </th>
                  <td className="num">{age(v.ageYears)}</td>
                  <td className="num">{f.held}</td>
                  <td className="num">{f.paid}</td>
                  <td className="num">{f.y}</td>
                  <td className="num">{f.apy}</td>
                  <td className="num">{f.taken}</td>
                  <td className="num">
                    {f.loss}
                    {f.back ? <span className="psub">Returned in full</span> : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Scroll>
      )}
      <p className="sg-note gap">
        {all
          ? 'These are yearly figures since launch. Yield uses the current rate, and the loss rate is the total taken divided by average TVL and by the number of years.'
          : "Yield rate is what was paid over the year and APY now is the range across the pools today, taken from the protocol or DefiLlama. DefiLlama doesn't have a fee record for every pool so the amount paid can be lower than the APY suggests, and a protocol less than a year old has fewer months behind its figures."}
      </p>
      <details className="gap">
        <summary>Where each yield figure comes from</summary>
        <ul className="sg-fine">
          {list.map((v) => (
            <li key={v.name}>
              {label(v.name)} {yieldSource(v.yieldSource)}.
            </li>
          ))}
        </ul>
      </details>
    </section>
  )
}
