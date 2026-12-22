// Which wallets sit on more than one multisig: one row for each multisig, one column for each wallet, and a
// line joining the dots of a wallet that is on several. Two wallets can belong to one person, which the
// chain does not show, so nothing here is called independent.
import { useState } from 'react'
import type { IndependenceGroup } from '../hooks/useLiveData'
import { fmtDate, fmtDuration, joined, plain } from './fmt'
import { namesOf, sharedText } from './shared'
import { moneyOf, usd } from './model'
import type { Site } from './model'
import { explorer } from './ui'
import { useHold } from './touch'
import { useWidth } from './width'

export interface WalletRow { name: string; sub?: string; held?: string; keys: { key: string; votes: boolean }[] }

// The signer lists behind one group, or null when any of them is not part of what solgov reads.
function walletRows(site: Site, g: IndependenceGroup): WalletRow[] | null {
  const n = namesOf(g)
  const rows: WalletRow[] = []
  for (const m of g.multisigs) {
    const p = site.list.find((v) => v.key === m.label)
    const [at, other] = Object.entries(site.live.liveMultisigs).find(([a, x]) => a === m.address || x.label === m.label) ?? []
    const keys = p?.signers?.map((s) => ({ key: s.key, votes: s.canVote })) ?? other?.members.map((x) => ({ key: x.key, votes: /Full|Vote/.test(x.role) }))
    if (!keys?.length) return null
    const t = p ? p.threshold : other!.threshold, w = p ? p.timelockSeconds : other!.timelockSeconds
    const held = moneyOf(site.live, m.address ?? p?.multisigAddress ?? at)
    rows.push({ name: plain(n.get(m.label) ?? m.label).replace(/^./, (c) => c.toUpperCase()), sub: `${t}/${keys.filter((k) => k.votes).length} with ${w ? `${fmtDuration(w)} wait` : 'no wait'}`, held: held ? (held.usd >= 1 ? `Holds ${usd(held.usd)}` : 'Holds nothing') : undefined, keys })
  }
  return rows
}

export function WalletGrid({ rows, named = true }: { rows: WalletRow[]; named?: boolean }) {
  const [hot, setHot] = useState<string | null>(null)
  const hold = useHold(() => setHot(null))
  const on = (k: string) => rows.map((r) => r.keys.some((x) => x.key === k))
  const cols = [...new Set(rows.flatMap((r) => r.keys.map((k) => k.key)))]
    .map((key) => ({ key, at: on(key) }))
    .sort((a, b) => b.at.filter(Boolean).length - a.at.filter(Boolean).length || b.at.map(Number).join('').localeCompare(a.at.map(Number).join('')))
  const [ref, w] = useWidth()
  const n = cols.length, H = rows.some((r) => r.held) ? 68 : w < 360 ? 62 : 46, W = w / n, R = Math.min(8, W * 0.36)
  const shared = cols.filter((c) => c.at.filter(Boolean).length > 1).length
  const c = cols.find((x) => x.key === hot)
  return (
    <div className="sg-wal">
      <div className="g">
        <ul style={{ gridAutoRows: H }}>
          {rows.map((r) => (
            <li key={r.name}>
              <strong>{r.name}</strong>
              {r.sub ? <small>{r.sub}</small> : null} {r.held ? <small>{r.held}</small> : null}
            </li>
          ))}
        </ul>
        <div className="d" ref={ref}>
        <svg width={n * W} height={rows.length * H} aria-hidden="true" {...hold}>
          {rows.map((r, i) => (
            <line key={r.name} className="row" x1={0} x2={n * W} y1={i * H + H / 2} y2={i * H + H / 2} />
          ))}
          {cols.map((col, i) => {
            const x = i * W + W / 2
            const hits = col.at.flatMap((v, k) => (v ? [k] : []))
            return (
              <g key={col.key} className={hits.length > 1 ? (hot === col.key ? 'c many lit' : 'c many') : hot === col.key ? 'c lit' : 'c'} onPointerEnter={() => setHot(col.key)}>
                <rect x={i * W} y={0} width={W} height={rows.length * H} fill="transparent" />
                {hits.length > 1 ? <line className="join" x1={x} x2={x} y1={hits[0] * H + H / 2} y2={hits[hits.length - 1] * H + H / 2} /> : null}
                {rows.map((r, k) => {
                  const m = r.keys.find((q) => q.key === col.key)
                  return <circle key={r.name} className={m ? (m.votes ? 'dot' : 'dot no') : 'gap'} cx={x} cy={k * H + H / 2} r={m ? R : 1.5} />
                })}
              </g>
            )
          })}
        </svg>
        </div>
      </div>
      <p className="say">
        {c && named ? (
          <>
            <a className="mono" href={explorer(c.key)}>{c.key.slice(0, 8)}...</a> is on {joined(rows.filter((_, k) => c.at[k]).map((r) => r.name))}.
          </>
        ) : (
          `These multisigs have ${rows.reduce((s, r) => s + r.keys.length, 0)} signers between them ${shared ? `but only ${n} different wallets, because ${shared === n ? 'every wallet' : shared === 1 ? 'one wallet' : `${shared} wallets`} ${shared === 1 || shared === n ? 'is' : 'are'} on more than one.` : 'and each one is a different wallet.'}`
        )}
      </p>
    </div>
  )
}

export function SharedWallets({ site, g, total, note = true }: { site: Site; g: IndependenceGroup; total?: number; note?: boolean }) {
  const rows = walletRows(site, g)
  const when = site.live.liveIndependence?.computedAt
  const hollow = !!rows?.some((r) => r.keys.some((k) => !k.votes))
  return (
    <>
      {rows ? <WalletGrid rows={rows} /> : <p>These multisigs have {g.totalSignerPositions} signers between them and {g.uniqueSigners} different wallets. {sharedText(g)}</p>}
      {rows ? <p className="sg-vh">{sharedText(g)}</p> : null}
      {note ? <p className="sg-note gap">
        Each column is one wallet{hollow ? ' and a hollow dot is a signer without a vote' : ''}. {total && total > g.multisigs.length ? `These are ${g.multisigs.length} of the team's ${total} multisigs and keys, because they're the ones solgov has signer lists for. ` : ''}One person can hold more than one wallet and that can't be seen on-chain.
        {when ? ` These were compared on ${fmtDate(when)}.` : ''}
      </p> : null}
    </>
  )
}
