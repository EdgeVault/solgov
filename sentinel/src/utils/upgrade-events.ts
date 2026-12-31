// Pure helpers for reasoning about program-upgrade events in the activity log. Kept free of I/O
// so they can be unit-tested and shared by the API (cadence endpoint) and any scanner.

import { normaliseName } from '../llm-tools';
import { protocolOf } from './protocol-names';

export interface UpgradeEventLike { protocol?: string; type?: string; detail?: string; timestamp?: string; date?: string }

// "Raydium (LaunchLab)" -> "Raydium". Greedy because labels nest: "Helium (Top (topqq))".
export function protocolFamily(name: string): string {
  return name.replace(/\s*\(.*\)\s*$/, '').trim();
}

// The program and UTC minute named in a monitor digest row, or null for any other row.
function digestUpgrade(e: UpgradeEventLike): { program: string; minute: string } | null {
  const m = /^(.*?)\s*upgraded:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2})\s*(BST|GMT)/i.exec(e.detail || '');
  if (!m) return null;
  const utcMs = Date.parse(`${m[2]}T${m[3]}:${m[4]}:00Z`) - (m[5].toUpperCase() === 'BST' ? 3600000 : 0);
  return { program: m[1].replace(/^[^\p{L}\p{N}]+/u, ''), minute: new Date(utcMs).toISOString().slice(0, 16) };
}

// One upgrade is reported twice: in real time by the listener ("Program 6EF8... upgraded at 10:00
// UTC", whose event timestamp is the upgrade time) and later by the monitor digest ("Bonding Curve
// upgraded: 2026-09-15 11:34 BST", which carries the upgrade time in its text and can repeat across
// runs). Both collapse onto the UTC hour the upgrade happened.
export function upgradeHourKey(e: UpgradeEventLike): string | null {
  const digest = digestUpgrade(e);
  if (digest) return digest.minute.slice(0, 13);
  const ts = e.timestamp || e.date;
  if (!ts) return null;
  const t = Date.parse(ts);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 13);
}

// Leaves one row per upgrade: a digest row goes when the listener recorded the same program at the same
// minute, or when an earlier digest row already said it. A digest row with no match is the only record
// of that upgrade and stays.
export function withoutRepeatedUpgrades<T extends UpgradeEventLike>(events: T[]): T[] {
  const id = (protocol: string, program: string, minute: string) => [normaliseName(protocolOf(protocol)), normaliseName(program), minute].join('|');
  const seen = new Set<string>();
  for (const e of events) {
    if (e?.type !== 'ProgramUpgrade' || !e.protocol || !e.timestamp || digestUpgrade(e)) continue;
    const part = /\((.*)\)\s*$/.exec(e.protocol)?.[1];
    if (part) seen.add(id(e.protocol, part, e.timestamp.slice(0, 16)));
  }
  return events.filter(e => {
    const digest = e?.type === 'ProgramUpgrade' && e.protocol ? digestUpgrade(e) : null;
    if (!digest) return true;
    const key = id(e.protocol!, digest.program, digest.minute);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Distinct upgrades per protocol family, as "hour|start of the program address", ignoring events the monitor
// could not attribute. Programs updated in the same hour count separately. A digest row names no address, so it
// only counts when nothing else was recorded in its hour.
export function dedupeUpgradesByFamily(events: UpgradeEventLike[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const program = (e: UpgradeEventLike) => (e && !digestUpgrade(e) && /program ([1-9A-HJ-NP-Za-km-z]{4})[1-9A-HJ-NP-Za-km-z]*\.\.\./i.exec(e.detail || '')?.[1]) || '';
  for (const e of [...events].sort((a, b) => Number(!!program(b)) - Number(!!program(a)))) {
    if (!e || e.type !== 'ProgramUpgrade' || !e.protocol || e.protocol === 'Unknown') continue;
    const k = upgradeHourKey(e);
    if (!k) continue;
    const fam = protocolOf(e.protocol);
    if (!out.has(fam)) out.set(fam, new Set());
    const keys = out.get(fam)!, p = program(e);
    if (p || ![...keys].some(x => x.startsWith(k))) keys.add(p ? `${k}|${p}` : k);
  }
  return out;
}

export interface CadenceRow { observed: number; firstAt: string; lastAt: string; last30d: number; meanIntervalDays: number | null }

export function cadenceFromKeys(keys: Set<string>, nowMs: number = Date.now()): CadenceRow {
  const times = Array.from(keys).map(k => Date.parse(`${k.slice(0, 13)}:00:00Z`)).sort((a, b) => a - b);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const cutoff30 = nowMs - 30 * 86400000;
  return {
    observed: times.length,
    firstAt: new Date(times[0]).toISOString(),
    lastAt: new Date(times[times.length - 1]).toISOString(),
    last30d: times.filter(t => t >= cutoff30).length,
    meanIntervalDays: gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) / 86400000 * 10) / 10 : null,
  };
}
