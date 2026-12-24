import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import { EVENT_LABELS, internalOnly, sayEvent, settingsFrom, timesOver } from '../src/utils/event-words';

const say = (type: string, detail: string, protocol = 'Kamino (kLend)') => sayEvent({ type, detail, protocol });

test("one signer's vote is never told as the outcome of a proposal", () => {
  assert.equal(say('Approval', 'Proposal approved'), 'A signer approved a proposal');
  assert.equal(say('Rejection', 'Proposal rejected'), 'A signer voted against a proposal');
  assert.equal(say('Cancellation', 'Proposal cancelled'), 'A signer voted to cancel a proposal');
  assert.equal(timesOver({ type: 'Approval' }, 2), 'Signers approved proposals twice');
});

test('an account that changed is not a transaction that was sent', () => {
  assert.equal(say('VaultTx', 'Account data changed'), 'Activity on the multisig');
  assert.equal(say('VaultTx', 'Vault transaction executed'), 'A transaction was sent from the multisig');
});

test('a bare address is never shown as if it said who holds the key', () => {
  assert.equal(say('AuthorityChange', 'Who can upgrade it: BCTmawGz... → deBridge vault (2 of 3 signers, no timelock)', 'deBridge (Main)'), "The code of Main is now controlled by deBridge's own 2 of 3 multisig");
  assert.match(say('AuthorityChange', 'Who can upgrade program DEbrdGj3HsRs... changed to 6EhmrJSgwCwR...', 'deBridge (Main)'), /an account solgov hasn't identified \(6EhmrJ\.\.\.\)/);
});

test('a key that went from one wallet to another is not told as if a multisig was dropped', () => {
  assert.equal(say('AuthorityChange', 'Who can upgrade it: FMP7rvAs... (one ordinary wallet, not a multisig vault) → BYfBnGhT... (one ordinary wallet, not a multisig vault)', 'HumidiFi (AMM)'), 'Control of the code of AMM moved from one ordinary wallet to another (BYfBnG...)');
});

test('internal signals stay out of what people read', () => {
  assert.equal(internalOnly({ type: 'AuthorityActivity' }), true);
  assert.equal(internalOnly({ type: 'VaultTx', detail: '[HIGH] Signer used a cross-chain bridge' }), true);
  assert.equal(internalOnly({ type: 'VaultTx', detail: 'Vault transaction executed' }), false);
});

test('a set of steps reads as one change', () => {
  const e = (detail: string, m: number, type = 'x') => ({ type, protocol: 'Perena', detail, timestamp: `2026-12-23T14:0${m}:00Z` });
  assert.deepEqual(settingsFrom([e('Total signers: 8 → 9 (+1)', 1), e('Total signers: 9 → 7 (-2)', 2), e('Threshold: 4 → 2', 3)])[0].words, ['approvals needed went from 4 to 2', 'signers went from 8 to 7 with 1 added and 2 removed']);
  assert.deepEqual(settingsFrom([e('Total signers: 13 → 12 (-4)', 1)])[0].words, ['signers went from 13 to 12 with 3 added and 4 removed']);
  assert.deepEqual(settingsFrom([{ ...e('Members: 5 → 6', 1), protocol: 'LayerZero' }, { ...e('Total signers: 6 → 7 (+1)', 2), protocol: 'LayerZero' }])[0].words, ['signers went from 5 to 7']);
  assert.deepEqual(settingsFrom([e('Timelock: 24h → none', 1)])[0].words, ['the 24h timelock was removed']);
});

test('technical records become plain sentences', () => {
  assert.equal(say('MintAuthorityChange', 'X (Y) freeze authority changed: single keypair 2apBGMsS → renounced'), 'Nobody can freeze X any more. Before this the key was held by one ordinary wallet (2apBGM...)');
  assert.equal(say('OFTRouteChange', 'USDe → Ethereum: required DVN count lowered from 3 to 2'), 'Moving USDe to Ethereum now needs 2 checkers to confirm each transfer instead of 3');
  assert.equal(say('GovernanceActivity', 'create config transaction'), 'A change to the multisig settings was proposed');
});

test('no label uses a word the reader would have to look up', () => {
  for (const l of Object.values(EVENT_LABELS)) assert.doesNotMatch(l, /authority|vault|DVN|OFT|nonce|threshold|external admin/i);
});

test('the website uses the same sentences', { skip: !fs.existsSync(`${__dirname}/../../public-dashboard/src/lib`) }, () => {
  const read = (f: string) => fs.readFileSync(`${__dirname}/../${f}`, 'utf-8').replace(/\r\n/g, '\n');
  assert.equal(read('../public-dashboard/src/lib/eventWords.ts'), read('src/utils/event-words.ts'));
});
