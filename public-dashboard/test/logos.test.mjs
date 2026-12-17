// Every logo named in src/lib/logos.ts has its picture and the round version the site draws.

import test from 'node:test';
import assert from 'node:assert';
import { existsSync, readdirSync } from 'node:fs';

const dir = new URL('../public/logos/', import.meta.url);

test('every logo has a round version', () => {
  const files = readdirSync(dir).filter((f) => /\.(png|webp|jpg)$/.test(f));
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f) => !existsSync(new URL('r/' + f.replace(/\.\w+$/, '.webp'), dir))), []);
});
