import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { API_DOWN, message, step } from '../src/stale-watch';
import type { Surface } from '../src/stale-watch';

const T0 = Date.parse('2026-12-28T12:00:00Z'), MIN = 60_000, HOUR = 60 * MIN;
const iso = (t: number) => new Date(t).toISOString();
const surface = (name: string, stale: boolean, more: Partial<Surface> = {}): Surface => ({ name, stale, expectedHours: 6, stampAt: iso(T0 - 9 * HOUR), ...more });
const bad = [surface('programDeploys', true), surface('exposure', false)];
const good = bad.map(s => ({ ...s, stale: false }));

test('a problem is reported on the second check, once, then again a day later', () => {
  const a = step({}, bad, T0);
  assert.deepEqual(a.tell, []);
  const b = step(a.next, bad, T0 + 15 * MIN);
  assert.deepEqual(b.tell, ['programDeploys']);
  b.next.programDeploys.toldAt = iso(T0 + 15 * MIN);
  assert.deepEqual(step(b.next, bad, T0 + 30 * MIN).tell, []);
  assert.deepEqual(step(b.next, bad, T0 + 24 * HOUR + 15 * MIN).tell, ['programDeploys']);
});

test('one that was never delivered is tried again', () => {
  const b = step(step({}, bad, T0).next, bad, T0 + 15 * MIN);
  assert.deepEqual(step(b.next, bad, T0 + 30 * MIN).tell, ['programDeploys']);
});

test('recovery is only mentioned for something that was reported', () => {
  const quiet = step({}, bad, T0).next;
  assert.deepEqual(step(quiet, good, T0 + 15 * MIN), { next: {}, tell: [], back: [] });
  const told = { programDeploys: { firstSeen: iso(T0), toldAt: iso(T0) } };
  assert.deepEqual(step(told, good, T0 + HOUR).back, ['programDeploys']);
});

test('data problems are neither repeated nor called fixed while the API is down', () => {
  const told = { programDeploys: { firstSeen: iso(T0), toldAt: iso(T0) } };
  const a = step(told, null, T0 + 48 * HOUR);
  assert.deepEqual([a.tell, a.back], [[], []]);
  const b = step(a.next, null, T0 + 48 * HOUR + 15 * MIN);
  assert.deepEqual([b.tell, b.back], [[API_DOWN], []]);
  b.next[API_DOWN].toldAt = iso(T0 + 49 * HOUR);
  assert.deepEqual(step(b.next, good, T0 + 50 * HOUR).back.sort(), [API_DOWN, 'programDeploys'].sort());
});

test('the message says what stopped, for how long and the limit', () => {
  const list = [bad[0], surface('listener', true, { expectedHours: 0.5, stampAt: iso(T0 - 40 * MIN) }), surface('monitorState', true, { expectedHours: 3, stampAt: iso(T0 - 4 * HOUR), oldestEntry: 'A & B' }), surface('issuers', true, { stampAt: null })];
  const text = message(list.map(s => s.name), [], list, {}, T0);
  assert.match(text, /Program code updates<\/b> last updated 9 hours ago and the limit is 6 hours/);
  assert.match(text, /live listener<\/b> was last connected 40 minutes ago/);
  assert.match(text, /last updated 4 hours ago for A &amp; B and the limit is 3 hours/);
  assert.match(text, /Money from outside<\/b> has no readable data at all/);
  assert.equal(message([], ['programDeploys'], good, {}, T0), '<b>Working again</b>\n\n• <b>Program code updates</b>');
});
