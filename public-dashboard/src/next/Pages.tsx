// Changes and the guide.
import { Logo } from './Logo'
import { Flow } from './Flow'
import type { FlowCol, FlowLink } from './Flow'
import { Fold } from './Fold'
import { useEffect, useMemo, useState } from 'react'
import { GLOSSARY, GUIDES, INDEPENDENCE, keyOf, NOT_VISIBLE_ON_CHAIN } from './model'
import type { EventGroup, EventView, Site } from './model'
import { ChangePath } from './ChangePath'
import { dayKey, fmtDate, fmtDateTime, fmtTime, readSpan } from './fmt'
import { CHANGES_NAV, Corrections, EventText, Link, pathOf, Strip, SubNav, usePhone } from './ui'
import { YieldbayFeed } from './Yieldbay'

type Pick = 'changes' | 'all' | 'yieldbay' | EventGroup
const GROUPS: { k: Pick; label: string }[] = [
  { k: 'changes', label: 'Settings and code' },
  { k: 'settings', label: 'Signers, approvals and timelocks' },
  { k: 'code', label: 'Program upgrades' },
  { k: 'activity', label: 'Proposals' },
  { k: 'all', label: 'Everything' },
  { k: 'yieldbay', label: 'Yieldbay signals' },
]

function Event({ e }: { e: EventView }) {
  const [, name, part] = e.name.match(/^(.*?)(?: \((.*)\))?$/) ?? ['', e.name]
  return (
    <li>
      <span className="d">{e.at.length > 10 ? `${fmtTime(e.at)} UTC` : 'No time recorded'}</span>
      <span className="who">
        {e.slug ? (
          <Link href={`/p/${e.slug}`}>
            <Logo name={keyOf(e.slug) ?? e.name} />
            {name}
          </Link>
        ) : (
          name
        )}
        {part ? <small>{part}</small> : null}
      </span>
      <span>
        <EventText e={e} />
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

export function Changes({ site }: { site: Site }) {
  const [group, setGroup] = useState<Pick>('changes')
  const start = usePhone() ? 40 : 80
  const [limit, setLimit] = useState(start)
  const [slug, setSlug] = useState<string | null>(() => new URLSearchParams(window.location.search).get('protocol'))
  useEffect(() => {
    document.title = 'Activity feed | solgov'
  }, [])
  const list = useMemo(() => site.events.filter((e) => (!slug || e.slug === slug) && (group === 'all' || (group === 'changes' ? e.group !== 'activity' : e.group === group))), [site.events, group, slug])
  const names = useMemo(() => [...site.list].sort((a, b) => a.shortName.localeCompare(b.shortName)), [site.list])
  const one = slug ? site.bySlug(slug) : null
  const days = useMemo(() => {
    const out: { day: string; items: EventView[] }[] = []
    for (const e of list.slice(0, limit)) {
      const d = dayKey(e.at)
      const last = out[out.length - 1]
      if (last && last.day === d) last.items.push(e)
      else out.push({ day: d, items: [e] })
    }
    return out
  }, [list, limit])
  return (
    <>
      <SubNav items={CHANGES_NAV} at="/changes" label="Activity" />
      <section className="sg-hero">
        <h1 className="sg-h1 small">Activity feed</h1>
        <p className="sg-lede">
          See code updates and changes to signers, approvals and timelocks as they happen on-chain.
        </p>
        <Strip className="sg-chips" label="Kind of change" at={group}>
          {GROUPS.map((g) => (
            <button
              key={g.k}
              type="button"
              aria-pressed={group === g.k}
              onClick={() => {
                setGroup(g.k)
                setLimit(start)
              }}
            >
              {g.label}
            </button>
          ))}
        </Strip>
        <div className="sg-ctl">
          <label>
            Protocol
            <select
              value={one?.slug ?? ''}
              onChange={(e) => {
                const v = e.target.value || null
                setSlug(v)
                setLimit(start)
                window.history.replaceState(window.history.state, '', `${window.location.pathname}${v ? `?protocol=${v}` : ''}`)
              }}
            >
              <option value="">All protocols</option>
              {names.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.shortName}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="sg-note gap">
          {site.source === 'loading' ? 'Loading the latest read.' : `The latest on-chain read was ${fmtDateTime(site.asOf)}.`}
          {site.source === 'fallback' ? " The live read hasn't come through yet so this is the last saved copy." : ''}
        </p>
      </section>
      {group === 'yieldbay' ? <YieldbayFeed slug={slug} /> : null}
      {days.length === 0 && group !== 'yieldbay' ? (
        <p className="gap2">
          {site.source === 'loading' ? '' : "There's no change of this kind in the recent record."}
          {one && site.source !== 'loading' ? (
            <>
              {' '}
              The <Link href={`/p/${one.slug}`}>{one.shortName} page</Link> has its full history.
            </>
          ) : null}
        </p>
      ) : null}
      {days.map((d) => (
        <section className="sg-day" key={d.day} aria-label={fmtDate(d.day)}>
          <h2>{fmtDate(d.day)}</h2>
          <ul className="sg-list three">
            {d.items.map((e) => (
              <Event key={e.id} e={e} />
            ))}
          </ul>
        </section>
      ))}
      {list.length > limit && (
        <button type="button" className="sg-btn gap2" onClick={() => setLimit((n) => n + 120)}>
          Show older changes
        </button>
      )}
    </>
  )
}

const termTitle = (k: string) => (k.charAt(0).toUpperCase() + k.slice(1)).replace(/\b(dao|tvl)\b/gi, (m) => m.toUpperCase())

// Where the facts come from and where they go.
const WAY: FlowCol[] = [
  { title: 'Where it comes from', boxes: [
    { id: 'chain', title: 'Solana', sub: 'Signers, timelocks, code and upgrade keys', say: 'A live listener picks up changes as they happen and every multisig and program is read again every 30 minutes.' },
    { id: 'docs', title: 'Protocol docs', sub: 'What each team says about its own setup', say: 'Anything from a team\u2019s own documents says so and links to them.' },
    { id: 'guides', title: 'Security guides', sub: 'Squads, STRIDE and SEAL', say: 'These are three public guides for running a multisig and they are shown beside what each protocol does.' },
    { id: 'llama', title: 'DefiLlama', sub: 'TVL and yields', say: 'This is the value held in each protocol and it comes live from DefiLlama.' },
  ] },
  { boxes: [{ id: 'me', title: 'solgov', sub: 'Checked and put in plain English', main: true, say: 'A correction from a team is checked on-chain or against a public source before anything changes.' }] },
  { title: 'Where you can use it', boxes: [
    { id: 'site', title: 'This website', href: '/', say: 'Every protocol has its own page and you also get a map of who relies on who, recent activity and charts.' },
    { id: 'tg', title: 'Telegram alerts', sub: 'A message when something changes', href: 'https://t.me/SolGov_bot', say: 'Follow a protocol with the bot at t.me/SolGov_bot or see every change on the public channel at t.me/SolGovActivity.' },
    { id: 'ai', title: 'Your AI', sub: 'Claude, ChatGPT, Cursor and others', href: '/connector', say: 'Add solgov.xyz/api/mcp to any AI app that takes connectors and ask about a protocol in plain English.' },
    { id: 'api', title: 'API', sub: 'The same data as JSON', href: '/api-docs.html', say: 'This is for anyone building with the data.' },
  ] },
]
const WAYS: FlowLink[] = [...['chain', 'docs', 'guides', 'llama'].map((a) => ({ a, b: 'me' })), ...['site', 'tg', 'ai', 'api'].map((b) => ({ a: 'me', b }))]

export function About({ site }: { site: Site }) {
  useEffect(() => {
    document.title = 'How to read solgov'
  }, [])
  const sample = site.bySlug('kamino') ?? site.list.find((p) => p.kind === 'multisig') ?? null
  return (
    <>
      <section className="sg-hero">
        <h1 className="sg-h1 small">How to read solgov</h1>
        <p className="sg-lede">
          solgov shows the complicated parts in an easy to understand format so you have a better idea of the security practices on the protocols you use.
        </p>
      </section>

      {sample && (
        <section className="sg-sec" aria-labelledby="ab-dr">
          <h2 className="sg-h2" id="ab-dr">
            How a change reaches the code
          </h2>
          <p>Every protocol is drawn the same way from left to right. This one is {sample.shortName}.</p>
          <div className="sg-fig tight explain">
            <div className="body">
              <ChangePath s={pathOf(sample)} />
            </div>
          </div>
          <ul className="sg-fine legend">
            <li><strong>Filled dots</strong> are the approvals needed, one for each signer.</li>
            <li><strong>A dotted outline</strong> is a member without a vote.</li>
            <li><strong>An empty bar</strong> means there's no wait and a dashed one means a timelock doesn't apply or isn't recorded.</li>
            <li><strong>A box with a slot</strong> is a token holder vote through a DAO.</li>
            <li><strong>Linked squares</strong> are a protocol that runs on its own chain.</li>
          </ul>
        </section>
      )}

      <section className="sg-sec" aria-labelledby="ab-wa">
        <h2 className="sg-h2" id="ab-wa">
          What solgov reads and where it goes
        </h2>
        <Flow className="way" cols={WAY} links={WAYS} label="Where the information comes from and where it can be used" say={readSpan(site.asOf, site.oldestRead)} />
      </section>

      <section className="sg-sec" aria-labelledby="ab-te">
        <h2 className="sg-h2" id="ab-te">
          What the words mean
        </h2>
        <div className="sg-glos">
          {Object.entries(GLOSSARY).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => (
            <details key={k} name="sg-glos">
              <summary>
                {termTitle(k)}
                <span className="pm" aria-hidden="true" />
              </summary>
              <p>{v}</p>
            </details>
          ))}
        </div>
      </section>

      <div className="sg-folds">
        <Fold id="ab-so" title="Sources" sum="The guides and the latest read">
          <ul className="sg-list">
            <li>
              <span className="t">Squads</span>
              <span className="x"><a href={GUIDES.squads.url}>Advanced Security Best Practices</a> as published until December 2026 and read from an archived copy.</span>
            </li>
            <li>
              <span className="t">STRIDE</span>
              <span className="x"><a href={GUIDES.stride.url}>{GUIDES.stride.title}</a></span>
            </li>
            <li>
              <span className="t">SEAL</span>
              <span className="x"><a href={GUIDES.seal.url}>{GUIDES.seal.title}</a></span>
            </li>
            <li>
              <span className="t">TVL</span>
              <span className="x">{site.tvlSource}</span>
            </li>
            <li>
              <span className="t">Latest read</span>
              <span className="x">
                {readSpan(site.asOf, site.oldestRead)}
                {site.live.staleEntries > 0 ? ` ${site.live.staleEntries} ${site.live.staleEntries === 1 ? 'entry was' : 'entries were'} last read more than a day ago.` : ''}
                {site.live.liveMeta?.generatedAt ? ` This page's data was put together ${fmtDateTime(site.live.liveMeta.generatedAt)}.` : ''}
              </span>
            </li>
          </ul>
          <p className="sg-note gap">{INDEPENDENCE}</p>
        </Fold>
        <Fold id="ab-nv" title="What can't be seen on-chain" sum="Things only the team can confirm">
          <p>The guides ask for these too so they're listed here rather than marked as missing.</p>
          <ul className="sg-fine">
            {NOT_VISIBLE_ON_CHAIN.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Fold>
        <Fold id="ab-co" title="Corrections" sum="@SolGov_ on X">
          <p>
            <Corrections />
          </p>
        </Fold>
      </div>
    </>
  )
}
