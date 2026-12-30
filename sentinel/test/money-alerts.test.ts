import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moneyCover } from '../src/utils/money-alerts';

test('someone is told which of the protocols they follow have vaults that are watched', () => {
  const watched = ['Kamino', 'Drift', 'Jupiter Lend'];
  assert.deepEqual(moneyCover(['kamino', 'Pyth', 'velocity', 'Tracked: Kamino (7qip...cJtM)'], watched),
    { yes: ['kamino', 'velocity'], no: ['Pyth', 'Tracked: Kamino (7qip...cJtM)'] });
  assert.deepEqual(moneyCover(['Pyth'], []), { yes: [], no: ['Pyth'] });
});
