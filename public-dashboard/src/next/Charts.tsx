// Charts: recorded exploits, how protocols are governed over time, and Solana beside EVM chains.
import { Logo } from './Logo'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { LineChart, Stats } from './Chart'
import type { Point } from './Chart'
import Chains from './Chains'
import Governance from './Governance'
import Money from './Money'
import { Flow } from './Flow'
import type { FlowItem } from './Flow'
import { useRows } from './Grow'
import { Incidents } from './Incidents'
import { fmtDate, plain } from './fmt'
import { isEntity } from './graph'
import { label, mapHref } from './linkText'
import { returned, keyOf, slugOf, usd } from './model'
import type { ExploitView, Site } from './model'
import type { ChartsView } from './NextEntry'
import { Link, Rest, RowPlus, Scroll, SOME, SubNav, useNarrow } from './ui'

const TABS = [
  { href: '/charts', label: 'Exploits' },
  { href: '/charts/money', label: 'Money' },
  { href: '/charts/governance', label: 'Governance' },
  { href: '/charts/chains', label: 'Solana and EVM' },
]

export default function Charts({ site, view }: { site: Site; view: ChartsView }) {
  useEffect(() => {
    document.title = `${view === 'exploits' ? 'Recorded exploits' : view === 'money' ? 'Where the money sits' : view === 'governance' ? 'Governance over time' : 'Solana and EVM'} | solgov`
  }, [view])
  return (
    <>
      <SubNav items={TABS} at={view === 'exploits' ? '/charts' : `/charts/${view}`} label="Charts" />
      {view === 'exploits' ? <Exploits site={site} /> : view === 'money' ? <Money site={site} /> : view === 'governance' ? <Governance site={site} /> : <Chains site={site} />}
    </>
  )
}

const sum = (l: { amountUsd: number }[]) => l.reduce((n, x) => n + x.amountUsd, 0)
const pct = (n: number) => `${Math.round(n * 100)}%`
const several = (n: number) => `${n} incident${n === 1 ? '' : 's'}`

function running(list: ExploitView[]): Point[] {
  let total = 0
  return [...list].sort((a, b) => a.date.localeCompare(b.date)).map((x) => ({ t: Date.parse(x.date), v: (total += x.amountUsd), name: x.name, add: x.amountUsd }))
}

function Total({ list, name }: { list: ExploitView[]; name: string }) {
  const points = useMemo(() => running(list), [list])
  const marks = useMemo(
    () => [...points].sort((a, b) => (b.add ?? 0) - (a.add ?? 0)).slice(0, 3).map((p) => ({ t: p.t, v: p.v, text: `${p.name}, ${usd(p.add ?? 0)}` })),
    [points],
  )
  return (
    <LineChart
      series={[{ name, points }]}
      fmt={usd}
      height={340}
      step
      fill
      marks={marks}
      label={`Total recorded as stolen over time, ${name}. It reaches ${usd(sum(list))} after ${several(list.length)}.`}
      table={
        <Scroll label={`${name} running total`}>
          <table className="sg-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Incident</th>
                <th scope="col" className="num">
                  Amount
                </th>
                <th scope="col" className="num">
                  Running total
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={i}>
                  <td className="mono nowrap">{fmtDate(new Date(p.t).toISOString())}</td>
                  <td>{p.name}</td>
                  <td className="num">{usd(p.add ?? 0)}</td>
                  <td className="num">{usd(p.v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      }
    />
  )
}

const CAME_BACK: Record<string, string> = {
  'Pledged by the team': 'The team has pledged to repay it.', 'In full': 'It was returned or repaid in full.', 'In part': 'Part of it was returned or repaid.',
  'None recorded': 'Nothing is recorded as returned or repaid.', 'Not recorded': "Whether anything was returned or repaid isn't recorded.",
}

const ALIAS: Record<string, string> = { Vectis: 'Vectis Finance' }
function Names({ names }: { names: string[] }) {
  return (
    <>
      {names.map((n, i) => {
        const s = slugOf(ALIAS[n] ?? n)
        return (
          <span key={n}>
            {i ? (i === names.length - 1 ? ' and ' : ', ') : ''}
            {s ? <Link href={`/p/${s}`}>{label(ALIAS[n] ?? n)}</Link> : isEntity(ALIAS[n] ?? n) ? <Link href={mapHref(ALIAS[n] ?? n)}>{n}</Link> : n}
          </span>
        )
      })}
    </>
  )
}

type Chain = 'Solana' | 'EVM' | 'all' | 'companies'

const CHAINS: [Chain, string][] = [['Solana', 'Solana'], ['EVM', 'EVM chains'], ['all', 'All chains'], ['companies', 'Exchanges and issuers']]
const SINCE: Record<Chain, string> = { Solana: 'Taken from Solana DeFi since 2022', EVM: 'Taken from DeFi on EVM chains since 2016', all: 'Taken from DeFi on every chain on the list', companies: 'Taken from exchanges and issuers since 2015' }

// Which other protocols each Solana incident reached, joined up like the other diagrams.
function Spread({ list }: { list: ExploitView[] }) {
  const { cols, links } = useMemo(() => {
    const one = (n: string): FlowItem => {
      const k = ALIAS[n] ?? n, s = slugOf(k)
      return { id: n, name: s ? label(k) : n, logo: k, href: s ? `/p/${s}` : isEntity(k) ? mapHref(k) : undefined, say: <><strong>{s ? label(k) : n}</strong> was named as affected in public reports.</> }
    }
    return {
      cols: [
        { title: 'The exploit', boxes: list.map((x) => ({ id: x.id, title: `${x.name}, ${x.date.slice(0, 4)}`, sub: `${usd(x.amountUsd)} taken`, logo: x.slug ? keyOf(x.slug) ?? x.name : x.name, say: `Public reports named ${x.affected.length} ${x.affected.length === 1 ? 'other' : 'others'} as affected.` })) },
        { title: 'Others affected', boxes: list.map((x) => ({ id: `${x.id}-a`, title: `${x.name} reached ${x.affected.length} ${x.affected.length === 1 ? 'other' : 'others'}`, items: x.affected.map(one), say: `These were affected by the ${x.name} exploit.` })) },
      ],
      links: list.map((x) => ({ a: x.id, b: `${x.id}-a` })),
    }
  }, [list])
  return <Flow className="spread" cols={cols} links={links} label="Other protocols affected by each Solana exploit" say={<>The names come from public reports. <Link href="/drift-2026">See the Drift exploit step by step</Link></>} />
}

function Exploits({ site }: { site: Site }) {
  const [chain, setChain] = useState<Chain>(() => (window.location.hash === '#companies' ? 'companies' : 'Solana'))
  const [added, setAdded] = useState(false)
  const [whole, setWhole] = useState(false)
  const phone = useNarrow(860)
  const { toggle, state } = useRows()
  const all = site.exploits
  const { sol, evm } = useMemo(
    () => ({ sol: all.filter((x) => x.id.startsWith('Solana-')), evm: all.filter((x) => x.id.startsWith('EVM-')) }),
    [all],
  )
  const rows = chain === 'Solana' ? sol : chain === 'EVM' ? evm : chain === 'companies' ? site.companyHacks : all
  const firms = chain === 'companies', updated = firms ? site.companyHacksUpdated : site.exploitsUpdated
  const keys = rows.filter((x) => x.category === 'signer')
  const largest = rows.reduce((a, b) => (b.amountUsd > a.amountUsd ? b : a), rows[0])
  const some = !whole && rows.length > SOME * 2
  const spread = useMemo(() => sol.filter((x) => x.affected.length).sort((a, b) => a.date.localeCompare(b.date)), [sol])
  const full = rows.filter((x) => x.recovered === 'full' && !x.pledged), part = rows.filter((x) => x.recovered === 'partial' && !x.pledged), pledged = rows.filter((x) => x.pledged)
  // A circle opens its own row in the list further down.
  const pick = (id: string) => {
    if (rows.findIndex((x) => x.id === id) >= SOME) flushSync(() => setWhole(true))
    if (state(id) !== 'open') toggle(id)
    const row = document.getElementById(`x-${id}`)
    row?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  return (
    <>
      <section className="sg-hero">
        <h1 className="sg-h1 small">Recorded exploits</h1>
        <p className="sg-lede">
          {firms ? (
            <>{pct(largest.amountUsd / sum(rows))} of the {usd(sum(rows))} taken from the exchanges and token issuers named on solgov went in the {largest.name} hack of {fmtDate(largest.date)}. These are kept out of the DeFi totals.</>
          ) : (
            <>{pct(sum(keys) / sum(rows))} of the {usd(sum(rows))} taken {chain === 'Solana' ? 'on Solana' : chain === 'EVM' ? 'on EVM chains' : 'across all chains'} went through a signer or admin key. The list covers DeFi and exchanges have a list of their own.</>
          )}
        </p>
        <div className="sg-chips" role="group" aria-label="Chain">
          {CHAINS.map(([k, t]) => (
            <button key={k} type="button" aria-pressed={chain === k} onClick={() => setChain(k)}>
              {t}
            </button>
          ))}
        </div>
      </section>

      <figure className="sg-fig tight" aria-labelledby="ex-to">
        <div className="top">
          <h2 className="sg-k" id="ex-to">
            {SINCE[chain]}
          </h2>
          <div className="sg-seg" role="group" aria-label="Drawing">
            <button type="button" aria-pressed={!added} onClick={() => setAdded(false)}>
              Each one
            </button>
            <button type="button" aria-pressed={added} onClick={() => setAdded(true)}>
              Added up
            </button>
          </div>
        </div>
        <div className="body">{added ? <Total list={rows} name={CHAINS.find(([k]) => k === chain)![1]} /> : <Incidents list={rows} onPick={pick} />}</div>
        {updated ? (
          <div className="foot">
            <span>{firms ? 'This covers thefts of $1M or more at companies named on solgov' : `The categories come from public reports${chain === 'Solana' ? '' : ' and outside Solana the list holds the larger incidents'}`}</span>
            <span>Updated {fmtDate(updated)}</span>
          </div>
        ) : null}
      </figure>
      <Stats
        items={[
          ['Recorded in total', usd(sum(rows)), several(rows.length)],
          ['Largest', usd(largest.amountUsd), largest.name],
          ['Returned or repaid in full', usd(sum(full)), `${several(full.length)}${pledged.length ? ` with a further ${usd(sum(pledged))} pledged` : ''}`],
          firms
            ? ['Taken on Solana', usd(rows.reduce((n, x) => n + x.solanaUsd, 0)), `${several(rows.filter((x) => x.solanaUsd).length)} reached wallets on Solana`]
            : ['Returned in part', usd(sum(part)), `${several(part.length)} shown at the full amount taken`],
        ]}
      />
      {chain === 'all' ? (
        <p className="sg-note gap" style={{ maxWidth: '60em' }}>
          Acala in August 2022 is counted at the $1.28B of aUSD that was minted in error, but most of it was burned afterwards and the realised loss was much smaller.
        </p>
      ) : null}

      {firms ? null : <section className="sg-sec" aria-labelledby="ex-sp">
        <h2 className="sg-h2" id="ex-sp">
          How far each one reached on Solana
        </h2>
        <Spread list={spread} />
      </section>}

      <section className="sg-sec" aria-labelledby="ex-li">
        <h2 className="sg-h2" id="ex-li">
          Every incident
        </h2>
        <p>This covers {firms ? 'exchanges and token issuers' : chain === 'all' ? 'all chains' : chain === 'EVM' ? 'EVM chains' : 'Solana'} with the newest first.</p>
        <Scroll label="Recorded exploits table">
          <table className={phone ? 'sg-table exploits short' : 'sg-table exploits'}>
            <caption className="vh">Recorded exploits with the newest first</caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">{firms ? 'Company' : 'Protocol'}</th>
                <th scope="col" className="num">
                  Amount
                </th>
                <th scope="col">What was used</th>
                <th scope="col">Returned or repaid</th>
                <th scope="col">Report</th>
                <th scope="col" className="c-pm"><span className="vh">Quick view</span></th>
              </tr>
            </thead>
            <tbody>
              {(some ? rows.slice(0, SOME) : rows).map((x) => {
                const st = state(x.id)
                const on = st === 'open'
                return (
                  <Fragment key={x.id}>
                    <tr
                      id={`x-${x.id}`}
                      className={on ? 'row on' : 'row'}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return
                        toggle(x.id)
                      }}
                    >
                      {phone ? null : <td className="mono nowrap">{fmtDate(x.date)}</td>}
                      <th scope="row">
                        <button type="button" className="pname" aria-expanded={on} onClick={() => toggle(x.id)}>
                          <Logo name={(x.slug && keyOf(x.slug)) || x.name} size={24} />
                          <span>
                            {x.name.replace(/\s*\(.*\)\s*$/, '')}
                            {chain !== 'Solana' ? <small>{x.chain}</small> : null}
                          </span>
                        </button>
                        {phone ? <span className="psub">{fmtDate(x.date)}</span> : null}
                      </th>
                      {phone ? (
                        <td className="end">
                          <span>{usd(x.amountUsd)}</span>
                          <small>{x.estimated ? 'Estimate' : x.categoryLabel}</small>
                        </td>
                      ) : (
                        <>
                          <td className="num">{usd(x.amountUsd)}{x.estimated ? <span className="psub">Estimate</span> : null}</td>
                          <td>{x.categoryLabel}</td>
                          <td data-l="Returned or repaid">{returned(x)}</td>
                          <td>{x.link ? <a href={x.link}>Source</a> : 'No link recorded'}</td>
                        </>
                      )}
                      <RowPlus on={on} />
                    </tr>
                    {st ? (
                      <tr className={on ? 'quick' : 'quick closing'}>
                        <td colSpan={7}>
                          <div className="roll">
                            <div className="in">
                              <div className="pad story">
                                {phone ? <p>{CAME_BACK[returned(x)]} {x.link ? <a href={x.link}>Source</a> : "There's no link recorded."}</p> : null}
                                {x.name.includes('(') ? <p className="muted">{x.name}.</p> : null}
                                {x.summary ? <p>{x.summary.replace(/\.?$/, '.')}</p> : null}
                                {x.note ? <p>{plain(x.note).replace(/\.?$/, '.')}</p> : null}
                                {x.affected.length ? (
                                  <p>
                                    It also affected <Names names={x.affected} />.
                                  </p>
                                ) : null}
                                {x.detail && x.detail !== x.summary ? (phone ? <details><summary>In technical terms</summary><p className="muted">{x.detail.replace(/\.?$/, '.')}</p></details> : <p className="muted">In technical terms: {x.detail.replace(/\.?$/, '.')}</p>) : null}
                                {x.slug ? (
                                  <p>
                                    <Link href={`/p/${x.slug}`} className="sg-btn solid">Open the {site.bySlug(x.slug)?.shortName ?? x.name.replace(/\s*\(.*\)\s*$/, '')} page</Link>
                                  </p>
                                ) : null}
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
        </Scroll>
        {some ? <Rest onClick={() => setWhole(true)} /> : null}
      </section>
    </>
  )
}
