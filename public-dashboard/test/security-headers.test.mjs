import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contentPolicy, inlineHashes } from '../scripts/security-headers.mjs';

test('every inline script gets a hash, whatever its line endings, and loaded scripts do not', () => {
  const unix = '<script>\nfoo()\n</script><script type="module" src="/a.js"></script>';
  assert.equal(inlineHashes(unix).length, 1);
  assert.deepEqual(inlineHashes(unix), inlineHashes(unix.replace(/\n/g, '\r\n')));
  assert.ok(contentPolicy(inlineHashes(unix)).includes(inlineHashes(unix)[0]));
});

test('security.txt has not run out', () => {
  const txt = readFileSync(new URL('../public/.well-known/security.txt', import.meta.url), 'utf-8');
  assert.ok(Date.parse(/^Expires: (.+)$/m.exec(txt)[1]) > Date.now(), 'move the Expires date forward');
});
