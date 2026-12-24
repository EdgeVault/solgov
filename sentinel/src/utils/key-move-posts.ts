// Posts about control of a program's code moving to another key. Teams often move several programs at once,
// so moves to the same key are held for a moment and told in one post.

import * as path from 'path';
import type { Severity } from '../detectors/multisig-config';
import { broadcast } from './broadcast';
import { keyPost, type KeyMoved } from './broadcast-text';
import { sendToFollowers } from './follower-alerts';
import { readJsonStrict, writeJsonAtomic } from './json-file';

const STILL_MS = 45_000, LONGEST_MS = 3 * 60_000;
const FILE = path.join(__dirname, '..', '..', 'data', 'key-moves-waiting.json');

export interface WaitingMove extends Omit<KeyMoved, 'at'> { severity: Severity; first: string; last: string }
const waiting = new Map<string, WaitingMove>();
const timers = new Map<string, NodeJS.Timeout>();
const keyOf = (m: { protocol: string; to: string }) => `${m.protocol}|${m.to}`;

// Kept on disk so a restart in the middle doesn't lose the post.
const save = () => { try { writeJsonAtomic(FILE, Object.fromEntries(waiting)); } catch (e: any) { console.error('[PUBLIC] waiting key moves not saved:', e?.message); } };

/** One more program that moved to the same key. The earlier holder is only named when it was the same for all of them. */
export function addMove(sofar: WaitingMove | undefined, next: Omit<WaitingMove, 'first' | 'last'>, at: string): WaitingMove {
  if (!sofar) return { ...next, first: at, last: at };
  const programs = [...sofar.programs, ...next.programs.filter(p => !sofar.programs.some(q => q.id === p.id))];
  return { ...sofar, programs, from: sofar.from === next.from ? sofar.from : null, severity: sofar.severity === 'CRITICAL' ? 'CRITICAL' : next.severity, already: Math.min(sofar.already, next.already), last: at };
}

async function send(key: string): Promise<void> {
  const m = waiting.get(key);
  timers.delete(key);
  if (!m) return;
  waiting.delete(key);
  save();
  const post = keyPost({ ...m, at: new Date(m.first) });
  await broadcast(post);
  await sendToFollowers({ protocol: m.protocol, severity: m.severity, type: 'AuthorityChange' }, post);
}

function schedule(m: WaitingMove): void {
  const key = keyOf(m), old = timers.get(key);
  if (old) clearTimeout(old);
  const due = Math.min(Date.parse(m.last) + STILL_MS, Date.parse(m.first) + LONGEST_MS);
  timers.set(key, setTimeout(() => { send(key).catch(e => console.error('[PUBLIC] key move post failed:', e?.message)); }, Math.max(0, due - Date.now())));
}

export function queueKeyMove(next: Omit<WaitingMove, 'first' | 'last'>, at = new Date()): void {
  const m = addMove(waiting.get(keyOf(next)), next, at.toISOString());
  waiting.set(keyOf(m), m);
  save();
  schedule(m);
}

/** Called once when the listener starts. */
export function resumeKeyMoves(): void {
  try {
    for (const m of Object.values(readJsonStrict<Record<string, WaitingMove>>(FILE, {}))) { waiting.set(keyOf(m), m); schedule(m); }
  } catch (e: any) { console.error('[PUBLIC] waiting key moves not read:', e?.message); }
}
