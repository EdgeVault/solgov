import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ccipBreaker, changesBetween, decodeGuardians, decodeSignerList, limitText, type Rule, type SignerGroups } from '../src/signer-groups';

// groups: number needed and parent for each group, then which group each signer is in.
function signerList(groups: [need: number, parent: number][], signers: number[]): Buffer {
  const d = Buffer.alloc(180 + signers.length * 22);
  groups.forEach(([need, parent], i) => { d[112 + i] = need; d[144 + i] = parent; });
  d.writeUInt32LE(signers.length, 176);
  signers.forEach((g, i) => { d[180 + i * 22 + 21] = g; });
  return d;
}
const many = (group: number, n: number) => new Array<number>(n).fill(group);

test('signers in one list need a plain number of approvals', () => {
  assert.deepEqual(decodeSignerList(signerList([[1, 0]], many(0, 7))), { need: 1, sets: [{ need: 1, of: 7 }], signers: 7, least: 1 });
});

test('enough groups have to agree and the fewest signatures come from the easiest ones', () => {
  const r = decodeSignerList(signerList([[2, 0], [2, 0], [3, 0], [2, 0]], [...many(1, 16), ...many(2, 17), ...many(3, 6)]));
  assert.deepEqual(r, { need: 2, sets: [{ need: 2, of: 16 }, { need: 3, of: 17 }, { need: 2, of: 6 }], signers: 39, least: 4 });
});

test('groups made of other groups are opened only where every one of them is needed', () => {
  // Both parts of the top are needed. Group 1 needs both of its own groups, group 2 needs one of two.
  const r = decodeSignerList(signerList([[2, 0], [2, 0], [1, 0], [2, 1], [1, 1], [1, 2], [2, 2]], [...many(3, 5), ...many(4, 6), ...many(5, 3), ...many(6, 3)]));
  assert.deepEqual(r, { need: 3, sets: [{ need: 2, of: 5 }, { need: 1, of: 6 }, { need: 1, of: 2, groups: true }], signers: 17, least: 4 });
});

test('two thirds of the guardians and one more have to sign', () => {
  const d = Buffer.alloc(8 + 19 * 20);
  d.writeUInt32LE(8, 0);
  d.writeUInt32LE(19, 4);
  const g = decodeGuardians('set', d);
  assert.deepEqual([g.set, g.need, g.of, g.keys.length], [8, 13, 19, 19]);
});

test('a limit is described only when every chain has one switched on', () => {
  const b = { on: true, most: 7_700_000, perSecond: 7_700_000 / 3600 };
  assert.equal(limitText('PST', [b, b]), 'PST: up to 7.7M at once from each of 2 other chains, which refills over an hour');
  assert.equal(limitText('PST', [b, { ...b, on: false }]), null);
  assert.equal(limitText('PST', []), null);
});

const rule = (over: Partial<Rule> = {}): Rule => ({ address: 'a', waitSeconds: 10800, need: 2, sets: [{ need: 2, of: 16 }, { need: 2, of: 17 }], signers: 33, least: 4, ...over });
const read = (over: Partial<SignerGroups> = {}): SignerGroups => ({ scannedAt: 'now', rules: { X: { 'Main route': rule() } }, guardians: { Y: { set: 8, need: 13, of: 19, account: 'g', keys: ['a', 'b'] } }, breakers: {}, paused: ['TON'], ...over });

test('only a real change is recorded and the first read records nothing', () => {
  assert.deepEqual(changesBetween(null, read()), []);
  assert.deepEqual(changesBetween(read(), read()), []);
  const out = changesBetween(read(), read({
    rules: { X: { 'Main route': rule({ need: 1, waitSeconds: 0 }) } },
    guardians: { Y: { set: 9, need: 13, of: 19, account: 'g', keys: ['a', 'c'] } }, paused: ['Base'],
  }));
  assert.deepEqual(out.map(c => c.type), ['SignerGroupsChange', 'TimelockChange', 'GuardianChange', 'PauseChange', 'PauseChange']);
  assert.match(out[2].detail, /set 9 replaced set 8, with 1 new guardian key and 13 of 19 needed/);
});

test('the pause line says who can pause and what is paused now', () => {
  const rules = { Pause: rule({ sets: [{ need: 1, of: 7 }], need: 1, signers: 7, waitSeconds: 0 }), 'Lift a pause': rule() };
  assert.match(ccipBreaker({ rules, limits: [], paused: ['TON'] }, 'now').summary, /any one of 7 keys can pause a chain straight away\. Transfers with TON are paused now\.$/);
  assert.match(ccipBreaker({ rules, limits: [], paused: [] }, 'now').summary, /No chain is paused now\.$/);
});
