// Notices when a newer copy of the site is live, so a tab left open for days doesn't keep showing old text.
// It looks when the visitor comes back to the tab, and the next page they open is then loaded afresh.

const ENTRY = /\/assets\/index-[\w-]+\.js/;
const EVERY = 10 * 60_000;

export const entryOf = (html: string): string | null => ENTRY.exec(html)?.[0] ?? null;

let newer = false;
export const newerIsLive = (): boolean => newer;

export function watchForNewer(now = () => Date.now()): () => void {
  const running = entryOf(document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.src ?? '');
  if (!running) return () => {};
  let last = now();
  const look = async () => {
    if (newer || document.visibilityState !== 'visible' || now() - last < EVERY) return;
    last = now();
    try {
      const resp = await fetch('/', { cache: 'no-cache' });
      const live = resp.ok ? entryOf(await resp.text()) : null;
      if (live && live !== running) newer = true;
    } catch { /* offline, so it looks again next time */ }
  };
  document.addEventListener('visibilitychange', look);
  return () => document.removeEventListener('visibilitychange', look);
}
