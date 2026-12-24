// Stake pools: every pool in the saved read has a name, a logo or a stated reason for having none, and fees read well.

import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { isStakePools, feeText } = await vite.ssrLoadModule('/src/lib/stakepools.ts');
const { POOL_NAMES, POOL_PROGRAM } = await vite.ssrLoadModule('/src/data/stake-pools.ts');
const { PROTOCOLS } = await vite.ssrLoadModule('/src/data/protocols.ts');
const { logoSrc } = await vite.ssrLoadModule('/src/lib/logos.ts');
const saved = JSON.parse(readFileSync(new URL('../src/data/stake-pools-snapshot.json', import.meta.url), 'utf-8'));
const NO_LOGO = ['definSOL', 'haSOL', '7cBuur...'];

test('every pool in the saved read is named once', () => {
  assert.ok(isStakePools(saved));
  assert.equal(new Set(POOL_NAMES.map((p) => p.mint)).size, POOL_NAMES.length);
  assert.equal(new Set(POOL_NAMES.map((p) => p.symbol)).size, POOL_NAMES.length);
  for (const p of saved.pools) assert.ok(POOL_NAMES.some((n) => n.mint === p.mint), p.mint);
});

test('each pool has a logo unless none was found', () => {
  for (const p of POOL_NAMES) assert.equal(!!logoSrc(p.symbol), !NO_LOGO.includes(p.symbol), p.symbol);
});

test('the protocols a pool points to exist', () => {
  const names = new Set(PROTOCOLS.map((p) => p.name));
  for (const n of [...POOL_NAMES.flatMap((p) => p.protocol ?? []), ...Object.values(POOL_PROGRAM)]) assert.ok(names.has(n), n);
});

test('fees are said the way people write them', () => {
  assert.deepEqual([0, 0.05, 0.003796875, 0.000001, null].map(feeText), ['None', '5%', '0.38%', '0.0001%', 'Not read']);
});
