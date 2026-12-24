// Every protocol says who holds its settings key, or says plainly why that can't be read.

import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { PROTOCOLS } = await vite.ssrLoadModule('/src/data/protocols.ts');
const { SETTINGS_KEY_NOTES } = await vite.ssrLoadModule('/src/data/settings-keys.ts');
const targets = JSON.parse(fs.readFileSync(new URL('../../sentinel/data/admin-watch/targets.json', import.meta.url), 'utf8'));
const watched = new Set(targets.map((t) => t.protocol));
const bridges = new Set(['Chainlink CCIP', 'Wormhole']); // their signers set everything, which the page says

test('no protocol is left without an answer', () => {
  const blank = PROTOCOLS.map((p) => p.name).filter((n) => !watched.has(n) && !SETTINGS_KEY_NOTES[n] && !bridges.has(n));
  assert.deepEqual(blank, []);
});

test('a note is only kept where no key is read on-chain', () => {
  const names = new Set(PROTOCOLS.map((p) => p.name));
  for (const n of Object.keys(SETTINGS_KEY_NOTES)) {
    assert.ok(names.has(n), `${n} is not a listed protocol`);
    assert.ok(!watched.has(n), `${n} has a key that is read on-chain`);
  }
});
