// Every program that a tracked key can replace, including the ones protocols.ts does not list.
//
// A hand-kept list goes out of date when a team deploys something new, so once a day this asks the loader
// for every program under each key. A program found this way is shown with the name in its own published
// interface, or with no name when it has not published one.

import * as zlib from 'zlib';
import bs58 from 'bs58';
import { Connection, PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { readAccounts, readProgramAccounts, rpcCall } from './rpc-read';

const LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111';
const SQUADS_V3 = new PublicKey('SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu');
const REFRESH_MS = 20 * 3600_000;
const VAULTS = 3;

export interface KeyProgram { key: string; programData: string; name: string | null; deploySlot: number; deployedAt: string | null; lastUsedAt: string | null }
export interface KeyPrograms {
  readAt: string;
  complete: boolean;
  keys?: string[];                        // every key that was checked
  protocols: Record<string, string[]>;    // whose key it is, by key
  programs: Record<string, KeyProgram>;   // the ones protocols.ts does not list, by program id
}

// Once a day, or straight away when a key was added since the last read.
export const isDue = (previous: KeyPrograms | undefined, keys: string[] = [], now = Date.now()): boolean =>
  !previous?.complete || now - Date.parse(previous.readAt) >= REFRESH_MS || keys.some(k => !previous.keys?.includes(k));

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };

// The first few vaults of a multisig. V3 numbers them from 1.
export function vaultsOf(address: string, version: 'V4' | 'V3'): string[] {
  const ms = new PublicKey(address);
  return Array.from({ length: VAULTS }, (_, i) => (version === 'V4'
    ? multisig.getVaultPda({ multisigPda: ms, index: i })[0]
    : PublicKey.findProgramAddressSync([Buffer.from('squad'), ms.toBuffer(), u32(i + 1), Buffer.from('authority')], SQUADS_V3)[0]).toBase58());
}

export const programDataOf = (id: string): string =>
  PublicKey.findProgramAddressSync([new PublicKey(id).toBuffer()], new PublicKey(LOADER))[0].toBase58();

// The name in an Anchor interface account: discriminator 8, authority 32, length u32, then deflated JSON.
// The text is written by whoever published it, so anything but a plain identifier is ignored.
export function interfaceName(data: Buffer): string | null {
  try {
    const length = data.readUInt32LE(40);
    const idl = JSON.parse(zlib.inflateSync(data.subarray(44, 44 + length), { maxOutputLength: 5_000_000 }).toString('utf-8'));
    const name = idl?.metadata?.name ?? idl?.name;
    return typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_-]{1,39}$/.test(name) ? name : null;
  } catch { return null; }
}

async function interfaceAddress(id: string): Promise<string> {
  const program = new PublicKey(id);
  const [base] = PublicKey.findProgramAddressSync([], program);
  return (await PublicKey.createWithSeed(base, 'anchor:idl', program)).toBase58();
}

export async function readKeyPrograms(conn: Connection, keys: Record<string, string[]>, listed: string[], previous?: KeyPrograms): Promise<KeyPrograms> {
  const listedData = new Set(listed.map(programDataOf));
  const known = new Map(Object.entries(previous?.programs ?? {}).map(([id, p]) => [p.programData, { id, ...p }]));
  const out: KeyPrograms = { readAt: new Date().toISOString(), complete: true, keys: Object.keys(keys), protocols: {}, programs: {} };

  for (const key of Object.keys(keys)) {
    try {
      const rows = await readProgramAccounts(conn, LOADER, [
        { memcmp: { offset: 0, bytes: bs58.encode(u32(3)) } },
        { memcmp: { offset: 12, bytes: bs58.encode(Buffer.concat([Buffer.from([1]), new PublicKey(key).toBuffer()])) } },
      ], { offset: 0, length: 12 });
      for (const row of rows) {
        if (listedData.has(row.pubkey)) continue;
        const seen = known.get(row.pubkey);
        // The program account points at its data account and not the other way round, so the id takes a search.
        const id = seen?.id ?? (await readProgramAccounts(conn, LOADER, [{ dataSize: 36 }, { memcmp: { offset: 4, bytes: row.pubkey } }], { offset: 0, length: 0 }))[0]?.pubkey;
        if (!id) { out.complete = false; continue; }
        out.programs[id] = { key, programData: row.pubkey, name: seen?.name ?? null, deploySlot: Number(row.data.readBigUInt64LE(4)), deployedAt: null, lastUsedAt: seen?.lastUsedAt ?? null };
      }
    } catch (e: any) {
      // Keep what the last run found for a key that could not be read.
      console.error(`[key programs] ${key.slice(0, 8)}: ${String(e?.message).slice(0, 100)}`);
      out.complete = false;
      for (const [id, p] of Object.entries(previous?.programs ?? {})) if (p.key === key && !listedData.has(p.programData)) out.programs[id] = p;
    }
  }

  for (const { key } of Object.values(out.programs)) out.protocols[key] = keys[key];

  const unnamed = Object.keys(out.programs).filter(id => !out.programs[id].name);
  const at = new Map(await Promise.all(unnamed.map(async id => [await interfaceAddress(id), id] as const)));
  for (const [address, account] of await readAccounts(conn, [...at.keys()])) {
    if (account) out.programs[at.get(address)!].name = interfaceName(account.data);
  }

  for (const [id, p] of Object.entries(out.programs)) {
    try {
      const [last] = await rpcCall(conn, 'getSignaturesForAddress', [id, { limit: 1 }]);
      if (last?.blockTime) p.lastUsedAt = new Date(last.blockTime * 1000).toISOString();
    } catch { out.complete = false; }
  }
  return out;
}
