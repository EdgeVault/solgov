// The short facts from the teams' documents (src/data/facts.ts).

import test from 'node:test';
import assert from 'node:assert';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());
const { FACTS } = await vite.ssrLoadModule('/src/data/facts.ts');
const { PROTOCOLS } = await vite.ssrLoadModule('/src/data/protocols.ts');

test('every protocol has an entry and there are no others', () => {
  assert.deepEqual(Object.keys(FACTS).sort(), PROTOCOLS.map((p) => p.name).sort());
});

test('every fact that was found has a source to link to', () => {
  for (const p of PROTOCOLS) {
    const f = FACTS[p.name];
    for (const x of [f.audits, f.bounty, f.prices]) {
      if (!x || x === 'unread') continue;
      assert.match(x.src ?? p.publicDocs?.source ?? '', /^https:\/\//, p.name);
    }
  }
});

test('a bounty has an amount or a label and an audit names a firm', () => {
  for (const [name, f] of Object.entries(FACTS)) {
    if (f.bounty && f.bounty !== 'unread') assert.ok(f.bounty.usd || f.bounty.label || (f.bounty.elsewhere && f.bounty.say), name);
    if (f.audits && f.audits !== 'unread') assert.ok((f.audits.by.length || f.audits.say) && new Set(f.audits.by).size === f.audits.by.length, name);
  }
});
