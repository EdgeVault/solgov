// Which power each role on a protocol page holds (src/next/controls.ts).

import test from 'node:test';
import assert from 'node:assert';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { powersOf, holdersOf } = await vite.ssrLoadModule('/src/next/controls.ts');
const { PROTOCOLS } = await vite.ssrLoadModule('/src/data/protocols.ts');

const of = (protocol, role) => {
  const p = PROTOCOLS.find((x) => x.name === protocol);
  const r = p?.governanceRoles?.find((x) => x.role === role);
  assert.ok(r, `${protocol} has no role called ${role}`);
  return powersOf(r);
};

test('an upgrade key can change the code even when its description mentions a pause', () => {
  assert.deepEqual(of('Byreal', 'Program upgrades'), ['code']);
  assert.deepEqual(of('Exponent', 'Core program upgrades'), ['code']);
});

test('an upgrade key that also sets fees or settings holds both', () => {
  assert.deepEqual(of('Orca', 'Program upgrades and fees'), ['code', 'settings']);
  assert.deepEqual(of('Huma Finance', 'Program upgrades and institutional settings'), ['code', 'settings']);
});

test('a settings key is never listed as changing the code', () => {
  for (const [p, r] of [['Hylo', 'Exchange settings'], ['Project 0', 'Lending settings'], ['Kamino', 'Farms Admin'], ['Jupiter Lend', 'Main market settings'], ['Loopscale', 'Operations'], ['Byreal', 'Pool operations'], ['Jito', 'Steward blocklist']])
    assert.deepEqual(of(p, r), ['settings'], `${p} ${r}`);
});

test('pause keys and treasuries keep their own power', () => {
  assert.deepEqual(of('Hylo', 'Exchange pause'), ['pause']);
  assert.deepEqual(of('Marinade', 'Emergency Pause Council'), ['pause']);
  assert.deepEqual(of('Kamino', 'Liquidity Unfreeze'), ['pause']);
  assert.deepEqual(of('Exponent', 'Hot settings key'), ['settings', 'pause']);
  assert.deepEqual(of('Onre Finance', 'Treasury'), ['treasury', 'settings']);
});

test('every role that is not an upgrade key and does not say so is one of the few known cases', () => {
  const code = PROTOCOLS.flatMap((p) => (p.governanceRoles ?? []).filter((r) => powersOf(r).includes('code') && !/upgrade/i.test(`${r.role} ${r.scope}`)).map((r) => `${p.name}: ${r.role}`));
  assert.deepEqual(code.sort(), ['Helium: Ecosystem', 'Solstice: Core']);
});

test('an account a council also signs with joins the row of that council', () => {
  const p = PROTOCOLS.find((x) => x.name === 'Marinade');
  const [a] = p.governanceRoles.find((r) => r.role === 'Marinade Council').alsoSignsAs;
  const field = (by) => ({ kind: 'active', label: 'Marinade settings admin', value: a, holderText: '', holder: { kind: 'dao-treasury', address: a, vote: { by, council: { threshold: 3, seats: 5 } } } });
  const view = { key: 'Marinade', shortName: 'Marinade', kind: 'multisig', roles: p.governanceRoles, programs: p.programs, multisigs: [], breaker: { kind: 'none', controllers: [] } };
  const rows = (by) => holdersOf(view, { live: { liveAdminWatch: { targets: [{ protocol: 'Marinade', fields: [field(by)] }] } } });
  assert.equal(rows('council').length, p.governanceRoles.length);
  assert.ok(rows('council').find((h) => h.name === 'Marinade Council').powers.includes('settings'));
  // If the rule changes so token holders can act too, the key gets its own row again.
  assert.equal(rows('either').length, p.governanceRoles.length + 1);
});

test('a program upgraded by an ordinary key pair gets its own row', () => {
  const p = PROTOCOLS.find((x) => x.name === 'Orca');
  const rows = holdersOf({ key: 'Orca', shortName: 'Orca', kind: 'multisig', authorityAddress: p.authorityAddress, roles: p.governanceRoles, programs: p.programs, multisigs: [], breaker: { kind: 'none', controllers: [] } }, { live: {} });
  const old = p.programs.find((x) => x.name === 'Token Swap V2');
  assert.deepEqual(rows.find((h) => h.id === old.authority)?.powers, ['code']);
  assert.equal(rows.length, p.governanceRoles.length + 1);
});
