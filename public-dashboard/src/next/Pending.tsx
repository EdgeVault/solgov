// A small tag for changes that are waiting on a multisig. The list opens on hover, focus or a tap.
import { fmtDate } from './fmt'
import type { PView } from './model'
import { Tip } from './Term'

export function Pending({ p, mini }: { p: PView; mini?: boolean }) {
  const n = p.pending.length
  if (!n) return null
  const list = [...p.pending].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  return (
    <Tip
      title="Open proposals"
      className={mini ? 'sg-tag mini' : 'sg-tag'}
      text={
        <span className="sg-wait">
          {list.slice(0, 4).map((x) => (
            <span key={x.account}>
              {x.kind.charAt(0).toUpperCase() + x.kind.slice(1)}
              <small>{x.status === 'Approved' ? 'Approved' : 'Proposed'}{x.date ? ` on ${fmtDate(x.date)}` : ''} with {x.approvals} of {x.needed} approvals</small>
            </span>
          ))}
          {n > 4 ? <small>There are {n - 4} more</small> : null}
        </span>
      }
    >
      {mini ? <>{n}<span className="vh"> pending</span></> : `${n} pending`}
    </Tip>
  )
}
