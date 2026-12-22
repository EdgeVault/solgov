// Token prices in dollars from coins.llama.fi. A price below the confidence line is treated as no price.

const URL = 'https://coins.llama.fi/prices/current/';
const MIN_CONFIDENCE = 0.9;
const BATCH = 60;

export const WSOL = 'So11111111111111111111111111111111111111112';

export interface TokenPrice { price: number; symbol: string | null }

export async function tokenPrices(mints: Iterable<string>): Promise<Map<string, TokenPrice>> {
  const out = new Map<string, TokenPrice>();
  const ids = [...new Set(mints)];
  for (let i = 0; i < ids.length; i += BATCH) {
    const r = await fetch(URL + ids.slice(i, i + BATCH).map(m => `solana:${m}`).join(','), { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`coins.llama.fi answered ${r.status}`);
    const j: any = await r.json();
    for (const [k, v] of Object.entries<any>(j.coins ?? {})) {
      if (v?.price > 0 && (v.confidence ?? 1) >= MIN_CONFIDENCE) out.set(k.slice('solana:'.length), { price: v.price, symbol: v.symbol ?? null });
    }
  }
  return out;
}
