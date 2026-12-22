import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { openConnection, readAccounts, readProgramAccounts, rpcCall } from '../src/utils/rpc-read';
import { tokensHeldBy } from '../src/utils/token-accounts';
import { isDue } from '../src/utils/snapshot-due';

type Reply = { status?: number; result?: unknown; error?: { code: number; message: string } };

async function withRpc(reply: (method: string, params: any[], n: number) => Reply, run: (conn: any, calls: string[]) => Promise<void>) {
  const calls: string[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => (body += d)).on('end', () => {
      const { id, method, params } = JSON.parse(body);
      calls.push(method);
      const { status = 200, ...rest } = reply(method, params, calls.length);
      res.writeHead(status).end(JSON.stringify({ jsonrpc: '2.0', id, ...rest }));
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  try { await run({ rpcEndpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }, calls); } finally { server.close(); }
}

const account = (n: number) => ({ owner: 'own', data: [Buffer.from([n]).toString('base64'), 'base64'], space: 900, executable: false });
const row = (n: number) => ({ pubkey: `k${n}`, account: account(n) });

test('readAccounts splits into batches of 100, removes repeats and keeps each address with its own account', async () => {
  await withRpc((_, [keys]) => ({ result: { context: { slot: 7 }, value: keys.map((k: string) => (k === 'a3' ? null : account(Number(k.slice(1))))) } }), async (conn, calls) => {
    const keys = Array.from({ length: 130 }, (_, i) => `a${i}`);
    const got = await readAccounts(conn, [...keys, 'a5'], { offset: 0, length: 1 });
    assert.equal(calls.length, 2);
    assert.equal(got.size, 130);
    assert.equal(got.get('a3'), null);
    assert.equal(got.get('a120')?.data[0], 120);
    assert.equal(got.get('a120')?.space, 900);
  });
});

test('readAccounts leaves out a batch that failed, so it is not mistaken for missing accounts', async () => {
  await withRpc(() => ({ error: { code: -32000, message: 'no' } }), async conn => {
    assert.equal((await readAccounts(conn, ['a1'])).has('a1'), false);
  });
});

test('a rate limited call is tried again', async () => {
  await withRpc((_m, _p, n) => (n === 1 ? { status: 429 } : { result: { context: { slot: 1 }, value: [account(1)] } }), async (conn, calls) => {
    assert.equal((await readAccounts(conn, ['a1'])).get('a1')?.data[0], 1);
    assert.equal(calls.length, 2);
  });
});

test('calls sent together go out one at a time, and all of them wait after one is turned away', async () => {
  const at: number[] = [];
  await withRpc((_m, _p, n) => { at.push(Date.now()); return n === 1 ? { status: 429 } : { result: { context: { slot: 1 }, value: [account(1)] } }; }, async conn => {
    const got = await Promise.all(['a1', 'a2', 'a3'].map(a => readAccounts(conn, [a])));
    assert.deepEqual(got.map(g => g.size), [1, 1, 1]);
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    assert.equal(at.length, 4);
    assert.ok(gaps[0] >= 900, `waited ${gaps[0]} ms after being turned away`);
    assert.ok(gaps.slice(1).every(g => g >= 200), `gaps ${gaps}`);
  });
});

test('a web3.js connection waits in the same queue and is not sent again straight after being turned away', async () => {
  const at: number[] = [];
  await withRpc((_m, _p, n) => { at.push(Date.now()); return n === 1 ? { status: 429 } : { result: 7 }; }, async conn => {
    const c = openConnection(conn.rpcEndpoint);
    assert.deepEqual(await Promise.all([c.getSlot(), c.getBlockHeight(), rpcCall(conn, 'getSlot', [])]), [7, 7, 7]);
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    assert.equal(at.length, 4);
    assert.ok(gaps[0] >= 900, `waited ${gaps[0]} ms after being turned away`);
    assert.ok(gaps.slice(1).every(g => g >= 200), `gaps ${gaps}`);
  });
});

test('tokensHeldBy adds both token programs and leaves out empty accounts', async () => {
  const held = (n: number) => { const b = Buffer.alloc(72); b[0] = 1; b.writeBigUInt64LE(BigInt(n), 64); return { account: { data: [b.toString('base64'), 'base64'] } }; };
  await withRpc((_m, _p, n) => ({ result: { value: n === 1 ? [held(5), held(0)] : [held(7)] } }), async (conn, calls) => {
    assert.deepEqual((await tokensHeldBy(conn, 'owner')).map(t => t.raw), [5, 7]);
    assert.deepEqual(calls, ['getTokenAccountsByOwner', 'getTokenAccountsByOwner']);
  });
});

test('readProgramAccounts follows every page', async () => {
  await withRpc((_m, [, cfg]) => ({ result: cfg.paginationKey ? { accounts: [row(2)], paginationKey: null } : { accounts: [row(1)], paginationKey: 'next' } }), async conn => {
    assert.deepEqual((await readProgramAccounts(conn, 'p', [])).map(a => a.pubkey), ['k1', 'k2']);
  });
});

test('readProgramAccounts uses the standard call only when the provider lacks the paged one', async () => {
  await withRpc(m => (m === 'getProgramAccountsV2' ? { error: { code: -32601, message: 'Method not found' } } : { result: [row(1)] }), async (conn, calls) => {
    assert.equal((await readProgramAccounts(conn, 'p', [])).length, 1);
    assert.deepEqual(calls, ['getProgramAccountsV2', 'getProgramAccounts']);
  });
  await withRpc(() => ({ error: { code: -32602, message: 'Invalid params' } }), async conn => {
    await assert.rejects(readProgramAccounts(conn, 'p', []), /Invalid params/);
  });
});

test('a snapshot is due once its interval has passed, or when it has no readable time', () => {
  const now = Date.parse('2026-12-22T09:00:00Z');
  assert.equal(isDue('2026-12-22T04:00:00Z', 6, now), false);
  assert.equal(isDue('2026-12-22T03:05:00Z', 6, now), true);
  assert.equal(isDue(undefined, 6, now), true);
  assert.equal(isDue('nonsense', 24, now), true);
});
