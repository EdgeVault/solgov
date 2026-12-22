// Token accounts: everything one address holds, and the largest holders of one token.

import { PublicKey, type Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { readAccounts } from './rpc-read';

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const ATTEMPTS = 6;

export interface TokenBalance { mint: string; raw: number }

export async function tokensHeldBy(conn: Connection, owner: string): Promise<TokenBalance[]> {
  const out: TokenBalance[] = [];
  for (const program of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    const r = await conn.getTokenAccountsByOwner(new PublicKey(owner), { programId: new PublicKey(program) });
    for (const { account } of r.value) {
      const raw = Number(account.data.readBigUInt64LE(64));
      if (raw) out.push({ mint: bs58.encode(account.data.subarray(0, 32)), raw });
    }
  }
  return out;
}

// The 20 largest accounts of a token, or null when the provider would not answer. It turns this call away
// when it is busy, so it is asked again after a pause.
export async function largestAccounts(conn: Connection, mint: string, attempts = ATTEMPTS): Promise<string[] | null> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return (await conn.getTokenLargestAccounts(new PublicKey(mint))).value.filter(a => a.amount !== '0').map(a => a.address.toBase58());
    } catch { await new Promise(r => setTimeout(r, 600 * attempt)); }
  }
  return null;
}

// What each of these addresses holds of one token, with all its accounts added up.
export async function balancesOf(conn: Connection, mint: string, owners: string[]): Promise<{ owner: string; raw: number }[]> {
  const out: { owner: string; raw: number }[] = [];
  for (const owner of new Set(owners)) {
    const r = await conn.getTokenAccountsByOwner(new PublicKey(owner), { mint: new PublicKey(mint) });
    out.push({ owner, raw: r.value.reduce((n, { account }) => n + Number(account.data.readBigUInt64LE(64)), 0) });
  }
  return out;
}

export interface Holding { account: string; owner: string; raw: number }

export async function ownersOf(conn: Connection, accounts: string[]): Promise<Holding[]> {
  const read = await readAccounts(conn, accounts, { offset: 32, length: 40 });
  return [...read].flatMap(([account, v]) => (v && v.data.length === 40 ? [{ account, owner: bs58.encode(v.data.subarray(0, 32)), raw: Number(v.data.readBigUInt64LE(32)) }] : []));
}
