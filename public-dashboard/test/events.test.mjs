// The activity rows on the site (src/next/model.ts), which must say what happened and no more.

import test from 'node:test';
import assert from 'node:assert';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { groupBursts } = await vite.ssrLoadModule('/src/next/model.ts');
const row = (protocol, type, detail, time = '12:00') => ({ protocol, type, detail, timestamp: `2026-12-24T${time}:00.000Z`, date: '2026-12-24' });

test('programs that moved to one key are one row that names who holds it', () => {
  const rows = groupBursts([
    row('deBridge (Main)', 'AuthorityChange', 'Who can upgrade program DEbrdGj3HsRs... changed to 6EhmrJSgwCwR...', '12:01'),
    row('deBridge (Settings)', 'AuthorityChange', 'Who can upgrade program DeSetTwWhjZq... changed to 6EhmrJSgwCwR...', '12:01'),
    row('deBridge', 'AuthorityChange', 'Main: who can upgrade it changed from BCTmawGz... to 6EhmrJSg...', '12:30'),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, "The code of Main and Settings is now controlled by deBridge's own 2 of 3 multisig");
  assert.equal(rows[0].group, 'settings');
});

test('votes and account changes are not told as more than they are', () => {
  const say = (...e) => groupBursts(e).map((v) => v.label);
  assert.deepEqual(say(row('Meteora', 'Approval', 'Proposal approved')), ['A signer approved a proposal']);
  assert.deepEqual(say(row('Meteora', 'Rejection', 'Proposal rejected'), row('Meteora', 'Rejection', 'Proposal rejected', '12:05')), ['Signers voted against proposals twice']);
  assert.deepEqual(say(row('Meteora', 'VaultTx', 'Account data changed')), ['Activity on the multisig']);
});

test('steps on one multisig in a day are one row', () => {
  const [v, ...more] = groupBursts([
    row('Perena (Numeraire)', 'ThresholdLowered', 'Threshold: 4 → 2', '05:00'),
    row('Perena (Numeraire)', 'SignersRemoved', 'Total signers: 8 → 7 (-1)', '05:00'),
  ]);
  assert.equal(more.length, 0);
  assert.equal(v.label, 'Approvals needed went from 4 to 2 and signers went from 8 to 7');
  assert.equal(v.parts.length, 2);
});

test('a name with its own brackets still finds its protocol and part', () => {
  const [e] = groupBursts([{ type: 'ProgramUpgrade', protocol: 'Save (Solend) (Lending)', detail: 'Program So1endDq... upgraded', timestamp: '2026-12-28T17:43:59.000Z' }]);
  assert.equal(e.slug, 'save-solend');
  assert.equal(e.part, 'Lending');
  assert.ok(!/\) \(.*\(/.test(e.name), e.name);
});
