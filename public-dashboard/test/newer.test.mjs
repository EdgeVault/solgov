// Noticing a newer copy of the site (src/next/newer.ts).

import test from 'node:test';
import assert from 'node:assert';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { entryOf, newerIsLive, watchForNewer } = await vite.ssrLoadModule('/src/next/newer.ts');
const page = (hash) => `<script type="module" crossorigin src="/assets/index-${hash}.js"></script>`;

test('the running file is found in a page and in a full address', () => {
  assert.equal(entryOf(page('Zu-U2sO5')), '/assets/index-Zu-U2sO5.js');
  assert.equal(entryOf('https://solgov.xyz/assets/index-Zu-U2sO5.js'), '/assets/index-Zu-U2sO5.js');
  assert.equal(entryOf('<p>Something else</p>'), null);
});

test('it looks only on coming back after a while, and only a different file counts', async () => {
  let clock = 0, asked = 0, answer = () => new Response(page('old')), onSee;
  globalThis.document = {
    visibilityState: 'visible',
    querySelector: () => ({ src: 'https://solgov.xyz/assets/index-old.js' }),
    addEventListener: (_n, f) => { onSee = f; }, removeEventListener: () => { onSee = null; },
  };
  const real = globalThis.fetch;
  globalThis.fetch = async () => { asked++; return answer(); };
  try {
    const stop = watchForNewer(() => clock);
    const back = async (minutes) => { clock += minutes * 60_000; await onSee(); return [asked, newerIsLive()]; };
    assert.deepEqual(await back(5), [0, false]);
    assert.deepEqual(await back(6), [1, false]);
    answer = () => { throw new Error('offline'); };
    assert.deepEqual(await back(11), [2, false]);
    answer = () => new Response('busy', { status: 503 });
    assert.deepEqual(await back(11), [3, false]);
    document.visibilityState = 'hidden'; answer = () => new Response(page('new'));
    assert.deepEqual(await back(11), [3, false]);
    document.visibilityState = 'visible';
    assert.deepEqual(await back(1), [4, true]);
    assert.deepEqual(await back(60), [4, true]);
    stop(); assert.equal(onSee, null);
  } finally { globalThis.fetch = real; delete globalThis.document; }
});
