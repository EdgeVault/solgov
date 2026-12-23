// Sections of a protocol page that stand on their own: the multisig switch, how a multisig has been used,
// the token and its holders, and what the team publishes.
import { useState } from 'react'
import type { GovActivityEntry } from '../hooks/useLiveData'
import { apart, BASIS, moneySay, usd } from './model'
import type { DetailsView, MultisigView, PView, Site, TokenView } from './model'
import { called } from './multisigs'
import { groupFor } from './shared'
import { sentence } from './ChangePath'
import { Term } from './Term'
import { Fold } from './Fold'
import { Grow } from './Grow'
import { fmtDate, hours, plain, plural, short } from './fmt'
import { Copy, explorer, Link, Named, Notes, Scroll, useShortList } from './ui'

const figure = (m: MultisigView) => (m.path.kind === 'dao' ? 'vote' : m.path.groups ? `${m.path.groups.need}/${m.path.groups.sets.length} groups` : m.path.threshold && m.path.voters ? `${m.path.threshold}/${m.path.voters}` : '')

// One protocol can run several multisigs. The switch redraws the figure, its timeline and the signer list.
export function MultisigSwitch({ list, shown, onPick }: { list: MultisigView[]; shown: MultisigView; onPick: (id: string) => void }) {
  return (
    <>
      <div className={list.length > 3 ? 'sg-pick ms many' : 'sg-pick ms'} role="group" aria-label="Shown in the drawing">
        {list.map((m) => (
          <button key={m.id} type="button" aria-pressed={m.id === shown.id} onClick={() => onPick(m.id)}>
            {m.name} <span className="mono">{figure(m)}</span>
          </button>
        ))}
      </div>
      {list.length > 3 ? (
        <label className="sg-picksel">
          <span>Shown</span>
          <select value={shown.id} onChange={(e) => onPick(e.target.value)}>
            {list.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} {figure(m)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </>
  )
}

export function MultisigLine({ m, all }: { m: MultisigView; all: MultisigView[] }) {
  return (
    <div className="sg-msline" aria-live="polite">
      <p className="sg-sentence">
        <Named name={m.name} say={sentence(m.path)} />
      </p>
      <p className="sg-note">
        {m.scope ? `${plain(m.scope).replace(/\.?$/, '.')} ` : ''}
        {m.basis === 'disclosed' || m.basis === 'announced'
          ? "These figures are from the team's own disclosure and solgov hasn't read this multisig on-chain."
          : m.basis === 'recorded' && !m.readAt && (m.path.kind === 'multisig' || m.path.kind === 'groups')
            ? "This was read on-chain when the entry was last checked and isn't part of the regular live read."
            : m.readAt
              ? `This was read on-chain on ${fmtDate(m.readAt)}.`
              : ''}
        {m.address ? (
          <>
            {' '}
            <a className="mono" href={explorer(m.address)} title={m.address}>
              {short(m.address)}
            </a>
          </>
        ) : null}
      </p>
      {m.money ? (
        <p className="sg-note">
          {moneySay(m.money)} {apart(m, all)} The balance was read on {fmtDate(m.money.readAt)}.
        </p>
      ) : null}
    </div>
  )
}

// The counts themselves, also opened under a row on the Activity page.
export function UseFacts({ p, m, u }: { p: PView; m: MultisigView; u: GovActivityEntry }) {
  const d = p.details
  const members = u.totalMembers ?? m.path.members
  const moves = [
    u.membersAdded && `${plural(u.membersAdded, 'signer')} added`,
    u.membersRemoved && `${plural(u.membersRemoved, 'signer')} removed`,
    u.thresholdChanges && plural(u.thresholdChanges, 'approval change'),
    u.timelockChanges && plural(u.timelockChanges, 'timelock change'),
  ].filter(Boolean)
  return (
    <dl className="sg-facts">
      <div>
        <dt>Transactions</dt>
        <dd>
          {u.totalTxs.toLocaleString('en-GB')}
          <small>{u.lastTxAt ? `The last one was on ${fmtDate(u.lastTxAt)}.` : "The date of the last one isn't recorded."}</small>
        </dd>
      </div>
      <div>
        <dt>Signers active</dt>
        <dd>
          {u.activeVoters90d ?? 'Not recorded'}
          {u.activeVoters90d != null && members ? ` of ${members} (${Math.round((100 * u.activeVoters90d) / members)}%)` : ''}
          <small>
            This is over the last 90 days.
            {u.neverSignedCount ? ` ${u.neverSignedCount} ${u.neverSignedCount === 1 ? 'has' : 'have'} never signed on this multisig.` : ''}
            {p.version !== 'Squads V4' ? ' Older multisig versions are often kept for rare changes so a low count can mean rare use.' : ''}
          </small>
        </dd>
      </div>
      <div>
        <dt>Proposals</dt>
        <dd>
          {u.approvedProposals.toLocaleString('en-GB')} approved
          <small>
            {u.rejectedProposals.toLocaleString('en-GB')} were rejected{u.rejectedProposals ? ` (${+((100 * u.rejectedProposals) / (u.approvedProposals + u.rejectedProposals)).toFixed(1)}%)` : ''} and {u.cancelledProposals.toLocaleString('en-GB')} were cancelled.
            {u.spendingLimitUses ? ` Spending limits were used ${plural(u.spendingLimitUses, 'time')}.` : ''}
          </small>
        </dd>
      </div>
      <div>
        <dt>Proposal to run</dt>
        <dd>
          {u.executionSamples > 0 ? `${hours(u.avgExecuteTimeH)} on average` : 'Not enough to measure'}
          {u.executionSamples > 0 ? (
            <small>
              The fastest was {hours(u.fastestExecuteH)} and the slowest was {hours(u.slowestExecuteH)} over {plural(u.executionSamples, 'proposal')}.
            </small>
          ) : null}
        </dd>
      </div>
      <div>
        <dt>Who does what</dt>
        <dd>
          {u.proposers} proposed, {u.approvers} approved and {u.executors} executed
          <small>
            This counts each signer once over its whole life.
            {u.rubberStampSigners ? ` ${u.rubberStampSigners} of them ${u.rubberStampSigners === 1 ? 'has' : 'have'} both proposed and executed.` : ''}
          </small>
        </dd>
      </div>
      <div>
        <dt>Setting changes</dt>
        <dd>
          {u.configChanges}
          {u.configChanges && u.configDates.length ? ` on ${plural(u.configDates.length, 'day')}` : ''}
          {moves.length ? <small>{moves.join(', ')}.</small> : null}
          {u.offHoursConfigChanges.offHours ? (
            <small>
              {u.offHoursConfigChanges.offHours} of {u.offHoursConfigChanges.total} were made between 22:00 and 06:00 UTC.
            </small>
          ) : null}
          {u.configDates.length ? (
            <details>
              <summary className="sg-note">Dates</summary>
              <p className="sg-note">{u.configDates.map((x) => fmtDate(x)).join(', ')}</p>
            </details>
          ) : null}
        </dd>
      </div>
      <div>
        <dt>Transaction fees</dt>
        <dd>{u.topFeePayerPct != null ? `One key paid ${u.topFeePayerPct}%` : 'Not recorded'}</dd>
      </div>
      {m.main && d.nonceSigners !== null ? (
        <div>
          <dt>
            <Term k="durableNonce">Pre-signed</Term>
          </dt>
          <dd>
            {d.nonceSigners ? `${plural(d.nonceSigners, 'signer')} with durable nonce use` : 'None seen'}
            <small>
              {d.nonceShared ? "These all go through one account that's been used over 1,000 times. " : ''}{d.nonceSigners ? 'Teams use these for hardware wallets and scheduled work.' : ''}
            </small>
          </dd>
        </div>
      ) : null}
      {m.main && d.dated ? (
        <div>
          <dt>Earlier notes</dt>
          <dd>
            {d.dated.defiKeys ? (
              <small>
                {plural(d.dated.defiKeys, 'signer key')} also used for DeFi transactions, while Squads recommended keys that are only used for governance.
              </small>
            ) : null}
            {d.dated.names.map((x) => (
              <small key={x.address}>
                {x.name}:{' '}
                <a className="mono" href={explorer(x.address)} title={x.address}>
                  {short(x.address)}
                </a>
              </small>
            ))}
            {d.dated.funders.map((x) => (
              <small key={x.name}>
                {plural(x.signers, 'signer')} first funded by {x.name}
                {x.first ? ` on ${fmtDate(x.first)}` : ''}.
              </small>
            ))}
            {d.dated.pipeline ? <small>{d.dated.pipeline}</small> : null}
            <small className="muted">These are from {fmtDate(d.dated.asOf)} and aren't refreshed.</small>
          </dd>
        </div>
      ) : null}
    </dl>
  )
}

export function Use({ p, m, many, loading }: { p: PView; m: MultisigView; many: boolean; loading: boolean }) {
  const u = m.use
  if (!u) {
    return many && m.address && m.path.kind === 'multisig' && !loading ? (
      <Fold id="sg-us" title="How it has been used" sum="Not counted for this multisig">
        <p>solgov only counts past activity for the main multisig so there's nothing counted for {m.name}.</p>
      </Fold>
    ) : null
  }
  return (
    <Fold id="sg-us" title={<>How the {many ? called(m.name) : 'multisig'} has been used</>} sum={`${u.totalTxs.toLocaleString('en-GB')} transactions${u.lastTxAt ? ` with the last on ${fmtDate(u.lastTxAt)}` : ''}`}>
      <p>This is counted from its full transaction history since {fmtDate(u.created)}.</p>
      <UseFacts p={p} m={m} u={u} />
    </Fold>
  )
}

export function Signers({ p, m, many }: { p: PView; m: MultisigView; many: boolean }) {
  if (m.path.kind !== 'multisig') return null
  const list = m.signers
  if (!list) {
    return many ? (
      <Fold id="sg-si" title={`Signers of ${m.name}`} sum="Keys not listed">
        <p>
          {m.basis === 'read'
            ? `It has ${m.path.members} members and ${m.path.voters} of them have a vote. solgov reads the approvals and timelock of this multisig but doesn't list its signer keys.`
            : "The signer keys of this multisig aren't part of what solgov reads."}
        </p>
      </Fold>
    ) : null
  }
  const same = list.every((x) => x.role === list[0].role)
  const groups: [string, typeof list][] = same
    ? [['', list]]
    : ([
        ['Can vote', list.filter((x) => x.canVote)],
        ["Can suggest or run a change but can't vote", list.filter((x) => !x.canVote && x.role !== 'None')],
        ['Listed with no permission', list.filter((x) => x.role === 'None')],
      ] as [string, typeof list][]).filter(([, g]) => g.length > 0)
  const bal = p.details.balances
  const hasBal = list.some((x) => Number.isFinite(bal[x.key]))
  return (
    <Fold id="sg-si" title={`Signers${many ? ` of ${m.name}` : ''}`} sum={`${list.length} members and ${list.filter((x) => x.canVote).length} with a vote`}>
      <p>
        {same ? (list[0].role === 'Full' ? ' Each one can suggest a change, approve it and run it.' : ` Each one has the ${list[0].role} permission.`) : ''} These are public keys read
        on-chain{hasBal ? ' along with the SOL each one holds' : ''}.
      </p>
      {groups.map(([title, g]) => (
        <div key={title || 'all'}>
          {title ? (
            <h3 className="sg-k gap">
              {title} ({g.length})
            </h3>
          ) : null}
          <ul className="sg-signers">
            {g.map((x) => (
              <li key={x.key}>
                <span>
                  <a className="mono" href={explorer(x.key)} title={x.key}>
                    {x.short}
                  </a>
                  {same || x.role === 'None' ? null : <span className="muted r"> {x.role === 'Full' ? 'full' : x.role.toLowerCase()}</span>}
                </span>
                <span className="end">
                  {Number.isFinite(bal[x.key]) ? <span className="mono muted">{bal[x.key].toFixed(2)} SOL</span> : null}
                  <Copy text={x.key} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Fold>
  )
}

export function AllMultisigs({ p, site, shown, onPick }: { p: PView; site: Site; shown: string; onPick: (id: string) => void }) {
  const [roles, rest] = useShortList(p.roles)
  if (p.roles.length === 0) return null
  const group = groupFor(site, p)
  const money = p.multisigs.some((m) => m.money)
  const viewOf = (address: string | null, role: string) => p.multisigs.find((m) => (address ? m.address === address : m.address === null && plain(role).startsWith(m.name)))
  return (
    <Fold id="sg-om" title={p.roles.length > 1 ? `Every ${p.kind === 'groups' ? 'route' : 'multisig'} and key it lists` : 'What the multisig controls'} sum={p.roles.length > 1 ? `${p.roles.length} listed` : undefined}>
      <Scroll label="Multisigs table">
        <table className="sg-table wide roles stack">
          <caption>
            {p.rolesNote ? (
              <p className="ink2">
                {plain(p.rolesNote)}
                {p.details.rolesSource ? (
                  <>
                    {' '}
                    <a href={p.details.rolesSource}>Source</a>
                  </>
                ) : null}
              </p>
            ) : null}
          </caption>
          <thead>
            <tr>
              <th scope="col">Role</th>
              <th scope="col">Approvals</th>
              <th scope="col">Timelock</th>
              <th scope="col">Roles split</th>
              {money ? <th scope="col">Holds</th> : null}
              <th scope="col">Basis</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => {
              const v = viewOf(r.address, r.role)
              return (
                <tr key={r.role}>
                  <th scope="row">
                    <span className="t">{plain(r.role)}</span>
                    <span className="psub">{plain(r.scope)}</span>
                    {v && p.multisigs.length > 1 ? (
                      v.id === shown ? (
                        <span className="psub">Shown in the drawing</span>
                      ) : (
                        <button
                          type="button"
                          className="sg-inline"
                          aria-label={`Show ${v.name} in the drawing`}
                          onClick={() => {
                            onPick(v.id)
                            document.getElementById('sg-pf-t')?.scrollIntoView({ block: 'start' })
                          }}
                        >
                          Show in the drawing
                        </button>
                      )
                    ) : null}
                  </th>
                  <td className="mono" data-l="Approvals">{v?.path.kind === 'dao' ? (v.path.council ? `Token vote or ${v.path.council.threshold}/${v.path.council.seats} council` : 'Token vote') : r.threshold ?? 'Not recorded'}</td>
                  <td className="mono" data-l="Timelock">{r.timelock?.startsWith('N/A') ? 'No setting' : r.timelock ?? 'Not recorded'}</td>
                  <td data-l="Roles split">{r.roleSeparation === true ? 'Yes' : r.roleSeparation === false ? 'No' : r.status === 'verified' ? 'N/A' : 'Not recorded'}</td>
                  {money ? <td className="mono" data-l="Holds">{v?.money ? (v.money.usd < 1 ? (v.money.unpricedTokens ? 'No price' : 'Empty') : usd(v.money.usd)) : 'Not read'}</td> : null}
                  <td data-l="Basis">
                    {v ? BASIS[v.basis] : r.status === 'verified' ? 'Read on-chain' : r.status === 'disclosed' ? 'Team disclosure' : 'Announced by the team'}
                    {r.address ? (
                      <a className="psub mono" href={explorer(r.address)} title={r.address}>
                        {short(r.address)}
                      </a>
                    ) : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Scroll>
      {rest}
      {group ? (
        <p className="gap" style={{ maxWidth: '46em' }}>
          You can <a href="#sg-sw">see which signers are on more than one</a> or <Link href="/activity">compare with other teams</Link>.
        </p>
      ) : null}
    </Fold>
  )
}

const price = (n: number) => (n >= 1 ? `$${n.toFixed(2)}` : `$${n.toPrecision(3)}`)

export function Token({ p, t }: { p: PView; t: TokenView }) {
  const [open, setOpen] = useState(false)
  const rows = open ? t.holders : t.holders.slice(0, 3)
  return (
    <Fold id="sg-to" title={`The ${t.symbol} token`} sum={`${t.listFrom ? 'Ten large' : 'Ten largest'} holders ${t.daily ? 'have' : 'had'} ${t.topPct.toFixed(0)}%`}>
      <p>
        This shows who can create or freeze it and its ten largest holders. {t.daily ? `solgov reads it every day and this is from ${fmtDate(t.readAt)}.` : `It's a saved read from ${fmtDate(t.readAt)} so prices and balances have moved since.`}{t.listFrom ? ` It has too many holders to list again each day so these are the ten from ${fmtDate(t.listFrom)} with their latest balances.` : ''}
      </p>
      <dl className="sg-facts">
        <div>
          <dt>Mint key</dt>
          <dd>{t.mintAuthority}</dd>
        </div>
        <div>
          <dt>Freeze key</dt>
          <dd>{t.freezeAuthority}</dd>
        </div>
        <div>
          <dt>Market value</dt>
          <dd>
            {t.marketCapUsd ? usd(t.marketCapUsd) : 'Not recorded'}
            <small>{t.priceUsd ? `This is at ${price(t.priceUsd)} a token with prices from ${t.daily ? 'DefiLlama' : 'Jupiter'}.` : `Prices come from ${t.daily ? 'DefiLlama' : 'Jupiter'}.`}</small>
          </dd>
        </div>
        <div>
          <dt>Token</dt>
          <dd>
            <a className="mono" href={`https://solscan.io/token/${t.mint}`} title={t.mint}>
              {short(t.mint)}
            </a>
            {t.program ? (
              <small>
                {t.program}.{t.powers ? (t.powers.length ? ` ${t.powers.join('. ')}.` : ' No extension authorities are set.') : ''}
              </small>
            ) : null}
          </dd>
        </div>
      </dl>
      <Grow on={open}>
      <Scroll label={`Largest ${t.symbol} holders`}>
        <table className="sg-table holders">
          <caption>
            <h3 className="sg-h3 gap2">{t.listFrom ? 'These ten' : 'The ten largest'} holders {t.daily ? 'have' : 'had'} {t.topPct.toFixed(1)}% of supply</h3>
            <p className="sg-note">
              {t.topSplit}.{' '}
              {t.linked.length
                ? t.linked.map((n) => `${n} of these wallets share the same first funder.`).join(' ')
                : ''}{' '}
              Holder names are public labels from Helius.
            </p>
          </caption>
          <thead>
            <tr>
              <th scope="col">Holder</th>
              <th scope="col">Type</th>
              <th scope="col" className="num">
                Value
              </th>
              <th scope="col" className="num">
                Share
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.owner}>
                <th scope="row">
                  <a className={h.name ? undefined : 'mono'} href={explorer(h.owner)} title={h.owner}>
                    {h.name ?? short(h.owner)}
                  </a>
                  {h.tags.length ? <span className="psub">{h.tags.join(', ')}</span> : null}
                  {h.linked ? <span className="psub">Shares a first funder with another holder here</span> : null}
                </th>
                <td>{h.custody}</td>
                <td className="num">{h.usd != null ? usd(h.usd) : 'Not priced'}</td>
                <td className="num">{h.pct.toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      </Grow>
      {t.holders.length > 3 ? (
        <button type="button" className="sg-btn gap2" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show the three largest' : `Show all ${t.holders.length} for ${p.shortName}`}
        </button>
      ) : null}
    </Fold>
  )
}

const contactText = (c: string) => c.split(/,\s*/).slice(0, 3).map((x) => x.replace(/^(email|link|discord|twitter|telegram):/i, '').replace(/^https?:\/\//, '').replace(/\/$/, '')).join(', ')

export function Published({ p }: { p: PView }) {
  const d: DetailsView = p.details
  const c = d.contacts
  const s = d.stated
  if (!p.notes && !c && !s) return null
  return (
    <Fold id="sg-no" title="From the team's documents" sum="What the team says with sources">
      {p.notes ? (
        <>
          <Notes kind="body">
            <p>{plain(p.notes.text)}</p>
          </Notes>
          <p className="sg-note gap">
            {p.notes.source ? <a href={p.notes.source}>Source</a> : 'No source link on record'}
            {p.notes.updatedAt ? ` with the note updated on ${fmtDate(p.notes.updatedAt)}` : ''}
          </p>
        </>
      ) : null}
      {s || c ? (
        <dl className="sg-kv">
          {s?.compliance.length ? (
            <div>
              <dt>Compliance as stated by the team</dt>
              <dd>
                {s.compliance.join(', ')}. {s.complianceLink ? <a href={s.complianceLink}>Source</a> : null}
              </dd>
            </div>
          ) : null}
          {s?.custody || s?.custodyNote ? (
            <div>
              <dt>Custody as stated by the team</dt>
              <dd>{[s.custody, s.custodyNote].filter(Boolean).map((x) => plain(x!).replace(/\.?$/, '.')).join(' ')}</dd>
            </div>
          ) : null}
          {s?.other ? (
            <div>
              <dt>Also stated by the team</dt>
              <dd>
                {plain(s.other)}
                {s.updatedAt ? <span className="muted"> This was updated on {fmtDate(s.updatedAt)}.</span> : null}
              </dd>
            </div>
          ) : null}
          {c ? (
            <div>
              <dt>Security contact in the program</dt>
              <dd>
                {c.withTxt ? `${c.withTxt} of ${c.programs} program${c.programs === 1 ? '' : 's'} carr${c.withTxt === 1 ? 'ies' : 'y'} a security.txt` : `No security.txt found in ${c.programs === 1 ? 'its program' : `its ${c.programs} programs`}`}
                {c.contact ? `: ${contactText(c.contact)}` : ''}.{' '}
                {c.policy && /^https?:\/\//.test(c.policy) ? <><a href={c.policy.split(/[\s,]/)[0]}>Policy</a>.{' '}</> : null}
                {c.withMeta ? `${c.withMeta} of ${c.programs} also ${c.withMeta === 1 ? 'has' : 'have'} a security metadata account.` : 'None of them has a security metadata account, which is the newer standard.'}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </Fold>
  )
}
