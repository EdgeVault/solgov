import test from 'node:test';
import assert from 'node:assert/strict';
import type { MultisigSnapshot } from '../src/detectors/multisig-config';
import { adminSay, changePost, changeWords, daoLine, keyPost, programPost, roundUpPost, upgradesOf, wait } from '../src/utils/broadcast-text';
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
  assert.equal(roundUpPost([], new Set(), span), null);
  assert.equal(roundUpPost([{ protocol: 'Unknown', type: 'Approval', detail: '' }, { protocol: 'PYUSD', type: 'AuthorityActivity', detail: '' }], new Set(), span), null);
  // An older multisig's account changing isn't a transaction it sent.
  assert.equal(roundUpPost([{ protocol: 'Meteora', type: 'VaultTx', detail: 'Account data changed' }], new Set(), span), null);
});

test('a long round-up stays within a picture caption and says what was left out', () => {
  const events = Array.from({ length: 90 }, (_, i) => ({ protocol: `Protocol number ${i}`, type: 'ProgramUpgrade', detail: '', timestamp: '2026-12-22T10:00:00Z' }));
  const html = roundUpPost(events, new Set(), span)!.html;
  assert.ok(html.replace(/<[^>]+>/g, '').length <= 1024);
  assert.match(html, /There are \d+ more lines on solgov\./);
});

test('a code update says which program it was in plain words', () => {
  const up = (protocol: string, h: number) => ({ protocol, type: 'ProgramUpgrade', detail: '', timestamp: `2026-12-22T${String(h).padStart(2, '0')}:00:00Z` });
  const plain = (e: any[]) => roundUpPost(e, new Set(), span)!.html.replace(/<[^>]+>/g, '');
  const short = plain([up('Ore (Liq3)', 10), up('Ore (Liq3)', 15), up('Drift (Velocity)', 11), up('Jito (Steward)', 12), up('Magic Eden (WDPK)', 13)]);
  assert.match(short, /Ore: 2 updates to the buyback program, which uses SOL to buy ORE/);
  assert.match(short, /Velocity: its main program/); assert.doesNotMatch(short, /Velocity: Velocity|Liq3|WDPK/);
  assert.match(short, /Jito: the Steward program, which shares JitoSOL's stake between validators/);
  assert.match(short, /Magic Eden: one of its programs/);
  const post = programPost({ label: 'Drift (Velocity)', programId: 'vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P', holder: 'Drift vault (3 of 6 signers, 1h timelock)', held: null, worth: null, at: new Date('2026-12-31T02:47:00Z') } as any).html;
  assert.match(post, /The code of Velocity's main program was updated/); assert.doesNotMatch(post, /Velocity<\/b>  ·/);
});

test('a settings key alert says who holds the key now', () => {
  assert.equal(adminSay('Voltr admin (the key for settings): Voltr vault (3 of 4 signers, 12h timelock) → 7f11oe7N... (one ordinary wallet, not a multisig vault)', 'Voltr'), "Voltr admin is now held by one ordinary wallet (7f11oe...). Before this it was held by Voltr's own 3 of 4 multisig");
  assert.equal(adminSay('Main admin: handover proposed to Kamino (Farms) vault (4 of 10 signers, no timelock). It takes effect only once the new key claims it.', 'Kamino'), "Main admin is being handed over to Kamino's own 4 of 10 multisig and stays where it is until the new holder accepts it");
});

test('a DAO proposal is never told as something that has happened', () => {
  assert.equal(daoLine('<b>BonkDAO</b> new proposal: Fund &amp; build [Voting]', 'BonkDAO'), 'A proposal called "Fund & build" is open for voting');
  assert.equal(daoLine('<b>BonkDAO</b> proposal sets realm config: "Update" [Voting]', 'BonkDAO'), `A proposal called "Update" would change the DAO's own settings and it was open for voting when it was read`);
  assert.match(daoLine('<b>BonkDAO</b> proposal transfers 5.0M ~$120K, 3.2% of supply to Abcd..: "Grant"', 'BonkDAO'), /would send 5\.0M tokens worth about \$120K \(3\.2% of supply\) from the treasury to Abcd\.\.\./);
});

const id = '7qipzLR9j1JcvdxE1XJEFgvoyFmgBpgw5hMdHBMPcJtM';
test('a key that moved is told by who holds it', () => {
  const base = { protocol: 'deBridge', to: id, from: 'BCTmawGz...', programs: [{ id, name: 'Main', held: null }, { id, name: 'Settings', held: null }], already: 4, at };
  const own = keyPost({ ...base, holder: 'deBridge vault (2 of 3 signers, no timelock)' }).html;
  assert.match(own, /<b>The code of Main and Settings is now controlled by deBridge's own 2 of 3 multisig\.<\/b>/);
  assert.match(own, /needs 2 of 3 signers and there's no timelock\.\nThe same multisig already controlled 4 other deBridge programs\./);
  assert.match(own, /You can open <a [^>]*>Main<\/a> and <a [^>]*>Settings<\/a> on Solscan/);
  const some = keyPost({ ...base, programs: [{ ...base.programs[0], held: 'holds $5M, which solgov counted on 29 December 2026' }, base.programs[1]], worth: 'DefiLlama puts the total value of deBridge at $9M', holder: 'deBridge vault (2 of 3 signers, no timelock)' }).html;
  assert.match(some, /Main<\/a> holds \$5M, which solgov counted on 29 December 2026\nThe same key also controls <a [^>]*>Settings<\/a>\nDefiLlama puts the total/);
  assert.match(keyPost({ ...base, holder: 'deBridge vault (4 of 7 signers, 24h timelock)' }).html, /needs 4 of 7 signers and then waits 24h\./);
  assert.match(keyPost({ ...base, to: 'IMMUTABLE', holder: 'nobody (it can no longer be changed)' }).html, /can no longer be changed by anyone/);
});

test('the round-up tells each change once', () => {
  const t = (m: number) => `2026-12-22T12:${String(m).padStart(2, '0')}:00Z`;
  const html = roundUpPost([
    { protocol: 'deBridge (Main)', type: 'AuthorityChange', detail: 'Who can upgrade program DEbrdGj3HsRs... changed to 6EhmrJSgwCwR...', timestamp: t(1) },
    { protocol: 'deBridge (Settings)', type: 'AuthorityChange', detail: 'Who can upgrade program DeSetTwWhjZq... changed to 6EhmrJSgwCwR...', timestamp: t(1) },
    { protocol: 'deBridge', type: 'AuthorityChange', detail: 'Main: who can upgrade it changed from BCTmawGz... to 6EhmrJSg...', timestamp: t(30) },
    { protocol: 'LayerZero', type: 'SignersAdded', detail: 'Total signers: 6 → 7 (+1)', timestamp: t(2) },
    { protocol: 'LayerZero', type: 'VotersChanged', detail: 'Members who can vote on proposals: 6 → 7', timestamp: t(2) },
    { protocol: 'Meteora', type: 'Approval', detail: 'Proposal approved', timestamp: t(3) },
    { protocol: 'Meteora', type: 'Rejection', detail: 'Proposal rejected', timestamp: t(4) },
  ], new Set(), span, k => ('6EhmrJSgwCwRrF6aBAQ3'.startsWith(k) ? 'deBridge vault (2 of 3 signers, no timelock)' : null))!.html;
  assert.equal(html.match(/deBridge<\/a>|deBridge:/g)!.length, 1);
  assert.match(html, /the code of Main and Settings is now controlled by deBridge's own 2 of 3 multisig/);
  assert.match(html, /LayerZero(<\/a>)?: signers went from 6 to 7(\n|$)/);
  assert.match(html, /Meteora: 1 approval and 1 vote against/);

});
