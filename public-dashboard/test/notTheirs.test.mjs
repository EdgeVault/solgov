// Programs found to belong to another team stay out of the live data (src/lib/notTheirs.ts).

import test from 'node:test';
import assert from 'node:assert';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { sanitiseState, mergeLiveState } = await vite.ssrLoadModule('/src/hooks/useLiveData.ts');

const OTHER = '7FaMyGiTVdjm8dd3PxpjjCX15ibbmuE1zWVFX2PHxYUK', OTHER_MS = 'BPdkMGWnttz4izo6RD6pXpcbVgGiqD2GR3Jds7HvaXEE';
const scan = (programs) => ({ scannedAt: new Date().toISOString(), programs, protocols: { Solstice: { anyVerified: true, verifiedCount: 1, totalPrograms: 2 } } });

test('a wrongly listed program and multisig are dropped', () => {
  const s = sanitiseState({
    'Solstice (Aux)': { address: OTHER_MS }, Solstice: { address: 'Main' },
    _independence: { groups: [{ team: 'Solstice', multisigs: [{ address: 'Main' }, { address: OTHER_MS }] }, { team: 'Hylo', multisigs: [{ address: 'A' }, { address: 'B' }] }] },
    _verifiedBuilds: scan([{ programId: 'USX', protocol: 'Solstice', verified: false }, { programId: OTHER, protocol: 'Solstice', verified: true }]),
  });
  assert.deepStrictEqual(Object.keys(s).filter((k) => k[0] !== '_'), ['Solstice']);
  assert.deepStrictEqual(s._independence.groups.map((g) => g.team), ['Hylo']);
  assert.deepStrictEqual(s._verifiedBuilds.programs.map((p) => p.programId), ['USX']);
  assert.strictEqual(s._verifiedBuilds.protocols.Solstice.anyVerified, false);
});

test('only programs on the protocol page decide its verified build status', () => {
  const p = (ids) => [{ name: 'X', members: [], programs: ids.map((id) => ({ id, name: id, authority: 'K' })), verifiedBuild: false }];
  const run = (ids, programs) => mergeLiveState(p(ids), { data: { _verifiedBuilds: scan(programs) }, source: 'live', fetchedAt: Date.now() }, null, Date.now()).protocols[0].verifiedBuild;
  assert.strictEqual(run(['A'], [{ programId: 'A', protocol: 'X', verified: false }, { programId: 'Z', protocol: 'X', verified: true }]), false);
  assert.strictEqual(run(['A'], [{ programId: 'A', protocol: 'X', verified: true }]), true);
  assert.strictEqual(run(['A', 'B'], [{ programId: 'A', protocol: 'X', verified: true }]), 'partial');
});
