// The chain reaction: press play and the loss runs along the links one at a time. Each protocol turns red as it
// is hit and the amount at each step counts up. The drawing is the map's; this holds the clock, the controls,
// the steps and the words.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Hit, Wave } from './chain'
import { exposureOf } from './exposure'
import { fmtDateTime, fmtTvl } from './fmt'
import { label } from './linkText'
import { Logo } from './Logo'
import { usd } from './model'
import type { Site } from './model'

const LOSSES: [number, string, string][] = [[0.1, '10%', 'a tenth of its value'], [0.25, '25%', 'a quarter of its value'], [0.5, '50%', 'half of its value'], [1, 'All', 'all of its value']]
// How long a loss takes to run along one link, quicker where there are many of them.
const travel = (links: number) => Math.round(Math.min(620, Math.max(240, 2800 / Math.max(1, links))))
const START = 1200, REST = 1000 // after the first hit, and between steps

export interface Play { on: boolean; running: boolean; step: number; landed: number; gap: number; ended: boolean; start: () => void; stop: () => void; pause: () => void; to: (step: number) => void }

// The address says it is playing, so a link opens it that way.
const address = (on: boolean) => { try { window.history.replaceState(window.history.state, '', window.location.pathname + (on ? '?play' : '')) } catch { /* not available */ } }

// The clock. It counts the hits that have landed on each step, and belongs to one protocol so moving to another ends it.
export function usePlay(name: string | null, waves: Wave[]): Play {
  const [at, setAt] = useState<{ name: string; step: number; landed: number; running: boolean } | null>(() => (name && new URLSearchParams(window.location.search).has('play') ? { name, step: 0, landed: 0, running: true } : null))
  const now = at && at.name === name ? at : null, step = now?.step ?? 0, landed = now?.landed ?? 0
  const size = waves[step - 1]?.hits.length ?? 0, gap = travel(size), ended = step >= waves.length && landed >= size
  const running = !!now?.running && !ended
  useEffect(() => {
    if (!running) return
    const next = landed < size
    const t = window.setTimeout(() => setAt((a) => a && (next ? { ...a, landed: a.landed + 1 } : { ...a, step: a.step + 1, landed: 0 })), next ? gap : step ? REST : START)
    return () => window.clearTimeout(t)
  }, [running, step, landed, size, gap])
  return {
    on: !!now, running, step, landed, gap, ended,
    start: useCallback(() => { if (!name) return; address(true); setAt((a) => (a?.name === name && !ended ? { ...a, running: true } : { name, step: 0, landed: 0, running: true })) }, [name, ended]),
    stop: useCallback(() => { address(false); setAt(null) }, []),
    pause: useCallback(() => setAt((a) => a && { ...a, running: false }), []),
    to: useCallback((s: number) => setAt((a) => a && { ...a, step: s, landed: waves[s - 1]?.hits.length ?? 0, running: false }), [waves]),
  }
}

const away = (n: number) => `${n} step${n === 1 ? '' : 's'} away`
const many = (n: number) => `${n} protocol${n === 1 ? '' : 's'}`

function words(name: string, w: Wave | undefined, lost: string, known: boolean, money: boolean, own: number): string {
  const n = label(name)
  if (!w) return money ? `Say ${n} was exploited and lost ${lost}${own ? `, which is ${fmtTvl(own)} by TVL` : ''}.` : `Say ${n} was exploited.`
  const about = w.least ? 'at least' : 'about', one = w.hits.length === 1
  if (w.step === 1) {
    const use = `${many(w.hits.length)} ${one ? 'relies' : 'rely'} on it directly`
    if (w.usd >= 1) return `${use} and ${about} ${usd(w.usd)} of what's in ${one ? 'it' : 'them'} would be lost.`
    if (w.moneyless === w.hits.length) return `${use} for prices or swaps, so no money is lost straight away but what they do depends on it.`
    return known ? `${use} but the money between them hasn't been measured.` : `${use}.`
  }
  const more = `${w.hits.length} more ${one ? 'is' : 'are'} reached through those`
  return w.usd >= 1 ? `${more} and ${about} ${usd(w.usd)} of what's in ${one ? 'it' : 'them'} would be lost.` : known ? `${more} but no money could be followed that far.` : `${more}.`
}

const part = (s: number) => (s >= 0.995 ? 'everything in it' : s < 0.001 ? 'under 0.1% of it' : `${s < 0.1 ? (s * 100).toFixed(1) : Math.round(s * 100)}% of it`)
const PlayMark = ({ kind }: { kind: 'play' | 'pause' | 'again' }) => (
  <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
    {kind === 'pause' ? <path d="M2 1h3v10H2zM7 1h3v10H7z" fill="currentColor" /> : kind === 'play' ? <path d="M2 .8 11 6 2 11.2z" fill="currentColor" /> : <path d="M9.9 3.2A4.6 4.6 0 1 0 10.6 6M10.4.8v2.8H7.6" fill="none" stroke="currentColor" strokeWidth="1.6" />}
  </svg>
)

const why = (h: Hit, known: boolean) => (h.state === 'moneyless' ? 'Prices or swaps only' : !known ? '' : h.state === 'unread' ? 'Not measured' : 'No money found')

export function ChainReaction({ site, name, play, waves, lost, lose }: { site: Site; name: string; play: Play; waves: Wave[]; lost: number; lose: (share: number) => void }) {
  const x = exposureOf(site), money = waves.some((w) => w.usd >= 1), w = waves[play.step - 1]
  // While a step runs its total is what has landed so far. The last hit brings it to the full amount.
  const soFar = useMemo(() => (w && play.landed < w.hits.length ? Math.min(w.usd, w.hits.slice(0, play.landed).reduce((n, h) => n + h.usd, 0)) : w?.usd ?? 0), [w, play.landed])
  const box = useRef<HTMLDivElement>(null), fresh = play.running && play.step === 0
  // Playing brings the drawing into view, with as much of the step totals under it as fits.
  useEffect(() => {
    if (!fresh) return
    const t = window.setTimeout(() => {
      const map = box.current?.previousElementSibling, steps = box.current?.querySelector('.steps')
      if (!map || !steps) return
      const top = map.getBoundingClientRect().top
      if (top < 0 || steps.getBoundingClientRect().bottom > window.innerHeight) window.scrollBy({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }, 350)
    return () => window.clearTimeout(t)
  }, [fresh])
  if (!play.on) return (
    <div className="sg-react idle">
      <button type="button" className="sg-btn solid" onClick={play.start}><PlayMark kind="play" />Play the chain reaction</button>
      <p>Watch an exploit at {label(name)} run through everything that relies on it.</p>
    </div>
  )
  const own = (site.tvl[name] ?? 0) * lost, say = (v: Wave | undefined) => words(name, v, LOSSES.find(([n]) => n === lost)![2], !!x, money, own)
  return (
    <div ref={box} className="sg-react" data-running={play.running || undefined} role="group" aria-label={`Chain reaction from ${label(name)}`}>
      <div className="ctl">
        <button type="button" className="sg-btn solid" onClick={play.running ? play.pause : play.start}><PlayMark kind={play.running ? 'pause' : play.ended ? 'again' : 'play'} />{play.running ? 'Pause' : play.ended ? 'Play again' : 'Play'}</button>
        {money ? (
          <div className="lose">
            <span>It loses</span>
            <div className="sg-seg" role="group" aria-label="How much it loses">
              {LOSSES.map(([v, t]) => <button key={v} type="button" aria-pressed={lost === v} onClick={() => lose(v)}>{t}</button>)}
            </div>
          </div>
        ) : null}
        <button type="button" className="sg-clear" onClick={play.stop}>Close</button>
      </div>
      <ol className="steps" style={{ gridTemplateColumns: `repeat(${waves.length + 1}, minmax(0, 1fr))` }}>
        {[null, ...waves].map((v, i) => {
          const on = play.step === i, done = play.step > i, amount = v ? (done ? v.usd : on ? soFar : 0) : own
          return (
            <li key={i}>
              <button type="button" className={done || (on && (!v || play.landed)) ? 'hit' : undefined} aria-pressed={on} onClick={() => play.to(i)}>
                <small>{v ? away(i) : 'The exploit'}</small>
                <strong className={v && v.usd < 1 ? 'nil' : undefined}>{!v ? (money && own ? fmtTvl(own) : label(name)) : v.usd >= 1 ? (done || on ? usd(amount) : '$0') : 'No amount'}</strong>
                {v || (money && own) ? <span>{v ? (on && play.landed < v.hits.length ? `${play.landed} of ${v.hits.length}` : many(v.hits.length)) : label(name)}</span> : <span className="here">Starts here</span>}
              </button>
            </li>
          )
        })}
      </ol>
      <p className="say">{say(undefined)}</p>
      <p className="vh" aria-live="polite">{w ? say(w) : ''}</p>
      {/* Every step keeps its place, so scrolling down afterwards shows all of them in order. */}
      <ol className="tiers">
        {waves.map((v) => {
          const landed = v.step < play.step ? v.hits.length : v.step === play.step ? play.landed : 0, paid = v.hits.filter((h) => h.usd >= 1), rest = v.hits.filter((h) => h.usd < 1)
          const lit = (h: Hit) => v.hits.indexOf(h) < landed
          return (
            <li key={v.step} className={landed ? 'hit' : undefined}>
              <div className="w">
                <h3>{away(v.step)}</h3>
                <p>{say(v)}</p>
              </div>
              <div>
                {paid.length ? (
                  <ul className="amounts">
                    {paid.map((h) => (
                      <li key={h.name} className={lit(h) ? 'in hit' : undefined}>
                        <Logo name={h.name} size={24} /><span>{label(h.name)}<small>{h.share ? part(h.share) : 'Share not known'}</small></span><b>{h.least ? 'At least ' : ''}{usd(h.usd)}</b>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {[...new Set(rest.map((h) => why(h, !!x)))].map((reason) => (
                  <div key={reason} className="none">
                    {reason ? <small>{reason}</small> : null}
                    <ul>{rest.filter((h) => why(h, !!x) === reason).map((h) => <li key={h.name} className={lit(h) ? 'in' : undefined}><Logo name={h.name} size={20} />{label(h.name)}</li>)}</ul>
                  </div>
                ))}
              </div>
            </li>
          )
        })}
      </ol>
      <p className="sg-note foot">
        This is an example and not a forecast.{x && money ? ` It uses the amounts read on ${fmtDateTime(x.scannedAt)} and spreads each loss evenly, while in practice borrowers, reserves or a pause can take some of it first. Money in two protocols at once is only added to a total once. Money further out can sit inside the step before it so the steps shouldn't be added together.` : ''}
      </p>
    </div>
  )
}

// What the map needs to draw it: who has been hit, who is being hit now and how long that takes.
export function reactionOf(centre: string, play: Play, waves: Wave[], lost: number) {
  const hits = waves.flatMap((w) => (w.step < play.step ? w.hits : w.step === play.step ? w.hits.slice(0, play.landed) : []))
  return {
    gap: play.gap, last: play.running ? hits[hits.length - 1]?.name ?? null : null, firing: play.running ? waves[play.step - 1]?.hits[play.landed]?.name ?? null : null,
    hit: new Map(hits.map((h) => [h.name, h.usd >= 1] as const)),
    notes: Object.fromEntries(hits.filter((h) => h.usd >= 1000).map((h) => [h.name, usd(h.usd)])),
    shares: { ...Object.fromEntries(hits.filter((h) => h.share).map((h) => [h.name, h.share!])), ...(waves.some((w) => w.usd) ? { [centre]: lost } : {}) },
  }
}
