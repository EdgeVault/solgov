import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';

// subscriptions.ts reads data/bot-subscriptions.json relative to its own file. Swap in a fixture for
// the duration of this test and restore whatever was there.
const FILE = path.join(__dirname, '..', 'data', 'bot-subscriptions.json');
let original: string | null = null;

before(() => {
  original = fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf-8') : null;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({
    '1': { chatId: 1, protocols: ['Drift'], severities: [], types: ['*'], createdAt: 'x' },
    '2': { chatId: 2, protocols: ['Tracked: Drift (7qip...cJtM)'], severities: [], types: ['*'], createdAt: 'x' },
    '3': { chatId: 3, protocols: ['kamino'], severities: ['CRITICAL'], types: ['*'], createdAt: 'x' },
  }));
});

after(() => {
  if (original === null) fs.rmSync(FILE, { force: true });
  else fs.writeFileSync(FILE, original);
});

test('curated protocol events keep fuzzy matching', async () => {
  const { matchSubscribersForAlert } = await import('../src/subscriptions');
  const ids = matchSubscribersForAlert({ protocol: 'Drift (interim recovery)', severity: 'HIGH' }).map(m => m.userId);
  assert.deepEqual(ids, ['1']);
});

test('a user-tracked multisig labelled Drift never reaches Drift subscribers', async () => {
  const { matchSubscribersForAlert } = await import('../src/subscriptions');
  const ids = matchSubscribersForAlert({ protocol: 'Tracked: Drift (7qip...cJtM)', severity: 'CRITICAL' }).map(m => m.userId);
  assert.deepEqual(ids, ['2']);
});

test('severity filters still apply', async () => {
  const { matchSubscribersForAlert } = await import('../src/subscriptions');
  assert.deepEqual(matchSubscribersForAlert({ protocol: 'Kamino', severity: 'HIGH' }).map(m => m.userId), []);
  assert.deepEqual(matchSubscribersForAlert({ protocol: 'Kamino', severity: 'CRITICAL' }).map(m => m.userId), ['3']);
});

test('a corrupt subscriptions file is not overwritten by a mutation', async () => {
  const { upsertSubscription } = await import('../src/subscriptions');
  fs.writeFileSync(FILE, '{"1": {"chatId"');
  assert.throws(() => upsertSubscription('9', { chatId: 9 }));
  assert.equal(fs.readFileSync(FILE, 'utf-8'), '{"1": {"chatId"');
});

test('a subscription stored under the rebranded name receives alerts for the internal key', async () => {
  const { matchSubscribersForAlert } = await import('../src/subscriptions');
  fs.writeFileSync(FILE, JSON.stringify({ '7': { chatId: 7, protocols: ['velocity'], severities: [], types: ['*'], createdAt: 'x' } }));
  assert.deepEqual(matchSubscribersForAlert({ protocol: 'Drift', severity: 'HIGH' }).map(m => m.userId), ['7']);
});

test('the current name stops alerts stored under the earlier one', async () => {
  const { removeProtocolFromSubscription, addProtocolsToSubscription } = await import('../src/subscriptions');
  addProtocolsToSubscription('77', 77, ['Drift', 'Kamino']);
  assert.deepEqual(removeProtocolFromSubscription('77', 'Velocity'), { found: true, remaining: ['Kamino'] });
});

test('an alert with several kinds of change reaches a subscriber to any one of them', async () => {
  const { matchSubscribersForAlert } = await import('../src/subscriptions');
  fs.writeFileSync(FILE, JSON.stringify({ '8': { chatId: 8, protocols: ['kamino'], severities: [], types: ['AuthorityChange'], createdAt: 'x' } }));
  const ids = (type: any) => matchSubscribersForAlert({ protocol: 'Kamino', severity: 'HIGH', type }).map(m => m.userId);
  assert.deepEqual(ids(['ConfigChange', 'AuthorityChange']), ['8']);
  assert.deepEqual(ids(['ConfigChange']), []);
  assert.deepEqual(ids('AuthorityChange'), ['8']);
});

// The tracking list and webhook list are fixed files too. They are tested here, not in a file of their
// own, because test files run at the same time and both would edit bot-subscriptions.json.
const DATA = path.join(__dirname, '..', 'data');
const FILES = ['user-tracked-multisigs.json', 'webhook-subscribers.json'].map(f => path.join(DATA, f));
const saved = new Map<string, string | null>();
const [REG, HOOKS] = FILES;
const addresses = () => JSON.parse(fs.readFileSync(REG, 'utf-8')).multisigs.map((m: any) => m.address);
const A = 'AEb1u8FK8EuXLcPtprCy8s4NkqBNoP5mfbuEEop2dJGf', B = '93RQfY6VHRkqXBCEhMY5u92bCGp428DTzqZUEA2Hjr9h';

before(() => {
  for (const f of FILES) saved.set(f, fs.existsSync(f) ? fs.readFileSync(f, 'utf-8') : null);
  fs.writeFileSync(REG, '{"multisigs":[]}'); fs.writeFileSync(HOOKS, '{"subscribers":[]}');
});
after(() => { for (const [f, t] of saved) if (t === null) fs.rmSync(f, { force: true }); else fs.writeFileSync(f, t); });

test('the bot tracks, lists and stops tracking, and always answers in the chat that asked', async () => {
  fs.writeFileSync(FILE, '{}');
  const { addTracked } = await import('../src/user-tracked-multisigs');
  const { addProtocolsToSubscription } = await import('../src/subscriptions');
  const { handleCommand, setDryRunSink } = await import('../src/solgov-bot');
  const baseline = { address: A, threshold: 2, memberCount: 3, timeLock: 0, configAuthority: 'autonomous', memberKeys: [] };
  const one = addTracked({ address: A, label: 'Treasury', addedBy: 'tg:5', baseline }), two = addTracked({ address: B, addedBy: 'tg:5' });
  assert.deepEqual(one.entry!.baseline, baseline);
  assert.equal(addTracked({ address: A }).existing, true);
  addProtocolsToSubscription(5, 5, [one.entry!.label, two.entry!.label, 'Kamino']);
  addProtocolsToSubscription(6, 6, [two.entry!.label]);

  const sent: any[] = [];
  setDryRunSink(m => sent.push(m));
  const dm = { userId: 5, chatId: 5, isPrivate: true };
  await handleCommand('/untrack', dm);
  assert.match(sent.at(-1).text, /Treasury \(AEb1\.\.\.dJGf\)/);
  await handleCommand(`/untrack ${A}`, dm);
  assert.match(sent.at(-1).text, /Stopped tracking <b>Treasury/);
  assert.deepEqual(addresses(), [B]);
  await handleCommand('/unsuball', dm);
  assert.deepEqual(addresses(), [B], 'someone else still follows it');
  await handleCommand('/unsuball', { ...dm, userId: 6, chatId: 6 });
  assert.deepEqual(addresses(), []);

  await handleCommand('/help', { userId: 7, chatId: -100777, isPrivate: false, threadId: 3 });
  assert.equal(sent.at(-1).chatId, -100777);
  assert.equal(sent.at(-1).threadId, 3);
  setDryRunSink(null);
});

test('money alerts are only for people who chose them, whatever levels they picked', async () => {
  const { matchMoneyFollowers, upsertSubscription, addProtocolsToSubscription, getSubscription } = await import('../src/subscriptions');
  const ids = (p: string) => matchMoneyFollowers(p).map(m => m.userId);
  fs.writeFileSync(FILE, JSON.stringify({
    '2': { chatId: 2, protocols: ['Tracked: Drift (7qip...cJtM)'], severities: [], types: ['*'], createdAt: 'x' },
    '3': { chatId: 3, protocols: ['kamino'], severities: ['CRITICAL'], types: ['*'], createdAt: 'x' },
  }));
  assert.deepEqual([ids('Kamino'), ids('Drift')], [[], []]);
  upsertSubscription(3, { chatId: 3, money: true });
  upsertSubscription(2, { chatId: 2, money: true });
  assert.deepEqual([ids('Kamino'), ids('Drift')], [['3'], []]);
  addProtocolsToSubscription(3, 3, ['Drift']);
  assert.deepEqual(ids('Drift'), ['3']);
  assert.deepEqual(getSubscription(3)?.severities, ['CRITICAL']);
  upsertSubscription(3, { chatId: 3, money: false });
  assert.deepEqual(ids('Kamino'), []);
});
