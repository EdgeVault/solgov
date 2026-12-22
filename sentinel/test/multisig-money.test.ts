import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vaultsFor } from '../src/scan-upgrade-holdings';

const V4 = 'SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf';
const V3 = 'SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu';

test('a Squads V3 multisig gives the vaults that hold the upgrade keys its protocols list', () => {
  for (const [multisig, upgradeKey] of [
    ['AApfiPZgV5MoPU691GwhdDhq5sKEMMH1Uh8S4Z9xvP6b', '47SND7bGKvNXrqfP1bjsLCbwTgZhFBzAgmZ42QSkRScz'], // Sanctum
    ['CoEsykatDegLB7pcMJia79JSriDdi71nPnjgeSfw623k', 'JADaUV8kvDpDbJr55wxXJHVaBS3VCj8thZZHjfeuCVLd'], // Meteora
  ]) {
    const k = vaultsFor(multisig, V3);
    assert.equal(k?.version, 'V3');
    assert.ok(k!.vaults.some(v => v.address === upgradeKey), multisig);
  }
});

test('a Serum multisig gives the one vault that holds its upgrade key', () => {
  const k = vaultsFor('magrsHFQxkkioAy45VWnZnFBBdKVdy2ZiRoRGYT9Wed', 'msigmtwzgXJHj2ext4XJjCDmpbcMuufFb5cHuwg6Xdt'); // Marinade
  assert.deepEqual(k?.vaults.map(v => v.address), ['551FBXSXdhcRDDkdcb3ThDRg84Mwe5Zs6YjJ1EEoyzBp']);
});

test('a Squads V4 multisig gives its first four vaults', () => {
  const k = vaultsFor('6hhBGCtmg7tPWUSgp3LG6X2rsmYWAc4tNsA6G4CnfQbM', V4); // Kamino
  assert.deepEqual([k?.version, k?.vaults.length, k?.vaults[0].address], ['V4', 4, 'GzFgdRJXmawPhGeBsyRCDLx4jAKPsvbUqoqitzppkzkW']);
});

test('an account that is not a multisig, or that could not be read, is left out', () => {
  assert.equal(vaultsFor('6hhBGCtmg7tPWUSgp3LG6X2rsmYWAc4tNsA6G4CnfQbM', '11111111111111111111111111111111'), null);
  assert.equal(vaultsFor('6hhBGCtmg7tPWUSgp3LG6X2rsmYWAc4tNsA6G4CnfQbM', undefined), null);
});
