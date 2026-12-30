import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import { isWallet } from '../src/admin-watch';
import { describeHolder } from '../src/detectors/holder';
import { holderWords, keyMove, moveSay } from '../src/utils/event-words';
import { signedQuantum } from '../src/utils/quantum-keys';
import { withKeys } from '../src/utils/rpc-read';

// A real code update on Solana's test network, signed only by an ML-DSA-44 key.
const tx = withKeys(JSON.parse(fs.readFileSync(`${__dirname}/fixtures/quantum-upgrade.json`, 'utf-8')));
const KEY = '9NeXGhoZX7Co46FxiovLzDTpD2PG3mL8uk5nCdpEzASy';

test('a quantum-resistant key is known by the signature it made', () => {
  assert.equal(tx.version as unknown, 2);
  assert.equal(signedQuantum(tx, KEY), true);
  assert.equal(isWallet(KEY), false);                                                     // which is why it needs a check of its own
  assert.equal(signedQuantum(tx, 'C3YcEkNKDCLnAEYCwiMsdZFKKn9yY975AHPFoyzv2RNv'), false); // the program, which signed nothing
  const ordinary = { transaction: { signatures: ['5'.repeat(88)], message: { accountKeys: [{ pubkey: KEY, signer: true }] } } };
  assert.equal(signedQuantum(ordinary, KEY), false);
  assert.equal(signedQuantum(null, KEY), false);
  // The same signature under another address isn't that address's signature.
  const other = structuredClone({ transaction: { signatures: tx.transaction.signatures, message: { accountKeys: [{ pubkey: '49LPBAgcyT3RKT5wLeS7qeFQHoC2wG8sQyWczciN94Co', signer: true }] } } });
  assert.equal(signedQuantum(other, '49LPBAgcyT3RKT5wLeS7qeFQHoC2wG8sQyWczciN94Co'), false);
});

test('it is still told as one wallet', () => {
  const text = describeHolder({ kind: 'untracked', address: KEY, quantum: true });
  assert.equal(holderWords(text, 'Kamino').who, 'one wallet with a quantum-resistant key (9NeXGh...)');
  const move = keyMove({ protocol: 'Kamino (kLend)', type: 'AuthorityChange', timestamp: '2026-12-30T00:00:00Z', detail: `Who can upgrade it: Kamino vault (5 of 10 signers, 24h timelock) → ${text}` } as any)!;
  assert.equal(moveSay(move), 'The code of kLend is now controlled by one wallet with a quantum-resistant key (9NeXGh...)');
});
