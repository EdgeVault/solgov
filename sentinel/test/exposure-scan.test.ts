import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PublicKey } from '@solana/web3.js';
import { decodeBank, decodeLoanCollateral, decodeReserve, ISSUED, keepFailed, receiptRate, sumLinks, type ExposureSnapshot } from '../src/exposure-scan';

const MINT = ISSUED[0].mint;
const put = (d: Buffer, address: string, at: number) => new PublicKey(address).toBuffer().copy(d, at);
const entry = (over: object) => ({ user: 'Kamino', source: 'Jito', kind: 'held' as const, label: 'JitoSOL', usd: 100, ...over });

test('a lending reserve gives its token, the amount in the vault and its price', () => {
  const d = Buffer.alloc(280);
  put(d, MINT, 128);
  d.writeBigUInt64LE(5_000n, 224);
  d.writeBigUInt64LE(1n << 59n, 248);
  const r = decodeReserve(d);
  assert.deepEqual([r.mint, r.raw, r.price], [MINT, 5000, 0.5]);
});

test('a receipt token is worth its share of what is in the vault and lent out', () => {
  const d = Buffer.alloc(2600);
  d.writeBigUInt64LE(100n, 224);
  d.writeBigUInt64LE(1n, 240); // 16 lent out, stored as a 60 bit fraction
  assert.equal(receiptRate(d), 0);
  d.writeBigUInt64LE(100n, 2592);
  assert.equal(receiptRate(d), 1.16);
});

test('a Project 0 bank gives its deposits and which program they are passed on to', () => {
  const d = Buffer.alloc(1592);
  put(d, MINT, 8);
  d.writeBigUInt64LE(3n * (1n << 47n), 80); // share value 1.5
  d.writeBigUInt64LE(10n << 48n, 272); // 10 shares
  d[785] = 3;
  const b = decodeBank(d);
  assert.deepEqual([b.mint, b.assets, b.tag], [MINT, 15, 3]);
});

test('loan collateral skips empty slots and marks pool shares', () => {
  const d = Buffer.alloc(73 * 5);
  put(d, MINT, 0);
  d.writeBigUInt64LE(7n, 32);
  put(d, MINT, 146);
  d.writeBigUInt64LE(1n, 146 + 32);
  d[146 + 40] = 2;
  assert.deepEqual(decodeLoanCollateral(d), [{ mint: MINT, raw: 7, pool: false }, { mint: MINT, raw: 1, pool: true }]);
});

test('amounts for one link are added together and the largest part comes first', () => {
  const links = sumLinks([entry({ source: 'Sanctum', label: 'INF', usd: 10 }), entry({ source: 'Sanctum', label: 'dSOL', usd: 30.4 }), entry({ source: 'Sanctum', label: 'INF', usd: 5 }), entry({ usd: 0.4 }), entry({ usd: NaN, user: 'Save' })], 'now');
  assert.deepEqual(links, { Kamino: { Sanctum: { usd: 45, kind: 'held', parts: [{ label: 'dSOL', usd: 30 }, { label: 'INF', usd: 15 }], readAt: 'now' } } });
});

test('a protocol that could not be read keeps its last amounts with their own date', () => {
  const link = (usd: number, readAt: string) => ({ usd, kind: 'held' as const, parts: [], readAt });
  const before: ExposureSnapshot['links'] = { Kamino: { Jito: link(1, 'before') }, Save: { Jito: link(2, 'before') } };
  assert.deepEqual(keepFailed({ Save: { Jito: link(3, 'now') } }, before, new Set(['Kamino'])), { Save: { Jito: link(3, 'now') }, Kamino: { Jito: link(1, 'before') } });
  assert.deepEqual(keepFailed({}, undefined, new Set(['Kamino'])), {});
});
