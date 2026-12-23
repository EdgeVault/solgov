// Pure helpers for the 3-hourly scan, which runs for minutes while the live listener writes the same rows.

import { classifyChange, type ChangeSeverity, type ChangeType } from './event-labels';

export interface SettingsRow {
  address?: string;
  threshold: number;
  members: string[];
  timeLock: number;
  memberPerms?: Record<string, string>;
  configAuthority?: string;
  lastChecked: string;
}

export function settingsDiffer(a: SettingsRow, b: SettingsRow): boolean {
  return a.threshold !== b.threshold || a.timeLock !== b.timeLock
    || a.members.length !== b.members.length || a.members.some(m => !b.members.includes(m));
}

// The row to store for one scanned protocol. If the listener wrote the same multisig after the scan read
// it, the listener's settings are the newer ones and stay. Everything else comes from the scan.
export function mergeScanned<T extends SettingsRow>(stored: T | undefined, scanned: T): T {
  const merged: T = { ...scanned };
  if (!stored) return merged;
  if (merged.configAuthority === undefined && stored.configAuthority !== undefined) merged.configAuthority = stored.configAuthority;
  const newer = stored.threshold > 0 && stored.address === scanned.address && stored.lastChecked > scanned.lastChecked;
  if (!newer) return merged;
  for (const k of ['threshold', 'members', 'memberPerms', 'timeLock', 'configAuthority', 'lastChecked'] as const) {
    if (stored[k] !== undefined) (merged as any)[k] = stored[k];
  }
  return merged;
}

export interface ScanEvent { type: ChangeType; severity: ChangeSeverity; lines: string[]; programId?: string }

// A code update or upgrade key change on a program the listener watches, which it has already sent.
export function alreadyReported(line: string, programs: { name: string; id: string }[], listenerWatches: Set<string>): boolean {
  const prog = programOf(line, programs);
  return !!prog && listenerWatches.has(prog.id);
}
const programOf = (line: string, programs: { name: string; id: string }[]) =>
  programs.find(p => [`🔄 ${p.name} upgraded: `, `⚠️ ${p.name}: who can upgrade it `, `🚨 ${p.name}: upgrade key is not `].some(s => line.startsWith(s)));

// The webhook events for one protocol's change lines. Left out: code updates and upgrade key changes on
// programs the listener watches, which it has already sent, the reminder that a key is not the expected
// one, which is not a change, and signer activity, which is an internal signal.
export function webhookEvents(lines: string[], programs: { name: string; id: string }[], listenerWatches: Set<string>): ScanEvent[] {
  const events: ScanEvent[] = [];
  const settings: string[] = [];
  for (const line of lines) {
    const { type, severity } = classifyChange(line);
    if (type === 'ConfigChange') { settings.push(line); continue; }
    if (type !== 'ProgramUpgrade' && type !== 'AuthorityChange') continue;
    if (line.includes('upgrade key is not the expected one')) continue;
    if (alreadyReported(line, programs, listenerWatches)) continue;
    const prog = programOf(line, programs);
    events.push({ type, severity, lines: [line], ...(prog ? { programId: prog.id } : {}) });
  }
  if (settings.length > 0) events.unshift({ type: 'ConfigChange', severity: 'HIGH', lines: settings });
  return events;
}
