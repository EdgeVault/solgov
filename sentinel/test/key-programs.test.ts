import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as http from 'node:http';
import * as path from 'path';
import * as zlib from 'zlib';
import type { AddressInfo } from 'node:net';
import { PublicKey } from '@solana/web3.js';
import { interfaceName, isDue, KeyPrograms, programDataOf, readKeyPrograms, vaultsOf } from '../src/utils/key-programs';
import { rolesFromProtocolsSource } from '../src/program-deploys';
import { COUNCILS, parseEntries } from '../src/audit-static-data';
import { councilOfDao, decodeCouncil, decodeGovernanceVotes } from '../src/utils/council';
import { protocolsSourcePath } from '../src/utils/protocols-source';

const interfaceAccount = (idl: unknown) => {
  const body = zlib.deflateSync(Buffer.from(JSON.stringify(idl)));
  const head = Buffer.alloc(44);
  head.writeUInt32LE(body.length, 40);
  return Buffer.concat([head, body]);
};

test('the vaults of a multisig include the key that holds its programs', () => {
  assert.ok(vaultsOf('9RegB59cp5BRSJgzofWbEJWmr8aosnfrZpDeqq67Uq1i', 'V4').includes('5V5xqj4KkTawpaC1h1SQ6KYJecB5yb6bvXDggwzNhrbe')); // Zebec
  assert.ok(vaultsOf('HYYnVvrgd77kWdu1Mwt9NzuUsfJqW8MxW2o8PLqP9rDV', 'V3').includes('GKKZmEPuhowYTQcAXBUZtRMn6tXN74t2c51RAvK3aYTL')); // Parcl
});

test('a published name is taken only when it is a plain identifier', () => {
  assert.equal(interfaceName(interfaceAccount({ name: 'merkle_distributor' })), 'merkle_distributor');
  assert.equal(interfaceName(interfaceAccount({ metadata: { name: 'clend' } })), 'clend');
  for (const name of ['Visit example.com', '<b>x</b>', '', 'a'.repeat(60), 7]) assert.equal(interfaceName(interfaceAccount({ name })), null);
  assert.equal(interfaceName(Buffer.alloc(10)), null);
});

test('the scan runs again after a day or when the last one was not complete', () => {
  const at = (hours: number, complete = true): KeyPrograms => ({ readAt: new Date(Date.now() - hours * 3600_000).toISOString(), complete, protocols: {}, programs: {} });
  assert.equal(isDue(undefined), true);
  assert.equal(isDue(at(3)), false);
  assert.equal(isDue(at(21)), true);
  assert.equal(isDue(at(3, false)), true);
  assert.equal(isDue({ ...at(3), keys: [KEY] }, [KEY]), false);
  assert.equal(isDue({ ...at(3), keys: [KEY] }, [KEY, 'new']), true);
});

const KEY = '5V5xqj4KkTawpaC1h1SQ6KYJecB5yb6bvXDggwzNhrbe';
const LISTED = 'zSTRMmYcFF8SPdHmsAmAUjBnx4zDHvnqqGz2mPcc5QC';
const OTHER = 'zicGngoCtNKYSnLQhdiaAJdmZHN6SmM7CANsBomV4SY';

// Answers like the RPC: the loader search by key, the search for a program id, the interface and the last use.
async function withLoader(fail: boolean, run: (conn: any, calls: string[]) => Promise<void>) {
  const header = Buffer.alloc(12); header.writeUInt32LE(3, 0); header.writeBigUInt64LE(500n, 4);
  const calls: string[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => (body += d)).on('end', () => {
      const { id, method, params } = JSON.parse(body);
      calls.push(method);
      const byId = JSON.stringify(params).includes('"dataSize":36');
      const row = (pubkey: string, data: Buffer) => ({ pubkey, account: { owner: 'l', data: [data.toString('base64'), 'base64'], space: 45, executable: false, lamports: 1 } });
      let result: any;
      if (method.startsWith('getProgramAccounts')) {
        if (fail && !byId) { res.writeHead(200).end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32602, message: 'no' } })); return; }
        const rows = byId ? [row(OTHER, Buffer.alloc(0))] : [row(programDataOf(LISTED), header), row(programDataOf(OTHER), header)];
        result = method.endsWith('V2') ? { accounts: rows, paginationKey: null } : rows;
      } else if (method === 'getMultipleAccounts') {
        result = { context: { slot: 1 }, value: params[0].map(() => ({ ...row('', interfaceAccount({ name: 'instant_card' })).account })) };
      } else result = [{ signature: 's', blockTime: 1_790_000_000 }];
      res.writeHead(200).end(JSON.stringify({ jsonrpc: '2.0', id, result }));
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  try { await run({ rpcEndpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }, calls); } finally { server.close(); }
}

test('a program under a tracked key that the site does not list is found with its name and last use', async () => {
  await withLoader(false, async (conn, calls) => {
    const found = await readKeyPrograms(conn, { [KEY]: ['Zebec'] }, [LISTED]);
    assert.equal(found.complete, true);
    assert.deepEqual(Object.keys(found.programs), [OTHER]);
    assert.deepEqual([found.programs[OTHER].name, found.programs[OTHER].deploySlot, found.programs[OTHER].key], ['instant_card', 500, KEY]);
    assert.equal(found.programs[OTHER].lastUsedAt, new Date(1_790_000_000_000).toISOString());
    assert.deepEqual(found.protocols, { [KEY]: ['Zebec'] });

    // Its id and name are kept, so the next run asks for neither.
    const before = calls.length;
    const again = await readKeyPrograms(conn, { [KEY]: ['Zebec'] }, [LISTED], found);
    assert.deepEqual(Object.keys(again.programs), [OTHER]);
    assert.equal(calls.length - before, 2);
  });
});

test('a key that could not be read keeps what the last run found and marks the scan incomplete', async () => {
  const previous: KeyPrograms = {
    readAt: '2026-12-01T00:00:00.000Z', complete: true, protocols: { [KEY]: ['Zebec'] },
    programs: { [OTHER]: { key: KEY, programData: programDataOf(OTHER), name: 'instant_card', deploySlot: 1, deployedAt: null, lastUsedAt: null } },
  };
  await withLoader(true, async (conn) => {
    const found = await readKeyPrograms(conn, { [KEY]: ['Zebec'] }, [LISTED], previous);
    assert.equal(found.complete, false);
    assert.deepEqual(Object.keys(found.programs), [OTHER]);
    assert.deepEqual(found.protocols, { [KEY]: ['Zebec'] });
  });
});

test('roles read on-chain are matched to their protocol and disclosed ones are left out', () => {
  const src = `[
  {
    name: 'A',
    governanceRoles: [
      { role: 'Main', scope: 'x', threshold: '2/4', timelock: 'None', address: '${KEY}', status: 'verified' },
      { role: 'Said', scope: 'x', threshold: '3/5', timelock: 'None', address: '${LISTED}', status: 'disclosed' },
    ],
  },
  {
    name: 'B',
    governanceRoles: [{ role: 'DAO', scope: 'x', threshold: null, timelock: 'DAO governance', address: '${OTHER}', status: 'verified' }],
  },
]`;
  assert.deepEqual(rolesFromProtocolsSource(src), [{ protocol: 'A', address: KEY }, { protocol: 'B', address: OTHER }]);
});

test('council rules are read from the governance account', () => {
  // Community vote off, no hold time, three days to vote, council 50%.
  const d = Buffer.alloc(236);
  let o = 69;
  d[o++] = 2; o += 8; d.writeUInt32LE(0, o); o += 4; d.writeUInt32LE(259200, o); o += 4; d[o++] = 2; d[o++] = 0; d[o++] = 50;
  assert.deepEqual(decodeCouncil(d, 5), { threshold: 3, holdSeconds: 0, communityVote: false });
  // The same with a 2% community vote and a one day hold time.
  const e = Buffer.alloc(236);
  o = 69;
  e[o++] = 0; e[o++] = 2; o += 8; e.writeUInt32LE(86400, o); o += 4; e.writeUInt32LE(259200, o); o += 4; e[o++] = 2; e[o++] = 0; e[o++] = 60;
  assert.deepEqual(decodeCouncil(e, 5), { threshold: 3, holdSeconds: 86400, communityVote: true });
  assert.equal(decodeCouncil(Buffer.alloc(20), 5), null);
  for (const c of Object.values(COUNCILS)) assert.ok(new PublicKey(c.governance) && new PublicKey(c.seats));
});

test('a watched program carries the name on the site, with no brackets inside the brackets and no repeats', () => {
  const list: { name: string; programId: string }[] = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'programs', 'tracked-program-watch.json'), 'utf-8'));
  assert.equal(new Set(list.map(x => x.name)).size, list.length);
  for (const x of list) assert.match(x.name.replace('Save (Solend)', 'Save'), /^[^()]+( \([^()]+\))?$/);
});

test('a DAO role with a council is read from protocols.ts and has an account to check it against', () => {
  const rows = parseEntries(fs.readFileSync(protocolsSourcePath(), 'utf-8')).flatMap((e) => e.daoRoles.map((r) => ({ name: e.name, ...r })));
  assert.ok(rows.some((r) => r.name === 'Jito' && r.threshold === 4 && r.seats === 7));
  for (const r of rows) assert.ok(COUNCILS[r.address], `${r.name} ${r.role}`);
});

test('the council of a DAO is counted on its treasury accounts, with the smallest figure kept beside it', () => {
  assert.deepEqual(councilOfDao([{ type: 18, councilPct: 50 }, { type: 20, councilPct: 10 }], 10), { seats: 10, threshold: 5, lowest: 1 });
  assert.deepEqual(councilOfDao([{ type: 20, councilPct: 15 }], 5), { seats: 5, threshold: 1, lowest: 1 });
  assert.equal(councilOfDao([{ type: 18, councilPct: null }], 7), null);
  assert.equal(councilOfDao([{ type: 18, councilPct: 60 }], 0), null);
});

test('an older governance account that holds 0 for its council uses the community figure', () => {
  const d = Buffer.alloc(236); d[0] = 20; d[70] = 15; // kind 0 at 69, then 17 bytes, then the council kind and 0
  assert.equal(decodeGovernanceVotes(d)?.councilPct, 15);
});
