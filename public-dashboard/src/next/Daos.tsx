// DAOs that change things by a token vote on Realms. A different model from a multisig, so it has its own page.
import { Logo } from './Logo'
import { useEffect, useMemo, useState } from 'react'
import type { DaoProfile } from '../hooks/useLiveData'
import { fmtDate, fmtTime, hours } from './fmt'
import { describeEvent, usd } from './model'
import type { ExploitView, Site } from './model'
import { Link } from './ui'

const LABELS: Record<string, string> = {
  ProposalCreated: 'Proposal made',
  TreasuryProposal: 'Proposal to move treasury funds',
  VoteConcentration: 'Votes concentrated in few wallets',
  ConfigChange: 'Voting rules changed',
}

// The largest number the setting can hold means making proposals by token weight is switched off.
const OFF = 1.8e19

function count(n: number): string {
  if (n >= 1e9) return `${+(n / 1e9).toFixed(1)}B`
  if (n >= 1e6) return `${+(n / 1e6).toFixed(1)}M`
  return Math.round(n).toLocaleString('en-GB')
}

// One row for each voting rule, one column for each DAO. A cell holds the value and, where it helps, what it means.
const RULES: { title: string; note: string; cell: (d: DaoProfile) => [string, string?]; hide?: (l: DaoProfile[]) => boolean }[] = [
  { title: 'Votes needed to pass', note: 'The share of voting tokens that have to vote yes, which is called the quorum.', cell: (d) => [/^\d/.test(d.quorumLabel) ? `${parseFloat(d.quorumLabel)}%` : d.quorumLabel] },
  {
    title: 'Council seats needed', note: 'A council is a small group that can also approve a proposal without a vote of token holders.', hide: (l) => !l.some((d) => d.council !== undefined),
    cell: (d) => (d.council === undefined ? ['Not read'] : d.council === null ? ['No council'] : [`${d.council.threshold} of ${d.council.seats}`, d.council.lowest < d.council.threshold ? `${d.council.lowest} of ${d.council.seats} is enough on some of its other accounts.` : undefined]),
  },
  { title: 'Voting stays open', note: 'How long people have between the proposal and the close of the vote.', cell: (d) => [hours(d.votingPeriodHours)] },
  { title: 'Wait after passing', note: 'How long it takes before a passed proposal can run.', cell: (d) => [d.timelockHours > 0 ? hours(d.timelockHours) : 'None'] },
  {
    title: 'To make a proposal', note: 'How much voting weight a wallet needs.',
    cell: (d) => (d.proposalThresholdRaw >= OFF ? ['Not possible with tokens alone', 'The minimum is set to the highest possible number.'] : [d.proposalThresholdTokens > 0 ? `${count(d.proposalThresholdTokens)} tokens` : 'No minimum']),
  },
  { title: 'Cost of enough votes', note: "What the quorum share of the token is worth at market cap.", cell: (d) => [d.costToSeizeUsd > 0 ? usd(d.costToSeizeUsd) : 'Not priced'] },
  {
    title: 'What a vote can move', note: 'The money held in the accounts the vote controls directly.',
    cell: (d) => [d.governanceHeldUsd >= 100 ? usd(d.governanceHeldUsd) : 'Under $100', d.holdsUnpricedTokens ? "Some tokens have no price so they aren't counted." : undefined],
  },
  { title: 'Token market cap', note: 'The supply multiplied by the price.', cell: (d) => [d.tokenMcapUsd > 0 ? usd(d.tokenMcapUsd) : 'Not priced'] },
  { title: 'How votes count', note: 'A plugin is an added program that sets the weight of each vote or locks tokens.', cell: (d) => [d.voterWeightPlugin ? 'Through a plugin' : 'One token is one vote'] },
  { title: 'Proposals', note: 'Every one that was ever made and how many are open for voting now.', cell: (d) => [String(d.totalProposals), d.liveProposals ? `${d.liveProposals} open now` : 'None open now'] },
]

function Rules({ list, exploits }: { list: DaoProfile[]; exploits: ExploitView[] }) {
  return (
    <table className="sg-table daos">
      <caption className="vh">Voting rules of each DAO</caption>
      <thead>
        <tr>
          <th scope="col">Rule</th>
          {list.map((d) => (
            <th key={d.realm} scope="col">
              <a href={`https://app.realms.today/dao/${d.realm}`}><Logo name={d.name} size={24} />{d.name}</a>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {RULES.filter((r) => !r.hide?.(list)).map((r) => (
          <tr key={r.title}>
            <th scope="row">
              <span className="t">{r.title}</span>
              <span className="psub">{r.note}</span>
            </th>
            {list.map((d) => {
              const [v, n] = r.cell(d)
              return (
                <td key={d.realm} data-l={d.name}>
                  <span className="v">{v}</span>
                  {n ? <span className="psub">{n}</span> : null}
                </td>
              )
            })}
          </tr>
        ))}
        <tr>
          <th scope="row">
            <span className="t">Exploits on record</span>
            <span className="psub">These come from the <Link href="/charts">list of exploits</Link>.</span>
          </th>
          {list.map((d) => {
            const x = exploits.find((e) => e.name === d.name)
            return (
              <td key={d.realm} data-l={d.name}>
                <span className="v">{x ? usd(x.amountUsd) : 'None'}</span>
                {x ? <span className="psub">{x.categoryLabel}, {fmtDate(x.date)}</span> : null}
              </td>
            )
          })}
        </tr>
      </tbody>
    </table>
  )
}

export default function Daos({ site }: { site: Site }) {
  useEffect(() => {
    document.title = 'DAOs | solgov'
  }, [])
  const list = site.live.liveDaos
  const [limit, setLimit] = useState(40)
  const feed = useMemo(() => {
    const names = new Set(list.map((d) => d.name))
    return site.live.liveActivity.filter((e) => names.has(e.protocol)).sort((a, b) => (b.timestamp || b.date).localeCompare(a.timestamp || a.date))
  }, [list, site.live.liveActivity])
  const voted = site.list.filter((p) => p.kind === 'dao')
  return (
    <>
      <section className="sg-hero">
        <h1 className="sg-h1 small">DAOs that decide by token vote</h1>
        <p className="sg-lede">
          Token holders in these DAOs vote on Realms and a vote that passes can move funds or change the rules. {list.length && list.every((d) => d.council) ? 'Each one also has a council of a few seats that can approve a proposal without that vote. ' : ''}There's no fixed list of signers so solgov reads the voting rules instead.
        </p>
      </section>
      {list.length ? (
        <>
          <Rules list={list} exploits={site.exploits} />
          <p className="sg-note gap">
            These were read on {fmtDate(list[0].updatedAt)} and each name opens the DAO on Realms. Where a vote can only move a little the treasury is usually held somewhere else, such as a separate multisig or wallet.
          </p>
        </>
      ) : <p className="gap2">{site.source === 'loading' ? 'Loading the latest read.' : "The DAO read isn't available right now."}</p>}

      <section className="sg-sec" aria-labelledby="da-ac">
        <h2 className="sg-h2" id="da-ac">
          Recent DAO activity
        </h2>
        {feed.length ? (
          <>
            <ul className="sg-list three votes">
              {feed.slice(0, limit).map((e, i) => ({ e, i, said: describeEvent(e) })).map(({ e, i, said }) => (
                <li key={`${e.timestamp || e.date}-${i}`}>
                  <span className="d">
                    {fmtDate(e.timestamp || e.date)}
                    {e.timestamp ? `, ${fmtTime(e.timestamp)} UTC` : ''}
                  </span>
                  <span className="who"><Logo name={e.protocol} />{e.protocol}</span>
                  <span>
                    <span className="t">{LABELS[e.type] ?? said.label}</span>
                    {said.detail ? <span className="x">. {said.detail}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
            {feed.length > limit ? (
              <button type="button" className="sg-btn gap2" onClick={() => setLimit((n) => n + 80)}>
                Show older activity
              </button>
            ) : null}
          </>
        ) : (
          <p>{site.source === 'loading' ? 'Loading.' : "There's no proposal or rule change in the recent record."}</p>
        )}
      </section>

      {voted.length ? (
        <section className="sg-sec side" aria-labelledby="da-pr">
          <h2 className="sg-h2" id="da-pr">
            Protocols run by a DAO vote
          </h2>
          <p>
            {voted.map((p, i) => (
              <span key={p.slug}>
                {i ? (i === voted.length - 1 ? ' and ' : ',\u2002') : ''}
                <Link href={`/p/${p.slug}`}><Logo name={p.key} size={18} />{p.shortName}</Link>
              </span>
            ))}
            {' '}are changed by a vote so their drawings show that instead of signers.
          </p>
        </section>
      ) : null}
    </>
  )
}
