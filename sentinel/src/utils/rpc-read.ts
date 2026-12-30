// Batched account reads. One call covers up to 100 accounts and a slice returns only the bytes needed,
// which matters for ProgramData accounts that hold a whole program.
//
// Every call here waits its turn in one queue. The provider allows 10 a second for everything that uses the
// key, so this takes 4 and leaves the rest for the listener and the API. When a call is turned away the
// whole queue waits, because asking again straight away only gets more calls turned away, and it then runs at
// half speed for a minute so that two scans at once fit under the limit together.

import { Connection, PublicKey, type ParsedTransactionWithMeta } from '@solana/web3.js';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const ATTEMPTS = 6;
const GAP_MS = 250;
const SLOW_GAP_MS = 500;
const SLOW_FOR_MS = 60_000;
const LONGEST_WAIT_MS = 30_000;
const BATCH = 100;
const PAGE = 1000;
const METHOD_NOT_FOUND = -32601;
const TOO_MANY = new Set([-32005, 429]);

export interface Slice { offset: number; length: number }
export interface ReadAccount { owner: string; data: Buffer; space: number; lamports: number; executable: boolean; slot: number; readAt: string }
export type ProgramAccountFilter = { memcmp: { offset: number; bytes: string } } | { dataSize: number };

export class RpcError extends Error {
  constructor(message: string, public code?: number) { super(message); }
}

let nextAt = 0, heldUntil = 0, slowUntil = 0;
async function myTurn(): Promise<void> {
  do {
    const at = Math.max(Date.now(), nextAt, heldUntil);
    nextAt = at + (at < slowUntil ? SLOW_GAP_MS : GAP_MS);
    await sleep(at - Date.now());
  } while (Date.now() < heldUntil);
}

// Everything waits longer after each call in a row that fails.
const hold = (attempt: number) => {
  heldUntil = Math.max(heldUntil, Date.now() + Math.min(LONGEST_WAIT_MS, 1000 * 2 ** (attempt - 1)));
  slowUntil = heldUntil + SLOW_FOR_MS;
};

// fetch for a web3.js connection, so its calls wait in the same queue. It gives back the last answer when
// every attempt was turned away, and web3.js reports that as an error.
export const queuedFetch = async (url: any, init?: any): Promise<any> => {
  for (let attempt = 1; ; attempt++) {
    await myTurn();
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
      if ((r.status !== 429 && r.status < 500) || attempt >= ATTEMPTS) return r;
      await r.body?.cancel();
    } catch (e) {
      if (attempt >= ATTEMPTS) throw e;
    }
    hold(attempt);
  }
};

// The connection for a scan. web3.js tries again within half a second of being turned away, so that is off.
export function openConnection(url: string = process.env.HELIUS_RPC_URL ?? ''): Connection {
  if (!url) throw new Error('HELIUS_RPC_URL is not set');
  return new Connection(url, { commitment: 'confirmed', confirmTransactionInitialTimeout: 30_000, disableRetryOnRateLimit: true, fetch: queuedFetch });
}

// Retries rate limits, server errors and dropped connections. An error returned by the method is thrown.
export async function rpcCall(conn: Connection, method: string, params: unknown[]): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    let failure: Error;
    await myTurn();
    try {
      const r = await fetch(conn.rpcEndpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(30_000),
      });
      if (r.status !== 429 && r.status < 500) {
        const j: any = await r.json();
        if (j.error && !TOO_MANY.has(j.error.code)) throw new RpcError(`${method}: ${j.error.message}`, j.error.code);
        if (!j.error) return j.result;
      }
      failure = new Error(`${method}: HTTP ${r.status}`);
    } catch (e: any) {
      if (e instanceof RpcError) throw e;
      failure = e;
    }
    if (attempt >= ATTEMPTS) throw failure;
    hold(attempt);
  }
}

// The newest transaction version solgov reads. Version 2 is the one that can carry a quantum-resistant signature
// (SIMD-0759), and asking for less makes the provider refuse to return it.
export const NEWEST_VERSION = 2;

// web3.js 1.x asks for version 1 transactions and then refuses the answer, so its getTransaction and
// getParsedTransaction fail on them. This reads the same data directly and gives back the same shape.
// null means the transaction was not found.
export async function readTransaction(conn: Connection, signature: string): Promise<ParsedTransactionWithMeta | null> {
  const tx = await rpcCall(conn, 'getTransaction', [signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: NEWEST_VERSION }]);
  return tx ? withKeys(tx) : null;
}

export function withKeys(tx: any): ParsedTransactionWithMeta {
  const key = (k: string) => new PublicKey(k);
  const instruction = (ix: any) => ({ ...ix, programId: key(ix.programId), ...(ix.accounts ? { accounts: ix.accounts.map(key) } : {}) });
  const { message } = tx.transaction;
  const loaded = tx.meta?.loadedAddresses;
  return {
    ...tx,
    transaction: {
      ...tx.transaction,
      message: {
        ...message,
        accountKeys: message.accountKeys.map((k: any) => ({ ...k, pubkey: key(k.pubkey) })),
        instructions: message.instructions.map(instruction),
      },
    },
    meta: tx.meta && {
      ...tx.meta,
      innerInstructions: tx.meta.innerInstructions?.map((i: any) => ({ ...i, instructions: i.instructions.map(instruction) })),
      ...(loaded ? { loadedAddresses: { readonly: loaded.readonly.map(key), writable: loaded.writable.map(key) } } : {}),
    },
  };
}

// null means the account does not exist. An address missing from the map could not be read.
export async function readAccounts(conn: Connection, addresses: string[], dataSlice?: Slice): Promise<Map<string, ReadAccount | null>> {
  const out = new Map<string, ReadAccount | null>();
  const unique = [...new Set(addresses)];
  for (let i = 0; i < unique.length; i += BATCH) {
    const batch = unique.slice(i, i + BATCH);
    try {
      const res = await rpcCall(conn, 'getMultipleAccounts', [batch, { encoding: 'base64', commitment: 'confirmed', ...(dataSlice ? { dataSlice } : {}) }]);
      const readAt = new Date().toISOString();
      batch.forEach((address, k) => {
        const v = res.value[k];
        if (!v) { out.set(address, null); return; }
        const data = Buffer.from(v.data[0], 'base64');
        out.set(address, { owner: v.owner, data, space: v.space ?? data.length, lamports: v.lamports, executable: v.executable, slot: res.context.slot, readAt });
      });
    } catch (e: any) {
      console.error(`[RPC] batch of ${batch.length} accounts failed: ${String(e?.message).slice(0, 100)}`);
    }
  }
  return out;
}

// getProgramAccountsV2 costs a tenth of getProgramAccounts on Helius. Other providers do not have it, so
// a "method not found" answer falls back to the standard call.
export async function readProgramAccounts(conn: Connection, programId: string, filters: ProgramAccountFilter[], dataSlice?: Slice): Promise<{ pubkey: string; data: Buffer }[]> {
  const config = { encoding: 'base64', commitment: 'confirmed', filters, ...(dataSlice ? { dataSlice } : {}) };
  const decode = (rows: any[]) => rows.map(r => ({ pubkey: r.pubkey as string, data: Buffer.from(r.account.data[0], 'base64') }));
  const out: { pubkey: string; data: Buffer }[] = [];
  let paginationKey: string | undefined;
  try {
    do {
      const page = await rpcCall(conn, 'getProgramAccountsV2', [programId, { ...config, limit: PAGE, ...(paginationKey ? { paginationKey } : {}) }]);
      out.push(...decode(page.accounts));
      paginationKey = page.paginationKey || undefined;
    } while (paginationKey);
    return out;
  } catch (e: any) {
    if (e?.code !== METHOD_NOT_FOUND) throw e;
    return decode(await rpcCall(conn, 'getProgramAccounts', [programId, config]));
  }
}
