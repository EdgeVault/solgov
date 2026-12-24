// The drawing of how a change reaches the code: the signers who must approve, the wait drawn on a
// 24 hour scale, then the program. One form at three sizes (wide, stacked for narrow screens, and a row
// glyph). Dots are a fixed pool of keyed groups moved with CSS transforms, so a change of protocol or of
// date retargets the same drawing mid-flight instead of swapping pictures.
import { useId } from 'react'
import type { SignerGroups } from '../data/protocols'
import type { CSSProperties, ReactNode } from 'react'
import { Term } from './Term'
import { fmtDuration, noTimelockName, spoken, waitText } from './fmt'

type PathKind = 'multisig' | 'groups' | 'guardians' | 'single-key' | 'dao' | 'appchain' | 'immutable'

export interface PathState {
  kind: PathKind
  threshold: number | null
  voters: number | null
  members: number | null
  timelockSeconds: number | null
  timelockText?: string | null
  version?: string | null
  council?: { threshold: number; seats: number } | null // a DAO whose council can also approve a change
  groups?: SignerGroups | null // signers split into groups, drawn as one box for each group
}

const DAY = 86400
const POOL = 24

interface Geo {
  w: number
  h: number
  sw: number
  dot: (i: number, total: number) => { x: number; y: number; r: number }
  box: (i: number, total: number) => { x: number; y: number; w: number; h: number } // one group of signers, from its middle
  strand?: (p: { x: number; y: number; r: number }) => string // from a signer to the start of the wait
  ribbon: number
  bracket?: string
  sym: { x: number; y: number; s: number; from: { x: number; y: number; r: number } }
  rulerX: number
  rulerW: number
  rulerY: number
  rulerH: number
  links: [string | null, string]
  code: { x: number; y: number; w: number; h: number }
  axisY: number | null
}

// Wide: signers stand in a column, or two when there are many, and each has a line into the wait.
const WIDE: Geo = {
  w: 1000, h: 208, sw: 1.5, ribbon: 7,
  dot: (i, total) => {
    const cols = total > 10 ? 2 : 1
    const rows = Math.ceil(total / cols)
    const pitch = Math.min(34, 190 / Math.max(1, rows))
    const col = cols === 2 ? i % 2 : 0
    const row = cols === 2 ? Math.floor(i / 2) : i
    return { x: 14 + col * 34, y: 98 + (row - (rows - 1) / 2) * pitch, r: Math.min(12, pitch * 0.41) }
  },
  box: (i, total) => ({ x: 40, y: 98 + (i - (total - 1) / 2) * Math.min(56, 192 / total), w: 78, h: 38 }),
  strand: (p) => `M${p.x + p.r + 4} ${p.y}C${p.x + 150} ${p.y} 220 98 366 98`,
  sym: { x: 2, y: 64, s: 1.4, from: { x: 70, y: 98, r: 8 } },
  rulerX: 368, rulerW: 492, rulerY: 78, rulerH: 40,
  links: [null, 'M860 98h28'], code: { x: 888, y: 62, w: 104, h: 72 }, axisY: 144,
}
// Narrow screens: signers stand in rows on top and their lines come down into the wait.
const TALL: Geo = {
  w: 340, h: 208, sw: 1.5, ribbon: 5,
  dot: (i, total) => {
    const rows = total > 12 ? 2 : 1
    const per = Math.ceil(total / rows)
    const pitch = Math.min(28, 326 / per)
    const row = Math.floor(i / per)
    return { x: 10 + (i - row * per) * pitch, y: 12 + row * 24, r: Math.min(9, pitch * 0.4) }
  },
  box: (i) => ({ x: 34 + i * 78, y: 20, w: 66, h: 34 }),
  strand: (p) => `M${p.x} ${p.y + p.r + 3}C${p.x} 100 18 70 18 134`,
  sym: { x: 4, y: 4, s: 0.95, from: { x: 28, y: 46, r: 4 } },
  rulerX: 1, rulerW: 250, rulerY: 136, rulerH: 28,
  links: [null, 'M251 150h17'], code: { x: 268, y: 124, w: 71, h: 52 }, axisY: 172,
}
const ROW: Geo = {
  w: 220, h: 24, sw: 1.2, ribbon: 0,
  dot: (i, total) => {
    const rows = total > 7 ? 2 : 1
    const per = rows === 2 ? Math.ceil(total / 2) : 7
    const row = Math.floor(i / per)
    return { x: 6 + (i - row * per) * 10, y: rows === 1 ? 12 : 7 + row * 10, r: 4 }
  },
  box: (i) => ({ x: 9 + i * 18, y: 12, w: 14, h: 14 }),
  bracket: 'M76 2h4v20h-4', sym: { x: 6, y: 2, s: 0.44, from: { x: 0, y: 0, r: 0 } },
  rulerX: 90, rulerW: 96, rulerY: 6, rulerH: 12,
  links: ['M80 12h10', 'M186 12h8'], code: { x: 194, y: 4, w: 22, h: 16 }, axisY: null,
}

function counts(s: PathState) {
  if (s.kind === 'single-key') return { on: 1, voting: 1, total: 1 }
  if (s.kind === 'groups' || s.kind === 'dao' || s.kind === 'appchain' || s.kind === 'immutable') return { on: 0, voting: 0, total: 0 }
  const on = Math.max(0, s.threshold ?? 0)
  const voting = Math.max(on, s.voters ?? s.members ?? 0)
  const total = Math.min(POOL, Math.max(voting, s.members ?? 0))
  return { on: Math.min(on, POOL), voting: Math.min(voting, POOL), total }
}

function Drawing({ s, g, animate }: { s: PathState; g: Geo; animate: boolean }) {
  const hatch = `sgh${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const { on, voting, total } = counts(s)
  const sets = s.kind === 'groups' ? s.groups?.sets ?? [] : []
  const boxes = sets.map((x, i) => ({ i, yes: i < s.groups!.need, text: `${x.need}/${x.of}`, ...g.box(i, sets.length) }))
  const secs = s.timelockSeconds
  const known = secs != null && secs >= 0
  const frac = known && secs ? Math.min(1, secs / DAY) : 0
  const gap = g.sw * 4 // between the hatch lines
  const drift = gap * Math.SQRT2 // one step of the hatch, measured along the bar
  // Timings for the play-through: one beat for each approval, then the wait at the length it is drawn.
  const beat = { '--n': on || s.groups?.need || 1, '--w': frac ? 260 + 900 * frac : 260, '--bar': `${g.rulerW}px`, '--run': `${g.rulerW * (frac || 1)}px`, '--drift': `${drift}px` } as CSSProperties
  const dots = Array.from({ length: POOL }, (_, i) => ({ i, shown: i < total, ...g.dot(Math.min(i, Math.max(0, total - 1)), total || 1) }))
  const strands = g.strand
    ? s.kind === 'dao'
      ? [{ i: 0, yes: true, d: g.strand(g.sym.from) }]
      : boxes.length
      ? boxes.map((b) => ({ i: b.i, yes: b.yes, d: g.strand!({ x: b.x, y: b.y, r: (g === TALL ? b.h : b.w) / 2 }) }))
      : dots.filter((p) => p.i < voting).map((p) => ({ i: p.i, yes: p.i < on, d: g.strand!(p) }))
    : []
  const moves = s.kind !== 'immutable' && s.kind !== 'appchain'
  const c = g.code
  const y0 = g.rulerY, y1 = g.rulerY + g.rulerH
  return (
    <svg className={animate ? 'sg-dw live' : 'sg-dw'} style={beat} viewBox={`0 0 ${g.w} ${g.h}`} aria-hidden="true" focusable="false">
      <defs>
        <pattern id={hatch} width={gap} height={gap} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={gap} className="ink" strokeWidth={g.sw * 1.7} />
        </pattern>
      </defs>
      <g key={`${s.kind}${on}/${voting}/${total}/${boxes.map((b) => b.text).join()}`} className="strands">
        {strands.map((x) => (
          <path key={x.i} className={x.yes ? 'st yes' : 'st'} d={x.d} strokeWidth={x.yes ? g.ribbon : 1} />
        ))}
        {strands.filter((x) => x.yes).map((x) => (
          <path key={`f${x.i}`} className="flow" d={x.d} strokeWidth={g.sw * 1.6} style={{ '--i': x.i } as CSSProperties} />
        ))}
      </g>
      {dots.map((p) => (
        <g key={p.i} className="dot" style={{ transform: `translate(${p.x}px, ${p.y}px)`, opacity: p.shown ? 1 : 0, '--i': p.i } as CSSProperties}>
          <circle
            r={p.r - g.sw / 2}
            className={p.i < on ? 'on' : p.i < voting ? 'off' : 'nv'}
            strokeWidth={g.sw}
            strokeDasharray={p.shown && p.i >= voting ? `${g.sw} ${g.sw * 1.6}` : undefined}
          />
        </g>
      ))}
      {boxes.map((b) => (
        <g key={`b${b.i}`} className="grp" style={{ '--i': b.i } as CSSProperties}>
          <rect className={b.yes ? 'on' : 'off'} x={b.x - b.w / 2} y={b.y - b.h / 2} width={b.w} height={b.h} rx={g.axisY === null ? 3 : 7} strokeWidth={g.sw} />
          {g.axisY === null ? null : (
            <text className={b.yes ? 'on' : 'off'} x={b.x} y={b.y} dy="0.35em" textAnchor="middle">
              {b.text}
            </text>
          )}
        </g>
      ))}
      <g className="sym" style={{ opacity: s.kind === 'dao' ? 1 : 0 }} transform={`translate(${g.sym.x} ${g.sym.y}) scale(${g.sym.s})`}>
        <path className="ink" fill="none" strokeWidth={1.5 / g.sym.s + 0.4} d="M0 16h50v28h-50zM16 16h18M19 16v-14h12v14" />
      </g>
      <g className="sym" style={{ opacity: s.kind === 'appchain' ? 1 : 0 }} transform={`translate(${g.sym.x} ${g.sym.y}) scale(${g.sym.s})`}>
        <path className="ink" fill="none" strokeWidth={1.5 / g.sym.s + 0.4} d="M0 12h22v22h-22zM22 23h12M34 12h22v22h-22zM56 23h12M68 12h22v22h-22z" />
      </g>
      {g.bracket ? <path className="ink" fill="none" strokeWidth={g.sw} d={g.bracket} /> : null}
      {g.links.map((d, i) => (d ? <path key={i} className={i ? 'ink ln b' : 'ink ln a'} pathLength="1" fill="none" strokeWidth={g.sw} d={d} /> : null))}
      {/* The wait. Its hatching slides in to the length of the timelock; the frame around it clips the rest. */}
      <svg x={g.rulerX} y={y0} width={g.rulerW} height={g.rulerH} overflow="hidden">
        <g className="fill" style={{ transform: `translateX(${(frac - 1) * g.rulerW}px)` }}>
          <svg width={g.rulerW} height={g.rulerH} overflow="hidden">
            <rect className="hatch" x={-drift} width={g.rulerW + drift} height={g.rulerH} fill={`url(#${hatch})`} />
          </svg>
        </g>
      </svg>
      <rect
        x={g.rulerX} y={y0} width={g.rulerW} height={g.rulerH}
        fill="none" className="ink" strokeWidth={g.sw * 0.8}
        strokeDasharray={known ? undefined : `${g.sw * 3} ${g.sw * 3}`}
      />
      <g className="cap" style={{ transform: `translate(${g.rulerX + g.rulerW * frac}px, 0px)`, opacity: frac > 0 && frac < 1 ? 1 : 0 }}>
        <line className="ink" strokeWidth={g.sw} x1="0" x2="0" y1={y0 - (g.axisY ? 5 : 2)} y2={y1 + (g.axisY ? 5 : 2)} />
      </g>
      {moves ? <line className="run" strokeWidth={g.sw * 2} x1={g.rulerX} x2={g.rulerX} y1={y0} y2={y1} /> : null}
      {g.axisY !== null && (
        <g>
          {[0, 6, 12, 18, 24].map((h) => (
            <g key={h}>
              <line className="ink" strokeWidth="1" x1={g.rulerX + (g.rulerW * h) / 24} x2={g.rulerX + (g.rulerW * h) / 24} y1={y1} y2={y1 + 6} />
              <text
                x={g.rulerX + (g.rulerW * h) / 24} y={g.axisY! + 12} textAnchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}
                className={frac > 0 && h / 24 <= frac ? 'ax due' : 'ax'} style={{ '--h': frac ? h / 24 / frac : 0 } as CSSProperties}
              >
                {h === 0 ? '0' : `${h}h`}
              </text>
            </g>
          ))}
        </g>
      )}
      <g className="prog">
        <rect x={c.x} y={c.y} width={c.w} height={c.h} fill="none" className="ink" strokeWidth={g.sw} />
        {g.axisY !== null ? (
          <path
            className="ink tx" fill="none" strokeWidth={g.sw}
            d={`M${c.x + 12} ${c.y + 16}h${c.w * 0.45}M${c.x + 22} ${c.y + c.h / 2}h${c.w * 0.5}M${c.x + 22} ${c.y + c.h - 16}h${c.w * 0.3}`}
          />
        ) : (
          <path className="ink tx" fill="none" strokeWidth="1" d={`M${c.x + 4} ${c.y + 5}h6M${c.x + 6} ${c.y + 9}h6`} />
        )}
      </g>
    </svg>
  )
}

function whoText(s: PathState): string {
  if (s.kind === 'dao') return s.council ? `Either a vote of token holders or ${s.council.threshold} of the ${s.council.seats} council seats can approve a change` : 'Token holders vote on each change'
  if (s.kind === 'single-key') return 'One wallet address holds the upgrade key'
  if (s.kind === 'groups' && s.groups) return `${s.groups.need === s.groups.sets.length ? `All ${s.groups.need}` : `${s.groups.need} of ${s.groups.sets.length}`} groups of signers have to approve a change`
  if (s.kind === 'guardians') return `${s.threshold} of ${s.voters} guardians have to sign a change`
  if (s.threshold && s.voters) return `${s.threshold} of ${s.voters} voting signer${s.voters === 1 ? '' : 's'} ${s.threshold === 1 ? 'has' : 'have'} to approve a change`
  if (s.threshold && s.members) return `${s.threshold} of its ${s.members} signers ${s.threshold === 1 ? 'has' : 'have'} to approve a change`
  return "The approvals needed aren't recorded"
}

// The same facts in a few words, for table rows.
export function shortText(s: PathState): string {
  if (s.kind === 'dao') return s.council ? `Token vote or ${s.council.threshold}/${s.council.seats} council` : 'Token holder vote'
  if (s.kind === 'appchain') return 'Own chain'
  if (s.kind === 'immutable') return 'No upgrade key'
  const who = s.kind === 'single-key' ? '1 wallet' : s.groups ? `${s.groups.need}/${s.groups.sets.length} groups` : s.threshold && s.voters ? `${s.threshold}/${s.voters}` : 'Not recorded'
  const secs = s.timelockSeconds
  if (secs != null && secs > 0) return `${who}${s.groups ? ',' : ' with'} ${fmtDuration(secs).replace(/ (day|week|hour|minute)s$/, ' $1')} wait`
  if (secs === 0) return `${who} with no wait`
  // Versions without a timelock setting: the dashed bar shows it, and the quick view says it.
    if (/^N\/A/i.test(s.timelockText ?? '')) return `${who} with no wait`
  return /^(none|not recorded)?$/i.test(s.timelockText ?? '') ? `${who} and the wait isn't recorded` : `${who} with a timelock of ${s.timelockText}`
}

// One sentence, said once at size above the drawing.
export function sentence(s: PathState): string {
  if (s.kind === 'appchain') return "It runs on its own chain with its own validators so a Solana timelock doesn't apply."
  if (s.kind === 'immutable') return "There's no upgrade key so the code can't be changed."
  return `${whoText(s)} ${waitText(s.timelockSeconds, s.timelockText, s.kind, s.version)}.`
}

const pathLabel = sentence

// Small form for table rows. It plays through once when its row is pointed at.
export function PathGlyph({ s, style }: { s: PathState; style?: CSSProperties }) {
  return (
    <span className="sg-glyph" role="img" aria-label={pathLabel(s)} style={style}>
      <Drawing s={s} g={ROW} animate={false} />
    </span>
  )
}

// Large form, with the words under each stage.
export function ChangePath({ s, style, past, note, end = 'Then the code changes', still }: { s: PathState; style?: CSSProperties; past?: boolean; note?: ReactNode; end?: string; still?: boolean }) {
  const multi = s.kind === 'multisig'
  const nonVoting = multi && s.voters != null ? Math.max(0, (s.members ?? 0) - s.voters) : 0
  const secs = s.timelockSeconds
  return (
    <div className={past ? 'sg-path past' : 'sg-path'}>
      <div className="art" role="img" aria-label={pathLabel(s)} style={style}>
        <div className="wide">
          <Drawing s={s} g={WIDE} animate={!still} />
        </div>
        <div className="tall">
          <Drawing s={s} g={TALL} animate={!still} />
        </div>
      </div>
      <div className="words">
        <div>
          <div className="lab">{multi || s.kind === 'groups' || s.kind === 'guardians' ? 'Who has to approve it' : 'Who decides'}</div>
          <div className="sub">
            {multi ? (
              <>
                Each dot is a <Term k="signer">signer</Term> with a vote and the filled ones show how many <Term k="threshold">have to approve</Term>.
                {nonVoting > 0 ? ` The dotted ${nonVoting === 1 ? 'outline is a member' : 'outlines are members'} without a vote.` : ''}
                {multi && s.voters == null ? " The record for this date doesn't say how many signers could vote." : ''}
              </>
            ) : s.kind === 'groups' && s.groups ? (
              <>
                Each box is a <Term k="signerGroups">group of signers</Term> and the figures show how many in it have to sign, so 2/16 means 2 out of 16. The filled boxes show how many groups are needed, which comes to at least {s.groups.least} signatures.
                {s.groups.sets.some((x) => x.groups) ? ' The first box is made up of smaller groups that each sign as one.' : ''}
              </>
            ) : s.kind === 'guardians' ? (
              <>
                Each dot is a <Term k="guardian">guardian</Term> and the filled ones show how many have to sign the same change before Solana accepts it.
              </>
            ) : s.kind === 'single-key' ? (
              <>
                The <Term k="upgradeKey">upgrade key</Term> isn't held by a multisig and who is behind the wallet can't be seen on-chain.
              </>
            ) : s.kind === 'immutable' ? (
              <>The program is recorded as immutable so there are no signers to show.</>
            ) : s.kind === 'dao' && s.council ? (
              <>
                A change goes through a <Term k="dao">DAO vote</Term> here and the DAO's council can also approve one without that vote when {s.council.threshold} of its {s.council.seats} seats agree.
              </>
            ) : s.kind === 'dao' ? (
              <>
                Changes go through a <Term k="dao">DAO vote</Term> here so there's no fixed list of signers to show.
              </>
            ) : (
              <>
                This is an <Term k="appchain">appchain</Term> so there's no Solana multisig to show.
              </>
            )}
          </div>
        </div>
        <div>
          <div className="lab">How long it has to wait</div>
          <div className="sub">
            {secs != null && secs > 0 ? (
              <>
                The <Term k="timelock">timelock</Term> holds an approved change for {spoken(secs)} before it can run{secs > DAY ? ', which is longer than the 24 hours the bar can show.' : secs === DAY ? ', which fills the whole bar.' : ' and a full bar would be 24 hours.'}
              </>
            ) : s.kind === 'dao' ? (
              <>The wait after a vote passes is set by the DAO's own rules.</>
            ) : s.kind === 'appchain' || s.kind === 'immutable' ? (
              <>
                A Solana <Term k="timelock">timelock</Term> doesn't apply here.
              </>
            ) : secs === 0 ? (
              <>
                There's no <Term k="timelock">timelock</Term> so {multi ? 'the multisig adds no wait once a change is approved' : `a change can run as soon as it's ${s.kind === 'guardians' ? 'signed' : 'approved'}`}.
              </>
            ) : /^N\/A/i.test(s.timelockText ?? '') ? (
              <>
                {noTimelockName(s.version)} has no <Term k="timelock">timelock</Term> setting so it adds no wait once a change is approved.
              </>
            ) : (
              <>
                How long an approved change waits, called the <Term k="timelock">timelock</Term>, isn't recorded here.
              </>
            )}
          </div>
        </div>
        <div>
          <div className="lab">{end}</div>
          <div className="sub">{note ?? 'This is the program the change applies to.'}</div>
        </div>
      </div>
    </div>
  )
}
