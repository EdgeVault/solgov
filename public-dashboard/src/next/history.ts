// Rebuilds a multisig's past settings from its recorded changes. It starts from the settings read today
// and undoes one change at a time, newest first. Each record says what it changed from and to, so every
// step is checked: when a record does not match the settings being undone, the rebuild stops there
// instead of guessing.

import { formatTimelock } from '../lib/time';
import { joined } from './fmt';

export interface HistoryState {
  from: string | null;        // null: before the earliest recorded change
  to: string | null;          // null: now
  threshold: number;
  voters: number | null;      // null: the record does not say how many members could vote
  members: number;
  timelockSeconds: number | null; // null: this multisig version has no timelock
  cause: string | null;       // what changed from the state before
}

export interface RawChange { timestamp?: string; date: string; type: string; detail: string; multisig?: string }

export interface Settings { threshold: number; voters: number; members: number; timelockSeconds: number | null; allMembersVote: boolean }

// From this date every change to the voting members is logged as its own event. Before it, a signer
// change does not say whether that signer could vote.
const VOTERS_LOGGED_FROM = '2026-09-26';
// Events from one transaction are logged within seconds of each other.
const SAME_CHANGE_MS = 20_000;
// Settings that lasted less than this are steps of one change, e.g. ten signer edits in half an hour.
const BRIEF_MS = 6 * 3600_000;

const at = (e: RawChange) => e.timestamp || e.date;

export function parseDuration(s: string): number | null {
  const t = s.trim().toLowerCase();
  if (t === 'none' || t === '0') return 0;
  const unit: Record<string, number> = { d: 86400, h: 3600, min: 60, m: 60, s: 1 };
  let total = 0, rest = t;
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(d|h|min|m|s)(?![a-z])/g)) { total += +m[1] * unit[m[2]]; rest = rest.replace(m[0], ''); }
  return rest.trim() === '' && total >= 0 && /\d/.test(t) ? total : null;
}

const pair = (re: RegExp, s: string) => { const m = re.exec(s); return m ? [+m[1], +m[2]] as const : null; };

type Step = { time: string; events: RawChange[] };

function steps(events: RawChange[], multisig: string): Step[] {
  const mine = events.filter(e => e.multisig === multisig).sort((a, b) => at(b).localeCompare(at(a)));
  const out: Step[] = [];
  for (const e of mine) {
    const last = out[out.length - 1];
    if (last && Math.abs(Date.parse(last.time) - Date.parse(at(e))) <= SAME_CHANGE_MS) { last.events.push(e); if (at(e) < last.time) last.time = at(e); }
    else out.push({ time: at(e), events: [e] });
  }
  return out;
}

export function rebuildStates(now: Settings, events: RawChange[], multisig: string): HistoryState[] {
  const cur = { threshold: now.threshold, voters: now.voters as number | null, members: now.members, timelockSeconds: now.timelockSeconds };
  const states: HistoryState[] = [];
  let to: string | null = null;

  for (const step of steps(events, multisig)) {
    const before = { ...cur };
    let changed = false, ok = true, membersMoved = false, votersLogged = false;
    for (const e of step.events) {
      const members = pair(/(?:Total signers|Members):\s*(\d+)\s*→\s*(\d+)/, e.detail);
      const voters = pair(/Members (?:who can vote on proposals|with vote permission):\s*(\d+)\s*→\s*(\d+)/, e.detail);
      const threshold = pair(/Threshold:\s*(\d+)\s*→\s*(\d+)/, e.detail);
      const tl = /Timelock:\s*(.+?)\s*→\s*(.+?)\s*$/.exec(e.detail);
      if (members) {
        if (members[1] !== cur.members) { ok = false; break; }
        if (members[0] !== members[1]) { before.members = members[0]; membersMoved = changed = true; }
      } else if (voters) {
        votersLogged = true;
        if (cur.voters !== null && voters[1] !== cur.voters) { ok = false; break; }
        before.voters = voters[0]; changed = true;
      } else if (threshold) {
        if (threshold[1] !== cur.threshold) { ok = false; break; }
        before.threshold = threshold[0]; changed = true;
      } else if (tl) {
        const a = parseDuration(tl[1]), b = parseDuration(tl[2]);
        if (a === null || b !== cur.timelockSeconds) { ok = false; break; }
        before.timelockSeconds = a; changed = true;
      } else continue;
    }
    if (!ok) break;
    if (!changed) continue;
    if (membersMoved && !votersLogged) {
      if (now.allMembersVote && at(step.events[0]) < VOTERS_LOGGED_FROM && before.members < cur.members && cur.voters === cur.members) before.voters = before.members;
      else if (at(step.events[0]) < VOTERS_LOGGED_FROM) before.voters = null;
    }
    if (before.threshold > (before.voters ?? before.members) || before.threshold < 1) break;
    states.push({ ...cur, from: step.time, to, cause: null });
    to = step.time;
    Object.assign(cur, before);
  }
  states.push({ ...cur, from: null, to, cause: null });
  return settle(states.reverse());
}

const differs = (a: HistoryState, b: HistoryState) =>
  a.threshold !== b.threshold || a.members !== b.members || a.timelockSeconds !== b.timelockSeconds || (a.voters !== null && b.voters !== null && a.voters !== b.voters);

function changeText(a: HistoryState, b: HistoryState): string {
  const bits: string[] = [];
  if (a.threshold !== b.threshold) bits.push(`approvals needed went from ${a.threshold} to ${b.threshold}`);
  if (a.timelockSeconds !== b.timelockSeconds) bits.push(`the timelock went from ${lock(a.timelockSeconds)} to ${lock(b.timelockSeconds)}`);
  if (a.members !== b.members) bits.push(`signers went from ${a.members} to ${b.members}`);
  if (a.voters !== null && b.voters !== null && a.voters !== b.voters && !(a.voters === a.members && b.voters === b.members)) bits.push(`voting signers went from ${a.voters} to ${b.voters}`);
  return joined(bits);
}
const lock = (s: number | null) => formatTimelock(s ?? 0).replace('None', 'none');

// Joins brief in-between settings into the change they belong to and words each change by what it did.
function settle(all: HistoryState[]): HistoryState[] {
  const kept = all.filter(s => s.from === null || s.to === null || Date.parse(s.to) - Date.parse(s.from) >= BRIEF_MS);
  const out: HistoryState[] = [];
  for (const s of kept) {
    const prev = out[out.length - 1];
    if (!prev) { out.push({ ...s }); continue; }
    if (!differs(prev, s)) { prev.to = s.to; if (prev.voters === null) prev.voters = s.voters; continue; }
    prev.to = s.from;
    out.push({ ...s, cause: changeText(prev, s) });
  }
  return out;
}
