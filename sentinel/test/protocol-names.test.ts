import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { follows, protocolOf, sameProtocol } from '../src/utils/protocol-names';
import { isNotTheirs } from '../src/utils/not-theirs';
import { eventMatchesSubscription } from '../src/webhook-registry';

const read = (p: string) => fs.readFileSync(path.join(__dirname, p), 'utf-8');
const TRACKED = [...read('../../public-dashboard/src/data/protocols.ts').matchAll(/^    name: '([^']+)'/gm)].map(m => m[1]);
const LABELS: string[] = JSON.parse(read('../data/programs/tracked-program-watch.json')).filter((x: any) => !isNotTheirs(x.programId)).map((x: any) => x.name);

test('every watched program label belongs to exactly one tracked protocol', () => {
  assert.ok(TRACKED.length > 40 && LABELS.length > 100);
  for (const label of LABELS) {
    assert.deepEqual(TRACKED.filter(p => sameProtocol(p, label)), [protocolOf(label)], label);
    assert.deepEqual(TRACKED.filter(p => follows(label, p)), [protocolOf(label)], label);
  }
});

test('no tracked protocol name also collects the events of another', () => {
  for (const a of TRACKED) assert.deepEqual(TRACKED.filter(b => follows(b, a)), [a], a);
});

test('earlier names, parts and the start of a name', () => {
  assert.ok(follows('Marginfi (LIP)', 'Project 0'));
  assert.ok(follows('Project 0', 'marginfi'));
  assert.ok(follows('Save (Solend)', 'solend'));
  assert.ok(follows('Drift (Vaults)', 'velocity'));
  assert.ok(follows('Jupiter Perps', 'jupiter'));
  assert.ok(follows('Voltr (former 3/5)', 'Voltr (former 3/5)'));
  assert.ok(follows('Voltr', 'Voltr (former 3/5)'));
  assert.ok(!follows('Voltr (Vaults)', 'Voltr (former 3/5)'));
  assert.ok(!follows('Drift', 'Drift BonkDAO'));
  assert.ok(!follows('Kamino', 'mino'));
});

test('a tracked multisig reaches only the webhooks that name its address', () => {
  const sub = (protocols: string[] | null) => ({ id: 'a', url: 'https://x.test', secret: 's', protocols, severities: null, types: null, createdAt: 'x' });
  const e = { protocol: 'Tracked: Kamino (abcd...wxyz)', severity: 'HIGH' as const, type: 'ConfigChange', trackedAddress: 'ADDR' };
  assert.equal(eventMatchesSubscription(e, sub(null)), false);
  assert.equal(eventMatchesSubscription(e, sub(['Kamino'])), false);
  assert.equal(eventMatchesSubscription(e, sub(['ADDR'])), true);
  assert.equal(eventMatchesSubscription({ protocol: 'Marginfi (LIP)', severity: 'HIGH' }, sub(['Project 0'])), true);
});
