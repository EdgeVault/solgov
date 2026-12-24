import test from 'node:test';
import assert from 'node:assert';
import { Keypair } from '@solana/web3.js';
import { decodeMint, decodeTokenMultisig, lastSplit, OUTSIDE } from '../src/issuers-scan';

const key = () => Keypair.generate().publicKey;

test('a mint gives its supply, its two keys and the powers that Token-2022 adds', () => {
  const [create, freeze, back, pause] = [key(), key(), key(), key()];
  const d = Buffer.alloc(166 + 4 + 32 + 4 + 33);
  d.writeUInt32LE(1, 0); create.toBuffer().copy(d, 4); d.writeBigUInt64LE(5_000_000n, 36); d[44] = 6; d[45] = 1; d.writeUInt32LE(1, 46); freeze.toBuffer().copy(d, 50);
  d.writeUInt16LE(12, 166); d.writeUInt16LE(32, 168); back.toBuffer().copy(d, 170);
  d.writeUInt16LE(26, 202); d.writeUInt16LE(33, 204); pause.toBuffer().copy(d, 206); d[238] = 1;
  assert.deepEqual(decodeMint(d), { supply: 5, decimals: 6, create: create.toBase58(), freeze: freeze.toBase58(), takeBack: back.toBase58(), pause: pause.toBase58(), paused: true });
});

test('a mint with no keys says so, and a plain mint has no extra powers', () => {
  const d = Buffer.alloc(82); d.writeBigUInt64LE(1n, 36);
  assert.deepEqual(decodeMint(d), { supply: 1, decimals: 0, create: null, freeze: null, takeBack: null, pause: null, paused: false });
});

test("the token program's own multisig gives its approvals and signers", () => {
  const s = [key(), key(), key()], d = Buffer.alloc(355); d[0] = 2; d[1] = 3; s.forEach((k, i) => k.toBuffer().copy(d, 3 + 32 * i));
  assert.deepEqual(decodeTokenMultisig(d), { m: 2, signers: s.map(k => k.toBase58()) });
});

test('no token is listed twice', () => {
  assert.equal(new Set(OUTSIDE.map(t => t.mint)).size, OUTSIDE.length);
  assert.equal(new Set(OUTSIDE.map(t => t.symbol)).size, OUTSIDE.length);
});

test("an exchange's split takes the last day and writes names the way solgov does", () => {
  const p = { chainTvls: { Solana: { tokensInUsd: [{ tokens: { SOL: 1 } }, { tokens: { SOL: 20.4, BBSOL: 7, ARX: 3 } }] } } };
  assert.deepEqual(lastSplit(p, ['SOL', 'bbSOL']), [{ symbol: 'SOL', usd: 20 }, { symbol: 'bbSOL', usd: 7 }, { symbol: 'ARX', usd: 3 }]);
  assert.throws(() => lastSplit({ chainTvls: {} }, []));
});
