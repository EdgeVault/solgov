import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { heldSay, moneyBehindKeys, programAmounts, totalFrom, totalValue, usd, worthSay, type ProgramAmount } from '../src/utils/money-words';
import { holderWords, withA } from '../src/utils/event-words';
import { resolveName } from '../src/llm-tools';

const at = '2026-12-29T18:00:00Z';
const amount = (n: number, over: Partial<ProgramAmount> = {}): ProgramAmount => ({ usd: n, how: 'read', readAt: at, ...over });
const multi = (address: string) => ({ key: { address: `${address}Vault`, multisig: address, wallet: false } });
const wallet = (address: string) => ({ key: { address, multisig: null, wallet: true } });

test('amounts are written as on the site', () => {
  assert.deepEqual([12, 999.6, 165_400, 999_600, 5_240_000, 999_960_000, 8_430_000_000].map(usd), ['$12', '$1K', '$165K', '$1M', '$5.2M', '$1B', '$8.43B']);
});

test('an amount more than three days old is left out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'money-'));
  fs.writeFileSync(path.join(dir, 'program-money.json'), JSON.stringify({ programs: { old: amount(5e6, { readAt: '2026-12-20T00:00:00Z' }), new: amount(5e6) } }));
  assert.deepEqual(Object.keys(programAmounts(dir, Date.parse('2026-12-30T08:00:00Z'))), ['new']);
  assert.deepEqual(programAmounts(path.join(dir, 'missing')), {});
  fs.rmSync(dir, { recursive: true });
});

test('a total adds what DefiLlama lists and is null when it lists none', () => {
  assert.equal(totalFrom({ 'kamino-lend': 10, 'kamino-liquidity': 5, other: 9 }, 'Kamino'), 15);
  assert.equal(totalFrom({ other: 9 }, 'Kamino'), null);
  assert.equal(totalFrom({ other: 9 }, 'No such protocol'), null);
});

test('the last list is used when the API does not answer and dropped after a day', async () => {
  const real = globalThis.fetch, now = Date.parse('2026-12-30T08:00:00Z'), hour = 3_600_000;
  let calls = 0, up = false;
  globalThis.fetch = (async () => { calls++; if (!up) throw new Error('down'); return new Response(JSON.stringify({ at: '2026-12-30T08:00:00Z', tvl: { 'raydium-amm': 5e6 } })); }) as any;
  try {
    assert.equal(await totalValue('Raydium', now), null);
    up = true;
    assert.equal(await totalValue('Raydium', now), 5e6);
    assert.equal(await totalValue('Raydium', now + 60_000), 5e6);
    assert.equal(calls, 2);
    up = false;
    assert.equal(await totalValue('Raydium', now + hour), 5e6);
    assert.equal(await totalValue('Raydium', now + 25 * hour), null);
    assert.equal(await totalValue('No such protocol', now), null);
  } finally { globalThis.fetch = real; }
});

test('an alert says what is in a program only when it was counted there', () => {
  assert.equal(heldSay('p', { p: amount(855.9e6, { how: 'llama' }) }), 'holds $855.9M, which DefiLlama counted on 29 December 2026');
  assert.equal(heldSay('p', { p: amount(75) }), 'holds $75, which solgov counted on 29 December 2026');
  assert.equal(heldSay('p', { p: amount(0, { how: 'none' }) }), 'holds no money itself');
  assert.equal(heldSay('p', { p: amount(0) }), 'had no money in it when solgov counted on 29 December 2026');
  assert.equal(heldSay('p', {}), null);
  assert.equal(worthSay('Raydium', 668e6), 'DefiLlama puts the total value of Raydium at $668M');
  assert.equal(worthSay('Raydium', null), null);
  assert.equal(worthSay('Drift', 78e6), null);
});

const entry = {
  name: 'Example',
  programs: [{ name: 'Lending', id: 'a' }, { name: 'Vaults', id: 'b' }, { name: 'Prices', id: 'c' }, { name: 'Fixed', id: 'd', authority: 'IMMUTABLE' }],
  governanceRoles: [{ role: 'Main (every program)', address: 'M1', threshold: '3/5', timelock: 'None' }],
};
const amounts = { a: amount(4e6, multi('M1')), b: amount(1e6, multi('M1')), c: amount(0, { how: 'none', ...wallet('Wa11etAddress') }) };

test('programs are grouped under the key that can replace them, with the approvals read live', () => {
  const said = moneyBehindKeys(entry, amounts, () => ({ need: 4, of: 5, wait: '8h' }))!;
  assert.match(said, /<b>\$5M<\/b> · Main, 4 of 5 with an 8h wait\nIn Lending \(\$4M\) and Vaults \(\$1M\)/);
  assert.match(said, /<b>No money<\/b> · One ordinary wallet \(Wa11et\.\.\.\)\nNo money was found in Prices/);
  assert.match(said, /counted on 29 December 2026\.$/);
  assert.match(moneyBehindKeys(entry, amounts, () => null)!, /Main, 3 of 5 with no wait/);
});

test('nothing is said when there is a gap or only one key', () => {
  assert.equal(moneyBehindKeys(entry, { a: amounts.a, b: amounts.b }, () => null), null);
  assert.equal(moneyBehindKeys({ ...entry, governanceRoles: [] }, amounts, () => null), null);
  assert.equal(moneyBehindKeys({ ...entry, programs: entry.programs.slice(0, 2) }, amounts, () => null), null);
  assert.equal(moneyBehindKeys(null, amounts, () => null), null);
});

test('waiting times take the right article', () => {
  assert.deepEqual(['8h', '11h', '18h', '24h', '1h', '80h', '180h', '10min'].map(withA), ['an 8h', 'an 11h', 'an 18h', 'a 24h', 'a 1h', 'an 80h', 'a 180h', 'a 10min']);
});

test('keys that are not a multisig are named', () => {
  assert.equal(holderWords('GoFoFfEDgALWRTw5dSY3VZQSwbFpvBEhDv1sFAWzYpbf', 'Chainlink CCIP').who, "Chainlink CCIP's own signer groups");
  assert.equal(holderWords('DHyAcRbF... (not a vault of any multisig solgov tracks)', 'Wormhole').who, "Wormhole's guardians");
});

test('a name written in full wins over a row that only shares part of it', () => {
  assert.equal(resolveName(['Onre Finance (treasury)', 'Onre Finance'], 'onre finance'), 'Onre Finance');
  assert.equal(resolveName(['Onre Finance (treasury)', 'Onre Finance'], 'Onre Finance (treasury)'), 'Onre Finance (treasury)');
});
