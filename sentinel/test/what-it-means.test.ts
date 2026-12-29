import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { changePost, keyPost, programPost, whoIs } from '../src/utils/broadcast-text';
import { multisigMeans } from '../src/utils/what-it-means';
import type { MultisigSnapshot } from '../src/detectors/multisig-config';

const ms = (o: Partial<MultisigSnapshot> = {}): MultisigSnapshot => ({ threshold: 3, memberCount: 5, voterCount: 5, timeLock: 86400, configAuthority: 'autonomous', memberKeys: ['a', 'b', 'c', 'd', 'e'], ...o } as MultisigSnapshot);

test('each multisig change says what it makes possible', () => {
  assert.match(multisigMeans(ms(), ms({ timeLock: 0 }))!, /happen straight away/);
  assert.match(multisigMeans(ms({ timeLock: 0 }), ms())!, /wait longer/);
  assert.match(multisigMeans(ms(), ms({ threshold: 2 }))!, /^Fewer signers/);
  assert.match(multisigMeans(ms(), ms({ threshold: 4 }))!, /^More signers/);
  assert.match(multisigMeans(ms(), ms({ memberKeys: ['a', 'b', 'c', 'd', 'f'] }))!, /^The signers are the wallets/);
  assert.match(multisigMeans(ms(), ms({ configAuthority: 'x' as any }))!, /without asking the signers/);
  assert.equal(multisigMeans(ms(), ms()), null);
});

test('the line is in the post and the post still fits under a picture', () => {
  const at = new Date('2026-12-29T12:00:00Z');
  const posts = [
    changePost({ label: 'Example', address: 'x', before: ms(), after: ms({ timeLock: 0, threshold: 2 }), at }),
    programPost({ label: 'Example (Lending)', programId: '11111111111111111111111111111111', holder: 'Example\'s own multisig (5 of 10 signers, 12h timelock)', does: 'runs the lending markets', at }),
    keyPost({ protocol: 'Example', to: 'x', holder: 'a single wallet', from: null, programs: [{ id: '11111111111111111111111111111111', name: 'Lending', does: 'runs the lending markets' }], already: 0, at }),
  ];
  for (const p of posts) { if (process.env.SHOW) console.log(`${p.html.replace(/<[^>]+>/g, '')}\n----`); assert.ok(p.html.replace(/<[^>]+>/g, '').length < 1000); }
  assert.match(posts[1].html, /not what was changed in it/);
  assert.match(posts[2].html, /can replace the code/);
});

test('a name with its own brackets keeps only the part after it', () => {
  assert.equal(whoIs('Save (Solend) (Lending)').part, 'Lending');
  assert.equal(whoIs('Kamino (kLend)').part, 'kLend');
});
