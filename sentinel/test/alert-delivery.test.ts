import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { postTelegram } from '../src/utils/telegram-post';
import { followableName } from '../src/utils/followable';
import { deliver } from '../src/webhook-registry';

async function withFetch(answers: (number | 'drop')[], run: () => Promise<boolean>): Promise<{ ok: boolean; calls: number }> {
  const real = globalThis.fetch; const log = console.error;
  let calls = 0;
  (globalThis as any).fetch = async () => {
    const a = answers[calls++];
    if (a === 'drop') throw new Error('no response');
    return new Response(a === 200 ? '{}' : '{"parameters":{"retry_after":0}}', { status: a });
  };
  console.error = () => {};
  try { return { ok: await run(), calls }; } finally { globalThis.fetch = real; console.error = log; }
}

test('an alert is sent again after no response, 429 or 5xx', async () => {
  assert.deepEqual(await withFetch(['drop', 502, 429, 200], () => postTelegram({}, 't', [0, 0, 0])), { ok: true, calls: 4 });
});
test('a refused alert is not repeated', async () => {
  assert.deepEqual(await withFetch([403, 200], () => postTelegram({}, 't', [0, 0, 0])), { ok: false, calls: 1 });
});
test('sending stops after the last retry', async () => {
  assert.deepEqual(await withFetch([500, 500, 200], () => postTelegram({}, 't', [0])), { ok: false, calls: 2 });
});

test('a webhook delivery is repeated only when the failure can clear by itself', async () => {
  const sub: any = { id: 's', url: 'https://1.1.1.1/hook', secret: 'x' };
  assert.deepEqual(await withFetch([503, 'drop', 200], () => deliver(sub, '{}', 'e', [0, 0])), { ok: true, calls: 3 });
  assert.deepEqual(await withFetch([404, 200], () => deliver(sub, '{}', 'e', [0, 0])), { ok: false, calls: 1 });
  assert.deepEqual(await withFetch([500, 500, 500, 200], () => deliver(sub, '{}', 'e', [0, 0])), { ok: false, calls: 3 });
});

test('a subscription is stored under a name alerts carry, and anything else is refused', () => {
  const state = { Kamino: { address: 'a' }, Drift: { address: 'b' }, _meta: {} };
  const programs = [{ name: 'Marginfi (Lending V2)', programId: 'MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA' }];
  assert.equal(followableName('kamino', state, programs), 'Kamino');
  assert.equal(followableName('velocity', state, programs), 'Drift');
  assert.equal(followableName('marginfi', state, programs), 'Project 0');
  assert.equal(followableName('Marginfi (Lending V2)', state, programs), 'Marginfi (Lending V2)');
  assert.equal(followableName('zzzz not a protocol', state, programs), null);
});
