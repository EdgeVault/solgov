import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import type { MultisigSnapshot } from '../src/detectors/multisig-config';
import { cardSvg } from '../src/utils/broadcast-card';
import { changePost, multisigSay, notePost, programPost, scanPost, scanSay, whoIs } from '../src/utils/broadcast-text';
import { sendPost } from '../src/utils/broadcast';
import { addMove } from '../src/utils/key-move-posts';
import { upgradeKeyChanged, upgradeKeyUnexpected } from '../src/utils/event-labels';
import { alreadyReported } from '../src/utils/scan-merge';

const at = new Date('2026-12-23T14:19:27Z');
const ms = (threshold: number, keys: string[]): MultisigSnapshot => ({ threshold, memberCount: keys.length, voterCount: keys.length, voterKeys: keys, timeLock: 0, configAuthority: 'autonomous', memberKeys: keys });
const key = '7qipzLR9j1JcvdxE1XJEFgvoyFmgBpgw5hMdHBMPcJtM';

async function withTelegram(answers: { status: number; body?: any }[], run: () => Promise<string>) {
  const real = globalThis.fetch, log = console.error, token = process.env.TELEGRAM_BOT_TOKEN;
  const calls: { method: string; body: any }[] = [];
  process.env.TELEGRAM_BOT_TOKEN = 'test';
  (globalThis as any).fetch = async (url: string, init: any) => {
    calls.push({ method: url.split('/').pop()!, body: init.body });
    const a = answers[calls.length - 1];
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status });
  };
  console.error = () => {};
  try { return { how: await run(), calls }; } finally {
    globalThis.fetch = real; console.error = log;
    if (token === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = token;
  }
}
const message = () => ({ html: 'hello', markup: { inline_keyboard: [[{ text: 'My alerts', callback_data: 'cmd:mysubs' }]] }, photo: Buffer.from('png') as Buffer | string | null });

test('the picture is uploaded once and then sent by its id', async () => {
  const m = message(), ok = { status: 200, body: { result: { photo: [{ file_id: 'small' }, { file_id: 'large' }] } } };
  const { calls } = await withTelegram([ok, ok], async () => { await sendPost({ chat_id: 1 }, m, 't'); return sendPost({ chat_id: 2 }, m, 't'); });
  assert.equal(typeof calls[0].body.get('photo'), 'object');
  assert.equal(calls[1].body.get('photo'), 'large');
  assert.equal(calls[1].body.get('chat_id'), '2');
  assert.match(String(calls[1].body.get('reply_markup')), /cmd:mysubs/);
});

test('someone who blocked the bot is not tried again as text, and a refused picture is', async () => {
  const blocked = await withTelegram([{ status: 403 }], () => sendPost({ chat_id: 1 }, message(), 't'));
  assert.deepEqual([blocked.how, blocked.calls.length], ['failed', 1]);
  const refused = await withTelegram([{ status: 400 }, { status: 200 }], () => sendPost({ chat_id: 1 }, message(), 't'));
  assert.deepEqual([refused.how, refused.calls.map(c => c.method)], ['text', ['sendPhoto', 'sendMessage']]);
});

test('a busy answer is followed by one more try with the picture', async () => {
  const r = await withTelegram([{ status: 429, body: { parameters: { retry_after: 0.01 } } }, { status: 200 }], () => sendPost({ chat_id: 1 }, message(), 't'));
  assert.deepEqual([r.how, r.calls.length], ['picture', 2]);
});

test('a multisig someone asked to track never takes a protocol page or logo from the name they typed', () => {
  const w = whoIs('Tracked: Kamino (7qip...cJtM)');
  assert.deepEqual([w.name, w.part, w.slug, w.logo], ['Kamino', '7qip...cJtM', null, null]);
  assert.equal(whoIs('Tracked: multisig (7qip...cJtM)').name, 'Your multisig');
  const p = changePost({ label: 'Tracked: Kamino (7qip...cJtM)', address: key, before: ms(2, ['a', 'b', 'c']), after: ms(1, ['a', 'b', 'c']), at });
  assert.deepEqual(p.buttons.map(b => b.text), ['Multisig on Solscan']);
  assert.equal(p.card.sub, 'Multisig 7qip...cJtM');
});

test('lines from the scan become sentences', () => {
  assert.deepEqual(scanSay('🔄 kLend upgraded: 2026-12-20 10:00 GMT'), ['The code of kLend was updated at 2026-12-20 10:00 GMT']);
  assert.deepEqual(scanSay(upgradeKeyChanged('kLend', key, 'IMMUTABLE')), ['The code of kLend can no longer be changed by anyone']);
  assert.deepEqual(scanSay(upgradeKeyChanged('kLend', key, 'Examp1eKxxxxxxxx'), 'Kamino', k => (k === 'Examp1eK' ? 'Kamino vault (5 of 10 signers, 12h timelock)' : null)), ["The code of kLend is now controlled by Kamino's own 5 of 10 multisig"]);
  assert.deepEqual(scanSay('🚨 [CRITICAL] Signer used a cross-chain bridge\nSigner interacted with X\nSigner: abc...\n📅 2026-12-20'), ['Signer used a cross-chain bridge', 'Signer interacted with X', 'Signer: abc...', '2026-12-20']);
});

test('one post holds everything a scan found', () => {
  const change = { label: 'x', address: key, before: ms(3, ['a', 'b', 'c']), after: ms(2, ['a', 'b', 'c']), at };
  const p = scanPost({ label: 'x', change, lines: ['🔄 A & B upgraded: today'], at })!;
  assert.match(p.html, /Approvals needed went from 3 to 2/);
  assert.match(p.html, /The code of A &amp; B was updated at today/);
  assert.equal(scanPost({ label: 'x', lines: [], at }), null);
  assert.match(scanPost({ label: 'x', lines: ['🔄 A upgraded: today', '🔄 B upgraded: today'], at })!.html, /<b>The code of A was updated at today\.<\/b>[^]*The code of B was updated at today/);
});

test('what the listener already sent is not sent again by the scan', () => {
  const programs = [{ name: 'kLend', id: 'K' }];
  for (const l of ['🔄 kLend upgraded: x', upgradeKeyChanged('kLend', key, key), upgradeKeyUnexpected('kLend', key, key)]) {
    assert.equal(alreadyReported(l, programs, new Set(['K'])), true);
    assert.equal(alreadyReported(l, programs, new Set()), false);
  }
  assert.equal(alreadyReported('Threshold: 3 → 2', programs, new Set(['K'])), false);
});

test('a code update says who controls the code', () => {
  const base = { label: 'Kamino (kLend)', programId: key, held: 'holds $856M, which DefiLlama counted on 29 December 2026', worth: null, at };
  assert.match(programPost({ ...base, holder: 'Kamino vault (5 of 10 signers, 12h timelock)' }).html, /The code of Kamino's lending program was updated[^]*holds \$856M, which DefiLlama counted on 29 December 2026\nIts code is controlled by Kamino's own 5 of 10 multisig with a 12h timelock/);
  assert.match(programPost({ ...base, holder: '7f11oe7N... (one ordinary wallet, not a multisig vault)' }).html, /controlled by one ordinary wallet \(7f11oe\.\.\.\)/);
});

test('programs that move to the same key are told together', () => {
  const move = (id: string, name: string, from: string | null) => ({ protocol: 'x', to: key, holder: 'x vault (2 of 3 signers, no timelock)', from, severity: 'HIGH' as const, programs: [{ id, name, held: null }], already: 4 });
  const both = addMove(addMove(undefined, move('A', 'Main', 'old'), at.toISOString()), move('B', 'Settings', 'old'), at.toISOString());
  assert.deepEqual([both.programs.map(p => p.name), both.from], [['Main', 'Settings'], 'old']);
  assert.equal(addMove(both, move('C', 'Third', 'another'), at.toISOString()).from, null);
});

test('multisig events have a plain sentence', () => {
  assert.equal(multisigSay('EXECUTE_VAULT_TRANSACTION', 'x'), 'A transaction was sent from this multisig');
  assert.equal(multisigSay('APPROVE_TRANSACTION', 'x'), 'A signer approved a proposal on this multisig');
  assert.equal(multisigSay('SOMETHING_ELSE', 'something else'), 'Something else');
});

test('a person can only be sent a post that also draws', () => {
  assert.match(cardSvg(notePost({ label: 'x', sub: 'DAO', say: 'A new proposal', at }).card), /A new proposal/);
});

test('every private alert goes through the shared sender', () => {
  for (const f of ['solgov-listener', 'solgov-monitor', 'solgov-api', 'fetch-yieldbay-health']) {
    const src = fs.readFileSync(`${__dirname}/../src/${f}.ts`, 'utf-8');
    assert.match(src, /sendToFollowers\(/);
    assert.doesNotMatch(src, /Your subscription|subscription\.chatId/);
  }
});
