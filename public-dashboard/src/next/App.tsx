// The editorial view of solgov: header, footer, theme switch and the five pages.
import { Suspense, useEffect, useRef } from 'react'
import './next.css'
import type { Go, Route } from './NextEntry'
import { useSite } from './model'
import { useTheme } from './theme'
import { fmtDateTime, readSpan } from './fmt'
import { GoContext, Link } from './ui'
import Home from './Home'
import Protocol from './Protocol'
import { About, Changes } from './Pages'
import { Part, warmAll } from './parts'

// The solgov key mark, drawn in the ink colour so it follows the theme.
function KeyMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <g transform="translate(24,24) scale(1.3) translate(-24,-23.5)">
        <g stroke="currentColor" strokeLinecap="butt" fill="none" strokeWidth="3.2">
          <g transform="translate(24,16) rotate(-34)">
            <path className="key a" d="M0 6V22M0 18.5h4.2" />
          </g>
          <g transform="translate(24,16) rotate(34)">
            <path className="key c" d="M0 6V22M0 18.5h4.2" />
          </g>
          <g transform="translate(24,16)">
            <path className="key b" d="M0 6V22M0 18.5h4.2" />
          </g>
        </g>
        <path d="M24 8.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15zm0 4.6a2.9 2.9 0 1 1 0 5.8a2.9 2.9 0 1 1 0-5.8z" fill="currentColor" fillRule="evenodd" />
      </g>
    </svg>
  )
}

function NotFound({ what }: { what: string }) {
  useEffect(() => {
    document.title = 'Not found | solgov'
  }, [])
  return (
    <section className="sg-hero">
      <h1 className="sg-h1 small">There's nothing at this address</h1>
      <p className="sg-lede">
        {what} <Link href="/">Go to the list of protocols</Link>.
      </p>
    </section>
  )
}

// On a phone the menu slides back in when the page is scrolled up, and stays out of the way going down.
function usePin() {
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = nav.current, head = el?.parentElement
    if (!el || !head) return
    const m = window.matchMedia('(max-width: 640px)')
    let last = window.scrollY, pinned = false
    const free = () => { pinned = false; el.classList.remove('pin', 'up'); head.style.height = '' }
    const look = () => {
      const y = window.scrollY, by = y - last
      if (!m.matches) { if (pinned) free(); last = y; return }
      if (!pinned) {
        if (y > el.offsetTop + el.offsetHeight + 20) { pinned = true; head.style.height = `${head.offsetHeight}px`; el.classList.add('pin') }
      } else if (y <= 56) free()
      else if (Math.abs(by) < 6) return
      else el.classList.toggle('up', by < 0 && !document.querySelector('[data-running]')) // not over a drawing that is playing
      last = y
    }
    window.addEventListener('scroll', look, { passive: true })
    return () => window.removeEventListener('scroll', look)
  }, [])
  return nav
}

export default function App({ route, go }: { route: Route; go: Go }) {
  const site = useSite()
  const { theme, setTheme: choose } = useTheme()
  // The keys on the logo jingle when the colours change. Set on the element itself, so nothing else redraws.
  const brand = useRef<HTMLSpanElement>(null)
  const setTheme = (t: 'light' | 'dark') => {
    if (t === theme) return
    choose(t)
    window.setTimeout(() => brand.current?.classList.add('ring'), 700)
  }
  const menu = usePin()
  const page = route.page
  useEffect(() => {
    const t = window.setTimeout(warmAll, 1500)
    return () => window.clearTimeout(t)
  }, [])
  const protocol = route.page === 'protocol' ? site.bySlug(route.slug) : null
  const nav: { href: string; label: string; on: boolean }[] = [
    { href: '/', label: 'Protocols', on: page === 'home' || page === 'protocol' || page === 'outside' || page === 'staked' },
    { href: '/map', label: 'Map', on: page === 'map' },
    { href: '/activity', label: 'Activity', on: page === 'changes' || page === 'use' },
    { href: '/charts', label: 'Charts', on: page === 'charts' || page === 'drift' },
    { href: '/daos', label: 'DAOs', on: page === 'daos' },
    { href: '/about', label: 'Guide', on: page === 'about' },
  ]
  return (
    <GoContext.Provider value={go}>
      <div className="sg">
        <div className="sg-wrap">
          <header className="sg-head">
            <Link href="/" className="sg-brand" aria-label="solgov, home">
              <span className="keys" ref={brand} onAnimationEnd={(e) => (e.target as Element).classList.contains('c') && e.currentTarget.classList.remove('ring')}>
                <KeyMark />
              </span>
              <span className="name">solgov</span>
            </Link>
            <nav className="sg-nav" aria-label="Main" ref={menu}>
              {nav.map((n) => (
                <Link key={n.href} href={n.href} aria-current={n.on ? 'page' : undefined}>
                  {n.label}
                  {n.on ? <span className="mark" aria-hidden="true" /> : null}
                </Link>
              ))}
            </nav>
            <div className="sg-seg" role="group" aria-label="Follows your device until you pick one and then remembers it">
              <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
                Light
              </button>
              <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
                Dark
              </button>
            </div>
          </header>
          <section className="sg-sub" aria-label="Page status">
            {site.source === 'fallback' ? (
              <span className="st" role="status">
                The live read hasn't come through yet so this is the last saved copy{site.asOf ? ` from ${fmtDateTime(site.asOf)}` : ''}
              </span>
            ) : null}
          </section>

          <main>
            <Suspense fallback={<p className="sg-note gap2">Loading.</p>}>
            {page === 'home' ? (
              <Home site={site} />
            ) : page === 'protocol' ? (
              protocol ? (
                <Protocol p={protocol} site={site} />
              ) : (
                <NotFound what="solgov doesn't cover a protocol by that name." />
              )
            ) : page === 'changes' ? (
              <Changes site={site} />
            ) : route.page === 'map' ? (
              <Part key="map" k="map" site={site} slug={route.slug} go={go} />
            ) : route.page === 'charts' ? (
              <Part key="charts" k="charts" site={site} view={route.view} />
            ) : page === 'drift' ? (
              <Part key="drift" k="drift" site={site} />
            ) : page === 'use' ? (
              <Part key="use" k="use" site={site} />
            ) : page === 'daos' ? (
              <Part key="daos" k="daos" site={site} />
            ) : page === 'outside' ? (
              <Part key="outside" k="outside" site={site} />
            ) : page === 'staked' ? (
              <Part key="staked" k="staked" site={site} />
            ) : page === 'about' ? (
              <About site={site} />
            ) : (
              <NotFound what="That page doesn't exist." />
            )}
            </Suspense>
          </main>

          <footer className="sg-foot">
            <p>
              This information is pulled on-chain and from the protocols' own docs. solgov doesn't provide official ratings, it shows the complicated parts in an easy to
              understand format so you have a better idea of the security practices on the protocols you use. It isn't financial advice and solgov isn't affiliated with any
              protocol, Squads, STRIDE or SEAL. {readSpan(site.asOf, site.oldestRead)}
            </p>
            <p>
              <span className="links">
                <a href="https://t.me/SolGovActivity">Telegram channel</a>
                <a href="/api-docs.html">API</a>
                <a href="/connector">Connector for your AI</a>
                <a href="https://www.soladex.io/project/solgov">Reviewed by Soladex</a>
              </span>
              Corrections can be sent to <a href="https://x.com/SolGov_">@SolGov_</a> on X
            </p>
          </footer>
        </div>
      </div>
    </GoContext.Provider>
  )
}
