// Read-only lookups for the Telegram bot, built on the snapshots the scanners already write. Each
// function returns Telegram HTML; every dynamic string is escaped. Kept out of solgov-bot.ts so the
// formatting can be unit-tested without a bot token.

import * as fs from 'fs';
import * as path from 'path';
import { readJsonLoose } from './utils/json-file';
import { escapeHtml } from './utils/telegram-html';
import { alertName } from './utils/display-names';
import { resolveName } from './llm-tools';
import { readActivityLog } from './activity-log';
import { holderWords, settingsKeySay, withA } from './utils/event-words';
import { keyNames } from './utils/key-names';
import { roundUpPost, shown, timeOf } from './utils/broadcast-text';
import { follows } from './utils/protocol-names';
import { currentRows, oldestRead } from './utils/live-rows';
import { executableFor } from './utils/pending-reads';

const DATA_DIR = path.join(__dirname, '..', 'data');

const short = (a: unknown) => { const s = String(a || ''); return s.length > 12 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s; };

function ageHours(iso: string | undefined | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.round((Date.now() - t) / 3600000);
}

function scannedLine(iso: string | undefined | null): string {
  const h = ageHours(iso);
  return h === null ? 'Scan time unknown' : `Scanned ${h}h ago`;
}

function timelockLabel(sec: number | undefined): string {
  if (!sec) return 'no timelock';
  if (sec < 3600) return `${Math.round(sec / 60)}min timelock`;
  if (sec < 172800) return `${Math.round(sec / 360) / 10}h timelock`;
  return `${Math.round(sec / 8640) / 10}d timelock`;
}

// Short timelock label for bot replies: None, N/A, 10min, 1h, 1h 30min.
export function timelockShort(sec: number): string {
  if (sec === -1) return 'N/A';
  if (!Number.isFinite(sec) || sec <= 0) return 'None';
  if (sec < 3600) return `${Math.round(sec / 60)}min`;
  const m = Math.round(sec / 60);
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}min` : `${m / 60}h`;
}

const stateRows = (dataDir: string) => currentRows(readJsonLoose<any>(path.join(dataDir, 'monitor-state.json'), null) ?? {});

// Number of proposals for one tracked multisig that can still execute, per the pending-upgrades scan
// (Squads rules plus every buffer, target account and authority checked). null when it was not read.
export function executableProposalCount(stateKey: string, dataDir = DATA_DIR): number | null {
  const snap = readJsonLoose<any>(path.join(dataDir, 'pending-upgrades.json'), null);
  return executableFor(stateKey, stateRows(dataDir)[stateKey]?.address, snap)?.length ?? null;
}

// Queued Squads proposals that touch program upgrades, upgrade authority or multisig config.
export function pendingText(query: string, dataDir = DATA_DIR): string {
  const snap = readJsonLoose<any>(path.join(dataDir, 'pending-upgrades.json'), null);
  if (!snap || !Array.isArray(snap.results)) return 'Queued proposal data is not available yet.';
  const names = Array.from(new Set<string>(snap.results.map((r: any) => r.protocol).filter(Boolean)));
  const protocol = resolveName(names, query);
  if (!protocol) {
    const rows = stateRows(dataDir);
    const row = resolveName(Object.keys(rows).filter(k => !k.startsWith('_')), query);
    if (row && executableFor(row, rows[row].address, snap) === null) return `solgov has not read the queued proposals for <b>${escapeHtml(alertName(row))}</b> because this check covers Squads V4 multisigs only.`;
  }
  if (!protocol) return `No queued upgrade or config proposals found for <b>${escapeHtml(query)}</b>.\n${escapeHtml(scannedLine(snap.scannedAt))}.`;
  const rows = snap.results.filter((r: any) => r.protocol === protocol);
  const lines = [`<b>Open proposals: ${escapeHtml(alertName(protocol))}</b>`, ''];
  const kindText: Record<string, string> = {
    ProgramUpgrade: 'Program code update',
    SetUpgradeAuthority: 'Change of who can upgrade a program',
    ProgramClose: 'Program closure',
    ProgramExtend: 'Program size increase',
    ConfigChange: 'Multisig settings change',
    OtherVaultTx: 'Other transaction',
  };
  for (const r of rows.slice(0, 15)) {
    // executable is written by the scanner from Squads rules; older snapshots only carry stale.
    const exec = typeof r.executable === 'boolean' ? r.executable : !r.stale;
    const state = exec ? (r.status === 'Approved' ? 'approved, can still go through' : 'collecting approvals') : 'can no longer go through';
    lines.push(`• #${escapeHtml(r.proposalIndex)} ${escapeHtml(kindText[r.kind] ?? r.kind)}: ${escapeHtml(r.approvals)} of ${escapeHtml(r.threshold)} approvals, ${escapeHtml(timelockLabel(r.timelockSeconds))}, ${state}`);
    if (r.programId) lines.push(`  Program <code>${escapeHtml(short(r.programId))}</code>`);
  }
  if (rows.length > 15) lines.push(`<i>...and ${rows.length - 15} more</i>`);
  if (snap.complete === false) lines.push('', '<i>Partial scan: some multisigs could not be read this run.</i>');
  lines.push('', escapeHtml(scannedLine(snap.scannedAt)));
  return lines.join('\n');
}

// Verified-build status per program: whether the deployed program matches a published build.
export function verifiedText(query: string, dataDir = DATA_DIR): string {
  const snap = readJsonLoose<any>(path.join(dataDir, 'verified-builds.json'), null);
  if (!snap || !Array.isArray(snap.programs)) return 'Verified-build data is not available yet.';
  const names = Array.from(new Set<string>(snap.programs.map((p: any) => p.protocol).filter(Boolean)));
  const protocol = resolveName(names, query);
  if (!protocol) return `No verified-build data for <b>${escapeHtml(query)}</b>.`;
  const progs = snap.programs.filter((p: any) => p.protocol === protocol);
  const lines = [`<b>Verified builds: ${escapeHtml(alertName(protocol))}</b>`, ''];
  for (const p of progs) {
    const status = p.verified === true ? 'verified' : p.verified === null ? 'could not be checked' : 'not verified';
    const repo = p.verified === true && p.repo ? ` (${escapeHtml(String(p.repo).replace(/^https:\/\/github\.com\//, '').slice(0, 60))})` : '';
    lines.push(`• ${escapeHtml(p.name || short(p.programId))}: ${status}${repo}`);
  }
  lines.push('', escapeHtml(scannedLine(snap.scannedAt)), 'Source: the on-chain verification record and verify.osec.io');
  return lines.join('\n');
}

// Admin keys held inside protocol state accounts (Admin Watch), with who holds each one now.
// No query lists the watched protocols with how many keys each has, since every key at once runs to several messages.
export function adminText(query: string, dataDir = DATA_DIR): string {
  const snap = readJsonLoose<any>(path.join(dataDir, 'admin-watch.json'), null);
  if (!snap || !Array.isArray(snap.targets) || snap.targets.length === 0) return 'Admin key data is not available yet.';
  const names = Array.from(new Set<string>(snap.targets.map((t: any) => t.protocol).filter(Boolean)));
  let targets = snap.targets;
  if (query) {
    const protocol = resolveName(names, query);
    if (!protocol) return `No watched admin keys for <b>${escapeHtml(query)}</b>.\nWatched now: ${names.map(n => escapeHtml(alertName(n))).join(', ')}.`;
    targets = targets.filter((t: any) => t.protocol === protocol);
  }
  if (!query && targets.length > 8) {
    const lines = ['<b>🔑 Protocol admin keys</b>', '', 'solgov watches the keys that can change the settings of these protocols.', ''];
    for (const n of [...names].sort((a, b) => a.localeCompare(b))) {
      const fields = targets.filter((t: any) => t.protocol === n).flatMap((t: any) => t.fields || []);
      const keys = fields.filter((f: any) => f.kind !== 'pending').length;
      const proposed = fields.some((f: any) => f.handoverProposed) ? ', and a handover is proposed' : '';
      lines.push(`• ${escapeHtml(alertName(n))}: ${keys} key${keys === 1 ? '' : 's'}${proposed}`);
    }
    lines.push('', `Send <code>/admin ${escapeHtml(alertName(names[0]).toLowerCase())}</code> or any other name here to see who holds each one.`);
    return lines.join('\n');
  }
  const day = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };
  const held = (f: any): string => {
    const h = f.holder;
    if (h?.kind === 'multisig-vault') {
      const tl = h.timeLock > 0 ? `${timelockShort(h.timeLock)} timelock` : 'no timelock';
      return `${escapeHtml(h.multisigName)} multisig, ${h.threshold} of ${h.memberCount} signers, ${tl}${h.configAuthority !== 'autonomous' ? ', external admin key set' : ''}`;
    }
    if (h?.kind === 'untracked') return `<code>${escapeHtml(short(f.value))}</code>${h.quantum ? ' (one wallet with a quantum-resistant key)' : h.wallet ? ' (one ordinary wallet)' : h.scope === 'unchecked' ? '' : ' (not linked to a multisig solgov tracks)'}`;
    return escapeHtml(f.holderText);
  };
  const lines = [query ? `<b>🔑 Admin keys: ${escapeHtml(alertName(targets[0].protocol))}</b>` : '<b>🔑 Protocol admin keys</b>', ''];
  let since: string | null = null;
  for (const t of targets) {
    if (!query) lines.push(`<b>${escapeHtml(alertName(t.protocol))}</b>`);
    for (const f of t.fields || []) {
      if (f.watchingSince && (!since || f.watchingSince < since)) since = f.watchingSince;
      if (f.kind === 'pending') { lines.push(f.handoverProposed ? `  Being handed over to ${held(f)} and stays where it is until the new holder accepts it` : '  Handover: none pending'); continue; }
      const i = String(f.label).indexOf(' (');
      const title = i > 0 ? f.label.slice(0, i) : f.label;
      const note = i > 0 && f.label.endsWith(')') ? f.label.slice(i + 2, -1) : null;
      lines.push(`• <b>${escapeHtml(title)}</b>`);
      if (note) lines.push(`  ${escapeHtml(note.charAt(0).toUpperCase() + note.slice(1))}`);
      lines.push(`  Held by: ${held(f)}`);
      lines.push(f.lastChange ? `  On ${escapeHtml(day(f.lastChange.at))}: ${escapeHtml(settingsKeySay(f.lastChange.detail, t.protocol))}` : '  No change seen since watching began');
    }
    lines.push('');
  }
  lines.push('Read on-chain from each protocol\'s settings account. solgov sends an alert when any of these keys changes.');
  if (since) lines.push(`Watching since ${escapeHtml(day(since))}.`);
  return lines.join('\n');
}

const SPAN = { '24h': { ms: 86_400_000, title: 'What changed in the last 24 hours' }, '7d': { ms: 7 * 86_400_000, title: 'What changed in the last 7 days' } } as const;

const changesIn = (window: '24h' | '7d', dataDir: string, now: number, want: (protocol: string) => boolean = () => true, log = readActivityLog()): string | null => {
  const from = new Date(now - SPAN[window].ms);
  const events = log.filter(e => { const t = Date.parse(e?.timestamp || e?.date); return t >= +from && t <= now && !!e.protocol && want(e.protocol); });
  const daos = new Set<string>((readJsonLoose<any>(path.join(dataDir, 'dao-risk.json'), null)?.daos ?? []).map((d: any) => d.name));
  return roundUpPost(events, daos, { weekly: false, from, to: new Date(now), title: SPAN[window].title, when: `Up to ${timeOf(new Date(now))}`, max: 3500 }, keyNames(dataDir))?.html ?? null;
};

/** Everything that changed across the tracked protocols, each change once, in the words the channel uses. */
export const recentText = (window: '24h' | '7d', dataDir = DATA_DIR, now = Date.now(), log?: ReturnType<typeof readActivityLog>): string =>
  changesIn(window, dataDir, now, undefined, log) ?? `<b>${SPAN[window].title}</b>\n\nNothing was recorded on any protocol solgov tracks.`;

/** The same for one protocol, without the title. */
export const recentOn = (protocol: string, window: '24h' | '7d', dataDir = DATA_DIR, now = Date.now()): string | null =>
  changesIn(window, dataDir, now, p => follows(p, protocol))?.split('\n').slice(3).join('\n') ?? null;

/** Who controls the code of each program, with programs under one holder on one line. */
export function codeHolders(protocol: string, authorities: Record<string, string>, dataDir = DATA_DIR): string[] {
  const nameOf = keyNames(dataDir), by = new Map<string, string[]>();
  for (const [prog, auth] of Object.entries(authorities)) {
    const { who, wait } = holderWords(auth === 'IMMUTABLE' ? 'nobody' : nameOf(auth) ?? auth, protocol.replace(/\s*\(.*\)\s*$/, ''));
    const say = who === 'nobody' ? 'nobody, because it can no longer be changed' : `${who}${wait ? ` with ${/^no /.test(wait) ? wait : withA(wait)}` : ''}`;
    by.set(say, [...(by.get(say) ?? []), prog]);
  }
  return [...by].map(([say, progs]) => `${escapeHtml(progs.join(', '))} · ${escapeHtml(shown(protocol, say))}`);
}

// Freshness of each data file the bot and API serve, against the cadence its producer runs on.
const SURFACES: { name: string; file: string; stamp: (j: any) => string | null; maxHours: number }[] = [
  { name: 'Monitor state', file: 'monitor-state.json', maxHours: 3, stamp: j => oldestRead(j || {})?.at ?? null },
  { name: 'Admin keys', file: 'admin-watch.json', maxHours: 14, stamp: j => j?.generatedAt ?? null },
  { name: 'Pending upgrades', file: 'pending-upgrades.json', maxHours: 36, stamp: j => j?.scannedAt ?? null },
  { name: 'Verified builds', file: 'verified-builds.json', maxHours: 24 * 9, stamp: j => j?.scannedAt ?? null },
  { name: 'Independence', file: 'independence-scores.json', maxHours: 36, stamp: j => j?.computedAt ?? null },
  { name: 'Token transparency', file: 'token-transparency.json', maxHours: 24 * 9, stamp: j => j?.scannedAt ?? null },
  { name: 'Admin path', file: 'admin-path.json', maxHours: 24 * 9, stamp: j => j?.scannedAt ?? null },
  { name: 'Integrity', file: 'monitor-state.json', maxHours: 36, stamp: j => j?._integrity?.scannedAt ?? null },
];

export function healthText(dataDir = DATA_DIR): string {
  const lines = ['<b>Data freshness</b>', ''];
  let stale = 0;
  for (const s of SURFACES) {
    const file = path.join(dataDir, s.file);
    const j = fs.existsSync(file) ? readJsonLoose<any>(file, null) : null;
    const stamp = j ? s.stamp(j) : null;
    const h = ageHours(stamp);
    const ok = h !== null && h <= s.maxHours;
    if (!ok) stale++;
    lines.push(`${ok ? '✅' : '⚠️'} ${escapeHtml(s.name)}: ${h === null ? 'missing' : `${h}h old`} (expected within ${s.maxHours}h)`);
  }
  lines.push('', stale === 0 ? 'All surfaces fresh.' : `${stale} surface(s) stale or missing.`);
  return lines.join('\n');
}
