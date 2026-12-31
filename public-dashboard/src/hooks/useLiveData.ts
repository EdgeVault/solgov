// Live state and historical aggregate hook backed by the solgov public API, with a bundled snapshot as fallback.

import { useState, useEffect, useMemo } from 'react';
import { withHoldings, type HoldingsRead, type Protocol } from '../data/protocols';
import { withSignerGroups, type LiveSignerGroups } from '../lib/signerGroups';
import { isIssuers, type LiveIssuers } from '../lib/issuers';
import { isStakePools, type LiveStakePools } from '../lib/stakepools';
import { isProgramMoney, type LiveProgramMoney } from '../lib/programmoney';
import snapshot from '../data/live-snapshot.json';
import deploysSnapshot from '../data/program-deploys.json';
import { decodeRole, canVote } from '../lib/roles';
import { effectiveVoters, meetsSquadsBenchmark } from '../lib/benchmark';
import { formatTimelock, parseTime } from '../lib/time';
import { dropNotTheirs } from '../lib/notTheirs';
import type { CircuitBreaker } from '../data/circuit-breakers';

const API_URL = '/api/state';
const HISTORICAL_URL = '/api/historical';

// A successful fetch older than this no longer counts as live (the poll runs every 2 minutes).
const LIVE_MAX_AGE_MS = 10 * 60 * 1000;
// Per-protocol reads older than this are counted as stale in the header.
const STALE_ENTRY_MS = 24 * 60 * 60 * 1000;
// Verified-build scans older than this are ignored and the static flag is shown instead.
const VERIFIED_BUILDS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface ActivityEvent {
  date: string;
  timestamp: string;
  protocol: string;
  type: string;
  detail: string;
  multisig?: string;
}

export interface DaoProfile {
  name: string;
  realm: string;
  updatedAt: string;
  quorumLabel: string;
  timelockHours: number;
  votingPeriodHours: number;
  proposalThresholdRaw: number;
  proposalThresholdTokens: number;
  tokenMcapUsd: number;
  costToSeizeUsd: number;
  governanceHeldSol: number;
  governanceHeldUsd: number;
  holdsTokens: boolean;
  holdsUnpricedTokens: boolean;
  voterWeightPlugin: boolean;
  council?: { seats: number; threshold: number; lowest: number } | null; // left out by reads made before 23 December 2026
  liveProposals: number;
  totalProposals: number;
}

interface OracleProfile {
  protocol: string;
  program: string;
  networks: string[];
  sources: { program: string; name: string; sampleFeed: string; refs: number }[];
  unclassified: string[];
  status: 'multi-source' | 'single-network' | 'review' | 'unresolved';
  scannedAt: string;
}

export interface IndependenceGroup {
  team: string;
  context: 'live' | 'case-study';
  note?: string;
  multisigs: { label: string; address: string | null; memberCount: number }[];
  independenceScore: number;
  independencePct: number;
  totalSignerPositions: number;
  uniqueSigners: number;
  pairwiseOverlap: { a: string; b: string; shared: number; sharedPctOfMinSet: number }[];
}

export interface PendingUpgrade {
  protocol: string;
  multisig: string;
  proposalIndex: number;
  proposalPda: string;
  status: 'Active' | 'Approved';
  approvals: number;
  rejections: number;
  threshold: number;
  timelockSeconds: number;
  kind: 'ProgramUpgrade' | 'SetUpgradeAuthority' | 'ProgramClose' | 'ProgramExtend' | 'ConfigChange' | 'OtherVaultTx';
  programId: string | null;
  detail: string;
}

interface VerifiedBuildProgram {
  programId: string;
  name: string;
  protocol: string;
  upgradeAuthority: string;
  verified: boolean;
  signer: string | null;
  signerIsUpgradeAuthority: boolean;
  pdaExists: boolean;
  repo: string | null;
  commit: string | null;
  matchesDeployed: boolean | null;
}

interface TokenTransparency {
  scannedAt: string;
  tokens: any[];
  programs: { protocol: string; programId: string; name: string; securityMetadata: { exists: boolean; mutable: boolean | null }; securityTxt: { present: boolean; contacts?: string; policy?: string; name?: string } }[];
}

export interface MonitorState {
  [name: string]: any;
}

// The same multisig reported by the scanner under an older protocol name.
const ALIASES: Record<string, string> = {
  'Pumpfun': 'Pumpfun + PumpSwap',
  'Huma': 'Huma Finance',
};

// Secondary multisigs of a tracked protocol. Their threshold, members and timelock describe a
// different multisig, so they never replace the headline entry. Labels of the form
// "<tracked protocol> (<role>)" are treated the same way (see secondaryParent).
const SECONDARY: Record<string, string> = {
  'Raydium (treasury)': 'Raydium',
  'deBridge (governance multisig)': 'deBridge',
  'Onre Finance (treasury)': 'Onre Finance',
  'Drift (interim recovery)': 'Drift',
  'Voltr (former 3/5)': 'Voltr',
  'Jito (program upgrade)': 'Jito',
};

// Activity events keep their previous family mapping: a treasury event is shown under the protocol.
const NAME_MAP: Record<string, string> = {
  ...ALIASES,
  'deBridge (governance multisig)': 'deBridge',
  'Raydium (treasury)': 'Raydium',
};

function isObj(v: unknown): v is Record<string, any> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

// Keeps only object and array values at the top level, so one null or primitive in the response
// cannot break every loop below.
export function sanitiseState(raw: unknown): MonitorState | null {
  if (!isObj(raw)) return null;
  const out: MonitorState = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v && typeof v === 'object') out[k] = v;
  }
  return dropNotTheirs(out) as MonitorState;
}

interface LiveProtocolState {
  pendingProposals?: number | null; // null when the multisig was not read
  threatAlerts?: { signer: string; category: string; severity: string; detail: string; detectedAt: string; signature?: string; precedent: string }[];
  signerBalances?: Record<string, number>;
  programAuthorities?: Record<string, string>;
  lastChecked?: string;
}

// A protocol's further multisigs as last read, keyed by multisig address.
interface LiveMultisig { label: string; threshold: number; members: { key: string; role: string }[]; permsRead: boolean; timelockSeconds: number; lastChecked: string | null }

export interface HistoricalProtocolState {
  totalTxs?: number;
  approvedProposals?: number;
  rejectedProposals?: number;
  cancelledProposals?: number;
  configChanges?: number;
  configDates?: string[];
  spendingLimitUses?: number;
  programUpgrades?: number;
  uniqueFeePayers?: Record<string, number>;
  lastUpdated?: string;
}

// Governance activity per multisig address, read from each multisig's full transaction history
// (sentinel/src/gov-activity.ts). Keyed by address so a count can only attach to the multisig it
// was read from.
export interface GovActivityEntry {
  name: string;
  version: string;
  complete: boolean;
  created: string | null;
  lastTxAt: string | null;
  totalTxs: number;
  configChanges: number;
  configDates: string[];
  membersAdded: number;
  membersRemoved: number;
  thresholdChanges: number;
  timelockChanges: number;
  offHoursConfigChanges: { offHours: number; total: number };
  totalMembers: number | null;
  activeVoters90d: number | null;
  voterRate: number | null;
  neverSignedCount: number | null;
  proposers: number;
  approvers: number;
  executors: number;
  rubberStampSigners: number;
  approvedProposals: number;
  rejectedProposals: number;
  cancelledProposals: number;
  spendingLimitUses: number;
  avgExecuteTimeH: number;
  fastestExecuteH: number;
  slowestExecuteH: number;
  executionSamples: number;
  topFeePayerPct: number | null;
}
interface GovActivity { generatedAt: string; entries: Record<string, GovActivityEntry> }

// A Squads V4 spending limit on a tracked multisig (sentinel/src/spending-limits.ts).
export interface SpendingLimit {
  address: string; multisigName: string; multisig: string; symbol: string | null; mint: string;
  amount: number | null; remaining: number | null; period: string; wallets: string[]; destinations: string[]; text: string;
}

// What each multisig holds in its own vaults (sentinel/src/scan-upgrade-holdings.ts), by address.
export interface MultisigMoney { usd: number; unpricedTokens: number; vaults: { index: number; address: string; sol: number; usd: number; tokens: { symbol: string | null; usd: number }[] }[]; readAt: string }

// How much money ties one protocol to another (sentinel/src/exposure-scan.ts).
export interface ExposureLink { usd: number; kind: 'held' | 'placed' | 'behind'; parts: { label: string; usd: number }[]; overlap?: number; least?: boolean; reported?: boolean; readAt: string }
export interface TokenPlaces { symbol: string; source: string; supplyUsd: number; places: { name: string; kind: 'protocol' | 'bridge'; usd: number }[]; readAt: string }
export interface LiveExposure { scannedAt: string; links: Record<string, Record<string, ExposureLink>>; holds: Record<string, number>; tokens: TokenPlaces[]; read: string[] }

// Latest deploy of every tracked program, read from its ProgramData (sentinel/src/program-deploys.ts).
export interface ProgramDeploys {
  scannedAt: string;
  programs: Record<string, { protocol: string; name: string; deployedAt: string | null; authority: string | null; sizeKB?: number }>;
  protocols: Record<string, { lastDeployAt: string; programId: string }>;
  multisigs?: Record<string, { version: 'V4' | 'V3'; threshold: number; voters: number; members: number; timelockSeconds: number; roleSeparation: boolean }>;
  // Every other program the same keys can replace, read once a day.
  keyPrograms?: { readAt: string; protocols: Record<string, string[]>; programs: Record<string, { key: string; name: string | null; deployedAt: string | null; lastUsedAt: string | null }> };
}

const CACHE_KEY = 'solgov-live-state-v1';

function readCache(): MonitorState | null {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(CACHE_KEY) : null;
    return raw ? sanitiseState(JSON.parse(raw)) : null;
  } catch { return null; }
}

function writeCache(state: MonitorState) {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(CACHE_KEY, JSON.stringify(state));
  } catch {}
}

function buildSnapshot(): MonitorState | null {
  const s = sanitiseState(snapshot);
  if (!s) return null;
  return Object.keys(s).some(k => !k.startsWith('_')) ? s : null;
}

// Exported with mergeLiveState so the solgov MCP server applies exactly the same merge as the table.
export type LoadedState = { data: MonitorState; source: 'live' | 'fallback'; fetchedAt: number };

export interface LiveDataResult {
  protocols: Protocol[];
  // Oldest per-protocol read among tracked headline entries, so a partial refresh is visible.
  lastScan: string | null;
  newestScan: string | null;
  staleEntries: number;
  trackedEntries: number;
  // True only when the data came from a successful API fetch in the last few minutes. False when the
  // browser cache or the build-time snapshot is being shown.
  isLive: boolean;
  dataSource: 'live' | 'fallback' | 'static';
  // Protocols whose threshold, members and timelock were taken from the live state in this render.
  liveGovernanceNames: Set<string>;
  liveStates: Record<string, LiveProtocolState>;
  liveMultisigs: Record<string, LiveMultisig>;
  liveActivity: ActivityEvent[];
  liveIntegrity: any | null;
  liveHistorical: Record<string, HistoricalProtocolState>;
  historicalAsOf: string | null;
  liveDaos: DaoProfile[];
  liveOracles: OracleProfile[];
  liveIndependence: { computedAt: string; groups: IndependenceGroup[] } | null;
  livePendingUpgrades: { scannedAt: string; results: PendingUpgrade[]; multisigsRead?: { name: string; address: string }[] } | null;
  liveSpendingLimits: { scannedAt: string; limits: SpendingLimit[] } | null;
  liveVerifiedBuilds: { scannedAt: string; programs: VerifiedBuildProgram[]; protocols: Record<string, { anyVerified: boolean; verifiedCount: number; totalPrograms: number }> } | null;
  liveTokenTransparency: TokenTransparency | null;
  liveMeta: { generatedAt: string; stateFileWrittenAt: string } | null;
  liveOracleConfig: { scannedAt: string; results: any[] } | null;
  liveGovActivity: GovActivity | null;
  liveProgramDeploys: ProgramDeploys | null;
  liveAdminWatch: AdminWatch | null;
  liveCircuitBreakers: LiveCircuitBreakers | null;
  liveExposure: LiveExposure | null;
  liveSignerGroups: LiveSignerGroups | null;
  liveIssuers: LiveIssuers | null;
  liveStakePools: LiveStakePools | null;
  liveProgramMoney: LiveProgramMoney | null;
  liveMultisigMoney: Record<string, MultisigMoney> | null;
  liveTokenHolders: Record<string, unknown> | null; // by protocol, in the shape of data/token-custody.json
}

// Weekly circuit-breaker scan (sentinel/src/circuit-breakers-scan.ts). Protocols that failed to read are
// absent from `protocols` and listed in `failed`; the dashboard keeps its own dated entry for those.
interface LiveCircuitBreakers {
  scannedAt: string;
  complete: boolean;
  failed: { protocol: string; error: string }[];
  protocols: Record<string, CircuitBreaker>;
}

// Admin Watch snapshot (sentinel/src/admin-watch.ts): admin keys inside protocol state accounts.
export type AdminHolder =
  | { kind: 'immutable' }
  | { kind: 'multisig-vault'; address: string; multisigName: string; threshold: number; memberCount: number; timeLock: number; configAuthority: string; version?: 'v3' | 'v4' }
  // vote is left out by reads made before the voting rules were recorded.
  | { kind: 'dao-treasury'; address: string; realmName: string; realm: string; governance: string; vote?: { by: 'holders' | 'council' | 'either'; council?: { threshold: number; seats: number } } }
  | { kind: 'untracked'; address: string; scope?: 'live' | 'replay' | 'unchecked'; wallet?: boolean; quantum?: boolean };
interface AdminWatchField {
  name: string; label: string; kind: 'active' | 'pending'; value: string;
  holder: AdminHolder | null; holderText: string; handoverProposed?: boolean;
  watchingSince: string; lastChange: { at: string; detail: string } | null;
}
export interface AdminWatch {
  generatedAt: string;
  targets: { protocol: string; name: string; account: string; programId: string; fields: AdminWatchField[] }[];
}

export function useLiveData(staticProtocols: Protocol[]): LiveDataResult {
  const [loaded, setLoaded] = useState<LoadedState | null>(null);
  const [historical, setHistorical] = useState<Record<string, HistoricalProtocolState> | null>(null);

  useEffect(() => {
    let cancelled = false;
    // A response that stalls counts as failed, so the page falls back to its saved copy instead of waiting.
    const fetchOpts = (): RequestInit => ({ cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    // Keeps the last good response if there is one; otherwise shows the cache or the build snapshot,
    // clearly marked as not live.
    const showSaved = () => setLoaded(prev => {
      if (prev) return prev;
      const fallback = readCache() ?? buildSnapshot();
      return fallback ? { data: fallback, source: 'fallback', fetchedAt: 0 } : null;
    });
    async function fetchState() {
      try {
        const resp = await fetch(API_URL, fetchOpts());
        if (!resp.ok) throw new Error(`status ${resp.status}`);
        const data = sanitiseState(await resp.json());
        if (!data) throw new Error('unexpected response shape');
        if (cancelled) return;
        setLoaded({ data, source: 'live', fetchedAt: Date.now() });
        writeCache(data);
      } catch {
        if (!cancelled) showSaved();
      }
    }
    async function fetchHistorical() {
      try {
        const resp = await fetch(HISTORICAL_URL, fetchOpts());
        if (resp.ok) {
          const data = sanitiseState(await resp.json());
          if (data && !cancelled) setHistorical(data);
        }
      } catch {}
    }
    fetchState();
    fetchHistorical();
    // On a slow connection the saved copy appears after a short wait, and the live read replaces it.
    const savedTimer = setTimeout(showSaved, 3_000);
    const stateInterval = setInterval(fetchState, 2 * 60 * 1000);
    const historicalInterval = setInterval(fetchHistorical, 15 * 60 * 1000);
    return () => {
      cancelled = true;
      clearTimeout(savedTimer);
      clearInterval(stateInterval);
      clearInterval(historicalInterval);
    };
  }, []);

  const [nowTick, setNowTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNowTick(n => n + 1), 60 * 1000);
    return () => clearInterval(t);
  }, []);

  return useMemo(
    () => mergeLiveState(staticProtocols, loaded, historical, Date.now()),
    // nowTick re-runs the merge once a minute so time windows and the live flag age out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [staticProtocols, loaded, historical, nowTick],
  );
}

// A program or multisig added to the site is missing from the live scan until the server has its new list,
// so until then it takes its last known read from the bundled one. A deploy date only moves forward.
function withBundled(live: ProgramDeploys, bundled: ProgramDeploys): ProgramDeploys {
  const protocols = { ...live.protocols };
  for (const [name, b] of Object.entries(bundled.protocols)) if (!(protocols[name]?.lastDeployAt >= b.lastDeployAt)) protocols[name] = b;
  return {
    ...live, protocols, programs: { ...bundled.programs, ...live.programs }, multisigs: { ...bundled.multisigs, ...live.multisigs },
    keyPrograms: live.keyPrograms ?? bundled.keyPrograms,
  };
}

export function mergeLiveState(
  staticProtocols: Protocol[],
  loaded: LoadedState | null,
  historical: Record<string, HistoricalProtocolState> | null,
  now: number,
): LiveDataResult {
  if (!loaded) {
    return { protocols: staticProtocols, lastScan: null, newestScan: null, staleEntries: 0, trackedEntries: 0, isLive: false, dataSource: 'static', liveGovernanceNames: new Set(), liveStates: {}, liveMultisigs: {}, liveActivity: [], liveIntegrity: null, liveHistorical: {}, historicalAsOf: null, liveDaos: [], liveOracles: [], liveIndependence: null, livePendingUpgrades: null, liveSpendingLimits: null, liveVerifiedBuilds: null, liveTokenTransparency: null, liveMeta: null, liveOracleConfig: null, liveGovActivity: null, liveProgramDeploys: null, liveAdminWatch: null, liveCircuitBreakers: null, liveExposure: null, liveSignerGroups: null, liveIssuers: null, liveStakePools: null, liveProgramMoney: null, liveMultisigMoney: null, liveTokenHolders: null };
  }

  const liveState = loaded.data;
  const isLive = loaded.source === 'live' && now - loaded.fetchedAt <= LIVE_MAX_AGE_MS;
  const ls: any = liveState;
  const knownNames = new Set(staticProtocols.map(p => p.name));

  // Headline key for a protocol: its own name, or an alias the scanner still uses.
  const headlineKeyFor = (name: string): string | null => {
    if (isObj(liveState[name])) return name;
    const alias = Object.keys(ALIASES).find(k => ALIASES[k] === name && isObj(liveState[k]));
    return alias || null;
  };
  // Tracked protocol a secondary label belongs to, or null when the label is itself a headline.
  const secondaryParent = (label: string): string | null => {
    if (knownNames.has(label) || ALIASES[label]) return null;
    if (SECONDARY[label]) return SECONDARY[label];
    const family = label.replace(/\s*\(.*\)\s*$/, '').trim();
    if (family !== label && knownNames.has(family)) return family;
    return null;
  };

  const liveIntegrity = ls._integrity || null;

  const liveActivityRaw: ActivityEvent[] = Array.isArray(ls._activityLog) ? ls._activityLog.filter(isObj) : [];
  const liveActivity: ActivityEvent[] = liveActivityRaw.map(e => ({
    ...e,
    protocol: NAME_MAP[e.protocol] || e.protocol,
  }));

  // Resolve an activity-log label to a dashboard protocol. Upgrade events arrive either as the plain
  // protocol ("Ore") or with the specific program appended ("Raydium (LaunchLab)"). Match the full
  // label first, because one tracked protocol is genuinely named "Save (Solend)", and only then strip
  // the trailing parenthetical to reach the family. The strip is greedy because labels can nest,
  // for example "Helium (Top (topqq))" and "Parcl (Parcl Perps Aux (3parc))".
  const resolveProtocolName = (label: string): string | null => {
    const direct = NAME_MAP[label] || label;
    if (knownNames.has(direct)) return direct;
    const family = label.replace(/\s*\(.*\)\s*$/, '').trim();
    const mapped = NAME_MAP[family] || family;
    return knownNames.has(mapped) ? mapped : null;
  };

  // One upgrade is reported twice: in real time by the listener ("Program 6EF8... upgraded at 10:00
  // UTC") and again in the monitor digest ("Bonding Curve upgraded: 2026-09-15 11:34 BST"), and the
  // digest can repeat across runs. Both are collapsed onto the hour the upgrade actually happened, and
  // each program updated in that hour counts on its own.
  // The digest carries that time in its text; for a listener event the event timestamp is the time.
  const upgradeHourKey = (e: ActivityEvent): string | null => {
    const m = /upgraded:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2})\s*(BST|GMT)/i.exec(e.detail || '');
    if (m) {
      const t = parseTime(`${m[1]}T${m[2]}:${m[3]}:00Z`);
      if (t !== null) return new Date(t - (m[4].toUpperCase() === 'BST' ? 3600000 : 0)).toISOString().slice(0, 13);
    }
    const t = parseTime(e.timestamp || e.date);
    return t === null ? null : new Date(t).toISOString().slice(0, 13);
  };

  const upgradeCutoffMs = now - 30 * 24 * 60 * 60 * 1000;
  const latestUpgradeByProtocol: Record<string, string> = {};
  const upgradeKeysByProtocol: Record<string, Set<string>> = {};

  const programIn = (e: ActivityEvent) => /program ([1-9A-HJ-NP-Za-km-z]{4})[1-9A-HJ-NP-Za-km-z]*\.\.\./i.exec(e.detail || '')?.[1] ?? '';
  const countUpgrade = (name: string, hour: string, program: string) => {
    const keys = (upgradeKeysByProtocol[name] = upgradeKeysByProtocol[name] || new Set());
    // A digest row names no address, so it only counts when nothing else was recorded in its hour.
    if (program || ![...keys].some(k => k.startsWith(hour))) keys.add(`${hour}|${program}`);
  };
  const named = (e: ActivityEvent) => Number(!/ upgraded:\s*\d{4}-/.test(e.detail || '') && !!programIn(e));

  for (const e of [...liveActivityRaw].sort((a, b) => named(b) - named(a))) {
    if (e.type !== 'ProgramUpgrade' || !e.protocol) continue;
    const name = resolveProtocolName(e.protocol);
    if (!name) continue;
    const hourKey = upgradeHourKey(e);
    if (!hourKey) continue;

    const date = hourKey.slice(0, 10);
    const prev = latestUpgradeByProtocol[name];
    if (!prev || date > prev) latestUpgradeByProtocol[name] = date;

    if (Date.parse(`${hourKey}:00:00Z`) >= upgradeCutoffMs) {
      countUpgrade(name, hourKey, named(e) ? programIn(e) : '');
    }
  }

  // Verified builds are only trusted while the scan is recent; an old scan falls back to the static flag.
  // Live deploy scan, or the bundled snapshot when the API has not served one.
  const bundledDeploys = deploysSnapshot as unknown as ProgramDeploys;
  const programDeploys: ProgramDeploys | null =
    !isObj(ls._programDeploys) ? bundledDeploys :
    isObj(ls._programDeploys.protocols) && isObj(ls._programDeploys.programs) ? withBundled(ls._programDeploys as ProgramDeploys, bundledDeploys) : null;
  // Each program's own deploy record catches an upgrade the activity log missed.
  for (const [id, d] of Object.entries(programDeploys?.programs ?? {})) {
    const t = d.deployedAt ? Date.parse(d.deployedAt) : NaN;
    const name = resolveProtocolName(d.protocol);
    if (name && t >= upgradeCutoffMs && t <= now) countUpgrade(name, d.deployedAt!.slice(0, 13), id.slice(0, 4));
  }
  const vbRaw = ls._verifiedBuilds;
  const vbAt = parseTime(vbRaw?.scannedAt);
  const liveVerifiedBuilds = isObj(vbRaw) && Array.isArray(vbRaw.programs) && vbAt !== null && now - vbAt <= VERIFIED_BUILDS_MAX_AGE_MS ? vbRaw as LiveDataResult['liveVerifiedBuilds'] : null;

  let oldestMs: number | null = null, newestMs: number | null = null;
  let lastScan: string | null = null, newestScan: string | null = null;
  let staleEntries = 0, trackedEntries = 0;
  const liveGovernanceNames = new Set<string>();

  const merged = staticProtocols.map((p) => {
    const headlineKey = headlineKeyFor(p.name);
    const live = headlineKey ? liveState[headlineKey] : undefined;

    if (live) {
      const t = parseTime(live.lastChecked);
      if (t !== null) {
        trackedEntries++;
        if (oldestMs === null || t < oldestMs) { oldestMs = t; lastScan = live.lastChecked; }
        if (newestMs === null || t > newestMs) { newestMs = t; newestScan = live.lastChecked; }
        if (now - t > STALE_ENTRY_MS) staleEntries++;
      }
    }

    // upgradesLast30d is a rolling window, so it is always derived from the live log rather than the
    // static value, which would otherwise stay frozen at whatever it was when protocols.ts was last
    // edited and contradict a live-corrected lastUpgrade.
    const liveLatestUpgrade = latestUpgradeByProtocol[p.name];
    // A protocol added since the last deploy scan keeps the static value until the scan has read it.
    const scanned = !!programDeploys?.protocols?.[p.name];
    let baseUpdated = { ...p, upgradesLast30d: upgradeKeysByProtocol[p.name]?.size ?? (scanned || !p.programs?.length ? 0 : p.upgradesLast30d) };
    // The deploy slot in each program's ProgramData is the authoritative last-upgrade date. The activity
    // log only covers recent events, so it is used only when the deploy scan is unavailable.
    const deployed = programDeploys?.protocols?.[p.name]?.lastDeployAt;
    if (typeof deployed === 'string') {
      baseUpdated = { ...baseUpdated, lastUpgrade: deployed.slice(0, 10) };
    } else if (liveLatestUpgrade && (!p.lastUpgrade || liveLatestUpgrade > p.lastUpgrade)) {
      baseUpdated = { ...baseUpdated, lastUpgrade: liveLatestUpgrade };
    }
    // Governance role multisigs read on-chain: threshold over voting members (total when different, the
    // same form as the Signers column), timelock and role separation replace the typed-in values.
    if (programDeploys?.multisigs && Array.isArray(p.governanceRoles)) {
      baseUpdated = {
        ...baseUpdated,
        governanceRoles: p.governanceRoles.map(r => {
          const live = r.address ? programDeploys.multisigs![r.address] : undefined;
          if (!live || r.status !== 'verified') return r;
          return {
            ...r,
            threshold: `${live.threshold}/${live.voters}${live.voters !== live.members ? ` (${live.members} total)` : ''}`,
            // Squads V3 has no timelock; 'None' keeps the benchmark checks treating it as none.
            timelock: formatTimelock(live.timelockSeconds),
            roleSeparation: live.roleSeparation,
          };
        }),
      };
    }
    // Each program's current upgrade authority, read from its ProgramData.
    if (programDeploys?.programs && Array.isArray(p.programs)) {
      baseUpdated = {
        ...baseUpdated,
        programs: p.programs.map(pr => {
          const live = programDeploys.programs[pr.id];
          return live && typeof live.authority === 'string' ? { ...pr, authority: live.authority } : pr;
        }),
      };
    }
    // Verified builds from the live otter-verify scan replace the static flag. The scan re-validates
    // the deployed hash locally and follows the Solana Explorer's signer policy, so it also catches a
    // build that was verified once and then superseded by a later upgrade, which a static flag cannot.
    // A program the scan could not check (verified: null, counted in unknownCount) is neither verified
    // nor unverified. When nothing was verified and some programs went unchecked, the static flag stays.
    // Only programs on the protocol's own list count. The scan can run from an older list that still
    // holds a program since found to belong to another team. A listed program it did not read is unknown.
    const listed = p.programs ?? [];
    const progs: any[] = listed.map(x => liveVerifiedBuilds?.programs.find((b: any) => b.programId === x.id)).filter(Boolean);
    const verifiedCount = progs.filter(x => x.verified === true).length;
    const anyVerified = verifiedCount > 0;
    if (progs.length > 0 && (anyVerified || (progs.length === listed.length && progs.every(x => x.verified === false)))) {
      // matchesDeployed is the registry's comparison of the deployed hash with the verified build hash.
      // false means the running program is not the build that was verified; it does not say why.
      const mismatch = !anyVerified && progs.some((x: any) => x.pdaExists && x.matchesDeployed === false);
      baseUpdated = {
        ...baseUpdated,
        verifiedBuild: anyVerified ? (verifiedCount === listed.length ? true : 'partial') : false,
        verifiedBuildNote: mismatch ? 'A verified build was published for this program, but the deployed program does not match it' : undefined,
      };
    }

    if (!live || typeof live.threshold !== 'number' || live.threshold === 0 || !Array.isArray(live.members)) return baseUpdated;

    const updated = { ...baseUpdated };
    if (isLive) liveGovernanceNames.add(p.name);

    updated.threshold = live.threshold;
    updated.totalMembers = live.members.length;

    if (typeof live.timeLock === 'number' && live.timeLock >= 0 && p.timelockSeconds !== -1) {
      updated.timelockSeconds = live.timeLock;
      updated.timelockLabel = formatTimelock(live.timeLock);
      updated.hasTimelock = live.timeLock > 0;
    }

    if (isObj(live.memberPerms) && Object.keys(live.memberPerms).length > 0) {
      updated.members = live.members.map((key: string) => ({
        key,
        role: decodeRole(live.memberPerms[key] || 'None'),
      }));
      const roles = new Set(updated.members!.map(m => m.role));
      updated.hasRoleSeparation = roles.size > 1;
      updated.activeVoters = updated.members!.filter(m => canVote(m.role)).length;
    } else if (live.members.length > 0) {
      updated.members = live.members.map((key: string) => ({
        key,
        role: 'Full' as const,
      }));
      updated.activeVoters = live.members.length;
      if (updated.version === 'Squads V3' || updated.version === 'Squads Mesh' || updated.version === 'Serum Multisig') {
        updated.hasRoleSeparation = false;
      }
    }

    if (updated.version === 'Squads V4') {
      updated.meetsMinThreshold = meetsSquadsBenchmark(updated.threshold, effectiveVoters(updated));
    }

    if (typeof live.configAuthority === 'string') {
      updated.configAuthority = live.configAuthority === '11111111111111111111111111111111'
        ? 'autonomous'
        : live.configAuthority;
    }

    return updated;
  });

  const pick = (state: any): LiveProtocolState => ({
    pendingProposals: state.pendingProposals,
    threatAlerts: Array.isArray(state.threatAlerts) ? state.threatAlerts : undefined,
    signerBalances: isObj(state.signerBalances) ? state.signerBalances : undefined,
    programAuthorities: isObj(state.programAuthorities) ? state.programAuthorities : undefined,
    lastChecked: state.lastChecked,
  });

  // Headline entries first, under the protocol name. Secondary multisigs only fill fields the headline
  // lacks (alerts are concatenated); they never overwrite it, and are not listed separately so an
  // alert is not shown twice.
  const liveStates: Record<string, LiveProtocolState> = {};
  const liveMultisigs: Record<string, LiveMultisig> = {};
  const secondaries: [string, string, any][] = [];
  for (const [monitorName, state] of Object.entries(liveState)) {
    if (monitorName.startsWith('_') || !isObj(state)) continue;
    const parent = secondaryParent(monitorName);
    if (parent) { secondaries.push([monitorName, parent, state]); continue; }
    liveStates[ALIASES[monitorName] || monitorName] = pick(state);
  }
  for (const [label, parent, state] of secondaries) {
    const own = pick(state);
    // "Raydium (treasury)" has no address in the state file; the role of that name on the entry supplies it.
    const inner = /\((.*)\)\s*$/.exec(label)?.[1].toLowerCase();
    const addr: string | undefined = typeof state.address === 'string' ? state.address
      : merged.find(p => p.name === parent)?.governanceRoles?.find(r => r.address && r.role.toLowerCase() === inner)?.address ?? undefined;
    if (addr && Array.isArray(state.members) && state.members.length && state.threshold > 0) {
      const perms = isObj(state.memberPerms) ? state.memberPerms : null;
      liveMultisigs[addr] = {
        label, threshold: state.threshold, timelockSeconds: Number(state.timeLock) || 0, permsRead: !!perms,
        members: state.members.filter((k: unknown) => typeof k === 'string').map((key: string) => ({ key, role: perms ? decodeRole(perms[key]) : 'Full' })),
        lastChecked: typeof state.lastChecked === 'string' ? state.lastChecked : null,
      };
    }
    // Alerts keep a note of which multisig raised them.
    if (own.threatAlerts) own.threatAlerts = own.threatAlerts.map(a => (isObj(a) ? { ...a, detail: a.detail ? `${a.detail} (${label})` : label } : a));
    const head = liveStates[parent] || (liveStates[parent] = {});
    if (own.threatAlerts?.length) head.threatAlerts = [...(head.threatAlerts || []), ...own.threatAlerts];
    if (own.programAuthorities) head.programAuthorities = { ...own.programAuthorities, ...(head.programAuthorities || {}) };
    if (own.signerBalances) head.signerBalances = { ...own.signerBalances, ...(head.signerBalances || {}) };
    if (head.pendingProposals === undefined && typeof own.pendingProposals === 'number') head.pendingProposals = own.pendingProposals;
  }

  // Historical counts belong to one multisig each, so secondary entries stay under their own label.
  const liveHistorical: Record<string, HistoricalProtocolState> = {};
  let historicalAsOf: string | null = null;
  if (historical) {
    for (const [monitorName, h] of Object.entries(historical)) {
      if (!isObj(h)) continue;
      const dashName = ALIASES[monitorName] || monitorName;
      if (liveHistorical[dashName] && dashName !== monitorName) continue;
      liveHistorical[dashName] = h as HistoricalProtocolState;
      const lu = (h as HistoricalProtocolState).lastUpdated;
      if (typeof lu === 'string' && (!historicalAsOf || lu > historicalAsOf)) historicalAsOf = lu;
    }
  }

  const liveDaos: DaoProfile[] = Array.isArray(ls._daos) ? ls._daos : [];
  const liveOracles: OracleProfile[] = Array.isArray(ls._oracles) ? ls._oracles : [];
  const liveIndependence = isObj(ls._independence) && Array.isArray(ls._independence.groups) ? ls._independence : null;
  const livePendingUpgrades = isObj(ls._pendingUpgrades) && Array.isArray(ls._pendingUpgrades.results) ? ls._pendingUpgrades : null;
  const liveSpendingLimits = isObj(ls._spendingLimits) && Array.isArray(ls._spendingLimits.limits) ? ls._spendingLimits : null;
  const liveTokenTransparency = isObj(ls._tokenTransparency) && Array.isArray(ls._tokenTransparency.programs) ? ls._tokenTransparency : null;
  const liveMeta = isObj(ls._meta) && typeof ls._meta.generatedAt === 'string' ? ls._meta : null;
  const liveOracleConfig = isObj(ls._oracleConfig) && Array.isArray(ls._oracleConfig.results) ? ls._oracleConfig : null;
  const liveGovActivity = isObj(ls._govActivity) && isObj(ls._govActivity.entries) && typeof ls._govActivity.generatedAt === 'string' ? ls._govActivity as GovActivity : null;
  const weeklyBreakers = isObj(ls._circuitBreakers) && typeof ls._circuitBreakers.scannedAt === 'string' && isObj(ls._circuitBreakers.protocols) ? ls._circuitBreakers as LiveCircuitBreakers : null;
  const liveSignerGroups = isObj(ls._signerGroups) && isObj(ls._signerGroups.rules) && isObj(ls._signerGroups.guardians) && typeof ls._signerGroups.scannedAt === 'string' ? ls._signerGroups as LiveSignerGroups : null;
  const liveIssuers = isIssuers(ls._issuers) ? ls._issuers : null;
  const liveStakePools = isStakePools(ls._stakePools) ? ls._stakePools : null;
  const liveProgramMoney = isProgramMoney(ls._programMoney) ? ls._programMoney : null;
  const bridgeBreakers = isObj(liveSignerGroups?.breakers) ? liveSignerGroups!.breakers : null;
  // The bridges' limits come with the three-hourly read of their signers rather than the weekly scan.
  const liveCircuitBreakers = bridgeBreakers ? { ...(weeklyBreakers ?? { scannedAt: liveSignerGroups!.scannedAt, complete: false, failed: [], protocols: {} }), protocols: { ...weeklyBreakers?.protocols, ...bridgeBreakers } } : weeklyBreakers;
  const liveAdminWatch = isObj(ls._adminWatch) && Array.isArray(ls._adminWatch.targets) && ls._adminWatch.targets.length > 0 ? ls._adminWatch as AdminWatch : null;
  const liveExposure = isObj(ls._exposure) && isObj(ls._exposure.links) && isObj(ls._exposure.holds) && Array.isArray(ls._exposure.tokens) && Array.isArray(ls._exposure.read) ? ls._exposure as LiveExposure : null;
  const liveTokenHolders = isObj(ls._tokenHolders) && isObj(ls._tokenHolders.snapshots) ? ls._tokenHolders.snapshots : null;
  const holdings = isObj(ls._upgradeHoldings) && isObj(ls._upgradeHoldings.protocols) ? ls._upgradeHoldings as HoldingsRead : null;

  const liveMultisigMoney = isObj(ls._upgradeHoldings) && isObj(ls._upgradeHoldings.multisigs) ? ls._upgradeHoldings.multisigs as Record<string, MultisigMoney> : null;

  const held = holdings ? merged.map(p => withHoldings(p, holdings)) : merged;
  return {
    protocols: liveSignerGroups ? held.map(p => withSignerGroups(p, liveSignerGroups)) : held, lastScan, newestScan, staleEntries, trackedEntries,
    isLive, dataSource: loaded.source, liveGovernanceNames,
    liveStates, liveMultisigs, liveActivity, liveIntegrity, liveHistorical, historicalAsOf, liveDaos, liveOracles, liveIndependence, livePendingUpgrades, liveSpendingLimits, liveVerifiedBuilds, liveTokenTransparency, liveMeta, liveOracleConfig, liveGovActivity, liveProgramDeploys: programDeploys, liveAdminWatch, liveCircuitBreakers, liveExposure, liveSignerGroups, liveIssuers, liveStakePools, liveProgramMoney, liveMultisigMoney, liveTokenHolders,
  };
}
