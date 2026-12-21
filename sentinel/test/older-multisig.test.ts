import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import { snapshotFromOlder, SQUADS_V3, SQUADS_MESH, SERUM_MULTISIG } from '../src/detectors/older-multisig';
import { classifyV4Change } from '../src/detectors/multisig-config';

const keys = Array.from({ length: 4 }, () => Keypair.generate().publicKey);
const squads = (threshold: number, members: typeof keys) => {
  const d = Buffer.alloc(58 + members.length * 32 + 64);
  d.writeUInt16LE(threshold, 8);
  d.writeUInt32LE(members.length, 54);
  members.forEach((k, i) => k.toBuffer().copy(d, 58 + i * 32));
  return d;
};

test('Squads V3 and Squads Mesh accounts give the threshold and signers', () => {
  for (const owner of [SQUADS_V3, SQUADS_MESH]) {
    const s = snapshotFromOlder(owner, squads(2, keys.slice(0, 3)))!;
    assert.equal(s.threshold, 2);
    assert.deepEqual(s.memberKeys, keys.slice(0, 3).map(k => k.toBase58()));
  }
});
test('Serum accounts keep the threshold after the owners', () => {
  const d = Buffer.alloc(12 + 3 * 32 + 8);
  d.writeUInt32LE(3, 8);
  keys.slice(0, 3).forEach((k, i) => k.toBuffer().copy(d, 12 + i * 32));
  d.writeUInt32LE(2, 12 + 3 * 32);
  assert.equal(snapshotFromOlder(SERUM_MULTISIG, d)!.threshold, 2);
});
test('an account of another program, a short one or an impossible one is not read', () => {
  assert.equal(snapshotFromOlder('11111111111111111111111111111111', squads(2, keys)), null);
  assert.equal(snapshotFromOlder(SQUADS_V3, Buffer.alloc(20)), null);
  assert.equal(snapshotFromOlder(SQUADS_V3, squads(5, keys)), null);
});
test('a swapped signer on an older multisig is reported as one change', () => {
  const before = snapshotFromOlder(SQUADS_MESH, squads(2, keys.slice(0, 3)))!;
  const after = snapshotFromOlder(SQUADS_MESH, squads(2, [keys[0], keys[1], keys[3]]))!;
  assert.deepEqual(classifyV4Change(before, after).map(c => c.type), ['SignerRotation']);
});
