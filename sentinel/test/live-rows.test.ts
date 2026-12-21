import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { currentRows, oldestRead } from '../src/utils/live-rows';
import { executableFor } from '../src/utils/pending-reads';

const lf = (p: string) => fs.readFileSync(path.join(__dirname, p), 'utf-8').replace(/\r\n/g, '\n');

test('the scanner and the website leave out the same addresses', () => {
  assert.equal(lf('../src/utils/not-theirs.ts'), lf('../../public-dashboard/src/lib/notTheirs.ts'));
});

const state = {
  _integrity: { scannedAt: 'x' },
  Solstice: { address: 'AEb1', lastChecked: '2026-12-21T10:00:00Z' },
  'Solstice (Aux)': { address: 'BPdkMGWnttz4izo6RD6pXpcbVgGiqD2GR3Jds7HvaXEE', lastChecked: '2026-12-17T10:00:00Z' },
  deBridge: { address: 'FHeb', lastChecked: '2026-12-21T10:00:00Z' },
  'deBridge (governance multisig)': { address: 'FHeb', lastChecked: '2026-12-17T10:00:00Z' },
  Kamino: { address: '6hhB', lastChecked: '2026-12-21T09:00:00Z' },
  'Kamino (Farms)': { address: '5HzX', lastChecked: '2026-12-21T10:00:00Z' },
};

test('retired and duplicate rows are dropped and separate multisigs are kept', () => {
  assert.deepEqual(Object.keys(currentRows(state)), ['_integrity', 'Solstice', 'deBridge', 'Kamino', 'Kamino (Farms)']);
  assert.equal(Object.keys(state).length, 8 - 1);
});

test('freshness follows the row read longest ago', () => {
  assert.deepEqual(oldestRead(state), { name: 'Kamino', at: '2026-12-21T09:00:00Z' });
  assert.deepEqual(oldestRead({ ...state, Orca: { address: 'x' } }), { name: 'Orca', at: null });
  assert.equal(oldestRead({}), null);
});

test('a multisig the pending scan did not read gives null, and one with nothing queued gives an empty list', () => {
  const results = [{ protocol: 'Kamino KFarms', multisig: '5HzX', executable: true }, { protocol: 'Orca', multisig: 'BQsD', executable: false }];
  const snap = { results, multisigsRead: [{ name: 'Kamino KFarms', address: '5HzX' }, { name: 'Orca', address: 'BQsD' }] };
  assert.equal(executableFor('Meteora', undefined, snap), null);
  assert.equal(executableFor('Lulo', '8Sr4', snap), null);
  assert.deepEqual(executableFor('Orca', 'BQsD', snap), []);
  assert.equal(executableFor('Kamino (Farms)', '5HzX', snap)!.length, 1);
  assert.deepEqual(executableFor('Lulo', '8Sr4', { results }), []);
  assert.equal(executableFor('Orca', 'BQsD', null), null);
});
