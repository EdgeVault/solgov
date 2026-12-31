// Everything the pages show, worked out once from the live data and the curated entries.
// Components only lay out what is here.

import { useEffect, useMemo, useState } from 'react';
import { PROTOCOLS, type GovernanceRole, type Protocol, type SignerGroups, type UpgradeHoldings } from '../data/protocols';
import { GOV_PROFILES } from '../data/governance';
import { programsUnderKeys, type FoundProgram as OtherProgram } from '../lib/keyPrograms';
import { displayName } from '../data/displayNames';
import { breakerFor, BREAKER_LABEL, type BreakerController, type BreakerKind } from '../data/circuit-breakers';
import solanaHacks from '../data/solana-hacks.json';
import evmHacks from '../data/evm-hacks.json';
import otherHacks from '../data/other-chain-hacks.json';
import companyHacks from '../data/company-hacks.json';
import { useLiveData, type ActivityEvent, type AdminHolder, type LiveDataResult } from '../hooks/useLiveData';
import { useDefiLlama, tvlSourceLabel, type DefiLlamaData } from '../hooks/useDefiLlama';
import { humaniseEventType } from '../lib/activity';
import { eventName, isSetting, keyMove, keyMoves, movedFrom, moveSay, partName, programWords, sayEvent, settingsFrom, timesOver, type KeyMove, type KeyName } from '../lib/eventWords';
import { adminKeysOf } from '../lib/adminKeys';
import { SETTINGS_KEY_NOTES, type SettingsKeyNote } from '../data/settings-keys';
import { effectiveVoters } from '../lib/benchmark';
import { logoSrc } from '../lib/logos';
import { formatTimelock } from '../lib/time';
import { joined } from './fmt';
import { benchmark, insuranceLabel, plainEnglish, rolesLabel, timelockText, type BenchmarkLabel } from '../../../solgov-mcp/src/explain';
import { CORRECTIONS, GUIDES, guidesCheck, INDEPENDENCE, NOT_VISIBLE_ON_CHAIN, type Topic } from '../../../solgov-mcp/src/guides';
import { EXPLOITS_PLAIN } from '../data/exploitsPlain';
import { adminKeysPlain, exploitsFor, happenedAt, isChangeEvent, pendingCounts, pendingDate, pendingFor, pendingKind, pendingRead, spendingLimitsFor } from '../../../solgov-mcp/src/facts';
import { rebuildStates, type HistoryState, type RawChange } from './history';
import { councilOf, multisigsOf, signerView, type MultisigView } from './multisigs';
import { detailsOf, type DetailsView } from './details';

export type { HistoryState } from './history';
export { apart, BASIS, moneyOf, moneySay, tokensIn, type MultisigView } from './multisigs';
export type { DetailsView, TokenView } from './details';
export { GLOSSARY, usd } from '../../../solgov-mcp/src/explain';
export { CORRECTIONS, GUIDES, INDEPENDENCE, NOT_VISIBLE_ON_CHAIN };

type Kind = 'multisig' | 'groups' | 'guardians' | 'single-key' | 'dao' | 'appchain' | 'immutable';
export type EventGroup = 'code' | 'settings' | 'activity';

export interface EventView {
  id: string;
  at: string;                // ISO time, or a plain date when no time was recorded
  slug: string | null;
  name: string;              // "Orca", or "Kamino (Liquidity)" when the change hit a secondary multisig
  part: string | null;       // "Liquidity" in that example
  on: string | null;         // the same, kept even where the row leaves it out because it repeats something else in it
  type: string;              // raw event type
  does?: string | null;      // what an updated program is for, when that's known
  label: string;             // plain English
  detail: string | null;     // anything the label leaves out, e.g. the program id
  group: EventGroup;
  parts?: EventView[];       // what this line stands for, when it covers several events on one day
}

export interface SignerView { key: string; short: string; role: string; canVote: boolean; canPropose: boolean; canExecute: boolean }
interface PendingView { id: number; kind: string; status: 'Approved' | 'Collecting approvals'; approvals: number; needed: number; date: string | null; multisig: string; note: string | null; account: string; detail: string; timelockSeconds: number }
interface ProgramView { name: string; id: string; authority: string; lastDeploy: string | null; sizeKB: number | null; verified: boolean | null; source: string | null }
export interface ExploitView { id: string; date: string; name: string; slug: string | null; chain: string; amountUsd: number; category: string; categoryLabel: string; pledged: boolean; recovered: 'full' | 'partial' | 'none' | null; note: string | null; summary: string | null; detail: string | null; affected: string[]; link: string | null; estimated: boolean; solanaUsd: number }
interface ProtocolExploit extends ExploitView { role: 'exploited' | 'affected' }
interface AdminKeyView { label: string; holder: string; value: string; pending: boolean; handoverProposed: boolean; lastChange: string | null; since: string; account: string; accountName: string }

export interface PView {
  slug: string; key: string; name: string; shortName: string; category: string; logo: string | null;
  tvl: number | null; volume24h: number | null;
  kind: Kind; version: string;
  threshold: number | null; voters: number | null; members: number | null;
  signers: SignerView[] | null;
  timelockSeconds: number | null;     // null where a multisig timelock does not apply
  timelockText: string;
  council: { threshold: number; seats: number } | null; // for a DAO, the council that can also approve a change
  groups: SignerGroups | null; // signers split into groups, each with its own number to reach
  programTimelockNote: string | null;
  benchmark: { label: BenchmarkLabel; detail: string };
  rolesText: string;
  breaker: { kind: BreakerKind; label: string; summary: string; limits: string[]; controllers: BreakerController[]; note: string | null; readAt: string | null };
  admin: { text: string; short: string; more: number; keys: AdminKeyView[]; readAt: string | null } | null;
  adminNote: SettingsKeyNote | null;   // says who sets things when there's no key to follow in an account
  configAuthority: string | null;     // 'autonomous', an address, or null when unknown
  multisigAddress: string | null; authorityAddress: string | null;
  lastUpgrade: string | null; upgradesLast30d: number;
  verifiedBuild: boolean | 'partial' | null; verifiedBuildNote: string | null; buildsCheckedAt: string | null; buildDate: string | null;
  pending: PendingView[];
  pendingRead: boolean;
  spendingLimits: { amount: string; text: string; multisig: string | null; account: string }[];
  plain: string[];
  programs: ProgramView[];
  otherPrograms: OtherProgram[];      // under the same keys but not on the list above, the last used first
  keysSharedWith: string[];           // other protocols whose programs one of those keys also controls
  multisigs: MultisigView[];          // main one first; more than one when the protocol splits control
  roles: GovernanceRole[]; rolesNote: string | null;
  details: DetailsView;
  holdings: UpgradeHoldings | null;
  guides: { sharedMinimum: string; sharedMinimumText: string; meetsShared: boolean | null; tally: { squads: string; stride: string; seal: string; strongest: string }; topics: Topic[]; alsoReads: { item: string; onChain: string }[] };
  insurance: { label: string; detail: string | null; source: string | null };
  exploits: ProtocolExploit[];
  notes: { text: string; source: string | null; updatedAt: string | null } | null;
  readAt: string | null;              // when this protocol was last read on-chain
  liveRead: boolean;                  // the governance figures come from the live read, not the curated entry
}

export interface Site {
  list: PView[];
  bySlug: (slug: string) => PView | null;
  events: EventView[];
  exploits: ExploitView[];
  exploitsUpdated: string | null;
  companyHacks: ExploitView[];       // at exchanges and issuers, never added to the DeFi totals
  companyHacksUpdated: string;
  asOf: string | null;                // most recent on-chain read
  oldestRead: string | null;
  source: 'live' | 'fallback' | 'loading';
  stale: boolean;                     // not live, or some entries are more than a day old
  tvlSource: string;
  tvl: Record<string, number>;        // by protocol, including ones on the map that have no page
  live: LiveDataResult;               // the whole read, for the charts and the DAO page
}

// Who holds the first admin key, in a few words. The page lists every key with its holder.
function holderShort(h: AdminHolder | null | undefined): string {
  if (!h) return 'None set';
  if (h.kind === 'immutable') return 'Nobody';
  if (h.kind === 'dao-treasury') return h.vote?.by === 'council' && h.vote.council ? `${h.vote.council.threshold}/${h.vote.council.seats} council seats` : 'A DAO';
  if (h.kind === 'multisig-vault') return `${h.threshold}/${h.memberCount} with ${h.timeLock > 0 ? `${formatTimelock(h.timeLock)} wait` : 'no wait'}`;
  return h.quantum ? 'One quantum-resistant wallet' : h.wallet ? 'One wallet' : 'Not linked to a multisig';
}

const MULTISIG = new Set(['Squads V4', 'Squads V3', 'Squads Mesh', 'Serum Multisig']);
const SYSTEM = '11111111111111111111111111111111';

export const slugify = (name: string): string =>
  name.toLowerCase().replace(/\s*\(formerly [^)]*\)/, '').replace(/&|\+/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const address = (a: string | undefined): string | null => (a && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) && a !== SYSTEM ? a : null);
const family = (n: string) => n.replace(/\s*\(.*\)\s*$/, '').trim();

const kindOf = (p: Protocol): Kind =>
  MULTISIG.has(p.version) && p.threshold > 0 ? 'multisig'
  : p.version === 'Realms DAO' ? 'dao'
  : p.version === 'Appchain' ? 'appchain'
  : p.version === 'Immutable' ? 'immutable'
  : p.version === 'Guardian Network' ? 'guardians'
  : p.version === 'Signer Groups' ? 'groups'
  : 'single-key';

// Page addresses are stable: the display name without "(formerly ...)", with the internal key and former
// names accepted as well so older links keep working.
const SLUG_OF = new Map(PROTOCOLS.map(p => [p.name, slugify(displayName(p.name))]));
const KEY_OF_SLUG = new Map<string, string>([
  ...PROTOCOLS.map(p => [slugify(p.name), p.name] as const),
  ...PROTOCOLS.map(p => [slugify(displayName(p.name)), p.name] as const),
  ['marginfi', 'Project 0'], ['solend', 'Save (Solend)'], ['save', 'Save (Solend)'], ['pumpfun', 'Pumpfun + PumpSwap'], ['pumpswap', 'Pumpfun + PumpSwap'],
]);
export const keyOf = (slug: string): string | null => KEY_OF_SLUG.get(slug) ?? null;
export const slugOf = (key: string): string | null => SLUG_OF.get(key) ?? null;

// ---- Events ---------------------------------------------------------------------------------------

const SETTINGS = /^(ConfigChange|Guardian|Pause|LimitChange|SignerGroups|Timelock|Threshold|Signer|Voters|ExternalAdmin|AdminKey|AdminHandover|AuthorityChange|MintAuthority|DVNConfig|OFTRoute|GovernanceConfig)/;

// Who holds an upgrade key, from the curated entries, for the changes the log only gives an address for.
const HOLDER = new Map(PROTOCOLS.flatMap((p): [string, string][] => {
  const a = p.authorityAddress;
  if (!a) return [];
  if (/^(Squads|Serum)/.test(p.version) && p.threshold > 0) return [[a, `${p.name} vault (${p.threshold} of ${p.activeVoters || p.totalMembers} signers, ${p.hasTimelock ? `${p.timelockLabel} timelock` : 'no timelock'})`]];
  return p.version === 'Single Signer' ? [[a, `${a.slice(0, 8)}... (one ordinary wallet)`]] : p.version === 'Realms DAO' ? [[a, `${p.name} governance treasury (vote)`]] : [];
}));
const keyName: KeyName = start => { const hits = [...HOLDER].filter(([a]) => a.startsWith(start)); return hits.length === 1 ? hits[0][1] : null; };

/** One event in the words every solgov surface uses. A second sentence goes in `detail`. */
export function describeEvent(e: { type: string; detail?: string; protocol?: string }): { label: string; detail: string | null } {
  const d = e.detail ?? '';
  if (e.type === 'ProgramUpgrade') {
    const named = /^(.+?) upgraded:/.exec(d), id = /program ([1-9A-HJ-NP-Za-km-z]{8,44})/.exec(d);
    return { label: 'Program code updated', detail: named ? named[1] : id ? `Program ${id[1].slice(0, 8)}...` : null };
  }
  const [label, ...rest] = sayEvent({ ...e, protocol: e.protocol ?? '' }, keyName).split(/\. (?=Before this )/);
  return { label, detail: rest.join('. ') || null };
}

const groupOf = (type: string): EventGroup => (type === 'ProgramUpgrade' ? 'code' : SETTINGS.test(type) ? 'settings' : 'activity');

// Earlier names the activity log still carries.
const FORMER: Record<string, string> = { Marginfi: 'Project 0', Velocity: 'Drift', Solend: 'Save (Solend)', Save: 'Save (Solend)' };
function keyForLabel(label: string): string | null {
  if (SLUG_OF.has(label)) return label;
  const f = family(label);
  return SLUG_OF.has(f) ? f : FORMER[f] ?? null;
}

function toEvent(e: ActivityEvent | RawChange & { protocol: string }, i: number): EventView {
  const key = keyForLabel(e.protocol);
  const { label, detail } = describeEvent(e);
  const at = e.timestamp || e.date;
  // "Kamino (kLend)" names one part of a protocol: the part is kept apart so a page can show it on its own.
  // The name itself can end in brackets, as in "Save (Solend) (Lending)".
  const inner = key && e.protocol !== key ? /\((.*)\)\s*$/.exec(e.protocol.startsWith(`${key} (`) ? e.protocol.slice(key.length) : e.protocol)?.[1].trim() ?? null : null;
  const base = key ? displayName(key).replace(/\s*\(formerly [^)]*\)\s*$/, '') : e.protocol;
  // "Mobile Fanout (mfan)" drops its short code, and a part that only repeats the start of the program
  // address already shown in the row is left out.
  const named = inner ? partName(inner) : null;
  // A program with no name is logged under the first four characters of its address.
  const on = named && !(named.length === 4 && detail?.startsWith(`Program ${named}`)) ? named : null;
  const part = on && on !== base && !detail?.startsWith(`Program ${on}`) ? on : null;
  return {
    id: `${at}|${e.protocol}|${e.type}|${i}`, at, slug: key ? slugOf(key) : null,
    name: key ? (part ? `${base} (${part})` : displayName(key)) : e.protocol, part, on,
    type: e.type, label, detail, group: groupOf(e.type), does: e.type === 'ProgramUpgrade' ? programWords(e.protocol)?.does ?? null : null,
  };
}

// One upgrade can be logged live and again, hours later, by the daily check, whose text holds the real
// time. The live row is kept because it has the program address. Each program's own deploy record then
// adds any upgrade neither of them has.
type Row = ActivityEvent | RawChange & { protocol: string };
interface Deploy { id: string; name: string | null; protocol: string; deployedAt: string | null }
const SAME_UPGRADE_MS = 3 * 60_000;
function upgradeTime(e: Row): number {
  const m = /upgraded:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s*(BST|GMT)/i.exec(e.detail ?? '');
  return m ? Date.parse(`${m[1]}T${m[2]}:00Z`) - (m[3].toUpperCase() === 'BST' ? 3600_000 : 0) : Date.parse(e.timestamp || e.date);
}
// `all` keeps deploys from before the log began, for a page that shows one protocol's whole record.
function dedupe(rows: Row[], deploys: Deploy[] = [], all = false) {
  const daily = (e: Row) => e.type === 'ProgramUpgrade' && / upgraded:\s*\d{4}-/.test(e.detail ?? '');
  const live = rows.filter(e => e.type === 'ProgramUpgrade' && !daily(e));
  const oldest = rows.reduce((t, e) => Math.min(t, Date.parse(e.timestamp || e.date) || t), Infinity);
  const added: Row[] = deploys.filter(d => {
    const t = Date.parse(d.deployedAt ?? '');
    return (all ? t > 0 : t >= oldest) && !live.some(e => e.detail?.includes(`program ${d.id.slice(0, 8)}`) && Math.abs(upgradeTime(e) - t) <= 3600_000);
  }).map(d => ({ type: 'ProgramUpgrade', protocol: d.name ? `${d.protocol} (${d.name})` : d.protocol, timestamp: d.deployedAt!, date: d.deployedAt!.slice(0, 10), detail: `Program code updated (program ${d.id})` }));
  const known = [...live, ...added].map(e => ({ f: family(e.protocol), t: upgradeTime(e) }));
  const events = [...rows.filter(e => !daily(e) || !known.some(k => k.f === family(e.protocol) && Math.abs(k.t - upgradeTime(e)) <= SAME_UPGRADE_MS)), ...added].map(e => {
    if (!daily(e)) return e;
    const at = new Date(upgradeTime(e)).toISOString();
    return { ...e, timestamp: at, date: at.slice(0, 10) };
  });
  const seen = new Set<string>();
  return events.filter(e => {
    const at = e.timestamp || e.date;
    const k = `${e.type === 'ProgramUpgrade' ? at.slice(0, 13) : at.slice(0, 16)}|${e.protocol}|${e.type}|${e.type === 'ProgramUpgrade' ? describeEvent(e).detail ?? '' : e.detail ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Control of a program's code moving to another key, once for each move however many programs went with it.
function moveView(m: KeyMove, i: number): EventView {
  const key = keyForLabel(m.protocol), at = new Date(m.at).toISOString(), from = movedFrom(m);
  const name = key ? displayName(key) : m.protocol, own = (s: string) => s.replace(`${m.protocol}'s own`, `${name.replace(/\s*\(formerly [^)]*\)\s*$/, '')}'s own`);
  return { id: `${at}|${m.protocol}|AuthorityChange|${i}`, at, slug: key ? slugOf(key) : null, name, part: null, on: null, type: 'AuthorityChange', label: own(moveSay(m)), detail: from ? `Before this it was held by ${own(from)}` : null, group: 'settings' };
}

// Several setting changes to one multisig on one day become one line with its parts, e.g. "Signers went from 8 to 5".
// Repeated approvals and transactions on one day are counted on one line.
export function groupBursts(raw: (ActivityEvent | RawChange & { protocol: string })[]): EventView[] {
  const isMove = (e: Row) => !!keyMove({ ...e }, keyName);
  const sorted = raw.filter(e => !isMove(e)).sort((a, b) => (b.timestamp || b.date).localeCompare(a.timestamp || a.date));
  const out: EventView[] = keyMoves(raw.filter(isMove), keyName).map(moveView);
  const open = new Map<string, { view: EventView; raw: typeof raw }>();
  sorted.forEach((e, i) => {
    const v = toEvent(e, i);
    if (v.group === 'code' || v.group === 'settings' && !isSetting(e)) { out.push(v); return; }
    const k = `${e.protocol}|${v.group === 'activity' ? eventName(e) ?? v.type : e.multisig ?? ''}|${v.at.slice(0, 10)}`;
    const hit = open.get(k);
    if (!hit) { open.set(k, { view: v, raw: [e] }); out.push(v); return; }
    if (!hit.view.parts) hit.view.parts = [{ ...hit.view }];
    hit.view.parts.push(v);
    hit.raw.push(e);
  });
  for (const { view, raw: rows } of open.values()) {
    if (!view.parts) continue;
    view.detail = null;
    if (view.group === 'activity') { view.label = timesOver(rows[0], rows.length); continue; }
    const words = settingsFrom(rows.map(r => ({ ...r, protocol: view.name })))[0]?.words;
    view.label = words ? joined(words).replace(/^./, c => c.toUpperCase()) : 'The settings of this multisig were changed and then set back';
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

// ---- Exploits -------------------------------------------------------------------------------------

interface Hack { date: string; protocol: string; chain?: string; amountUsd: number; category: string; rootCause?: string; recovered?: string; recoveryNote?: string; pledged?: boolean; affectedProtocols?: string[]; link?: string; estimated?: boolean; solanaUsd?: number }
const CATEGORY: Record<string, string> = { contract: 'Contract code', signer: 'Signer or key', wallet: 'Wallet', oracle: 'Prices', vote: 'Token vote', undisclosed: 'Not disclosed', systems: 'Company systems', companywallet: 'Company wallet', supplier: 'A supplier', otherchain: 'Another chain' };
const RECOVERED = new Set(['full', 'partial', 'none']);

function exploitView(h: Hack, chain: string, i: number): ExploitView {
  const key = chain === 'Solana' ? keyForLabel(h.protocol) ?? PROTOCOLS.find(p => h.protocol.startsWith(`${p.name} `))?.name ?? null : null;
  return {
    id: `${chain}-${h.date}-${i}`, date: h.date, name: h.protocol, slug: key ? slugOf(key) : null, chain: h.chain ?? chain, amountUsd: h.amountUsd,
    category: h.category, categoryLabel: CATEGORY[h.category] ?? humaniseEventType(h.category),
    recovered: h.recovered && RECOVERED.has(h.recovered) ? h.recovered as ExploitView['recovered'] : null,
    pledged: h.pledged === true, note: h.recoveryNote ?? null, summary: EXPLOITS_PLAIN[`${h.date} ${h.protocol}`] ?? h.rootCause ?? null, detail: h.rootCause ?? null, affected: h.affectedProtocols ?? [], link: h.link ?? null,
    estimated: h.estimated === true, solanaUsd: h.solanaUsd ?? 0,
  };
}

const SOLANA_HACKS = (solanaHacks.hacks as Hack[]).filter(h => h.category !== 'excluded');
const COMPANY_HACKS: ExploitView[] = (companyHacks.hacks as Hack[]).map((h, i) => exploitView(h, 'Company', i)).sort((a, b) => b.date.localeCompare(a.date));
export const returned = (x: ExploitView) =>
  x.pledged ? 'Pledged by the team' : x.recovered === 'full' ? 'In full' : x.recovered === 'partial' ? 'In part' : x.recovered === 'none' ? 'None recorded' : 'Not recorded';
const ALL_EXPLOITS: ExploitView[] = [
  ...SOLANA_HACKS.map((h, i) => exploitView(h, 'Solana', i)),
  ...(evmHacks.hacks as Hack[]).filter(h => h.category !== 'excluded').map((h, i) => exploitView(h, 'EVM', i)),
  ...(otherHacks.hacks as Hack[]).filter(h => h.category !== 'excluded').map((h, i) => exploitView(h, 'Other', i)),
].sort((a, b) => b.date.localeCompare(a.date));

// ---- Protocols ------------------------------------------------------------------------------------

const LISTED_PROGRAMS = new Set(PROTOCOLS.flatMap(p => (p.programs ?? []).map(x => x.id)));

function otherProgramsOf(name: string, live: LiveDataResult): { otherPrograms: OtherProgram[]; keysSharedWith: string[] } {
  const otherPrograms = programsUnderKeys(name, live.liveProgramDeploys?.keyPrograms, LISTED_PROGRAMS);
  return { otherPrograms, keysSharedWith: [...new Set(otherPrograms.flatMap(x => x.sharedWith).map(displayName))] };
}

function protocolView(p: Protocol, live: LiveDataResult, llama: DefiLlamaData): PView {
  const name = displayName(p.name);
  const shortName = name.replace(/\s*\(formerly [^)]*\)\s*$/, '');
  const kind = kindOf(p);
  const tvl = llama.tvl[p.name] ?? null;
  const cb = breakerFor(p.name, live.liveCircuitBreakers?.protocols ?? null);
  const targets = live.liveAdminWatch?.targets.filter(t => t.protocol === p.name) ?? [];
  const target = adminKeysOf(live.liveAdminWatch, p.name);
  const activeKeys = target?.fields.filter(f => f.kind === 'active') ?? [];
  const adminText = target ? adminKeysPlain(target) : null;
  const exploits = exploitsFor(p.name, SOLANA_HACKS);
  const direct = (h: Hack) => happenedAt(p.name, h.protocol);
  const g = guidesCheck(p, name, tvl, { breaker: cb, adminKeys: adminText });
  const tally = (t: { meets: number; of: number }) => (t.of ? `${t.meets} of ${t.of}` : 'n/a');
  const deploys = live.liveProgramDeploys?.programs ?? {};
  const builds = new Map((live.liveVerifiedBuilds?.programs ?? []).map(b => [b.programId, b]));
  const multisig = kind === 'multisig';
  const signed = multisig || kind === 'guardians';
  const threshold = signed ? p.threshold : null, voters = signed ? effectiveVoters(p) : null, members = signed ? p.totalMembers : null;
  // A wallet that holds the upgrade key can use it at once, so its wait is none rather than unknown.
  const timelockSeconds = kind === 'single-key' ? Math.max(0, p.timelockSeconds) : (signed || kind === 'groups') && p.timelockSeconds >= 0 ? p.timelockSeconds : null;
  const council = kind === 'dao' ? councilOf(p.governanceRoles?.find(r => r.address === p.authorityAddress)) : null;
  const signers = multisig && p.members?.length ? p.members.map(signerView) : null;
  const readAt = live.liveStates[p.name]?.lastChecked ?? null;
  return {
    slug: slugOf(p.name)!, key: p.name, name, shortName, category: p.category, logo: logoSrc(p.name),
    tvl, volume24h: llama.volume24h[p.name] ?? null,
    kind, version: p.version,
    threshold, voters, members, signers, timelockSeconds,
    timelockText: timelockText(p), council, groups: p.signerGroups ?? null,
    programTimelockNote: p.programTimelock ? p.programTimelockNote ?? null : null,
    benchmark: benchmark(p),
    rolesText: rolesLabel(p),
    breaker: { kind: cb.kind, label: BREAKER_LABEL[cb.kind], summary: cb.summary, limits: cb.limits ?? [], controllers: cb.controllers ?? [], note: cb.note ?? null, readAt: cb.readAt ?? null },
    admin: target ? {
      text: adminText!.charAt(0).toUpperCase() + adminText!.slice(1),
      short: holderShort(activeKeys[0]?.holder), more: Math.max(0, activeKeys.length - 1),
      keys: targets.flatMap(t => t.fields.map(f => ({ label: f.label, holder: f.holderText, value: f.value, pending: f.kind === 'pending', handoverProposed: f.handoverProposed ?? false, lastChange: f.lastChange?.at ?? null, since: f.watchingSince, account: t.account, accountName: t.name }))),
      readAt: live.liveAdminWatch?.generatedAt ?? null,
    } : null,
    adminNote: kind === 'groups' ? { short: 'Same key as the code', text: 'The key that upgrades the code also sets the options.' }
      : kind === 'guardians' ? { short: 'The guardians', text: 'The guardians sign changes to the settings in the same way as changes to the code.' }
      : SETTINGS_KEY_NOTES[p.name] ?? null,
    configAuthority: multisig ? (p.configAuthority ?? null) : null,
    multisigAddress: address(p.multisigAddress), authorityAddress: address(p.authorityAddress),
    lastUpgrade: p.lastUpgrade && /^\d{4}/.test(p.lastUpgrade) ? p.lastUpgrade : null, upgradesLast30d: p.upgradesLast30d,
    verifiedBuild: p.verifiedBuild ?? null, verifiedBuildNote: p.verifiedBuildNote ?? null,
    // The date on record describes the profile's own reading, so it shows only while the live check agrees.
    buildsCheckedAt: (p.programs ?? []).some(x => builds.has(x.id)) ? live.liveVerifiedBuilds!.scannedAt : null, buildDate: p.verifiedBuild === true && GOV_PROFILES[p.name]?.verifiedBuild ? (GOV_PROFILES[p.name].verifiedBuildDate ?? null) : null,
    pendingRead: pendingRead(p, live),
    // The largest first, with any that can pay any address ahead of the rest.
    spendingLimits: (spendingLimitsFor(p.name, live) ?? [])
      .sort((a, b) => Number(!b.destinations.length) - Number(!a.destinations.length) || (b.amount ?? 0) - (a.amount ?? 0))
      .map(l => ({ amount: `${l.amount?.toLocaleString('en-GB', { maximumFractionDigits: 2 }) ?? ''} ${l.symbol ?? 'tokens'}`.trim(), text: l.text.replace(/ without the usual approvals$/, ''), multisig: l.multisigName === p.name ? null : l.multisigName, account: l.address })),
    pending: pendingFor(p.name, live).map(x => ({ id: x.proposalIndex, kind: pendingKind(x), status: x.status === 'Approved' ? 'Approved' as const : 'Collecting approvals' as const, approvals: x.approvals, needed: x.threshold, date: pendingDate(x), multisig: x.multisig, note: (x as { staleMeaning?: string }).staleMeaning ?? null, account: x.proposalPda, detail: x.detail, timelockSeconds: x.timelockSeconds })),
    // The page shows the circuit breaker, admin keys, roles, insurance, proposals and exploits in their own places.
    plain: plainEnglish(p, name, {
      breaker: cb, adminKeys: adminText, pending: pendingCounts(p.name, live).counts,
      exploits: exploits.map(h => ({ date: h.date, amountUsd: h.amountUsd, protocol: h.protocol, affected: !direct(h) })),
    }, ['control', 'figure', 'wait', 'upgrade']),
    programs: (p.programs ?? []).map(x => ({ name: x.name, id: x.id, authority: x.authority, lastDeploy: deploys[x.id]?.deployedAt ?? null, sizeKB: deploys[x.id]?.sizeKB ?? null, verified: builds.get(x.id)?.verified ?? null, source: builds.get(x.id)?.verified && /^https:\/\/(github|gitlab)\.com\//.test(builds.get(x.id)?.repo ?? '') ? builds.get(x.id)!.repo : null })),
    ...otherProgramsOf(p.name, live),
    multisigs: multisigsOf(p, {
      path: { kind, threshold, voters, members, timelockSeconds, timelockText: timelockText(p), version: p.version, council, groups: p.signerGroups ?? null },
      signers, readAt, address: address(p.multisigAddress),
    }, live),
    roles: p.governanceRoles ?? [], rolesNote: p.governanceRolesNote ?? null,
    details: detailsOf(p, live),
    holdings: p.upgradeHoldings ?? null,
    guides: {
      sharedMinimum: g.sharedMinimum.result, sharedMinimumText: g.sharedMinimum.definition,
      meetsShared: g.sharedMinimum.result.startsWith('Does not apply') ? null : g.sharedMinimum.result.startsWith('Meets'),
      tally: { squads: tally(g.byGuide.squads), stride: tally(g.byGuide.stride), seal: tally(g.byGuide.seal), strongest: tally(g.strongest) },
      topics: g.topics, alsoReads: g.solgovAlsoReads,
    },
    insurance: { label: insuranceLabel(p), detail: p.insuranceFund?.reimbursementPolicy ?? null, source: p.insuranceFund?.sourceUrl ?? null },
    exploits: exploits.map((h, i) => ({ ...exploitView(h, 'Solana', i), role: direct(h) ? 'exploited' as const : 'affected' as const })),
    notes: p.publicDocs?.other ? { text: p.publicDocs.other, source: p.publicDocs.source ?? null, updatedAt: p.publicDocs.updatedAt ?? null } : null,
    readAt,
    liveRead: live.liveGovernanceNames.has(p.name),
  };
}

// Programs found under a key that no other protocol uses, so each one can only belong here.
const foundDeploys = (p: PView): Deploy[] => p.otherPrograms.filter(x => !x.sharedWith.length).map(x => ({ id: x.id, name: x.name, protocol: p.key, deployedAt: x.lastDeploy }));

function buildSite(live: LiveDataResult, llama: DefiLlamaData): Site {
  const list = live.protocols.map(p => protocolView(p, live, llama));
  const byKey = new Map(list.map(p => [p.key, p]));
  return {
    list,
    bySlug: slug => { const key = KEY_OF_SLUG.get(slug.toLowerCase()); return key ? byKey.get(key) ?? null : null; },
    events: groupBursts(dedupe(live.liveActivity.filter(e => e.protocol && e.protocol !== 'Unknown' && isChangeEvent(e)), Object.entries(live.liveProgramDeploys?.programs ?? {})
      .map(([id, d]): Deploy => ({ id, ...d })).concat(list.flatMap(foundDeploys)))),
    exploits: ALL_EXPLOITS,
    exploitsUpdated: (solanaHacks as { updatedAt?: string }).updatedAt ?? null,
    companyHacks: COMPANY_HACKS, companyHacksUpdated: companyHacks.updatedAt,
    asOf: live.newestScan, oldestRead: live.lastScan,
    source: live.dataSource === 'static' ? 'loading' : live.isLive ? 'live' : 'fallback',
    stale: live.dataSource !== 'static' && (!live.isLive || live.staleEntries > 0),
    tvlSource: tvlSourceLabel(llama),
    tvl: llama.tvl,
    live,
  };
}

export function useSite(): Site {
  const live = useLiveData(PROTOCOLS);
  const llama = useDefiLlama();
  return useMemo(() => buildSite(live, llama), [live, llama]);
}

// ---- Per-protocol history -------------------------------------------------------------------------

export interface History { loading: boolean; failed: boolean; events: EventView[]; states: HistoryState[]; since: string | null }

// Events cover the whole protocol. The rebuilt settings are those of one multisig, the one being drawn.
function buildHistory(p: PView, ms: MultisigView | null, raw: (RawChange & { protocol: string })[]): Pick<History, 'events' | 'states' | 'since'> {
  const deploys: Deploy[] = [...p.programs.map(x => ({ id: x.id, name: x.name, protocol: p.key, deployedAt: x.lastDeploy })), ...foundDeploys(p)];
  // The log names some parts by a short code, so each row takes the name this page uses for its multisig or program.
  const nameOf = (e: RawChange) => {
    const id = e.type === 'ProgramUpgrade' ? /program ([1-9A-HJ-NP-Za-km-z]{8,})/.exec(e.detail ?? '')?.[1] : null;
    return id ? deploys.find(d => d.id.startsWith(id))?.name : e.multisig && p.multisigs.length > 1 ? p.multisigs.find(m => m.address === e.multisig)?.name : null;
  };
  const rows = dedupe(raw.filter(isChangeEvent), deploys, true).map(e => { const n = nameOf(e); return n ? { ...e, protocol: `${p.key} (${n})` } : e; }) as typeof raw;
  const events = groupBursts(rows);
  const s = ms?.path;
  if (!s || s.kind !== 'multisig' || ms.basis !== 'read' || !ms.address || s.threshold === null || s.voters === null || s.members === null) return { events, states: [], since: null };
  const states = rebuildStates(
    { threshold: s.threshold, voters: s.voters, members: s.members, timelockSeconds: s.timelockSeconds, allMembersVote: s.voters === s.members },
    rows, ms.address,
  );
  return { events, states, since: states.length > 1 ? states[1].from : null };
}

export function useHistory(p: PView | null, ms: MultisigView | null): History {
  const key = p?.key ?? null;
  const [got, setGot] = useState<{ key: string; rows: (RawChange & { protocol: string })[] | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    fetch(`/api/v1/changelog/${encodeURIComponent(key)}?limit=500`)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(j => { if (!cancelled) setGot({ key, rows: Array.isArray(j?.events) ? j.events : null }); })
      .catch(() => { if (!cancelled) setGot({ key, rows: null }); });
    return () => { cancelled = true; };
  }, [key]);
  return useMemo(() => {
    const ready = !!p && got?.key === p.key;
    if (!p || !ready || !got.rows) return { loading: !ready, failed: ready, events: [], states: [], since: null };
    return { loading: false, failed: false, ...buildHistory(p, ms, got.rows) };
  }, [p, ms, got]);
}
