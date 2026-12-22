// The two flow charts of a protocol: who can change what, and how it connects to other protocols.
import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { PathGlyph } from './ChangePath'
import { holdersOf, POWERS, powersHeld } from './controls'
import type { Holder } from './controls'
import { Flow } from './Flow'
import type { FlowCol, FlowItem } from './Flow'
import { LINK_LABEL, LINK_ORDER, reach, usersOf, usesOf } from './graph'
import type { Edge } from './graph'
import { joined } from './fmt'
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
