import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffLimits, limitSeverity, limitText, type SpendingLimitRow, type SpendingLimitSnapshot } from '../src/spending-limits';

const limit = (address: string, over: Partial<SpendingLimitRow> = {}): SpendingLimitRow => ({
  address, protocol: 'Orca', multisigName: 'Orca', multisig: 'M1', vaultIndex: 0, mint: 'mint', symbol: 'USDC', amount: 49, remaining: 49,
  period: 'monthly', wallets: ['w'], destinations: ['d'], text: 'one wallet can send', ...over,
});
const snap = (limits: SpendingLimitRow[], read = ['M1']): SpendingLimitSnapshot => ({ scannedAt: '', complete: true, read, failed: [], limits });

test('a limit is HIGH when it is large, or can pay any address and is not small', () => {
  assert.equal(limitSeverity(limit('a')), 'MONITOR');
  assert.equal(limitSeverity(limit('a', { amount: 10_000 })), 'HIGH');
  assert.equal(limitSeverity(limit('a', { amount: 5_000, destinations: [] })), 'HIGH');
  assert.equal(limitSeverity(limit('a', { amount: 5_000 })), 'MONITOR');
  assert.equal(limitSeverity(limit('a', { symbol: 'SOL', amount: 0.5, destinations: [] })), 'MONITOR');
  assert.equal(limitSeverity(limit('a', { symbol: null, amount: 10_000, destinations: [] })), 'HIGH');
  assert.equal(limitSeverity(limit('a', { symbol: null, amount: null })), 'MONITOR');
});

test('added and removed limits are each reported once, and use of a limit is not a change', () => {
  assert.deepEqual(diffLimits(snap([limit('a')]), snap([limit('a', { remaining: 0 })])), []);
  assert.deepEqual(diffLimits(snap([limit('a')]), snap([limit('b', { amount: 20_000 })])).map(c => [c.type, c.severity]), [['SpendingLimitAdded', 'HIGH'], ['SpendingLimitRemoved', 'MONITOR']]);
});

test('the first run, a failed read and a newly tracked multisig report nothing', () => {
  assert.deepEqual(diffLimits(null, snap([limit('a')])), []);
  assert.deepEqual(diffLimits(snap([limit('a')]), snap([], [])), []);
  assert.deepEqual(diffLimits(snap([], ['M2']), snap([limit('a')], ['M1', 'M2'])), []);
});

test('a limit reads as one plain sentence', () => {
  assert.equal(limitText(limit('a', { amount: 10_000, wallets: ['x', 'y', 'z'], destinations: [] })), '3 wallets can send up to 10,000 USDC a month to any address without the usual approvals');
  assert.equal(limitText(limit('a', { symbol: 'SOL', amount: 0.5, remaining: 0.5, period: 'one-time' })), 'one wallet can send up to 0.5 SOL in total to one set address without the usual approvals');
  assert.equal(limitText(limit('a', { amount: 120_000, remaining: 2_117.742656, period: 'one-time' })), 'one wallet can send up to 120,000 USDC in total (2,117.74 left) to one set address without the usual approvals');
});
