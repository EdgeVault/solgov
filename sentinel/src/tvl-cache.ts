// DefiLlama publishes every protocol in one 10 MB file. This keeps the Solana figures from it in memory and
// serves them as a few KB, so people opening solgov.xyz do not each download the whole file.

const LLAMA = 'https://api.llama.fi';
const TTL_MS = 10 * 60 * 1000;

export interface TvlList {
  at: string;                                                                  // when DefiLlama was read
  tvl: Record<string, number>;                                                 // DefiLlama slug to US dollars on Solana
  dex: { name: string; slug: string; displayName: string; total24h: number }[]; // 24 hour volume on Solana
}

// The same rule as solanaTvl in public-dashboard/src/hooks/useDefiLlama.ts: the Solana share when DefiLlama
// splits a protocol by chain, and the total only when it does not.
export function solanaShare(p: any): number {
  const ct = p?.chainTvls;
  if (ct && typeof ct === 'object' && Object.keys(ct).length > 0) return typeof ct.Solana === 'number' ? ct.Solana : 0;
  return typeof p?.tvl === 'number' ? p.tvl : 0;
}

export function compactTvl(protocols: any, dexs: any, at: string): TvlList {
  const tvl: Record<string, number> = {};
  for (const p of Array.isArray(protocols) ? protocols : []) {
    const v = solanaShare(p);
    if (typeof p?.slug === 'string' && v > 0) tvl[p.slug] = Math.round(v);
  }
  const dex = (Array.isArray(dexs?.protocols) ? dexs.protocols : [])
    .filter((p: any) => typeof p?.total24h === 'number' && p.total24h > 0)
    .map((p: any) => ({ name: String(p.name ?? ''), slug: String(p.slug ?? ''), displayName: String(p.displayName ?? ''), total24h: Math.round(p.total24h) }));
  return { at, tvl, dex };
}

async function getJson(url: string): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.json();
}

let kept: TvlList | null = null;
let keptAt = 0;
let triedAt = 0;
let running: Promise<TvlList> | null = null;

async function refresh(): Promise<TvlList> {
  triedAt = Date.now();
  const at = new Date().toISOString();
  const [protocols, dexs] = await Promise.all([
    getJson(`${LLAMA}/protocols`),
    getJson(`${LLAMA}/overview/dexs/solana?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true`).catch(() => null),
  ]);
  const next = compactTvl(protocols, dexs, at);
  if (Object.keys(next.tvl).length === 0) throw new Error('DefiLlama returned no Solana figures');
  if (!next.dex.length && kept) next.dex = kept.dex;
  kept = next;
  keptAt = Date.now();
  return next;
}

// Answers from memory and refreshes behind the answer once it is 10 minutes old, so only the very first
// caller after a restart waits. After a failed read it waits a minute before trying again.
export async function getTvl(): Promise<TvlList> {
  if (kept && Date.now() - keptAt < TTL_MS) return kept;
  if (!running && (!triedAt || Date.now() - triedAt > 60_000)) running = refresh().finally(() => { running = null; });
  if (kept) { running?.catch(() => {}); return kept; }
  if (!running) throw new Error('DefiLlama could not be read');
  return running;
}
