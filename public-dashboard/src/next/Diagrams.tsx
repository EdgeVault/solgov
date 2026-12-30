// The two flow charts of a protocol: who can change what, and how it connects to other protocols.
import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { behindOf } from './behind'
import type { Behind } from './behind'
import { PathGlyph } from './ChangePath'
import { holdersOf, moneyRead, POWERS, powersHeld } from './controls'
import type { Holder } from './controls'
import { Flow } from './Flow'
import type { FlowCol, FlowItem } from './Flow'
import { LINK_LABEL, LINK_ORDER, reach, usersOf, usesOf } from './graph'
import type { Edge } from './graph'
import { fmtDate, joined, plural } from './fmt'
import { basisText, label, linkText, mapHref, setupSay } from './linkText'
import { isEntity } from './graph'
import { Named } from './ui'
import { moneyOf, usd } from './model'
import type { PView, Site } from './model'

// "Council can replace the code of Lend." where the note begins with a verb, and the name above the note where it doesn't.
function holderSay(h: Holder): ReactNode {
  const m = /^(Can|Holds|Upgrade key|Program upgrade key) /.exec(h.say)
  if (!m) return <><strong className="over">{h.name}</strong>{h.say}</>
  return <><strong>{h.name}</strong> {/key$/.test(m[1]) ? 'is the ' : ''}{h.say.replace(/^./, (c) => c.toLowerCase())}</>
}

// Drawn when more than one key or multisig is known. With only one, the drawing at the top says it all.
export function ControlFlow({ p, site }: { p: PView; site: Site }) {
  const { cols, links, n } = useMemo(() => {
    const list = holdersOf(p, site), held = powersHeld(list)
    const heldSub = (sub: string, id: string) => { const m = moneyOf(site.live, id); return m && m.usd >= 1 ? `${sub} and holds ${usd(m.usd)}` : sub }
    const cols: FlowCol[] = [
      { title: 'Who', boxes: list.map((h) => ({ id: h.id, title: h.name, sub: heldSub(h.sub, h.id), art: h.path ? <PathGlyph s={h.path} /> : undefined, say: holderSay(h) })) },
      {
        title: 'What they can do',
        boxes: held.map((x) => {
          const by = list.filter((h) => h.powers.includes(x))
          return { id: x, title: POWERS[x].title, sub: POWERS[x].sub, main: true, say: <>{joined(by.map((h) => `${h.name} (${h.sub})`))} can <strong>{POWERS[x].title.toLowerCase()}</strong>.</> }
        }),
      },
    ]
    return { cols, links: list.flatMap((h) => h.powers.map((x) => ({ a: h.id, b: x as string }))), n: list.length }
  }, [p, site])
  if (n < 2) return null
  return <Flow className="ctl" cols={cols} links={links} label={`Who can change what at ${p.shortName}`} say="Pick a key to see what it can do." />
}

export const hasBehind = (p: PView, site: Site) => !!behindOf(p, site, moneyRead(site))

// Where DefiLlama gives one figure for a whole protocol, or where one program holds tokens issued by another.
const MONEY_NOTE: Record<string, string> = {
  Orca: " DefiLlama gives one figure for all of Orca's pools so the older ones can be counted twice.",
  Perena: ' DefiLlama gives one figure for the whole of Perena.',
  'Jupiter Lend': " DefiLlama's total is lower because it counts what Ethena supplied under Ethena.",
  Solayer: " DefiLlama's total is lower because it leaves out endoLNCK.",
  Kamino: ' Tokens staked in KFarms can stand for money already counted in another program here.',
}

const inside = (x: Behind['programs'][number]) => (x.money.how === 'none' ? 'Holds no money itself' : x.money.usd < 1 ? 'Nothing with a price inside' : `${usd(x.money.usd)} inside`)

// The keys that can replace code, the programs each one reaches, and the money those programs hold.
export function BehindFlow({ p, site }: { p: PView; site: Site }) {
  const { cols, links, at, llama } = useMemo(() => {
    const read = moneyRead(site), list = behindOf(p, site, read) ?? []
    const cols: FlowCol[] = [
      {
        title: 'Who can replace the code',
        boxes: list.map((b) => {
          const own = moneyOf(site.live, b.holder.id)
          const rich = b.programs.filter((x) => x.money.usd >= 1)
          return {
            id: b.holder.id, title: b.holder.name, sub: b.holder.sub, art: b.holder.path ? <PathGlyph s={b.holder.path} /> : undefined,
            say: (
              <>
                <strong>{b.holder.name}</strong> can replace {b.programs.length === 1 ? b.programs[0].name : `${b.programs.length} programs`} {rich.length ? <>with <strong>{usd(b.usd)}</strong> inside</> : `that ${b.programs.length === 1 ? 'holds' : 'hold'} no money`}
                {own && own.usd >= 1 ? ` while its own vaults hold ${usd(own.usd)}` : ''}.
                {b.shared.length ? ` ${joined(b.shared.map((s) => `${s.n} of its ${b.voters} voting signers can also vote on ${s.name}`))}.` : ''}
              </>
            ),
          }
        }),
      },
      {
        title: 'What sits behind them',
        boxes: list.map((b) => ({
          id: `b-${b.holder.id}`, title: b.usd >= 1 ? usd(b.usd) : 'No money inside', main: true,
          items: b.programs.map((x) => ({ id: x.id, name: x.money.usd >= 1 && b.programs.length > 1 ? `${x.name} ${usd(x.money.usd)}` : x.name, say: <><strong>{x.name}</strong> {inside(x).replace(/^./, (c) => c.toLowerCase()).replace(/^(\$.*) inside$/i, 'has $1 inside')}{x.money.how === 'llama' ? ' according to DefiLlama' : ''}.{x.money.unpriced ? ` ${plural(x.money.unpriced, 'token')} in it ${x.money.unpriced === 1 ? "doesn't" : "don't"} have a reliable price and ${x.money.unpriced === 1 ? "isn't" : "aren't"} counted.` : ''}</> })),
          say: <>{b.usd >= 1 ? <>There&apos;s <strong>{usd(b.usd)}</strong> inside</> : 'There is no money inside'} {b.programs.length === 1 ? b.programs[0].name : `these ${b.programs.length} programs`}.</>,
        })),
      },
    ]
    return { cols, links: list.map((b) => ({ a: b.holder.id, b: `b-${b.holder.id}` })), at: read.scannedAt, llama: list.some((b) => b.programs.some((x) => x.money.how === 'llama')) }
  }, [p, site])
  return (
    <>
      <Flow className="ctl beh" cols={cols} links={links} label={`The money behind each key at ${p.shortName}`} say="Pick a key to see what it could reach." />
      <p className="sg-note gap">
        A key can hold very little itself and still control a program with millions inside. {llama ? 'These amounts come from the accounts of each program and from DefiLlama' : 'These amounts were read from the accounts of each program'} on {fmtDate(at)}.{MONEY_NOTE[p.key] ?? ''}
      </p>
    </>
  )
}

const hasControl = (p: PView, site: Site) => holdersOf(p, site).length > 1
export { hasControl }

// What it relies on, the protocol itself, who relies on it, and who relies on those.
export function ConnectionFlow({ name, site }: { name: string; site: Site }) {
  const { cols, links } = useMemo(() => {
    const edge = (e: Edge, other: string): ReactNode => {
      const who = setupSay(site, other)
      return <>{linkText(e)} {who ? <><Named name={label(other)} say={who} /> </> : null}<span className="muted">{basisText(e)}</span></>
    }
    const item = (e: Edge, other: string): FlowItem => ({ id: other, name: label(other), logo: other, href: isEntity(other) ? mapHref(other) : undefined, say: edge(e, other) })
    const uses = usesOf(name), r = reach(name)
    const left = LINK_ORDER.map((t) => ({ t, l: uses.filter((e) => e.type === t) })).filter((x) => x.l.length)
    const direct = usersOf(name), second = r.filter((x) => x.step === 2), far = r.filter((x) => x.step > 2)
    const seen = new Set<string>()
    const users = direct.filter((e) => !seen.has(e.user) && seen.add(e.user))
    const cols: FlowCol[] = []
    if (left.length) cols.push({ title: 'It relies on', boxes: left.map(({ t, l }) => ({ id: `u-${t}`, title: LINK_LABEL[t], items: l.map((e) => item(e, e.source)), say: `${t === 'built-on' ? 'It is built on' : 'It relies on'} ${joined([...new Set(l.map((e) => label(e.source)))])}${t === 'built-on' ? '' : ` for ${LINK_LABEL[t].toLowerCase()}`}.` })) })
    cols.push({ boxes: [{ id: 'mid', title: label(name), logo: name, main: true }] })
    const links = left.map(({ t }) => ({ a: `u-${t}`, b: 'mid' }))
    if (users.length) {
      cols.push({ title: 'These rely on it', boxes: [{ id: 'one', title: 'Directly', items: users.map((e) => item(e, e.user)), say: `${joined(users.map((e) => label(e.user)))} ${users.length === 1 ? 'uses' : 'use'} it directly.` }] })
      links.push({ a: 'mid', b: 'one' })
    }
    const via = (x: (typeof r)[number]): FlowItem => ({ id: x.name, name: label(x.name), logo: x.name, href: mapHref(x.name), say: <><strong>{label(x.name)}</strong> is reached through {joined(x.from.map((f) => label(f.source)))}. {linkText(x.from[0])}</> })
    if (second.length) {
      cols.push({ title: 'Through those', boxes: [{ id: 'two', title: '2 steps away', items: second.map(via), say: 'These rely on one of the protocols before them.' }, ...(far.length ? [{ id: 'far', title: 'Further away', items: far.map(via), say: 'These are three or more steps away.' }] : [])] })
      links.push({ a: 'one', b: 'two' }, ...(far.length ? [{ a: 'one', b: 'far' }] : []))
    }
    return { cols, links }
  }, [name, site])
  if (cols.length < 2) return null
  return <Flow className="con" cols={cols} links={links} label={`What ${label(name)} relies on and who relies on it`} say="Pick a name to see how it connects." />
}
