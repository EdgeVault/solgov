import test from 'node:test';
import assert from 'node:assert/strict';
import { findings, fromLog, report, type Alert } from '../src/closer-look';
import type { ActivityEvent } from '../src/activity-log';

const at = new Date('2026-12-30T09:12:00Z'), DAY = 86_400_000;
const row = (days: number, type: string, detail: string, protocol = 'BisonFi (AMM)'): ActivityEvent => {
  const timestamp = new Date(at.getTime() - days * DAY).toISOString();
  return { date: timestamp.slice(0, 10), timestamp, protocol, type, detail };
};
const program = 'BiSoNHVpsVZW2F7rx2eQ59yQwKxzU5NvBcmKshCSUypi';
const alert: Alert = { protocol: 'BisonFi (AMM)', type: 'ProgramUpgrade', programId: program, at };
const update = (days: number) => row(days, 'ProgramUpgrade', `Program code updated at 9:00 UTC (program ${program.slice(0, 12)}...)`);
const old = { firstUsed: Date.parse('2025-06-01T00:00:00Z'), nonceAt: null };

test('a program that is updated often by an old wallet has nothing that stands out', () => {
  const log = [row(40, 'Approval', 'x', 'Orca'), update(20), update(3), update(0)];
  const f = findings(alert, { ...fromLog(alert, log, null), wallet: old });
  assert.deepEqual(f.odd, []);
  assert.ok(f.rest.includes('Its code was also updated twice in the 30 days before this'));
  assert.ok(f.rest.includes('solgov logged no other change to who controls BisonFi in the 14 days before this'));
});

test('a new wallet, a lowered number of approvals and a long quiet spell each stand out', () => {
  const log = [row(40, 'Approval', 'x', 'Orca'), row(5, 'ThresholdLowered', 'Threshold: 4 → 2', 'BisonFi'), row(2, 'Approval', 'x')];
  const f = findings(alert, { ...fromLog(alert, log, '2026-08-01T00:00:00Z'), wallet: { firstUsed: at.getTime() - 9 * 3_600_000, nonceAt: null } });
  assert.equal(f.odd.length, 3);
  assert.equal(f.odd[0], 'The wallet that can upgrade it was first used only 9 hours before this');
  assert.match(f.odd[1], /on 25 December 2026$/);
  assert.equal(f.odd[2], 'This is the first update to its code in 151 days');
});

test('the alert itself and anything after it are not counted as earlier changes', () => {
  const moved: Alert = { ...alert, type: 'AuthorityChange' };
  const k = fromLog(moved, [row(0.001, 'AuthorityChange', 'this one'), row(-1, 'SignersAdded', 'Total signers: 3 → 4 (+1)')], null);
  assert.deepEqual(k.changes, []);
  assert.deepEqual(findings(moved, { ...k, wallet: null }).odd, ['The key that can upgrade this program changed']);
});

test('a change that an earlier update followed is listed and does not stand out again', () => {
  const log = [row(6, 'SignersRemoved', 'Total signers: 7 → 6 (-1)', 'BisonFi'), update(4)];
  const f = findings(alert, { ...fromLog(alert, log, null), wallet: null });
  assert.deepEqual(f.odd, []);
  assert.ok(f.rest.includes('Signers went from 7 to 6 on 24 December 2026'));
  assert.ok(!f.rest.some(x => x.includes('no other change')));
});

test('another protocol with changes is left out', () =>
  assert.deepEqual(fromLog(alert, [row(1, 'ThresholdLowered', 'Threshold: 4 → 2', 'Orca')], null).changes, []));

test('a wallet with a full page of history is not called new', () => {
  const f = findings(alert, { updates: [], changes: [], logFrom: null, wallet: { firstUsed: null, nonceAt: null } });
  assert.deepEqual(f, { odd: [], rest: ["The wallet that can upgrade it has made 1,000 transactions or more"] });
});

test('the report escapes names and has no empty heading', () => {
  const html = report({ ...alert, protocol: 'A<b>' }, { odd: ['x < y'], rest: [] });
  assert.ok(html.includes('A&lt;b&gt;') && html.includes('x &lt; y') && !html.includes('Also checked'));
});
