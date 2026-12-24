// The money behind each upgrade key (src/data/program-money.json, read by sentinel/src/program-money.ts).

import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { PROTOCOLS } = await vite.ssrLoadModule('/src/data/protocols.ts');
const { isProgramMoney } = await vite.ssrLoadModule('/src/lib/programmoney.ts');
const read = JSON.parse(readFileSync(new URL('../src/data/program-money.json', import.meta.url), 'utf8'));
const covered = PROTOCOLS.filter((p) => p.programs?.some((x) => read.programs[x.id]));

test('the bundled reading has the expected shape', () => {
  assert.ok(isProgramMoney(read));
  assert.ok(covered.length >= 8);
});

test('a protocol is either covered in full or not at all', () => {
  for (const p of covered) for (const x of p.programs) assert.ok(read.programs[x.id], `${p.name} has no figure for ${x.name}`);
});

test('the key read on-chain is the one listed for the program', () => {
  for (const p of covered) for (const x of p.programs) if (x.authority && x.authority !== 'IMMUTABLE') assert.equal(read.programs[x.id].key?.address, x.authority, `${p.name} ${x.name}`);
});

test('every key leads to a multisig or an ordinary key pair', () => {
  for (const [id, m] of Object.entries(read.programs)) if (m.key) assert.ok(m.key.multisig || m.key.wallet, id);
});
