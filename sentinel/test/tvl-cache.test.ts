import test from 'node:test';
import assert from 'node:assert';
import { compactTvl } from '../src/tvl-cache';

test('keeps the Solana share only', () => {
  const r = compactTvl([
    { slug: 'both', tvl: 500, chainTvls: { Solana: 120.4, Ethereum: 379.6 } },
    { slug: 'elsewhere', tvl: 900, chainTvls: { Ethereum: 900 } },
    { slug: 'no-split', tvl: 70 },
    { slug: 'empty', tvl: 0, chainTvls: { Solana: 0 } },
    { tvl: 5 },
  ], { protocols: [{ name: 'A', slug: 'a', displayName: 'A', total24h: 10.6 }, { name: 'B', total24h: null }] }, '2026-12-17T00:00:00Z');
  assert.deepEqual(r.tvl, { both: 120, 'no-split': 70 });
  assert.deepEqual(r.dex, [{ name: 'A', slug: 'a', displayName: 'A', total24h: 11 }]);
});

test('survives an answer that is not a list', () => {
  assert.deepEqual(compactTvl({ message: 'down' }, null, 'x'), { at: 'x', tvl: {}, dex: [] });
});
