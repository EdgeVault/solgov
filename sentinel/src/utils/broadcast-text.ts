// Words for the posts in the public Telegram channel and for private alerts. Each post has one plain sentence that says what
// changed, one that says how things stand now, and a picture card with the same facts (broadcast-card.ts).

import * as fs from 'fs';
import * as path from 'path';
import type { MultisigSnapshot } from '../detectors/multisig-config';
import { count } from './count';
import { accountOnly, daoSay, holderWords, internalOnly, keyMove, keyMoves, movedFrom, moveSay, partName, programWords, sayEvent, settingsFrom, settingsKeySay, times, withA, type KeyName } from './event-words';
import { escapeHtml } from './telegram-html';
import { protocolOf } from './protocol-names';
import { CODE_KEY_MEANS, CODE_MEANS, multisigMeans } from './what-it-means';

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
  // Only the last pair of brackets, because a name can have its own: "Save (Solend) (Lending)".
  const inner = /\(((?:[^()]|\([^()]*\))*)\)\s*$/.exec(label)?.[1].trim();
  return { ...(hit ?? { name: label.replace(/\s*\(.*\)\s*$/, '') || label, slug: null, logo: null }), part: inner ? upperFirst(partName(inner)) : null };
}
const full = (w: Who) => (w.part && w.part !== w.name ? `${w.name} (${w.part})` : w.name);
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

const head = (w: Who) => `<b>${escapeHtml(w.name)}</b>${w.part && w.part !== w.name ? `  ·  ${escapeHtml(w.part)}` : ''}`;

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
  if (a.timeLock !== b.timeLock) out.push(!a.timeLock ? `${withA(wait(b.timeLock).replace(/s$/, ''))} timelock was added` : !b.timeLock ? `the ${wait(a.timeLock).replace(/s$/, '')} timelock was removed` : `the timelock went from ${wait(a.timeLock)} to ${wait(b.timeLock)}`);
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
  const means = multisigMeans(a, b);
  const same = a.threshold === b.threshold && votersOf(a) === votersOf(b) && a.timeLock === b.timeLock;
  const now = `A change ${same ? 'still' : 'now'} needs ${b.threshold} of ${votersOf(b)} voting signers${c.older ? '' : b.timeLock ? ` and then waits ${wait(b.timeLock)}` : " and there's no timelock"}.`;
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
    html: [head(w), '', `<b>${lead}.</b>`, now, ...(means ? ['', means] : []), ...(lines.length ? ['', ...lines] : []), ...(c.also?.length ? ['', ...c.also] : []), '', timeOf(c.at)].join('\n'),
    card: { title: w.name, sub: w.own ? `Multisig ${w.part}` : w.part ? `${w.part} multisig` : 'Multisig settings', logo: w.logo, tiles, foot: timeOf(c.at) },
    buttons: [...pageButton(w), { text: 'Multisig on Solscan', url: account(c.address) }],
  };
}

/** A post with one statement, for anything that isn't a multisig setting. `lines` are HTML. */
export function notePost(n: { label: string; sub: string; say: string; lines?: string[]; at: Date; link?: Button }): Post {
  const w = whoIs(n.label), say = n.say.trim().replace(/\.?$/, '');
  return {
    html: [head(w), '', `<b>${escapeHtml(say)}.</b>`, ...(n.lines ?? []), '', timeOf(n.at)].join('\n'),
    card: { title: w.name, sub: w.part && w.part !== w.name ? `${w.part}, ${n.sub.charAt(0).toLowerCase()}${n.sub.slice(1)}` : n.sub, logo: w.logo, say, foot: timeOf(n.at) },
    buttons: [...pageButton(w), ...(n.link ? [n.link] : [])],
  };
}

const familyOf = (label: string) => label.replace(/\s*\(.*\)\s*$/, '').trim() || label;
// The holder's own name is compared as the scanner writes it and shown as the site does.
/** The name people know in place of the scanner's own, as in "Velocity's own multisig". */
export const shown = (label: string, s: string) => s.replace(`${familyOf(label)}'s own`, `${whoIs(label).name}'s own`);

/** An admin watch record as a sentence, with who holds the key now. */
export const adminSay = (detail: string, label: string): string => shown(label, settingsKeySay(detail, familyOf(label)));

/** A DAO alert as a sentence. */
export const daoLine = (message: string, dao: string): string => { const d = bareLine(message); return daoSay(d.startsWith(dao) ? d.slice(dao.length) : d) ?? plainLine(message, dao); };

/** A line written for the internal alerts as plain text, without its tags, symbols or the name it starts with. */
const bareLine = (line: string) => line.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').replace(/\s+/g, ' ').trim();
export function plainLine(line: string, name?: string): string {
  let s = bareLine(line);
  if (name && s.startsWith(name)) s = s.slice(name.length).trim();
  return upperFirst(s.replace(/\s*\[(\w+)\]$/, (_m, state: string) => ` (${state.toLowerCase()})`));
}

const program = (id: string, text = `${id.slice(0, 6)}...${id.slice(-4)}`) => `<a href="${account(id)}">${escapeHtml(text)}</a>`;

/**
 * A program's code was updated. `holder` is who controls it, in the words of detectors/holder.ts. `held` is what was
 * counted in the program and `worth` is the protocol's total, for a program that wasn't counted.
 */
export function programPost(p: { label: string; programId: string; holder: string; held: string | null; worth: string | null; at: Date }): Post {
  const { who, wait: lock } = holderWords(p.holder, familyOf(p.label));
  const w = programWords(p.label), of = `${whoIs(p.label).name}'s`;
  const say = !w || w.called === 'one of its programs' ? `The code of one of ${of} programs was updated` : `The code of ${of} ${w.called} was updated`;
  return notePost({
    // The sentence names the program, so a name that is only the start of an address isn't put in the heading.
    label: w?.does || w?.main || w?.called === 'one of its programs' ? p.label.replace(/\s*\((?:[^()]|\([^()]*\))*\)$/, '') : p.label, sub: 'Code update', say, at: p.at, link: { text: 'Program on Solscan', url: account(p.programId) },
    lines: [...(w?.does ? [`This program ${escapeHtml(w.does)}.`] : []), '', CODE_MEANS, '', `Program ${program(p.programId)} ${escapeHtml(p.held ?? `is one of ${whoIs(p.label).name}'s programs`)}`, ...(p.worth ? [escapeHtml(p.worth)] : []), ...(who === 'nobody' ? [] : [`Its code is controlled by ${escapeHtml(shown(p.label, who))}${lock ? ` with ${/^no /.test(lock) ? lock : withA(lock)}` : ''}`])],
  });
}

export interface KeyMoved {
  protocol: string;                                       // without a program's name
  to: string; holder: string;                             // the key and who holds it, in the words of detectors/holder.ts
  from: string | null;                                    // who held it before, in the same words
  programs: { id: string; name: string | null; held: string | null }[]; // what was counted in each
  worth?: string | null;                                  // the protocol's total, when its programs weren't counted
  already: number;                                        // other programs of the protocol the same key controlled before this
  at: Date;
}
/** Control of one or more programs moved to another key. */
export function keyPost(k: KeyMoved): Post {
  const move = { protocol: k.protocol, parts: k.programs.flatMap(p => (p.name ? [partName(p.name)] : [])), from: k.from, to: k.holder, at: +k.at };
  const say = shown(k.protocol, moveSay(move)), before = movedFrom(move), w = whoIs(k.protocol);
  const rule = /\((\d+ of \d+) signers, (?:(no timelock)|(\S+) timelock)/.exec(k.holder);
  const immutable = k.to === 'IMMUTABLE';
  const linked = (p: KeyMoved['programs'][number]) => program(p.id, p.name ? partName(p.name) : undefined);
  const counted = k.programs.filter(p => p.held).slice(0, 6), rest = k.programs.filter(p => !counted.includes(p));
  return notePost({
    label: k.protocol, sub: 'Who controls the code', say, at: k.at, link: immutable ? { text: 'Program on Solscan', url: account(k.programs[0].id) } : { text: 'New holder on Solscan', url: account(k.to) },
    lines: ['', ...(immutable ? [] : [CODE_KEY_MEANS]),
      ...(rule ? [`A change to the code now needs ${rule[1]} signers${rule[2] ? " and there's no timelock" : ` and then waits ${rule[3]}`}.`] : []),
      ...(k.already && !immutable ? [`The same ${rule ? 'multisig' : 'holder'} already controlled ${k.already} other ${escapeHtml(w.name)} program${k.already === 1 ? '' : 's'}.`] : []),
      ...(before ? [`Before this it was held by ${escapeHtml(shown(k.protocol, before))}.`] : []),
      '', ...counted.map(p => `${linked(p)} ${escapeHtml(p.held!)}`),
      ...(rest.length ? [`${counted.length ? 'The same key also controls' : 'You can open'} ${joined(rest.slice(0, 6).map(linked))}${rest.length > 6 ? ` and ${rest.length - 6} more` : ''}${counted.length ? '' : ' on Solscan'}`] : []),
      ...(k.worth ? [escapeHtml(k.worth)] : []),
    ],
  });
}

// A line from the scan, as sentences.
export function scanSay(line: string, label = '', nameOf?: KeyName): string[] {
  const rows = line.split('\n').map(bareLine).filter(Boolean);
  const first = rows[0].replace(/^\[\w+\] /, '');
  const move = keyMove({ type: 'AuthorityChange', protocol: familyOf(label), detail: first }, nameOf);
  if (move) return [shown(label, moveSay(move))];
  if (/^Pre-signed transaction activity/.test(first)) return ['One of its signers used a wallet feature that lets a transaction be signed now and sent later', 'Custody tools also use it for everyday transactions', ...rows.slice(2)].map(upperFirst);
  return [first.replace(/^(.+) upgraded: (.+)$/, 'The code of $1 was updated at $2'), ...rows.slice(1)].map(upperFirst);
}

/** Everything the scan found for one protocol in one post. `lines` leaves out the multisig settings when `change` has them. */
export function scanPost(s: { label: string; change?: MultisigChange; lines: string[]; at: Date; nameOf?: KeyName }): Post | null {
  const rest = s.lines.map(l => scanSay(l, s.label, s.nameOf));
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
  [/^REJECT_/, 'A signer voted against a proposal on this multisig'],
  [/^CANCEL_/, 'A signer voted to cancel a proposal on this multisig'],
];
export const multisigSay = (type: string, title: string): string => MULTISIG_SAY.find(([re]) => re.test(type))?.[1] ?? upperFirst(title);

// ---- Round-ups ------------------------------------------------------------------------------------

export interface LogEvent { protocol: string; type: string; detail: string; timestamp?: string; multisig?: string }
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

// Shown under "Other changes", each as its own sentence.
const OTHER = /^(AdminKeyChanged|AdminHandoverProposed|MintAuthorityChange|DVNConfigChange|OFTRouteChange|SpendingLimitAdded|SpendingLimitRemoved|SignerGroupsChange|GuardianChange|PauseChange|LimitChange|DaoVote|LinkedChanges)$/;
const SENT = /^(Vault transaction executed|Multisig transaction|A transaction was sent from the multisig)$/i;

export interface Span { weekly: boolean; from: Date; to: Date; title?: string; when?: string; max?: number }

/** What changed in a period, each change once. The bot sends the same text under its own title and with more room. */
export function roundUpPost(events: LogEvent[], daos: ReadonlySet<string>, span: Span, nameOf?: KeyName): Post | null {
  const own = events.filter(e => !daos.has(e.protocol) && e.protocol !== 'Unknown' && !internalOnly(e));
  const settings = settingsFrom(own), moves = keyMoves(own, nameOf), upgrades = upgradesOf(own);
  const seenLines = new Set<string>();
  const others = own.filter(e => OTHER.test(e.type)).map(e => ({ protocol: e.protocol, say: shown(e.protocol, sayEvent(e, nameOf)) }))
    .filter(o => { const k = `${o.protocol}|${o.say}`; if (seenLines.has(k)) return false; seenLines.add(k); return true; });
  const acts = new Map<string, { ok: number; no: number; tx: number; made: number }>();
  for (const e of own) {
    const kind = e.type === 'Approval' ? 'ok' : e.type === 'Rejection' ? 'no' : e.type === 'ProposalCreated' ? 'made' : e.type === 'VaultTx' && !accountOnly(e) && SENT.test(e.detail) ? 'tx' : null;
    if (!kind) continue;
    const k = whoIs(e.protocol).name, v = acts.get(k) ?? { ok: 0, no: 0, tx: 0, made: 0 };
    v[kind]++;
    acts.set(k, v);
  }
  const daoRows = new Map<string, LogEvent[]>();
  for (const e of events) if (daos.has(e.protocol)) daoRows.set(e.protocol, [...(daoRows.get(e.protocol) ?? []), e]);
  if (!settings.length && !moves.length && !upgrades.length && !others.length && !acts.size && !daoRows.size) return null;

  const sections: { title: string; rows: string[] }[] = [];
  const add = (title: string, rows: string[]) => { if (rows.length) sections.push({ title, rows }); };
  add('Multisig settings', settings.map(s => { const w = whoIs(s.protocol); return `${link(w)}${w.part ? ` (${escapeHtml(w.part)})` : ''}: ${escapeHtml(joined(s.words))}`; }));
  const lowerFirst = (s: string) => (/^(The|A|An|One|Any|Control|Nobody|Signers) /.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
  add('Who controls the code', moves.map(m => `${link(whoIs(m.protocol))}: ${escapeHtml(lowerFirst(shown(m.protocol, moveSay(m))))}`));
  add('Other changes', others.map(o => `${link(whoIs(o.protocol))}: ${escapeHtml(lowerFirst(o.say))}`));
  const code = new Map<string, { w: Who; parts: string[]; n: number }>();
  for (const u of upgrades) {
    const w = whoIs(u.label), v = code.get(w.name) ?? { w, parts: [], n: 0 }, p = programWords(u.label);
    // On a short list each program says what it does. A long one only names them.
    const what = p && (p.called === 'one of its programs' ? p.called : `${p.main ? 'its' : 'the'} ${p.called}`), does = p?.does && upgrades.length <= 6 ? `, which ${p.does}` : '';
    v.n += u.n; if (what) v.parts.push(u.n > 1 ? `${count(u.n, 'update')} to ${what}${does}` : `${what}${does}`);
    code.set(w.name, v);
  }
  add('Code updates', [...code.values()].sort((a, b) => b.n - a.n).flatMap(v => !v.parts.length ? [`${link(v.w)}: ${count(v.n, 'update')}`] : upgrades.length <= 6 ? v.parts.map(p => `${link(v.w)}: ${escapeHtml(p)}`) : [`${link(v.w)}: ${escapeHtml(joined(v.parts))}`]));
  const total = (v: { ok: number; no: number; tx: number; made: number }) => v.ok + v.no + v.tx + v.made;
  add('Votes and transactions', [...acts].sort((a, b) => total(b[1]) - total(a[1])).map(([k, v]) => `${escapeHtml(k)}: ${joined([v.made ? count(v.made, 'new proposal') : '', v.ok ? count(v.ok, 'approval') : '', v.no ? count(v.no, 'vote against', 'votes against') : '', v.tx ? `${count(v.tx, 'transaction')} sent` : ''].filter(Boolean))}`));
  add('DAOs', [...daoRows].map(([k, es]) => {
    const n = (t: string) => es.filter(e => e.type === t).length;
    const money = n('TreasuryProposal'), rules = n('GovernanceConfigProposal'), p = n('ProposalCreated') + money + rules, set = n('ConfigChange');
    const would = joined([money ? `${money} that would move treasury funds` : '', rules ? `${rules} that would change its settings` : ''].filter(Boolean));
    const only = p === 1 && would ? would.replace(/^1 /, '') : null;
    return `${escapeHtml(k)}: ${joined([p ? `${count(p, 'new proposal')}${only ? ` ${only}` : would ? ` with ${would}` : ''}` : '', set ? 'its voting rules changed' : ''].filter(Boolean)) || count(es.length, 'event')}`;
  }));

  const title = span.title ?? (span.weekly ? 'Weekly round-up' : 'Daily round-up');
  const when = span.when ?? (span.weekly ? `${span.from.toLocaleDateString('en-GB', { day: 'numeric', ...(span.from.getUTCMonth() === span.to.getUTCMonth() ? {} : { month: 'long' }), timeZone: 'UTC' })} to ${dayOf(span.to)}` : `The 24 hours to ${timeOf(span.to)}`);
  let html = `<b>${title}</b>\n${when}`, left = 0;
  for (const s of sections) {
    let open = false;
    for (const r of s.rows) {
      const next = `${html}${open ? '' : `\n\n<b>${s.title}</b>`}\n${r}`;
      if (left || plainLength(next) > (span.max ?? CAPTION_MAX) - 40) { left++; continue; }
      html = next; open = true;
    }
  }
  if (left) html += `\n\nThere ${left === 1 ? 'is 1 more line' : `are ${left} more lines`} on solgov.`;

  const codeCount = upgrades.reduce((n, u) => n + u.n, 0), okCount = [...acts.values()].reduce((n, v) => n + v.ok, 0);
  const changed = settings.length + moves.length + others.length;
  const seen = [...settings.map(s => s.protocol), ...moves.map(m => m.protocol), ...others.map(e => e.protocol), ...upgrades.map(u => u.label), ...own.filter(e => acts.has(whoIs(e.protocol).name)).map(e => e.protocol), ...daoRows.keys()];
  return {
    html,
    card: {
      title, sub: when, logo: null,
      tiles: [
        { label: 'Settings and keys', value: String(changed), note: changed === 1 ? 'change' : 'changes', changed: changed > 0 },
        { label: 'Code updates', value: String(codeCount), note: `across ${count(code.size, 'protocol')}`, changed: false },
        { label: 'Approvals', value: String(okCount), note: 'by signers', changed: false },
      ],
      logos: [...new Set(seen.map(s => whoIs(s).logo).filter((x): x is string => !!x))], foot: 'Read on-chain by solgov',
    },
    buttons: [{ text: 'Full activity feed', url: `${SITE}/changes` }],
  };
}

export const fullName = (label: string): string => full(whoIs(label));
