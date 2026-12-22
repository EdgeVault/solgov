// Token accounts: everything one address holds, and the largest holders of one token.

import type { Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { readAccounts, rpcCall, RpcError } from './rpc-read';

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const ATTEMPTS = 6;

export interface TokenBalance { mint: string; raw: number }

// The mint is the first 32 bytes of a token account and the amount is the 8 bytes from 64.
async function tokenAccounts(conn: Connection, owner: string, of: { programId: string } | { mint: string }): Promise<TokenBalance[]> {
  const r = await rpcCall(conn, 'getTokenAccountsByOwner', [owner, of, { encoding: 'base64', commitment: 'confirmed', dataSlice: { offset: 0, length: 72 } }]);
  return r.value.map(({ account }: any) => {
    const data = Buffer.from(account.data[0], 'base64');
    return { mint: bs58.encode(data.subarray(0, 32)), raw: Number(data.readBigUInt64LE(64)) };
  });
}

export async function tokensHeldBy(conn: Connection, owner: string): Promise<TokenBalance[]> {
  const out: TokenBalance[] = [];
  for (const program of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    out.push(...(await tokenAccounts(conn, owner, { programId: program })).filter(t => t.raw));
  }
  return out;
}

// The 20 largest accounts of a token, or null when the provider would not answer. It turns this call away
// when it is busy, so it is asked again after a pause.
export async function largestAccounts(conn: Connection, mint: string, attempts = ATTEMPTS): Promise<string[] | null> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return (await rpcCall(conn, 'getTokenLargestAccounts', [mint, { commitment: 'confirmed' }])).value.filter((a: any) => a.amount !== '0').map((a: any) => a.address);
    } catch (e) {
      if (!(e instanceof RpcError)) return null; // already asked several times
      await new Promise(r => setTimeout(r, 600 * attempt));
    }
  }
  return null;
}

// What each of these addresses holds of one token, with all its accounts added up.
export async function balancesOf(conn: Connection, mint: string, owners: string[]): Promise<{ owner: string; raw: number }[]> {
  const out: { owner: string; raw: number }[] = [];
  for (const owner of new Set(owners)) {
    out.push({ owner, raw: (await tokenAccounts(conn, owner, { mint })).reduce((n, t) => n + t.raw, 0) });
  }
  return out;
}

export interface Holding { account: string; owner: string; raw: number }

export async function ownersOf(conn: Connection, accounts: string[]): Promise<Holding[]> {
  const read = await readAccounts(conn, accounts, { offset: 32, length: 40 });
  return [...read].flatMap(([account, v]) => (v && v.data.length === 40 ? [{ account, owner: bs58.encode(v.data.subarray(0, 32)), raw: Number(v.data.readBigUInt64LE(32)) }] : []));
}
