// Entry for the site. Holds the route, the page transition and the fonts; the pages live
// in App.tsx.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import './fonts/newsreader.css';
import '@fontsource-variable/ibm-plex-sans/index.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './next.css';
import App from './App';
import { transition } from './motion';
import { newerIsLive, watchForNewer } from './newer';
import { need } from './parts';

export type Route =
  | { page: 'home' }
  | { page: 'protocol'; slug: string }
  | { page: 'changes' }
  | { page: 'map'; slug: string | null }
  | { page: 'use' }
  | { page: 'charts'; view: ChartsView }
  | { page: 'daos' }
  | { page: 'outside' }
  | { page: 'staked' }
  | { page: 'drift' }
  | { page: 'about' }
  | { page: 'not-found'; path: string };

export type ChartsView = 'exploits' | 'money' | 'governance' | 'chains';

export type Go = (path: string, opts?: { replace?: boolean }) => void;

// Tabs of one page swap in place. Anything else is a new page, which rises a little as it arrives.
const group = (r: Route) => (r.page === 'use' || r.page === 'changes' ? 'activity' : r.page === 'charts' ? 'charts' : r.page === 'home' || r.page === 'outside' || r.page === 'staked' ? 'list' : null);
const kindOf = (a: Route, b: Route) => (group(a) && group(a) === group(b) ? 'tab' : 'page');

function parseRoute(pathname: string): Route {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length === 0) return { page: 'home' };
  if (parts[0] === 'p' && parts.length === 2) {
    try { return { page: 'protocol', slug: decodeURIComponent(parts[1]) }; } catch { return { page: 'not-found', path: pathname }; }
  }
  if (parts[0] === 'map' && parts.length <= 2) {
    try { return { page: 'map', slug: parts[1] ? decodeURIComponent(parts[1]).toLowerCase() : null }; } catch { return { page: 'not-found', path: pathname }; }
  }
  if (parts[0] === 'charts' && parts.length <= 2) {
    const view = parts[1] ?? 'exploits';
    if (view === 'exploits' || view === 'money' || view === 'governance' || view === 'chains') return { page: 'charts', view };
  }
  // The exploits list began at its own address, which keeps working.
  if (parts.length === 1 && parts[0] === 'exploits') return { page: 'charts', view: 'exploits' };
  if (parts.length === 1 && parts[0] === 'activity') return { page: 'use' };
  if (parts.length === 1 && parts[0] === 'drift-2026') return { page: 'drift' };
  if (parts.length === 1 && (parts[0] === 'changes' || parts[0] === 'about' || parts[0] === 'daos' || parts[0] === 'outside' || parts[0] === 'staked')) return { page: parts[0] };
  return { page: 'not-found', path: pathname };
}

// Addresses that moved, some of them after a #. Each opens the page that replaced it.
const MOVED: Record<string, string> = { '/dashboard': '/', '/govwatch': '/activity', '/use': '/activity', '/blast': '/map', '/charts/risk': '/charts', '/charts/exploits': '/charts', '/guide': '/about', '/guides': '/about' };
function movedTo(pathname: string, hash = ''): string | null {
  let p = pathname.replace(/^\/(new|classic)(?=\/|$)/, '').replace(/\/+$/, '') || '/';
  const old = p === '/' ? /^#(dashboard|govwatch|blast|daos|charts)(?::(\w+))?$/.exec(hash) : null;
  if (old) p = `/${old[1]}${old[2] ? `/${old[2]}` : ''}`;
  p = MOVED[p] ?? p;
  return p === pathname && !old ? null : p + (old ? '' : hash);
}
// Pages outside this view, which are opened by the browser as usual.
const elsewhere = (path: string) => /^\/(connector|api|data)(\/|$)/.test(path) || /\.\w+$/.test(path);

// The scroll position is kept per history entry, so going back returns to the same row.
const saveScroll = () => { try { window.history.replaceState({ ...window.history.state, y: window.scrollY }, ''); } catch { /* not available */ } };

export default function NextEntry() {
  const [route, setRoute] = useState<Route>(() => {
    const to = movedTo(window.location.pathname, window.location.hash);
    if (to) window.history.replaceState(window.history.state, '', to.replace(/(#|$)/, `${window.location.search}$1`));
    return parseRoute(window.location.pathname);
  });
  const [scroll, setScroll] = useState<{ y: number; n: number }>({ y: 0, n: 0 });
  const shown = useRef(route);
  useEffect(() => { shown.current = route; }, [route]);
  // Waits for the next page to arrive, then changes to it. A later click replaces one still waiting.
  const turn = useRef(0);
  const change = useCallback((to: Route, update: () => void, kind: 'page' | 'tab') => {
    const n = ++turn.current;
    const wait = need(to.page);
    if (!wait) { transition(update, kind); return; }
    const late = new Promise(r => window.setTimeout(r, 2000));
    // A page that can no longer be fetched is usually an older copy of the site, so the address is opened afresh.
    Promise.race([wait, late]).then(() => { if (n === turn.current) transition(update, kind); }, () => { if (n === turn.current) window.location.reload(); });
  }, []);

  useEffect(() => {
    const before = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    let timer = 0;
    const onPop = (e: PopStateEvent) => {
      window.clearTimeout(timer);
      if (elsewhere(window.location.pathname)) { window.location.reload(); return; }
      const y = typeof e.state?.y === 'number' ? e.state.y : 0;
      const to = parseRoute(window.location.pathname);
      change(to, () => { setRoute(to); setScroll(s => ({ y, n: s.n + 1 })); }, kindOf(shown.current, to));
    };
    // Saved shortly after scrolling stops, so the position is there when the visitor comes back.
    const onScroll = () => { window.clearTimeout(timer); timer = window.setTimeout(saveScroll, 150); };
    if (typeof window.history.state?.y === 'number') window.scrollTo({ top: window.history.state.y, behavior: 'instant' });
    window.addEventListener('popstate', onPop);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.clearTimeout(timer); window.removeEventListener('scroll', onScroll); window.removeEventListener('popstate', onPop); window.history.scrollRestoration = before; };
  }, [change]);

  useEffect(() => watchForNewer(), []);

  // index.html paints the first background inline; the stylesheet takes over from here.
  useLayoutEffect(() => {
    document.documentElement.style.removeProperty('background');
    document.documentElement.style.removeProperty('color-scheme');
  }, []);

  useLayoutEffect(() => { if (scroll.n > 0) window.scrollTo({ top: scroll.y, behavior: 'instant' }); }, [scroll]);

  const go = useCallback<Go>((path, opts) => {
    const url = new URL(path, window.location.origin);
    if (url.origin !== window.location.origin || elsewhere(url.pathname)) { window.location.assign(url.href); return; }
    const from = window.location.pathname;
    const same = url.pathname === from;
    saveScroll();
    const to = parseRoute(url.pathname);
    if (!same && newerIsLive() && !(to.page === 'map' && shown.current.page === 'map') && kindOf(shown.current, to) === 'page') { window.location[opts?.replace ? 'replace' : 'assign'](url.href); return; }
    window.history[opts?.replace || (same && !url.hash) ? 'replaceState' : 'pushState']({ y: 0 }, '', url.pathname + url.search + url.hash);
    // The same link pressed twice, while the first press may still be waiting for its page.
    if (same) { if (!need(to.page)) setRoute(to); return; }
    // Moving around the map keeps the page where it is: the map itself moves.
    if (to.page === 'map' && shown.current.page === 'map') { turn.current++; setRoute(to); return; }
    change(to, () => { setRoute(to); setScroll(s => ({ y: 0, n: s.n + 1 })); }, kindOf(shown.current, to));
  }, [change]);

  return <App route={route} go={go} />;
}
