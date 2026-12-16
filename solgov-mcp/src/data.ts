// Data layer shared by the stdio and remote servers.
//
// Two sources, both public:
//   - the solgov API (live on-chain reads: multisigs, timelocks, upgrades, scanner outputs)
//   - /data/solgov-static.json on solgov.xyz (the curated entries the dashboard is built from, published
//     on every dashboard build), with the copy bundled at build time as a fallback.
// The live merge is the dashboard's own mergeLiveState, so every number matches the solgov.xyz table.

import { mergeLiveState, sanitiseState, type LiveDataResult, type MonitorState, type PendingUpgrade } from '../../public-dashboard/src/hooks/useLiveData';
import { PROTOCOLS as BUNDLED_PROTOCOLS, type Protocol } from '../../public-dashboard/src/data/protocols';
import { CIRCUIT_BREAKERS as BUNDLED_BREAKERS, type CircuitBreaker } from '../../public-dashboard/src/data/circuit-breakers';
import { DISPLAY_NAMES as BUNDLED_DISPLAY_NAMES } from '../../public-dashboard/src/data/displayNames';
import bundledSolanaHacks from '../../public-dashboard/src/data/solana-hacks.json';
import bundledEvmHacks from '../../public-dashboard/src/data/evm-hacks.json';
import bundledOtherHacks from '../../public-dashboard/src/data/other-chain-hacks.json';
import tvlSlugs from '../../public-dashboard/src/data/tvl-slugs.json';
import llamaSnapshot from '../../public-dashboard/src/data/llama-snapshot.json';
import { solanaTvl } from '../../public-dashboard/src/hooks/useDefiLlama';

export const VERSION = '0.2.0';
const API_BASE = (process.env.SOLGOV_API_BASE || 'https://solgov.xyz').replace(/\/$/, '');
const SITE_BASE = (process.env.SOLGOV_SITE_BASE || 'https://solgov.xyz').replace(/\/$/, '');
const UA = `solgov-mcp/${VERSION} (+https://solgov.xyz)`;
const TIMEOUT_MS = 15_000;
const API_TTL_MS = 60_000;
const STATIC_TTL_MS = 5 * 60_000;

export class UpstreamError extends Error {}

type CacheEntry = { at: number; value?: unknown; pending?: Promise<unknown> };
const cache = new Map<string, CacheEntry>();

// Fetch with a short cache. Concurrent callers share one request; when a refresh fails the last good
// value is served, so a brief upstream hiccup does not fail every tool call.
async function cachedJson(url: string, ttl: number): Promise<unknown> {
  const now = Date.now();
  const hit = cache.get(url);
  if (hit && hit.value !== undefined && now - hit.at < ttl) return hit.value;
  if (hit?.pending) return hit.pending;
  const pending = (async () => {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = await res.text();
    if (res.status === 429) throw new UpstreamError(`The solgov API is rate limiting requests right now (HTTP 429). Try again in a minute.`);
    if (!res.ok) throw new UpstreamError(`The solgov API returned HTTP ${res.status} for ${new URL(url).pathname}: ${body.slice(0, 160)}`);
    try { return JSON.parse(body); } catch { throw new UpstreamError(`The solgov API returned a response that is not JSON for ${new URL(url).pathname}.`); }
  })();
  cache.set(url, { at: hit?.at ?? 0, value: hit?.value, pending });
  try {
    const value = await pending;
    cache.set(url, { at: Date.now(), value });
    return value;
  } catch (e) {
    if (hit?.value !== undefined) { cache.set(url, { at: hit.at, value: hit.value }); return hit.value; }
    cache.delete(url);
    if (e instanceof UpstreamError) throw e;
    throw new UpstreamError(`Could not reach the solgov API (${(e as Error)?.name === 'TimeoutError' ? 'timed out' : (e as Error)?.message || 'network error'}).`);
  }
}

export const api = (path: string) => cachedJson(`${API_BASE}${path}`, API_TTL_MS);

export interface Hack {
  date: string; protocol: string; amountUsd: number; category: string; rootCause?: string;
  recovered?: string; recoveryNote?: string; affectedProtocols?: string[]; link?: string; chain?: string;
}
export interface HackList { updatedAt?: string; source?: string; hacks: Hack[] }
export interface StaticData {
  generatedAt: string | null;
  source: 'published' | 'bundled';
  protocols: Protocol[];
  displayNames: Record<string, string>;
  circuitBreakers: Record<string, CircuitBreaker>;
  hacks: { solana: HackList; evm: HackList; other: HackList };
}

const BUNDLED: StaticData = {
  generatedAt: null,
  source: 'bundled',
  protocols: BUNDLED_PROTOCOLS,
  displayNames: BUNDLED_DISPLAY_NAMES,
  circuitBreakers: BUNDLED_BREAKERS,
  hacks: { solana: bundledSolanaHacks as HackList, evm: bundledEvmHacks as HackList, other: bundledOtherHacks as HackList },
};

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const isHackList = (v: unknown): v is HackList => isObj(v) && Array.isArray(v.hacks);

export async function getStatic(): Promise<StaticData> {
  try {
    const d = await cachedJson(`${SITE_BASE}/data/solgov-static.json`, STATIC_TTL_MS);
    if (isObj(d) && Array.isArray(d.protocols) && d.protocols.length > 0 && isObj(d.circuitBreakers) && isObj(d.hacks)
      && isHackList(d.hacks.solana) && isHackList(d.hacks.evm) && isHackList(d.hacks.other)) {
      return {
        generatedAt: typeof d.generatedAt === 'string' ? d.generatedAt : null,
        source: 'published',
        protocols: d.protocols as Protocol[],
        displayNames: isObj(d.displayNames) ? d.displayNames as Record<string, string> : BUNDLED_DISPLAY_NAMES,
        circuitBreakers: d.circuitBreakers as Record<string, CircuitBreaker>,
        hacks: d.hacks as StaticData['hacks'],
      };
    }
  } catch { /* fall back to the bundled copy */ }
  return BUNDLED;
}

export interface Model {
  stat: StaticData;
  live: LiveDataResult;
  stateFetchedAt: string | null;
  stateError: string | null;
}

let memo: { key: string; model: Model } | null = null;

// Static entries merged with the live API state, exactly as the dashboard does it. Without live state the
// static entries are returned and stateError says why.
export async function getModel(): Promise<Model> {
  const stat = await getStatic();
  let state: MonitorState | null = null;
  let stateError: string | null = null;
  try { state = sanitiseState(await api('/api/state')); if (!state) stateError = 'The live state had an unexpected shape.'; }
  catch (e) { stateError = (e as Error).message; }
  const stateAt = state ? (cache.get(`${API_BASE}/api/state`)?.at ?? Date.now()) : 0;
  const key = `${stat.source}|${stat.generatedAt}|${stateAt}`;
  if (memo && memo.key === key) return memo.model;
  const now = Date.now();
  const live = mergeLiveState(stat.protocols, state ? { data: state, source: 'live', fetchedAt: stateAt } : null, null, now);
  const model: Model = { stat, live, stateFetchedAt: state ? new Date(stateAt).toISOString() : null, stateError };
  memo = { key, model };
  return model;
}

// ---- TVL ------------------------------------------------------------------------------------------
// Same source and slug map as the dashboard's TVL column: DefiLlama's Solana TVL, summed over each
// protocol's slugs. Falls back to the snapshot bundled at build time, labelled as such.

const LLAMA_TTL_MS = 10 * 60_000;
const TVL_SLUGS: Record<string, string[]> = (tvlSlugs as { tvl: Record<string, string[]> }).tvl;

export interface TvlData { tvl: Record<string, number>; readAt: string | null; source: 'DefiLlama (live)' | 'DefiLlama (snapshot bundled with this server)' }

export async function getTvl(): Promise<TvlData> {
  try {
    const list = await cachedJson('https://api.llama.fi/protocols', LLAMA_TTL_MS);
    if (Array.isArray(list)) {
      const bySlug = new Map<string, number>();
      for (const p of list as any[]) { const v = solanaTvl(p); if (p?.slug && v > 0) bySlug.set(p.slug, v); }
      const tvl: Record<string, number> = {};
      for (const [name, slugs] of Object.entries(TVL_SLUGS)) {
        const total = slugs.reduce((s, slug) => s + (bySlug.get(slug) || 0), 0);
        if (total > 0) tvl[name] = total;
      }
      if (Object.keys(tvl).length) {
        const at = cache.get('https://api.llama.fi/protocols')?.at ?? Date.now();
        return { tvl, readAt: new Date(at).toISOString(), source: 'DefiLlama (live)' };
      }
    }
  } catch { /* fall back to the snapshot */ }
  const snap = llamaSnapshot as { tvl: Record<string, number>; lastUpdated?: string | null };
  return { tvl: snap.tvl || {}, readAt: snap.lastUpdated ?? null, source: 'DefiLlama (snapshot bundled with this server)' };
}

// TVL for one protocol, keyed by the tracked name (the same key the dashboard uses).
export function tvlFor(name: string, t: TvlData): { usd: number | null; source: string; readAt: string | null } {
  return { usd: t.tvl[name] ?? null, source: t.source, readAt: t.readAt };
}

// ---- Protocol name resolution ---------------------------------------------------------------------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Former names and common short forms people use for tracked protocols.
const ALIASES: Record<string, string> = {
  marginfi: 'Project 0',
  project0: 'Project 0',
  velocity: 'Drift',
  velocitydex: 'Drift',
  solend: 'Save (Solend)',
  save: 'Save (Solend)',
  pumpfun: 'Pumpfun + PumpSwap',
  pumpswap: 'Pumpfun + PumpSwap',
  pump: 'Pumpfun + PumpSwap',
  huma: 'Huma Finance',
  onre: 'Onre Finance',
  jupiteraggregator: 'Jupiter Agg',
  jupiterswap: 'Jupiter Agg',
  kaminolend: 'Kamino',
  layerzero: 'LayerZero OFT',
  solv: 'SolvBTC',
  phoenix: '', // ambiguous on purpose: Phoenix DEX or Phoenix Eternal
  jupiter: '', // ambiguous on purpose: Jupiter Agg, Jupiter Perps or Jupiter Lend
};

export type Resolved = { ok: true; protocol: Protocol } | { ok: false; message: string; candidates: string[] };

export function resolveProtocol(query: string, protocols: Protocol[], displayNames: Record<string, string>): Resolved {
  const q = norm(query);
  const label = (p: Protocol) => displayNames[p.name] ?? p.name;
  if (!q) return { ok: false, message: 'No protocol name was given.', candidates: [] };
  const exact = protocols.find(p => norm(p.name) === q || norm(label(p)) === q);
  if (exact) return { ok: true, protocol: exact };
  const alias = ALIASES[q];
  if (alias) {
    const p = protocols.find(x => x.name === alias);
    if (p) return { ok: true, protocol: p };
  }
  const partial = protocols.filter(p => norm(p.name).includes(q) || norm(label(p)).includes(q) || (q.length >= 4 && q.includes(norm(p.name))));
  if (partial.length === 1) return { ok: true, protocol: partial[0] };
  if (partial.length > 1) {
    return { ok: false, message: `"${query}" matches more than one tracked protocol. Call again with one of the candidate names.`, candidates: partial.map(label) };
  }
  return {
    ok: false,
    message: `"${query}" is not one of the ${protocols.length} protocols solgov tracks. solgov_list_protocols returns every tracked name.`,
    candidates: [],
  };
}

export function displayLabel(name: string, displayNames: Record<string, string>): string {
  return displayNames[name] ?? name;
}

// ---- Pending proposals ----------------------------------------------------------------------------

const family = (n: string) => n.replace(/\s*\(.*\)\s*$/, '').trim();

// Proposals Squads would still let execute, grouped under the dashboard protocol name, with the same
// rules as the table's dot: executable flag from the scanner, retired multisigs kept under their own label.
export function pendingFor(name: string, live: LiveDataResult): PendingUpgrade[] {
  const out: PendingUpgrade[] = [];
  for (const r0 of (live.livePendingUpgrades?.results || []) as any[]) {
    if (typeof r0.executable === 'boolean') { if (!r0.executable) continue; }
    else if (r0.stale === true && (r0.status === 'Active' || r0.kind === 'ConfigChange')) continue;
    const r = withStaleMeaning(r0);
    if (/\((former|historical)\b/i.test(r.protocol)) { if (r.protocol === name) out.push(r); continue; }
    if (r.protocol === name || family(r.protocol) === name) out.push(r);
  }
  return out;
}

// "stale" reads as "dead"; spell out that an approved stale proposal can still run.
export function withStaleMeaning<T extends { stale?: boolean; executable?: boolean; status?: string }>(r: T): T {
  return r.stale === true && r.executable !== false && r.status === 'Approved'
    ? { ...r, staleMeaning: 'Marked stale by Squads because the multisig config changed after it was created. It was approved before that, so it can still be executed.' }
    : r;
}

export const pendingDate = (x: PendingUpgrade): string | null => (/(?:active|approved) at (\d{4}-\d{2}-\d{2})/.exec(x.detail) || [])[1] || null;
export const pendingKind = (x: PendingUpgrade): string =>
  x.kind === 'ProgramUpgrade' ? 'program upgrade' : x.kind === 'SetUpgradeAuthority' ? 'upgrade authority change'
  : x.kind === 'ConfigChange' ? 'multisig config change' : x.kind === 'ProgramClose' ? 'program close'
  : x.kind === 'ProgramExtend' ? 'program extend' : 'vault transaction';

export function freshness(stamp: unknown): { readAt: string | null; ageHours: number | null } {
  const iso = typeof stamp === 'string' ? stamp : null;
  const t = iso ? Date.parse(iso) : NaN;
  return { readAt: iso, ageHours: Number.isFinite(t) ? Math.round((Date.now() - t) / 360_000) / 10 : null };
}
