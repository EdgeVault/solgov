import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeScanned, settingsDiffer, webhookEvents } from '../src/utils/scan-merge';
import { threatLabel, upgradeKeyChanged, upgradeKeyUnexpected } from '../src/utils/event-labels';

const row = (o: any = {}) => ({ address: 'M', threshold: 3, members: ['a', 'b', 'c'], timeLock: 0, lastChecked: '2026-12-21T10:00:00.000Z', ...o });

test('settings the listener stored after the scan read them are kept', () => {
  const stored = row({ threshold: 4, timeLock: 600, configAuthority: 'k', lastChecked: '2026-12-21T10:01:00.000Z' });
  const m: any = mergeScanned(stored, row({ pendingProposals: 2 }) as any);
  assert.deepEqual([m.threshold, m.timeLock, m.configAuthority, m.pendingProposals, m.lastChecked], [4, 600, 'k', 2, stored.lastChecked]);
});
test('an older stored row is replaced but keeps its admin key', () => {
  const m = mergeScanned(row({ threshold: 2, configAuthority: 'k', lastChecked: '2026-12-21T09:00:00.000Z' }), row());
  assert.deepEqual([m.threshold, m.configAuthority], [3, 'k']);
});
test('a newer row for another multisig, or one with no signers read, does not win', () => {
  const later = { lastChecked: '2026-12-21T11:00:00.000Z' };
  assert.equal(mergeScanned(row({ ...later, address: 'OLD', threshold: 9 }), row()).threshold, 3);
  assert.equal(mergeScanned(row({ ...later, address: undefined, threshold: 0, members: [] }), row({ address: undefined })).threshold, 3);
  assert.equal(mergeScanned(undefined, row()).threshold, 3);
});
test('settings are compared without regard to signer order', () => {
  assert.equal(settingsDiffer(row(), row({ members: ['c', 'a', 'b'] })), false);
  for (const o of [{ threshold: 2 }, { timeLock: 1 }, { members: ['a', 'b', 'd'] }, { members: ['a', 'b'] }]) assert.equal(settingsDiffer(row(), row(o)), true);
});

const programs = [{ name: 'JIT Proxy', id: 'P1' }, { name: 'JIT Proxy (Velocity)', id: 'P2' }];
const A = 'FMP7rvAsrs69YKBsaqgbB5mpnWrimNM8LNDfHLEzngLA', B = 'BYfBnGhT3oBnDAfMojHTQMzYBjrEL9W6hcrdrWMmuY2z';
test('settings changes go out as one event', () => {
  assert.deepEqual(webhookEvents(['Threshold: 3 → 4', 'Added: abc...'], [], new Set()), [{ type: 'ConfigChange', severity: 'HIGH', lines: ['Threshold: 3 → 4', 'Added: abc...'] }]);
});
test('program events go out only when the listener does not watch the program', () => {
  const lines = ['🔄 JIT Proxy upgraded: 2026-12-01', '🔄 JIT Proxy (Velocity) upgraded: 2026-12-01', upgradeKeyChanged('JIT Proxy', A, B), upgradeKeyChanged('JIT Proxy (Velocity)', A, B)];
  assert.deepEqual(webhookEvents(lines, programs, new Set(['P2'])).map(e => [e.type, e.programId]), [['ProgramUpgrade', 'P1'], ['AuthorityChange', 'P1']]);
});
test('signer activity and the unexpected key reminder are not sent', () => {
  const lines = [`🚨 [CRITICAL] ${threatLabel('NONCE')}\ndetail`, `⚠️ [HIGH] ${threatLabel('BRIDGE')}\ndetail`, upgradeKeyUnexpected('JIT Proxy', A, B)];
  assert.deepEqual(webhookEvents(lines, programs, new Set()), []);
});
