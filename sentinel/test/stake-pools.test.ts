import test from 'node:test';
import assert from 'node:assert';
import { Keypair } from '@solana/web3.js';
import { decodeStakePool } from '../src/stake-pools-scan';

const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const fee = (top: number, bottom: number) => Buffer.concat([u64(bottom), u64(top)]);
const byte = (n: number) => Buffer.from([n]);
const key = () => Keypair.generate().publicKey;

// The account written field by field, with or without the optional ones, which shifts everything after them.
function account(o: { nextRewards?: Buffer; withdrawer?: Buffer; preferred?: boolean }) {
  const manager = key(), staker = key(), mint = key(), other = key().toBuffer();
  const option = (b?: Buffer) => (b ? Buffer.concat([byte(1), b]) : byte(0));
  const d = Buffer.concat([
    byte(1), manager.toBuffer(), staker.toBuffer(), other, byte(255), other, other, mint.toBuffer(), other, other,
    u64(5e9), u64(4e9), u64(900), u64(0), u64(0), other,
    fee(5, 100), o.nextRewards ? Buffer.concat([byte(2), o.nextRewards]) : byte(0),
    option(o.preferred ? other : undefined), option(undefined),
    fee(0, 0), fee(1, 1000), byte(0), byte(0), option(undefined), fee(1, 100), byte(0), option(o.withdrawer), fee(3, 1000), byte(0),
    Buffer.alloc(200),
  ]);
  return { d, manager: manager.toBase58(), staker: staker.toBase58(), mint: mint.toBase58() };
}

test('a stake pool gives its keys, the SOL in it and its fees', () => {
  const a = account({}), p = decodeStakePool(a.d)!;
  assert.deepEqual([p.manager, p.staker, p.mint, p.sol, p.supply, p.epoch], [a.manager, a.staker, a.mint, 5, 4, 900]);
  assert.deepEqual(p.fees, { rewards: 0.05, delayed: 0.001, instant: 0.003, deposit: 0.01 });
  assert.equal(p.withdrawer, null);
});

test('optional fields in front of the fees do not move them', () => {
  const w = key(), p = decodeStakePool(account({ nextRewards: fee(1, 2), preferred: true, withdrawer: w.toBuffer() }).d)!;
  assert.deepEqual(p.fees, { rewards: 0.05, delayed: 0.001, instant: 0.003, deposit: 0.01, next: { rewards: 0.5 } });
  assert.equal(p.withdrawer, w.toBase58());
});

test('an account of another type is left out', () => assert.equal(decodeStakePool(Buffer.alloc(611)), null));
