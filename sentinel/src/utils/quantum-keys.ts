// Keys that sign with ML-DSA-44 instead of Ed25519, so a quantum computer that could forge ordinary signatures
// couldn't forge theirs. Proposed for Solana in SIMD-0759 and, in December 2026, only running on a test network.
//
// Such a key's address is made from its public key the way a program's address is, so on its own it looks like an
// account no wallet holds. What gives it away is a transaction it signed, because the public key comes with the
// signature and the address can be made from it again. A key that has never signed anything can't be told apart, and
// nothing is claimed about it.

import * as path from 'path';
import { createHash } from 'crypto';
import bs58 from 'bs58';
import { PublicKey, type Connection } from '@solana/web3.js';
import { readJsonLoose, writeJsonAtomic } from './json-file';
import { readTransaction, rpcCall } from './rpc-read';

const FILE = path.join(__dirname, '..', '..', 'data', 'quantum-keys.json');
// What comes with each signature: the scheme, a bump, the public key and then the signature itself.
const ML_DSA_44 = 1, PUBLIC_KEY = 1312, LENGTH = 2 + PUBLIC_KEY + 2420;
const LOOKED_AT = 5;                 // latest transactions read for a key that hasn't been seen signing yet

let seen: Record<string, string> | null = null;
const found = () => (seen ??= readJsonLoose<Record<string, string>>(FILE, {}));

/** Whether solgov has already seen this key sign with ML-DSA-44. Reads nothing from the chain. */
export const isKnownQuantum = (key: string): boolean => key in found();

/** The address SIMD-0759 gives an ML-DSA-44 public key. */
export function quantumAddress(publicKey: Buffer, bump: number): string | null {
  const hash = createHash('sha256').update(publicKey).digest();
  try { return PublicKey.createProgramAddressSync([Buffer.from('typed-signer'), Buffer.from([ML_DSA_44]), hash, Buffer.from([bump])], PublicKey.default).toBase58(); } catch { return null; }
}

/** Whether `key` signed this transaction with ML-DSA-44. The network has already checked the signature itself. */
export function signedQuantum(tx: any, key: string): boolean {
  const i = tx?.transaction?.message?.accountKeys?.findIndex((k: any) => k.signer && String(k.pubkey) === key) ?? -1, s = i < 0 ? null : tx.transaction.signatures[i];
  if (typeof s !== 'string' || s.length < LENGTH) return false;            // an ordinary signature is under 100 characters
  const b = Buffer.from(bs58.decode(s));
  return b.length === LENGTH && b[0] === ML_DSA_44 && quantumAddress(b.subarray(2, 2 + PUBLIC_KEY), b[1]) === key;
}

/** Looks at what an address signed lately. Only asked when a key moves, because it costs a few calls. */
export async function isQuantumKey(conn: Connection, key: string): Promise<boolean> {
  if (isKnownQuantum(key)) return true;
  if (PublicKey.isOnCurve(new PublicKey(key).toBytes())) return false;      // an ordinary wallet, which these never are
  for (const { signature } of await rpcCall(conn, 'getSignaturesForAddress', [key, { limit: LOOKED_AT }])) {
    if (!signedQuantum(await readTransaction(conn, signature), key)) continue;
    found()[key] = signature;
    try { writeJsonAtomic(FILE, seen); } catch (e: any) { console.error('[QUANTUM] not saved:', e?.message); }
    return true;
  }
  return false;
}
