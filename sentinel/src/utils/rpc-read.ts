// Batched account reads. One call covers up to 100 accounts and a slice returns only the bytes needed,
// which matters for ProgramData accounts that hold a whole program.

import type { Connection } from '@solana/web3.js';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const ATTEMPTS = 4;
const BATCH = 100;
const PAGE = 1000;
const METHOD_NOT_FOUND = -32601;

export interface Slice { offset: number; length: number }
export interface ReadAccount { owner: string; data: Buffer; space: number; executable: boolean; slot: number; readAt: string }
export type ProgramAccountFilter = { memcmp: { offset: number; bytes: string } } | { dataSize: number };

class RpcError extends Error {
  constructor(message: string, public code?: number) { super(message); }
}

// Retries rate limits, server errors and dropped connections. An error returned by the method is thrown.
async function call(conn: Connection, method: string, params: unknown[]): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    let failure: Error;
    try {
      const r = await fetch(conn.rpcEndpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(30_000),
      });
      if (r.status !== 429 && r.status < 500) {
        const j: any = await r.json();
        if (j.error) throw new RpcError(`${method}: ${j.error.message}`, j.error.code);
        return j.result;
      }
      failure = new Error(`${method}: HTTP ${r.status}`);
    } catch (e: any) {
      if (e instanceof RpcError) throw e;
      failure = e;
    }
    if (attempt >= ATTEMPTS) throw failure;
    await sleep(500 * 2 ** (attempt - 1));
  }
}

// null means the account does not exist. An address missing from the map could not be read.
export async function readAccounts(conn: Connection, addresses: string[], dataSlice?: Slice): Promise<Map<string, ReadAccount | null>> {
  const out = new Map<string, ReadAccount | null>();
  const unique = [...new Set(addresses)];
  for (let i = 0; i < unique.length; i += BATCH) {
    const batch = unique.slice(i, i + BATCH);
    try {
      const res = await call(conn, 'getMultipleAccounts', [batch, { encoding: 'base64', commitment: 'confirmed', ...(dataSlice ? { dataSlice } : {}) }]);
      const readAt = new Date().toISOString();
      batch.forEach((address, k) => {
        const v = res.value[k];
        if (!v) { out.set(address, null); return; }
        const data = Buffer.from(v.data[0], 'base64');
        out.set(address, { owner: v.owner, data, space: v.space ?? data.length, executable: v.executable, slot: res.context.slot, readAt });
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
      const page = await call(conn, 'getProgramAccountsV2', [programId, { ...config, limit: PAGE, ...(paginationKey ? { paginationKey } : {}) }]);
      out.push(...decode(page.accounts));
      paginationKey = page.paginationKey || undefined;
    } while (paginationKey);
    return out;
  } catch (e: any) {
    if (e?.code !== METHOD_NOT_FOUND) throw e;
    return decode(await call(conn, 'getProgramAccounts', [programId, config]));
  }
}
