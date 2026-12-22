// Settings of a multisig held by an older program: Squads V3, Squads Mesh (same account layout as V3)
// or Serum. None of them has a timelock, per-member permissions or an external admin key.

import { PublicKey } from '@solana/web3.js';
import type { MultisigSnapshot } from './multisig-config';

export const SQUADS_V3 = 'SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu';
export const SQUADS_MESH = 'SMPLVC8MxZ5Bf5EfF7PaMiTCxoBAcmkbM2vkrvMK8ho';
export const SERUM_MULTISIG = 'msigmtwzgXJHj2ext4XJjCDmpbcMuufFb5cHuwg6Xdt';

const readKeys = (data: Buffer, offset: number, count: number): string[] => {
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const key = new PublicKey(data.subarray(offset + i * 32, offset + i * 32 + 32));
    if (!key.equals(PublicKey.default)) keys.push(key.toBase58());
  }
  return keys;
};

// Null when the account belongs to another program or does not hold a usable multisig.
export function snapshotFromOlder(owner: string, data: Buffer): MultisigSnapshot | null {
  let threshold: number;
  let memberKeys: string[];
  if (owner === SQUADS_V3 || owner === SQUADS_MESH) {
    if (data.length < 58) return null;
    const count = data.readUInt32LE(54);
    if (count > 64 || data.length < 58 + count * 32) return null;
    threshold = data.readUInt16LE(8);
    memberKeys = readKeys(data, 58, count);
  } else if (owner === SERUM_MULTISIG) {
    if (data.length < 12) return null;
    const count = data.readUInt32LE(8);
    if (count > 64 || data.length < 20 + count * 32) return null;
    memberKeys = readKeys(data, 12, count);
    threshold = data.readUInt32LE(12 + count * 32);
  } else {
    return null;
  }
  if (!threshold || threshold > memberKeys.length) return null;
  return { threshold, memberCount: memberKeys.length, voterCount: memberKeys.length, voterKeys: memberKeys, timeLock: 0, configAuthority: 'autonomous', memberKeys };
}
