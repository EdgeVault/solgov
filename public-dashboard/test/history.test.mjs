// Rebuilding a multisig's past settings from its recorded changes (src/next/history.ts).

import test from 'node:test';
import assert from 'node:assert';
import { createServer } from 'vite';

// Vite loads the TypeScript source the same way the site does.
const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { parseDuration, rebuildStates } = await vite.ssrLoadModule('/src/next/history.ts');

const MS = 'MultisigAddress';
const ev = (timestamp, type, detail, multisig = MS) => ({ date: timestamp.slice(0, 10), timestamp, type, detail, multisig });
const now = { threshold: 4, voters: 6, members: 7, timelockSeconds: 3600, allMembersVote: false };

test('durations are read in every logged form', () => {
  assert.deepStrictEqual(['none', '0s', '86400s', '4h', '1h 30min', '7d', 'soon'].map(parseDuration), [0, 0, 86400, 14400, 5400, 604800, null]);
});

test('no recorded change gives today only', () => {
  const s = rebuildStates(now, [], MS);
  assert.strictEqual(s.length, 1);
  assert.deepStrictEqual([s[0].from, s[0].to, s[0].threshold], [null, null, 4]);
});

test('changes are undone newest first and worded by what they did', () => {
  const s = rebuildStates(now, [
    ev('2026-11-13T07:23:00Z', 'SignersRemoved', 'Total signers: 7 → 6 (-1)'),
    ev('2026-11-13T07:23:00Z', 'VotersChanged', 'Members who can vote on proposals: 6 → 5'),
    ev('2026-12-15T02:32:00Z', 'SignersAdded', 'Total signers: 6 → 7 (+1)'),
    ev('2026-12-15T02:32:00Z', 'VotersChanged', 'Members who can vote on proposals: 5 → 6'),
  ], MS);
  assert.deepStrictEqual(s.map(x => [x.voters, x.members, x.cause]), [
    [6, 7, null], [5, 6, 'signers went from 7 to 6 and voting signers went from 6 to 5'], [6, 7, 'signers went from 6 to 7 and voting signers went from 5 to 6']]);
  assert.strictEqual(s[2].to, null);
});

test('a record that does not match stops the rebuild instead of guessing', () => {
  const s = rebuildStates(now, [
    ev('2026-12-01T00:00:00Z', 'ThresholdRaised', 'Threshold: 3 → 4'),
    ev('2026-11-01T00:00:00Z', 'ThresholdRaised', 'Threshold: 2 → 9'),
  ], MS);
  assert.deepStrictEqual(s.map(x => x.threshold), [3, 4]);
});

test('another multisig\'s changes are ignored', () => {
  assert.strictEqual(rebuildStates(now, [ev('2026-12-01T00:00:00Z', 'ThresholdRaised', 'Threshold: 3 → 4', 'Other')], MS).length, 1);
});

test('voters are unknown when an older removal does not say who could vote', () => {
  const all = { threshold: 4, voters: 6, members: 6, timelockSeconds: 0, allMembersVote: true };
  assert.strictEqual(rebuildStates(all, [ev('2026-08-01T00:00:00Z', 'SignersRemoved', 'Total signers: 7 → 6 (-1)')], MS)[0].voters, null);
  assert.strictEqual(rebuildStates(all, [ev('2026-08-01T00:00:00Z', 'SignersAdded', 'Total signers: 5 → 6 (+1)')], MS)[0].voters, 5);
});

test('a burst of edits becomes one change, and a change undone within hours disappears', () => {
  const all = { threshold: 3, voters: 5, members: 5, timelockSeconds: 0, allMembersVote: true };
  const burst = [8, 7, 6].map((n, i) => ev(`2026-11-13T21:0${i}:00Z`, 'SignersRemoved', `Total signers: ${n} → ${n - 1} (-1)`));
  const votes = [8, 7, 6].map((n, i) => ev(`2026-11-13T21:0${i}:00Z`, 'VotersChanged', `Members who can vote on proposals: ${n} → ${n - 1}`));
  assert.deepStrictEqual(rebuildStates(all, [...burst, ...votes], MS).map(x => [x.members, x.cause]), [[8, null], [5, 'signers went from 8 to 5']]);
  assert.strictEqual(rebuildStates(all, [ev('2026-11-13T10:00:00Z', 'ConfigChange', 'Members: 5 → 6'), ev('2026-11-13T10:30:00Z', 'ConfigChange', 'Members: 6 → 5')], MS).length, 1);
});
