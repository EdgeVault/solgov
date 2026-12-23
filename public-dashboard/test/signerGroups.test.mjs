// The live read of the two bridges laid over their entries (src/lib/signerGroups.ts).

import test from 'node:test';
import assert from 'node:assert';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { withSignerGroups } = await vite.ssrLoadModule('/src/lib/signerGroups.ts');
const { PROTOCOLS } = await vite.ssrLoadModule('/src/data/protocols.ts');
const entry = (name) => PROTOCOLS.find((p) => p.name === name);
const live = (over) => ({ scannedAt: '2027-01-01T00:00:00Z', rules: {}, guardians: {}, breakers: {}, paused: [], ...over });

test('a live read replaces the approvals and the wait', () => {
  const main = { address: 'new', waitSeconds: 0, need: 1, sets: [{ need: 3, of: 5 }, { need: 2, of: 4 }], signers: 9, least: 2 };
  const p = withSignerGroups(entry('Chainlink CCIP'), live({ rules: { 'Chainlink CCIP': { 'Main route': main } } }));
  assert.deepEqual([p.threshold, p.totalMembers, p.hasTimelock, p.timelockLabel], [2, 9, false, 'None']);
  assert.deepEqual([p.governanceRoles[0].threshold, p.governanceRoles[0].address], ['1 of 2 signer groups', 'new']);
  assert.deepEqual(p.governanceRoles[1], entry('Chainlink CCIP').governanceRoles[1]);
  const w = withSignerGroups(entry('Wormhole'), live({ guardians: { Wormhole: { set: 9, need: 9, of: 13, account: 'x' } } }));
  assert.deepEqual([w.threshold, w.totalMembers], [9, 13]);
});

test('an entry the scan did not read is left as it is', () => {
  for (const name of ['Chainlink CCIP', 'Wormhole', 'Kamino']) assert.equal(withSignerGroups(entry(name), live({})), entry(name));
});
