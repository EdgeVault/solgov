// Vault and market signals from Yieldbay. They are Yieldbay's own readings, so each list says whose they are
// and when they were last fetched.
import { Fold } from './Fold'
import { Logo } from './Logo'
import { displayName } from '../data/displayNames'
import { useYieldbayHealth, YIELDBAY_TO_SOLGOV } from '../hooks/useYieldbayHealth'
import type { YieldbayEvent } from '../hooks/useYieldbayHealth'
import { fmtDate, fmtDateTime } from './fmt'
import { slugOf } from './model'
import { Link } from './ui'

const HEALTH = 'https://app.yieldbay.fi/health'
export const yieldbayCovers = (key: string) => Object.values(YIELDBAY_TO_SOLGOV).some((l) => l.includes(key))

const LEVEL: Record<YieldbayEvent['severity'], string> = { critical: 'critical', warning: 'a warning', info: 'information' }
const STATUS: Record<YieldbayEvent['status'], string> = { open: 'Open', detected: 'Detected', recovered: 'Recovered', normalized: 'Back to normal' }
const DAY = 86400_000

function text(e: YieldbayEvent): string {
  const t = e.display?.summary ?? `${e.entity?.name ?? 'An account'}, ${e.field?.label ?? 'a value'} changed`
  return t.replace(/ · /g, ', ').replace(/\.?$/, '.')
}

function Fetched({ at }: { at: string | null }) {
  if (!at) return null
  const old = Date.now() - Date.parse(at) > DAY
  return (
    <>
      They were last fetched on {fmtDateTime(at)}{old ? ' and nothing newer has come through since' : ''}.
    </>
  )
}

const newest = (a: YieldbayEvent, b: YieldbayEvent) => (b.started_at || b.updated_at).localeCompare(a.started_at || a.updated_at)

function Row({ e, who }: { e: YieldbayEvent; who: boolean }) {
  const names = YIELDBAY_TO_SOLGOV[e.protocol] ?? []
  return (
    <li>
      <span className="d">{fmtDate(e.started_at || e.updated_at)}</span>
      {who ? (
        <span className="who">
          {names.length === 1 && slugOf(names[0]) ? <Link href={`/p/${slugOf(names[0])}`}><Logo name={names[0]} />{displayName(names[0])}</Link> : names.length === 1 ? names[0] : e.protocol_name}
        </span>
      ) : null}
      <span>
        <span className="t">{text(e)}</span>
        <span className="x">
          {' '}
          {STATUS[e.status] ?? e.status} and marked as {LEVEL[e.severity] ?? e.severity} by Yieldbay.{e.links?.explorer ? <> <a href={e.links.explorer}>Account</a></> : null}
        </span>
      </span>
    </li>
  )
}

// On the Changes page: every signal Yieldbay has sent.
export function YieldbayFeed({ slug }: { slug: string | null }) {
  const y = useYieldbayHealth()
  const list = [...y.events].filter((e) => !slug || (YIELDBAY_TO_SOLGOV[e.protocol] ?? []).some((n) => slugOf(n) === slug)).sort(newest)
  return (
    <section className="sg-sec" aria-labelledby="yb-h">
      <h2 className="sg-h2" id="yb-h">
        Signals from Yieldbay
      </h2>
      <p>
        <a href={HEALTH}>Yieldbay</a> watches vault balances, prices and market settings so these are its readings rather than solgov's. <Fetched at={y.fetchedAt} />
      </p>
      {list.length ? (
        <ul className="sg-list three">
          {list.map((e) => (
            <Row key={e.id} e={e} who />
          ))}
        </ul>
      ) : (
        <p>{y.loading ? 'Loading.' : 'There are no signals to show right now.'}</p>
      )}
    </section>
  )
}

// On a protocol page, for the protocols Yieldbay covers: open signals only.
export function YieldbayOpen({ name, short }: { name: string; short: string }) {
  const y = useYieldbayHealth()
  const list = [...(y.bySolgovName[name] ?? [])].sort(newest)
  if (!list.length) return null
  return (
    <Fold id="sg-yb" title="Open signals from Yieldbay" sum={y.fetchedAt && Date.now() - Date.parse(y.fetchedAt) > 2 * DAY ? `Last fetched on ${fmtDate(y.fetchedAt)}` : `${list.length} open`}>
      <p>
        <a href={HEALTH}>Yieldbay</a> watches vault balances, prices and market settings at {short} so these are its readings rather than solgov's. <Fetched at={y.fetchedAt} />
      </p>
      <ul className="sg-list">
        {list.slice(0, 4).map((e) => (
          <Row key={e.id} e={e} who={false} />
        ))}
      </ul>
      {list.length > 4 ? (
        <details className="gap">
          <summary>Show the other {list.length - 4}</summary>
          <ul className="sg-list">
            {list.slice(4).map((e) => (
              <Row key={e.id} e={e} who={false} />
            ))}
          </ul>
        </details>
      ) : null}
    </Fold>
  )
}
