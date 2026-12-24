// Tokens from outside Solana: the facts kept by hand line up with the live read, and each key is put in words.

import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { isIssuers, keySay, oneKey, onExchanges, sharedKeys } = await vite.ssrLoadModule('/src/lib/issuers.ts');
const { OUTSIDE, SHARES } = await vite.ssrLoadModule('/src/data/issuers.ts');
const { logoSrc } = await vite.ssrLoadModule('/src/lib/logos.ts');
const saved = JSON.parse(readFileSync(new URL('../src/data/issuers-snapshot.json', import.meta.url), 'utf-8'));

test('the saved read is complete and every token in it has its facts, and the other way round', () => {
  assert.ok(isIssuers(saved));
  assert.deepEqual(saved.tokens.map((t) => t.symbol).sort(), OUTSIDE.map((t) => t.symbol).sort());
  assert.deepEqual(saved.shares.map((t) => t.symbol).sort(), SHARES.map((t) => t.symbol).sort());
});

test('every token and exchange has a logo', () => {
  for (const n of [...OUTSIDE, ...SHARES].map((t) => t.symbol).concat(saved.exchanges.map((e) => e.name))) assert.ok(logoSrc(n), n);
});

test('a key is said in plain words', () => {
  assert.deepEqual(keySay(null), { v: 'Nobody' });
  assert.deepEqual(keySay({ kind: 'key' }), { v: 'One key' });
  assert.deepEqual(keySay({ kind: 'multisig', m: 3, n: 4, wait: 172800 }), { v: '3 of 4', s: 'then a 48h wait' });
  assert.deepEqual(keySay({ kind: 'multisig', m: 1, n: 2, signers: { multisig: 1, program: 1 } }), { v: 'Any 1 of 2', s: '1 multisig and 1 program' });
  assert.deepEqual(keySay({ kind: 'program', by: { kind: 'multisig', m: 4, n: 10, wait: 0 } }), { v: 'A program', s: 'changed by 4 of 10' });
});

test('one key counts only when an ordinary key is enough on its own', () => {
  assert.equal(oneKey({ kind: 'key' }), true);
  assert.equal(oneKey({ kind: 'multisig', m: 1, n: 2, signers: { key: 1, program: 1 } }), true);
  assert.equal(oneKey({ kind: 'multisig', m: 1, n: 3, signers: { program: 3 } }), false);
  assert.equal(oneKey({ kind: 'multisig', m: 2, n: 4, signers: { key: 4 } }), false);
});

test('where a token sits is added up from the exchanges, largest first', () => {
  const s = { exchanges: [{ name: 'A', tokens: [{ symbol: 'USDC', usd: 1 }] }, { name: 'B', tokens: [{ symbol: 'USDC', usd: 5 }, { symbol: 'SOL', usd: 9 }] }] };
  assert.deepEqual(onExchanges(s, 'USDC'), [{ name: 'B', usd: 5 }, { name: 'A', usd: 1 }]);
});

test('a key counts as shared when it reaches two tokens, and keys over the same tokens are one row', () => {
  const k = (address) => ({ address, kind: 'key' }), t = (symbol, usd, o) => ({ symbol, mint: symbol, usd, create: null, freeze: null, takeBack: null, pause: null, ...o });
  const rows = sharedKeys([
    t('A', 5, { create: k('one'), freeze: k('two') }), t('B', 7, { freeze: k('two'), takeBack: k('one') }),
    t('C', 1, { create: { address: 'p', kind: 'program', by: k('three') }, pause: k('alone') }), t('D', 2, { takeBack: k('three') }),
    t('E', 9, { create: { address: 'm', kind: 'multisig', m: 2, n: 3 } }), t('F', 9, { create: { address: 'm', kind: 'multisig', m: 2, n: 3 } }),
  ]);
  assert.deepEqual(rows.map((r) => [r.keys, r.tokens.map((x) => x.symbol), r.can.map((c) => `${c.what.join('+')}: ${c.tokens.map((x) => x.symbol).join()}`)]), [
    [['one', 'two'], ['B', 'A'], ['freeze: B,A', 'create more: A', 'take back: B']],
    [['three'], ['D', 'C'], ['change the program: C', 'take back: D']],
  ]);
});
