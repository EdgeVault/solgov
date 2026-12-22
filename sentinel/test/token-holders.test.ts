import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PublicKey } from '@solana/web3.js';
import { custodyOf, decodeMint } from '../src/refresh-token-holders';
import { isDue } from '../src/utils/snapshot-due';

const WALLET = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SYSTEM = '11111111111111111111111111111111';

test('a mint gives its supply in whole tokens and who can mint or freeze', () => {
  const d = Buffer.alloc(82);
  d.writeUInt32LE(1, 0);
  new PublicKey(WALLET).toBuffer().copy(d, 4);
  d.writeBigUInt64LE(2_500_000n, 36);
  d[44] = 6;
  assert.deepEqual(decodeMint(d), { mintAuthority: WALLET, supply: 2.5, decimals: 6, freezeAuthority: null });
});

test('a holder is described by who can sign for it', () => {
  const vault = PublicKey.findProgramAddressSync([Buffer.from('v')], new PublicKey(WALLET))[0].toBase58();
  assert.equal(custodyOf(vault, SYSTEM), 'program-pda');
  assert.equal(custodyOf(WALLET, 'SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf'), 'squads-v4');
  assert.equal(custodyOf(WALLET, 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD'), 'program-pda');
});

test('a saved file without a read time counts as due', () => {
  assert.equal(isDue(undefined, 24), true);
});
