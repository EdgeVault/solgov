// Programs found under a protocol's upgrade keys (src/lib/keyPrograms.ts).

import test from 'node:test';
import assert from 'node:assert';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { programsUnderKeys } = await vite.ssrLoadModule('/src/lib/keyPrograms.ts');
const { sanitiseState } = await vite.ssrLoadModule('/src/hooks/useLiveData.ts');

const x = (key, name, lastUsedAt, deployedAt = '2026-01-01T00:00:00.000Z') => ({ key, name, deployedAt, lastUsedAt });
const found = {
  readAt: '2026-12-22T22:00:00.000Z',
  protocols: { K1: ['Alpha'], K2: ['Alpha', 'Beta'], K3: ['Beta'] },
  programs: {
    old: x('K1', 'token_burner', '2026-07-01T00:00:00.000Z'), plain: x('K1', null, '2026-12-22T09:00:00.000Z'),
    named: x('K2', 'merkle_distributor', '2026-12-22T01:00:00.000Z'), listed: x('K1', 'main', '2026-12-22T01:00:00.000Z'), theirs: x('K3', 'other', null),
  },
};

test('only programs under its own keys that the site does not list, the last used first', () => {
  const list = programsUnderKeys('Alpha', found, new Set(['listed']));
  assert.deepStrictEqual(list.map((p) => p.id), ['named', 'plain', 'old']);
  assert.deepStrictEqual(list.map((p) => p.name), ['Merkle distributor', null, 'Token burner']);
  assert.deepStrictEqual(list[0].sharedWith, ['Beta']);
  assert.deepStrictEqual(programsUnderKeys('Beta', found, new Set()).map((p) => p.id), ['named', 'theirs']);
  assert.deepStrictEqual(programsUnderKeys('Alpha', undefined, new Set()), []);
});

test('a program that belongs to another team is left out of the scan', () => {
  const id = '7FaMyGiTVdjm8dd3PxpjjCX15ibbmuE1zWVFX2PHxYUK';
  const s = sanitiseState({ _programDeploys: { programs: {}, protocols: {}, keyPrograms: { ...found, programs: { [id]: x('K1', null, null), old: found.programs.old } } } });
  assert.deepStrictEqual(Object.keys(s._programDeploys.keyPrograms.programs), ['old']);
});

test('a program the server has not scanned yet takes its bundled read, and a deploy date never goes back', async () => {
  const { mergeLiveState } = await vite.ssrLoadModule('/src/hooks/useLiveData.ts');
  const bundled = (await vite.ssrLoadModule('/src/data/program-deploys.json')).default;
  const [id, b] = Object.entries(bundled.programs).find(([, v]) => v.deployedAt && bundled.protocols[v.protocol]);
  const run = (deploys) => mergeLiveState([], { data: { _programDeploys: deploys }, source: 'live', fetchedAt: Date.now() }, null, Date.now()).liveProgramDeploys;
  const old = run({ scannedAt: 'now', programs: {}, protocols: { [b.protocol]: { lastDeployAt: '2020-01-01T00:00:00.000Z', programId: 'x' } } });
  assert.strictEqual(old.programs[id].deployedAt, b.deployedAt);
  assert.strictEqual(old.protocols[b.protocol].lastDeployAt, bundled.protocols[b.protocol].lastDeployAt);
  assert.ok(old.keyPrograms.programs);
  const fresh = run({ scannedAt: 'now', programs: { [id]: { ...b, deployedAt: '2030-01-01T00:00:00.000Z' } }, protocols: { [b.protocol]: { lastDeployAt: '2030-01-01T00:00:00.000Z', programId: id } } });
  assert.strictEqual(fresh.programs[id].deployedAt, '2030-01-01T00:00:00.000Z');
  assert.strictEqual(fresh.protocols[b.protocol].lastDeployAt, '2030-01-01T00:00:00.000Z');
});
