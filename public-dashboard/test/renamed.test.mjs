// Exploits recorded under a name a protocol no longer uses, and the notice on protocols that are closing.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { exploitsFor, happenedAt } = await vite.ssrLoadModule('/../solgov-mcp/src/facts.ts');
const { CLOSING } = await vite.ssrLoadModule('/src/data/about.ts');
const { PROTOCOLS } = await vite.ssrLoadModule('/src/data/protocols.ts');
const { hacks } = JSON.parse(fs.readFileSync('src/data/solana-hacks.json', 'utf8'));
const names = new Set(PROTOCOLS.map((p) => p.name));

test('an exploit under an earlier name counts as the protocol\'s own', () => {
  for (const [name, at] of [['Save (Solend)', 'Solend'], ['Save (Solend)', 'Save'], ['Pumpfun + PumpSwap', 'Pump.fun'], ['Drift', 'Drift v1']]) {
    assert.ok(names.has(name), name);
    assert.ok(exploitsFor(name, hacks).some((h) => h.protocol === at), `${at} is missing from ${name}`);
    assert.ok(happenedAt(name, at));
  }
  assert.equal(happenedAt('Carrot', 'Drift'), false);
});

test('every closing notice is for a protocol on the list', () => {
  for (const name of Object.keys(CLOSING)) assert.ok(names.has(name), name);
});
