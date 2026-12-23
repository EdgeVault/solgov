import test from 'node:test';
import assert from 'node:assert/strict';
import type { MultisigSnapshot } from '../src/detectors/multisig-config';
import { adminSay, changePost, changeWords, plainLine, roundUpPost, settingChanges, upgradesOf, wait } from '../src/utils/broadcast-text';
import { addChange } from '../src/utils/broadcast';
import { cardSvg } from '../src/utils/broadcast-card';

const ms = (threshold: number, voters: string[], others: string[] = [], timeLock = 0): MultisigSnapshot =>
  ({ threshold, memberCount: voters.length + others.length, voterCount: voters.length, voterKeys: voters, timeLock, configAuthority: 'autonomous', memberKeys: [...voters, ...others] });
const at = new Date('2026-12-23T14:19:27Z');

test('one sentence says every part of a change', () => {
  assert.deepEqual(changeWords(ms(4, ['a', 'b', 'c', 'd', 'e', 'f']), ms(2, ['a', 'b', 'c', 'd', 'e'])), ['approvals needed went from 4 to 2', '1 signer was removed']);
  assert.deepEqual(changeWords(ms(2, ['a', 'b'], [], 86400), ms(2, ['a', 'b'])), ['the 24 hour timelock was removed']);
  assert.deepEqual(changeWords(ms(2, ['a', 'b', 'c']), ms(2, ['a', 'b'], ['c'])), ['the number of signers who can vote went from 3 to 2']);
  assert.deepEqual(changeWords(ms(2, ['a', 'b']), { ...ms(2, ['a', 'b']), configAuthority: 'key' }), ['a key outside the multisig can now change its settings']);
});

test('adding one signer and then removing another is told as one replacement', () => {
  const base = { label: 'Perena (Numeraire)', address: 'x', named: {} };
  const start = ms(2, ['a', 'b', 'old']), middle = ms(2, ['a', 'b', 'old', 'new']), end = ms(2, ['a', 'b', 'new']);
  const one = addChange(undefined, { ...base, before: start, after: middle }, '2026-12-23T14:18:08Z');
  const both = addChange(one, { ...base, before: middle, after: end }, '2026-12-23T14:19:27Z');
  assert.equal(both.first, '2026-12-23T14:18:08Z');
  assert.match(changePost({ ...both, at }).html, /<b>1 signer was replaced\.<\/b>/);
});

test('a change that was undone is still told', () => {
  assert.match(changePost({ label: 'x', address: 'x', before: ms(3, ['a', 'b', 'c']), after: ms(3, ['a', 'b', 'c']), at }).html, /changed and then set back/);
});

test('an older multisig has no timelock setting', () => {
  const p = changePost({ label: 'x', address: 'x', before: ms(4, ['a', 'b', 'c', 'd', 'e']), after: ms(5, ['a', 'b', 'c', 'd', 'e']), at, older: true });
  assert.doesNotMatch(p.html, /timelock/);
  assert.equal(p.card.tiles![2].value, 'N/A');
});

test('names from outside are escaped in the message and on the card', () => {
  const p = changePost({ label: 'A <b> & co', address: 'x', before: ms(1, ['a']), after: ms(1, ['a', 'b']), at });
  assert.match(p.html, /A &lt;b&gt; &amp; co/);
  assert.match(cardSvg(p.card), /A &lt;b&gt; &amp; co/);
});

test('waits read naturally', () => {
  assert.deepEqual([600, 60, 3600, 5400, 86400, 172800, 604800].map(wait), ['10 minutes', '1 minute', '1 hour', '1.5 hours', '24 hours', '2 days', '7 days']);
});

test('one upgrade logged under two names is counted once', () => {
  const up = (protocol: string, timestamp: string) => ({ protocol, type: 'ProgramUpgrade', detail: '', timestamp });
  assert.deepEqual(upgradesOf([up('Hylo', '2026-12-20T10:01:00Z'), up('Hylo (Exchange)', '2026-12-20T10:00:00Z'), up('Hylo (Exchange)', '2026-12-20T18:00:00Z')]), [{ label: 'Hylo (Exchange)', n: 2 }]);
});

const span = { weekly: false, from: new Date('2026-12-22T08:00Z'), to: new Date('2026-12-23T08:00Z') };
test('a day with nothing in it is not posted', () => {
  assert.equal(roundUpPost([], [], new Set(), span), null);
  assert.equal(roundUpPost([{ protocol: 'Unknown', type: 'Approval', detail: '' }, { protocol: 'PYUSD', type: 'AuthorityActivity', detail: '' }], [], new Set(), span), null);
});

test('a long round-up stays within a picture caption and says what was left out', () => {
  const events = Array.from({ length: 90 }, (_, i) => ({ protocol: `Protocol number ${i}`, type: 'ProgramUpgrade', detail: '', timestamp: '2026-12-22T10:00:00Z' }));
  const html = roundUpPost(events, [], new Set(), span)!.html;
  assert.ok(html.replace(/<[^>]+>/g, '').length <= 1024);
  assert.match(html, /There are \d+ more lines on solgov\./);
});

test('internal wording is made plain', () => {
  assert.deepEqual(settingChanges([{ protocol: 'x', looser: ['Approvals needed: 4 → 2'], stricter: [], neutral: ['Signers: 8 → 7'] }])[0].words, ['approvals needed went from 4 to 2', 'signers went from 8 to 7']);
  assert.equal(adminSay('Main admin: A → B'), 'Main admin went from A to B');
  assert.equal(adminSay('Main admin: handover proposed to B. It takes effect only once the new key claims it.'), 'Main admin is being handed over to B, which takes effect only once the new key claims it');
  assert.equal(plainLine('<b>BonkDAO</b> new proposal: Fund &amp; build [Voting]', 'BonkDAO'), "New proposal: Fund & build and it's marked voting");
});
