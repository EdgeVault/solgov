// Everything recorded for one protocol, across all of its multisigs and programs.
import { useMemo, useState } from 'react'
import type { EventView, History, PView, Site } from './model'
import { fmtDate, fmtTime } from './fmt'
import { EventText, Strip } from './ui'

const KINDS = [
  { k: 'all', label: 'Everything' },
  { k: 'settings', label: 'Signers, approvals and timelocks' },
  { k: 'code', label: 'Program upgrades' },
  { k: 'activity', label: 'Proposals' },
] as const
const START = 6
const NO_NAME = 'Programs with no name', OTHER = 'Everything else'

function Row({ e }: { e: EventView }) {
  return (
    <li>
      <span className="d">{fmtDate(e.at)}</span>
      <span>
        <EventText e={e} part={e.part} />
        {e.parts && e.parts.length > 1 ? (
          <details>
            <summary className="sg-note">See the {e.parts.length} recorded steps</summary>
            <ul>
              {e.parts.map((x) => (
                <li key={x.id} className="x">
                  {fmtTime(x.at)} {x.label}
                  {x.detail ? `, ${x.detail}` : ''}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </span>
    </li>
  )
}

export function ProtocolActivity({ p, site, log }: { p: PView; site: Site; log: History }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]['k']>('all')
  const [on, setOn] = useState('')
  const [all, setAll] = useState(false)
  // Without its own log the page still has whatever the main feed holds for it.
  const events = useMemo(() => (log.failed ? site.events.filter((e) => e.slug === p.slug) : log.events), [log, site.events, p.slug])
  const partOf = useMemo(() => {
    const own = p.multisigs.length > 1 ? 'Main multisig' : 'The multisig'
    return (e: EventView) => e.on ?? (e.group === 'code' ? NO_NAME : e.group === 'activity' || /^(Config|Timelock|Threshold|Signer|Voters|ExternalAdmin)/.test(e.type) ? own : OTHER)
  }, [p.multisigs])
  const kinds = KINDS.filter((x) => x.k === 'all' || events.some((e) => e.group === x.k))
  const parts = useMemo(() => [...new Set(events.map(partOf))].sort((a, b) => Number(a === NO_NAME || a === OTHER) - Number(b === NO_NAME || b === OTHER) || a.localeCompare(b)), [events, partOf])
  const list = events.filter((e) => (kind === 'all' || e.group === kind) && (!on || partOf(e) === on))
  const shown = all ? list : list.slice(0, START)
  const filters = events.length > START
  return (
    <section className="sg-sec" aria-labelledby="sg-hi">
      <h2 className="sg-h2" id="sg-hi">
        Activity
      </h2>
      <p>
        {log.loading
          ? 'Loading.'
          : events.length
            ? `These are the changes recorded on-chain across every ${p.shortName} multisig and program that solgov tracks with the newest first.`
            : log.failed
              ? "The change log couldn't be loaded."
              : "There's no change on record for this protocol."}
      </p>
      {filters && kinds.length > 2 ? (
        <Strip className="sg-chips" label="Kind of change" at={kind}>
          {kinds.map((x) => (
            <button key={x.k} type="button" aria-pressed={kind === x.k} onClick={() => { setKind(x.k); setAll(false) }}>
              {x.label}
            </button>
          ))}
        </Strip>
      ) : null}
      {filters && parts.length > 1 ? (
        <div className="sg-ctl">
          <label>
            Multisig or program
            <select value={on} onChange={(e) => { setOn(e.target.value); setAll(false) }}>
              <option value="">All of them</option>
              {parts.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
      {shown.length ? (
        <ul className="sg-list" style={{ marginTop: 12 }}>
          {shown.map((e) => (
            <Row key={e.id} e={e} />
          ))}
        </ul>
      ) : events.length ? (
        <p style={{ marginTop: 12 }}>There's no change of this kind on record there.</p>
      ) : null}
      {list.length > shown.length ? (
        <button type="button" className="sg-btn" style={{ marginTop: 16 }} onClick={() => setAll(true)}>
          Show all {list.length}
        </button>
      ) : null}
      {events.some((e) => e.group === 'code') ? <p className="sg-note" style={{ marginTop: 12 }}>For code updated before solgov began its log only the last update of each program is listed.</p> : null}
    </section>
  )
}
