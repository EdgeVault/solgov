// Facts about one protocol, worked out from the live state. Shared by the MCP server and the website so
// both always give the same answer. No network access and no server imports here.

import { internalOnly } from '../../public-dashboard/src/lib/eventWords';
import type { AdminWatch, LiveDataResult, PendingUpgrade, SpendingLimit } from '../../public-dashboard/src/hooks/useLiveData';

// ---- Pending proposals ----------------------------------------------------------------------------

const family = (n: string) => n.replace(/\s*\(.*\)\s*$/, '').trim();

// Whether a multisig's label is the protocol itself or one of its parts. A retired multisig keeps its own label.
// Names in SHARED are run by the same multisig, so whatever is read for one of them is true of the others.
const SHARED = ['Voltr', 'Neutral Trade'];
const belongsTo = (label: string, name: string) => label === name || (SHARED.includes(label) && SHARED.includes(name))
  || (!/\((former|historical)\b/i.test(label) && family(label) === name);

// Proposals Squads would still let execute, grouped under the dashboard protocol name, with the same
// rules as the table's dot: executable flag from the scanner, retired multisigs kept under their own label.
export function pendingFor(name: string, live: Pick<LiveDataResult, 'livePendingUpgrades'>): PendingUpgrade[] {
  const out: PendingUpgrade[] = [];
  for (const r0 of (live.livePendingUpgrades?.results || []) as any[]) {
    if (typeof r0.executable === 'boolean') { if (!r0.executable) continue; }
    else if (r0.stale === true && (r0.status === 'Active' || r0.kind === 'ConfigChange')) continue;
    const r = withStaleMeaning(r0);
    if (belongsTo(r.protocol, name)) out.push(r);
  }
  return out;
}

// Limits that let named wallets send from the protocol's multisigs without the usual approvals. Null when
// the scan has not read them.
export const spendingLimitsFor = (name: string, live: Pick<LiveDataResult, 'liveSpendingLimits'>): SpendingLimit[] | null =>
  live.liveSpendingLimits?.limits.filter(l => belongsTo(l.multisigName, name)) ?? null;

// Whether the scan read this protocol's own multisig. It covers Squads V4 only, so for anything else an
// empty list says nothing about what is queued.
export function pendingRead(p: { version: string; multisigAddress?: string }, live: Pick<LiveDataResult, 'livePendingUpgrades'>): boolean {
  const snap = live.livePendingUpgrades;
  if (!snap || p.version !== 'Squads V4') return false;
  return snap.multisigsRead ? snap.multisigsRead.some(m => m.address === p.multisigAddress) : true;
}

// "stale" reads as "dead"; spell out that an approved stale proposal can still run.
export function withStaleMeaning<T extends { stale?: boolean; executable?: boolean; status?: string }>(r: T): T {
  return r.stale === true && r.executable !== false && r.status === 'Approved'
    ? { ...r, staleMeaning: 'Marked stale by Squads because the multisig settings changed after it was created. It was approved before that, so it can still be executed.' }
    : r;
}

export const pendingDate = (x: PendingUpgrade): string | null => (/(?:active|approved) at (\d{4}-\d{2}-\d{2})/.exec(x.detail) || [])[1] || null;
export const pendingKind = (x: PendingUpgrade): string =>
  x.kind === 'ProgramUpgrade' ? 'program upgrade' : x.kind === 'SetUpgradeAuthority' ? 'upgrade key change'
  : x.kind === 'ConfigChange' ? 'change to the multisig itself' : x.kind === 'ProgramClose' ? 'program closure'
  : x.kind === 'ProgramExtend' ? 'extra space for a program' : 'transaction';

// The daily check used to log a reminder whenever an authority differed from its own stored value. Those
// rows are not changes, so they are left out of every change list.
export const isChangeEvent = (e: { type?: string; detail?: string }): boolean =>
  e.type !== 'Watching' && !internalOnly({ type: e.type ?? '', detail: e.detail }) && !/authority MISMATCH:|upgrade key is not the expected one/i.test(e.detail ?? '');

// Names the exploit list uses for a protocol that is listed here under another one.
const OTHER_NAMES: Record<string, string> = { Solend: 'Save (Solend)', Save: 'Save (Solend)', 'Pump.fun': 'Pumpfun + PumpSwap' };

// Whether an exploit happened at this protocol itself, not somewhere that affected it.
export const happenedAt = (name: string, at: string): boolean => (OTHER_NAMES[at] ?? at) === name || at.startsWith(`${name} `);

// Newest first.
export function exploitsFor<H extends { date: string; protocol: string; affectedProtocols?: string[] }>(name: string, solanaHacks: H[]): H[] {
  return solanaHacks.filter(h => happenedAt(name, h.protocol) || (h.affectedProtocols || []).includes(name))
    .sort((a, b) => b.date.localeCompare(a.date));
}

// Plain-English holder of a protocol's admin keys, from the same Admin Watch read as the table cell.
export function adminKeysPlain(t: AdminWatch['targets'][number]): string {
  const active = t.fields.filter(f => f.kind === 'active');
  const tl = (sec: number) => !sec ? 'no timelock' : sec >= 3600 ? `${Math.round(sec / 3600)}h timelock` : `${Math.round(sec / 60)}min timelock`;
  const holder = (f: (typeof active)[number]) => {
    const h = f.holder;
    if (!h) return 'not set';
    if (h.kind === 'immutable') return 'held by nobody (the setting is fixed)';
    if (h.kind === 'dao-treasury') {
      const dao = /\bDAO$/i.test(h.realmName) ? h.realmName : `${h.realmName} DAO`;
      const c = h.vote?.council;
      if (h.vote?.by === 'council' && c) return `held by the council of the ${dao} (${c.threshold} of ${c.seats} seats have to agree and token holders don't vote on it)`;
      return `held by the ${dao}${h.vote?.by === 'either' && c ? ` (a vote of token holders or ${c.threshold} of ${c.seats} council seats)` : ''}`;
    }
    if (h.kind === 'multisig-vault') return `held by a Squads multisig (${h.threshold} of ${h.memberCount} signers, ${tl(h.timeLock)})`;
    if (h.quantum) return 'held by one wallet with a quantum-resistant key';
    if (h.wallet) return 'held by one ordinary wallet';
    return 'held by a key solgov has not linked to a known multisig or DAO';
  };
  if (!active.length) return 'no active admin key was found';
  const first = `the ${active[0].label.replace(/\s*\(.*\)\s*$/, '')} is ${holder(active[0])}`;
  const more = active.length > 1 ? `; ${active.length - 1} more admin key${active.length > 2 ? 's are' : ' is'} watched` : '';
  const handover = t.fields.some(f => f.kind === 'pending' && f.handoverProposed) ? '; a handover of a key is proposed' : '';
  return first + more + handover;
}

export function pendingCounts(name: string, live: Pick<LiveDataResult, 'livePendingUpgrades'>) {
  const q = pendingFor(name, live);
  const cutoff = Date.now() - 30 * 86400_000;
  let recent = 0, old = 0, proposed = 0;
  for (const x of q) {
    if (x.status !== 'Approved') { proposed++; continue; }
    const d = pendingDate(x);
    if (!d || Date.parse(d) >= cutoff) recent++; else old++;
  }
  return { q, counts: { recent, old, proposed } };
}
