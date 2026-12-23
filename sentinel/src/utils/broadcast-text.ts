// Words for the posts in the public Telegram channel and for private alerts. Each post has one plain sentence that says what
// changed, one that says how things stand now, and a picture card with the same facts (broadcast-card.ts).

import * as fs from 'fs';
import * as path from 'path';
import type { MultisigSnapshot } from '../detectors/multisig-config';
import { count } from './count';
import { escapeHtml } from './telegram-html';
import { protocolOf } from './protocol-names';

export const SITE = 'https://solgov.xyz';
const NAMES_FILE = path.join(__dirname, '..', '..', 'data', 'broadcast', 'names.json');

export interface Who { name: string; part: string | null; slug: string | null; logo: string | null; own?: boolean }
export interface Tile { label: string; value: string; note: string; changed: boolean }
export interface Card { title: string; sub: string | null; logo: string | null; tiles?: Tile[]; say?: string; logos?: string[]; foot: string }
export interface Button { text: string; url: string }
export interface Post { html: string; card: Card; buttons: Button[] }

type Names = Record<string, { name: string; slug: string | null; logo: string | null }>;
let names: Names | null = null;
function known(): Names {
  if (!names) try { names = JSON.parse(fs.readFileSync(NAMES_FILE, 'utf-8')) as Names; } catch { names = {}; }
  return names;
}

// Names such as kLend and mSOL keep their own first letter.
const upperFirst = (s: string) => (/^[a-z][A-Z]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));
export const joined = (xs: string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// "Perena (Numeraire)" is the Numeraire part of Perena.
export function whoIs(label: string): Who {
  // A multisig someone asked solgov to track carries the name they typed, so it's never matched to a
  // protocol's page or logo.
  const own = /^Tracked: (.*?) \(([^()]*)\)$/.exec(label);
  if (own) return { name: own[1] === 'multisig' ? 'Your multisig' : own[1], part: own[2], slug: null, logo: null, own: true };
  const all = known();
  const exact = all[label];
  if (exact) return { ...exact, part: null };
  const hit = all[label.replace(/\s*\(.*\)\s*$/, '')] ?? all[protocolOf(label)];
  const inner = /\((.*)\)\s*$/.exec(label)?.[1].trim();
  return { ...(hit ?? { name: label.replace(/\s*\(.*\)\s*$/, '') || label, slug: null, logo: null }), part: inner ? upperFirst(inner) : null };
}
const full = (w: Who) => (w.part ? `${w.name} (${w.part})` : w.name);
const pageButton = (w: Who): Button[] => (w.own ? [] : w.slug ? [{ text: `${w.name} on solgov`, url: `${SITE}/p/${w.slug}` }] : [{ text: 'Open solgov', url: SITE }]);
const account = (key: string) => `https://solscan.io/account/${key}`;

export function wait(seconds: number): string {
  if (seconds < 3600) return count(Math.round(seconds / 60), 'minute');
  if (seconds < 172800 || seconds % 86400) return count(Math.round(seconds / 360) / 10, 'hour');
  return count(seconds / 86400, 'day');
}

const DAY = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' } as const;
export const dayOf = (t: Date): string => t.toLocaleDateString('en-GB', DAY);
export const timeOf = (t: Date): string => `${dayOf(t)} at ${t.toISOString().slice(11, 16)} UTC`;

const head = (w: Who) => `<b>${escapeHtml(w.name)}</b>${w.part ? `  ·  ${escapeHtml(w.part)}` : ''}`;

export interface MultisigChange {
  label: string; address: string; before: MultisigSnapshot; after: MultisigSnapshot; at: Date;
  older?: boolean;                    // an older multisig type, which has no timelock setting
  named?: Record<string, string>;     // signer key to its display text, already escaped
  also?: string[];                    // other changes found at the same time, as HTML lines
}

const votersOf = (s: MultisigSnapshot) => s.voterCount ?? s.memberCount;
const outside = (s: MultisigSnapshot) => s.configAuthority !== 'autonomous';

// What differs between two reads of a multisig, in words. Empty when it ended up as it began.
export function changeWords(a: MultisigSnapshot, b: MultisigSnapshot): string[] {
  const out: string[] = [];
  if (a.threshold !== b.threshold) out.push(`approvals needed went from ${a.threshold} to ${b.threshold}`);
  if (a.timeLock !== b.timeLock) out.push(!a.timeLock ? `a ${wait(b.timeLock).replace(/s$/, '')} timelock was added` : !b.timeLock ? `the ${wait(a.timeLock).replace(/s$/, '')} timelock was removed` : `the timelock went from ${wait(a.timeLock)} to ${wait(b.timeLock)}`);
  const came = b.memberKeys.filter(k => !a.memberKeys.includes(k)).length, left = a.memberKeys.filter(k => !b.memberKeys.includes(k)).length;
  const were = (n: number, what: string) => `${n} ${n === 1 ? 'signer was' : 'signers were'} ${what}`;
  if (came && came === left) out.push(were(came, 'replaced'));
  else if (came && left) out.push(`${were(came, 'added')} and ${left} removed`);
  else if (came || left) out.push(were(came || left, came ? 'added' : 'removed'));
  if (!came && !left) {
    if (votersOf(a) !== votersOf(b)) out.push(`the number of signers who can vote went from ${votersOf(a)} to ${votersOf(b)}`);
    else if (a.voterKeys && b.voterKeys && b.voterKeys.some(k => !a.voterKeys!.includes(k))) out.push('a different set of signers can now vote');
  }
  if (a.configAuthority !== b.configAuthority) out.push(!outside(a) ? 'a key outside the multisig can now change its settings' : !outside(b) ? 'the outside key that could change its settings was removed' : 'the outside key that can change its settings was replaced');
  return out;
}

export function changePost(c: MultisigChange): Post {
  const { before: a, after: b } = c, w = whoIs(c.label);
  const words = changeWords(a, b);
  const lead = words.length ? upperFirst(joined(words)) : 'The settings of this multisig were changed and then set back';
  const now = `A change now needs ${b.threshold} of ${votersOf(b)} voting signers${c.older ? '' : b.timeLock ? ` and then waits ${wait(b.timeLock)}` : " and there's no timelock"}.`;
  const show = (k: string) => `<a href="${account(k)}">${c.named?.[k] ?? `${k.slice(0, 6)}...${k.slice(-4)}`}</a>`;
  const keys = (what: string, ks: string[]) => (ks.length ? [`${what} ${joined(ks.slice(0, 6).map(show))}${ks.length > 6 ? ` and ${ks.length - 6} more` : ''}`] : []);
  const came = b.memberKeys.filter(k => !a.memberKeys.includes(k)), left = a.memberKeys.filter(k => !b.memberKeys.includes(k));
  const lines = [...keys('Added', came), ...keys('Removed', left), ...(outside(b) && a.configAuthority !== b.configAuthority ? keys('Outside key', [b.configAuthority]) : [])];
  const moved = came.length || left.length;
  const swap = moved ? joined([came.length ? `${came.length} added` : '', left.length ? `${left.length} removed` : ''].filter(Boolean)) : 'No change';
  const tiles: Tile[] = [
    { label: 'Approvals needed', value: `${b.threshold} of ${votersOf(b)}`, note: a.threshold !== b.threshold || votersOf(a) !== votersOf(b) ? `It was ${a.threshold} of ${votersOf(a)}` : 'No change', changed: a.threshold !== b.threshold || votersOf(a) !== votersOf(b) },
    { label: 'Signers', value: String(b.memberCount), note: swap, changed: !!moved },
    { label: 'Timelock', value: c.older ? 'N/A' : b.timeLock ? wait(b.timeLock) : 'None', note: c.older ? 'This type has none' : a.timeLock !== b.timeLock ? `It was ${a.timeLock ? wait(a.timeLock) : 'none'}` : 'No change', changed: a.timeLock !== b.timeLock },
  ];
  return {
    html: [head(w), '', `<b>${lead}.</b>`, now, ...(lines.length ? ['', ...lines] : []), ...(c.also?.length ? ['', ...c.also] : []), '', timeOf(c.at)].join('\n'),
    card: { title: w.name, sub: w.own ? `Multisig ${w.part}` : w.part ? `${w.part} multisig` : 'Multisig settings', logo: w.logo, tiles, foot: timeOf(c.at) },
    buttons: [...pageButton(w), { text: 'Multisig on Solscan', url: account(c.address) }],
  };
}

/** A post with one statement, for anything that isn't a multisig setting. `lines` are HTML. */
export function notePost(n: { label: string; sub: string; say: string; lines?: string[]; at: Date; link?: Button }): Post {
  const w = whoIs(n.label), say = n.say.trim().replace(/\.?$/, '');
  return {
    html: [head(w), '', `<b>${escapeHtml(say)}.</b>`, ...(n.lines ?? []), '', timeOf(n.at)].join('\n'),
    card: { title: w.name, sub: w.part ? `${w.part}, ${n.sub.charAt(0).toLowerCase()}${n.sub.slice(1)}` : n.sub, logo: w.logo, say, foot: timeOf(n.at) },
    buttons: [...pageButton(w), ...(n.link ? [n.link] : [])],
  };
}

/** Says an admin watch record in a sentence: "Main admin: A → B" becomes "Main admin went from A to B". */
export function adminSay(detail: string): string {
  return detail
    .replace(/^(.+?): handover proposed to (.+?)\. It takes effect only once the new key claims it\.?$/, '$1 is being handed over to $2, which takes effect only once the new key claims it')
    .replace(/^(.+?): (.+) → (.+)$/, '$1 went from $2 to $3');
}

/** A line written for the internal alerts as plain text, without its tags, symbols or the name it starts with. */
const bareLine = (line: string) => line.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').replace(/\s+/g, ' ').trim();
export function plainLine(line: string, name?: string): string {
  let s = bareLine(line);
  if (name && s.startsWith(name)) s = s.slice(name.length).trim();
  return upperFirst(s.replace(/\s*\[(\w+)\]$/, (_m, state: string) => ` (${state.toLowerCase()})`));
}

const program = (id: string) => `<a href="${account(id)}">${id.slice(0, 6)}...${id.slice(-4)}</a>`;

/** A program's code or its upgrade key changed. The key names are HTML. */
export function programPost(p: { label: string; programId: string; key: string; was?: string; nobody: boolean; keyChanged: boolean; does: string; at: Date }): Post {
  const about = `Program ${program(p.programId)} ${escapeHtml(p.does)}`;
  const link = { text: 'Program on Solscan', url: account(p.programId) };
  if (!p.keyChanged) return notePost({ label: p.label, sub: 'Code update', say: 'The code of this program was updated', lines: ['', about, ...(p.nobody ? [] : [`It can be replaced by ${p.key}`])], at: p.at, link });
  return notePost({
    label: p.label, sub: 'Upgrade key', at: p.at, link,
    say: p.nobody ? 'This program can no longer be changed by anyone' : 'The key that can replace this program has changed',
    lines: ['', about, ...(p.was ? [`It was ${p.was}`] : []), ...(p.nobody ? [] : [`It's now ${p.key}`])],
  });
}

// A line from the scan, as sentences. Most have one. Signer activity has a title and then its details.
export function scanSay(line: string): string[] {
  const rows = line.split('\n').map(bareLine).filter(Boolean);
  const first = rows[0]
    .replace(/^\[\w+\] /, '')
    .replace(/^(.+) upgraded: (.+)$/, 'The code of $1 was updated at $2')
    .replace(/^(.+): who can upgrade it changed from (.+) to (.+)$/, 'The key that can replace $1 went from $2 to $3')
    .replace(/^(.+): upgrade key is not the expected one \(expected (.+), found (.+)\)$/, "The key that can replace $1 is $3 and solgov's record had $2");
  return [first, ...rows.slice(1)].map(upperFirst);
}

/** Everything the scan found for one protocol in one post. `lines` leaves out the multisig settings when `change` has them. */
export function scanPost(s: { label: string; change?: MultisigChange; lines: string[]; at: Date }): Post | null {
  const rest = s.lines.map(scanSay);
  if (s.change) return changePost({ ...s.change, also: rest.flat().map(escapeHtml) });
  if (!rest.length) return null;
  const [[say, ...details], ...others] = rest;
  return notePost({ label: s.label, sub: 'Found by the scan', say, lines: [...details, ...(others.length ? ['', ...others.flat()] : [])].map(escapeHtml), at: s.at });
}

// What happened on a multisig, from the transaction type Helius reports.
const MULTISIG_SAY: [RegExp, string][] = [
  [/^EXECUTE_(VAULT_|BATCH_)?TRANSACTION$/, 'A transaction was sent from this multisig'],
  [/^(CREATE|PROPOSE)_(VAULT_|BATCH_)?TRANSACTION$/, 'A new transaction was proposed on this multisig'],
  [/^CREATE_CONFIG_TRANSACTION$/, 'A change to the settings of this multisig was proposed'],
  [/^APPROVE_/, 'A signer approved a proposal on this multisig'],
  [/^REJECT_/, 'A signer rejected a proposal on this multisig'],
  [/^CANCEL_/, 'A signer voted to cancel a proposal on this multisig'],
];
export const multisigSay = (type: string, title: string): string => MULTISIG_SAY.find(([re]) => re.test(type))?.[1] ?? upperFirst(title);

// ---- Round-ups ------------------------------------------------------------------------------------

export interface LogEvent { protocol: string; type: string; detail: string; timestamp?: string; multisig?: string }
export interface SettingChange { protocol: string; words: string[] }

// The summary's own lines read "Signers: 8 → 7", which here becomes "signers went from 8 to 7".
const SAY: [RegExp, string][] = [
  [/^Approvals needed: (.+) → (.+)$/, 'approvals needed went from $1 to $2'],
  [/^Delay before changes take effect: none → (.+)$/, 'a timelock of $1 was added'],
  [/^Delay before changes take effect: (.+) → none$/, 'the timelock of $1 was removed'],
  [/^Delay before changes take effect: (.+) → (.+)$/, 'the timelock went from $1 to $2'],
  [/^Signers: (.+) → (.+)$/, 'signers went from $1 to $2'],
  [/^Members who can vote: (.+) → (.+)$/, 'voting signers went from $1 to $2'],
  [/^Signers swapped, total unchanged at (.+)$/, 'signers were swapped and there are still $1'],
  [/^Signer list changed$/, 'the signers changed'],
];
export function settingChanges(all: { protocol: string; stricter: string[]; looser: string[]; neutral: string[] }[]): SettingChange[] {
  return all.map(s => ({ protocol: s.protocol, words: [...s.looser, ...s.stricter, ...s.neutral].map(l => {
    const hit = SAY.find(([re]) => re.test(l));
    return hit ? l.replace(hit[0], hit[1]) : l.charAt(0).toLowerCase() + l.slice(1);
  }) }));
}

const CAPTION_MAX = 1000;             // Telegram allows 1,024 characters under a picture, counted without tags
const plainLength = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/g, 'x').length;

// One upgrade can be logged under the program ("Hylo (Exchange)") and again under the protocol alone. The
// row that only names the protocol goes when a named one is within a few minutes of it.
export function upgradesOf(events: LogEvent[]): { label: string; n: number }[] {
  const rows = events.filter(e => e.type === 'ProgramUpgrade' && e.protocol !== 'Unknown').map(e => ({ label: e.protocol, w: whoIs(e.protocol), t: Date.parse(e.timestamp ?? '') || 0 }));
  const kept: typeof rows = [];
  for (const r of [...rows].sort((a, b) => Number(!a.w.part) - Number(!b.w.part) || a.t - b.t)) {
    if (!kept.some(k => k.w.name === r.w.name && (k.w.part === r.w.part || !r.w.part) && Math.abs(k.t - r.t) < 5 * 60_000)) kept.push(r);
  }
  const by = new Map<string, number>();
  for (const r of kept) by.set(r.label, (by.get(r.label) ?? 0) + 1);
  return [...by].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
}

const link = (w: Who) => (w.slug ? `<a href="${SITE}/p/${w.slug}">${escapeHtml(w.name)}</a>` : escapeHtml(w.name));

// Shown under "Other changes", with the words the event already carries.
const OTHER = /^(AdminKeyChanged|AdminHandover|MintAuthorityChange|AuthorityChange|DVNConfigChange|OFTRouteChange|SpendingLimitAdded|SpendingLimitRemoved)/;

export function roundUpPost(events: LogEvent[], settings: SettingChange[], daos: ReadonlySet<string>, span: { weekly: boolean; from: Date; to: Date }): Post | null {
  const own = events.filter(e => !daos.has(e.protocol) && e.protocol !== 'Unknown');
  const upgrades = upgradesOf(own);
  const others = own.filter(e => OTHER.test(e.type));
  const acts = new Map<string, { ok: number; tx: number }>();
  for (const e of own) {
    if (e.type !== 'Approval' && e.type !== 'VaultTx') continue;
    const k = whoIs(e.protocol).name, v = acts.get(k) ?? { ok: 0, tx: 0 };
    if (e.type === 'Approval') v.ok++; else v.tx++;
    acts.set(k, v);
  }
  const daoRows = new Map<string, LogEvent[]>();
  for (const e of events) if (daos.has(e.protocol)) daoRows.set(e.protocol, [...(daoRows.get(e.protocol) ?? []), e]);
  if (!settings.length && !upgrades.length && !others.length && !acts.size && !daoRows.size) return null;

  const sections: { title: string; rows: string[] }[] = [];
  const add = (title: string, rows: string[]) => { if (rows.length) sections.push({ title, rows }); };
  add('Settings', settings.map(s => { const w = whoIs(s.protocol); return `${link(w)}${w.part ? ` (${escapeHtml(w.part)})` : ''}: ${escapeHtml(joined(s.words))}`; }));
  add('Other changes', others.map(e => `${link(whoIs(e.protocol))}: ${escapeHtml(e.detail)}`));
  const code = new Map<string, { w: Who; parts: string[]; n: number }>();
  for (const u of upgrades) {
    const w = whoIs(u.label), v = code.get(w.name) ?? { w, parts: [], n: 0 };
    v.n += u.n; if (w.part) v.parts.push(u.n > 1 ? `${w.part} (${u.n})` : w.part);
    code.set(w.name, v);
  }
  add('Code updates', [...code.values()].sort((a, b) => b.n - a.n).map(v => `${link(v.w)}: ${v.parts.length ? escapeHtml(joined(v.parts)) : count(v.n, 'update')}`));
  add('Multisig activity', [...acts].sort((a, b) => b[1].ok + b[1].tx - a[1].ok - a[1].tx).map(([k, v]) => `${escapeHtml(k)}: ${joined([v.ok ? count(v.ok, 'approval') : '', v.tx ? `${count(v.tx, 'transaction')} sent` : ''].filter(Boolean))}`));
  add('DAOs', [...daoRows].map(([k, es]) => {
    const n = (t: string) => es.filter(e => e.type === t).length;
    const p = n('ProposalCreated') + n('TreasuryProposal'), s = n('ConfigChange') + n('GovernanceConfigProposal');
    return `${escapeHtml(k)}: ${joined([p ? `${count(p, 'new proposal')}${n('TreasuryProposal') ? ` with ${n('TreasuryProposal')} moving treasury funds` : ''}` : '', s ? count(s, 'setting change') : ''].filter(Boolean)) || count(es.length, 'event')}`;
  }));

  const title = span.weekly ? 'Weekly round-up' : 'Daily round-up';
  const when = span.weekly ? `${span.from.toLocaleDateString('en-GB', { day: 'numeric', ...(span.from.getUTCMonth() === span.to.getUTCMonth() ? {} : { month: 'long' }), timeZone: 'UTC' })} to ${dayOf(span.to)}` : `The 24 hours to ${timeOf(span.to)}`;
  let html = `<b>${title}</b>\n${when}`, left = 0;
  for (const s of sections) {
    let open = false;
    for (const r of s.rows) {
      const next = `${html}${open ? '' : `\n\n<b>${s.title}</b>`}\n${r}`;
      if (left || plainLength(next) > CAPTION_MAX - 40) { left++; continue; }
      html = next; open = true;
    }
  }
  if (left) html += `\n\nThere ${left === 1 ? 'is 1 more line' : `are ${left} more lines`} on solgov.`;

  const codeCount = upgrades.reduce((n, u) => n + u.n, 0), okCount = [...acts.values()].reduce((n, v) => n + v.ok, 0);
  const seen = [...settings.map(s => s.protocol), ...others.map(e => e.protocol), ...upgrades.map(u => u.label), ...own.filter(e => e.type === 'Approval' || e.type === 'VaultTx').map(e => e.protocol), ...daoRows.keys()];
  return {
    html,
    card: {
      title, sub: when, logo: null,
      tiles: [
        { label: 'Settings changed', value: String(settings.length + others.length), note: settings.length + others.length === 1 ? 'multisig or key' : 'multisigs or keys', changed: settings.length + others.length > 0 },
        { label: 'Code updates', value: String(codeCount), note: `across ${count(code.size, 'protocol')}`, changed: false },
        { label: 'Approvals', value: String(okCount), note: 'on proposals', changed: false },
      ],
      logos: [...new Set(seen.map(s => whoIs(s).logo).filter((x): x is string => !!x))], foot: 'Read on-chain by solgov',
    },
    buttons: [{ text: 'Full activity feed', url: `${SITE}/changes` }],
  };
}

export const fullName = (label: string): string => full(whoIs(label));
