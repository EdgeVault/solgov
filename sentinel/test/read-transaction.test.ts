import test from 'node:test';
import assert from 'node:assert/strict';
import { withKeys } from '../src/utils/rpc-read';

const SYSTEM = '11111111111111111111111111111111';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

test('a version 1 transaction keeps its version and gets real keys', () => {
  const tx = withKeys({
    version: 1, slot: 5, blockTime: 9,
    transaction: { signatures: ['s'], message: {
      recentBlockhash: 'b', transactionConfig: {},
      accountKeys: [{ pubkey: TOKEN, signer: true, writable: true, source: 'transaction' }],
      instructions: [{ programId: SYSTEM, accounts: [TOKEN], data: 'x' }, { programId: TOKEN, program: 'spl-token', parsed: { type: 't' } }],
    } },
    meta: { err: null, innerInstructions: [{ index: 0, instructions: [{ programId: TOKEN, accounts: [], data: '' }] }], loadedAddresses: { readonly: [SYSTEM], writable: [] } },
  });
  assert.equal(tx.version as unknown, 1);
  assert.equal(tx.transaction.message.accountKeys[0].pubkey.toBase58(), TOKEN);
  assert.equal(tx.transaction.message.instructions[0].programId.toBase58(), SYSTEM);
  assert.equal((tx.transaction.message.instructions[0] as any).accounts[0].toBase58(), TOKEN);
  assert.equal(tx.meta!.innerInstructions![0].instructions[0].programId.toBase58(), TOKEN);
  assert.equal(tx.meta!.loadedAddresses!.readonly[0].toBase58(), SYSTEM);
});

test('a transaction without details still reads', () => {
  const tx = withKeys({ transaction: { message: { accountKeys: [], instructions: [] } }, meta: null });
  assert.equal(tx.meta, null);
});
