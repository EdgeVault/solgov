// The chain reaction on the map (src/next/chain.ts): what a loss at one protocol carries to the ones that rely on it.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { chain } = await vite.ssrLoadModule('/src/next/chain.ts');
const { reach, usersOf } = await vite.ssrLoadModule('/src/next/graph.ts');

const at = '2026-12-22T00:00:00Z';
const link = (usd, kind = 'held', more = {}) => ({ usd, kind, parts: [], readAt: at, ...more });
const site = (links, tvl = {}, tokens = []) => ({ tvl, live: { liveExposure: { scannedAt: at, links, holds: {}, tokens, read: [] } } });

test('the first step loses the share that was picked', () => {
  const s = site({ Kamino: { 'Onre Finance': link(100e6) } });
  const [first] = chain(s, 'Onre Finance', 0.5);
  assert.strictEqual(first.usd, 50e6);
  assert.deepStrictEqual([first.hits[0].name, first.hits[0].usd], ['Kamino', 50e6]);
});

test('later steps lose only the share of the protocol in between that was hit', () => {
  // Kamino loses 100M of 1B, so a tenth of what Project 0 keeps in Kamino goes with it.
  const s = site({ Kamino: { 'Onre Finance': link(100e6) }, 'Project 0': { Kamino: link(5e6, 'placed') } }, { Kamino: 1e9 });
  const [first, second] = chain(s, 'Onre Finance', 1);
  const p0 = [...first.hits, ...second.hits].find((h) => h.name === 'Project 0');
  assert.strictEqual(Math.round(p0.usd), 500e3);
});

test('a share is never more than everything', () => {
  const s = site({ Kamino: { 'Onre Finance': link(100e6) }, 'Project 0': { Kamino: link(5e6, 'placed') } }, { Kamino: 1e6 });
  const p0 = chain(s, 'Onre Finance', 1).flatMap((w) => w.hits).find((h) => h.name === 'Project 0');
  assert.strictEqual(p0.usd, 5e6);
});

test('every protocol the map reaches appears once and unread links never show an amount', () => {
  for (const name of ['Kamino', 'Sanctum', 'USDC']) {
    const waves = chain(site({}), name, 1), names = waves.flatMap((w) => w.hits.map((h) => h.name));
    assert.deepStrictEqual([...names].sort(), reach(name).map((x) => x.name).sort());
    assert.ok(waves.every((w) => w.usd === 0 && w.hits.every((h) => h.state !== 'amount' && h.usd === 0)));
  }
  assert.ok(usersOf('Kamino').length);
});

if (process.env.EXPOSURE) test('real amounts', () => {
  const x = JSON.parse(fs.readFileSync(process.env.EXPOSURE)), { tvl } = JSON.parse(fs.readFileSync('src/data/llama-snapshot.json'));
  for (const n of ['Onre Finance', 'SPL Stake Pool', 'Sanctum', 'Kamino', 'USDC', 'Jupiter Lend', 'Jupiter Perps', 'Raydium', 'Pyth', 'Hylo', 'Marinade']) for (const w of chain({ live: { liveExposure: x }, tvl }, n, 1))
    console.log(n, w.step, (w.usd / 1e6).toFixed(2), 'of', w.hits.length, 'no money', w.moneyless, 'unread', w.unread, '|', w.hits.slice(0, 5).map((h) => `${h.name} ${(h.usd / 1e6).toFixed(3)}`).join(', '));
});
