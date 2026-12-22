import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { readAccounts, readProgramAccounts } from '../src/utils/rpc-read';
import { isDue } from '../src/utils/snapshot-due';

type Reply = { status?: number; result?: unknown; error?: { code: number; message: string } };

async function withRpc(reply: (method: string, params: any[], n: number) => Reply, run: (conn: any, calls: string[]) => Promise<void>) {
  const calls: string[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => (body += d)).on('end', () => {
      const { method, params } = JSON.parse(body);
      calls.push(method);
      const { status = 200, ...rest } = reply(method, params, calls.length);
      res.writeHead(status).end(JSON.stringify({ jsonrpc: '2.0', id: 1, ...rest }));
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
