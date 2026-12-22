// Aggregate Solana TVL hook from DefiLlama, with a localStorage cache.

import { useState, useEffect } from 'react';

const CACHE_KEY = 'solgov:chain-tvl:v3';

export interface LiveChainTvl {
  solana: number | null;
  evm: number | null;
  evmChainCount: number;
  chains: { name: string; tvl: number }[]; // the largest EVM chains
  lastUpdated: string | null;
  loading: boolean;
}

function readCache(): LiveChainTvl | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (typeof c?.solana !== 'number' || !Array.isArray(c.chains)) return null;
    return c;
  } catch { return null; }
}

function writeCache(d: LiveChainTvl) {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(d));
  } catch {}
}

export function useLiveChainTvl(): LiveChainTvl {
  const [state, setState] = useState<LiveChainTvl>(() => {
    const cached = readCache();
    if (cached) return { ...cached, loading: false };
    return { solana: null, evm: null, evmChainCount: 0, chains: [], lastUpdated: null, loading: true };
  });

  useEffect(() => {
    let cancelled = false;

    async function fetchAll() {
      try {
        const r = await fetch('https://api.llama.fi/v2/chains');
        if (!r.ok) return;
        const chains = await r.json();
        let solana: number | null = null;
        let evmSum = 0, evmCount = 0;
        const evmChains: { name: string; tvl: number }[] = [];
        for (const c of chains) {
          if (c.name === 'Solana' && typeof c.tvl === 'number') solana = c.tvl;
          if (typeof c.chainId === 'number' && typeof c.tvl === 'number' && c.tvl > 0) {
            evmSum += c.tvl;
            evmCount += 1;
            evmChains.push({ name: c.name, tvl: c.tvl });
          }
        }
        if (cancelled) return;
        const fresh: LiveChainTvl = {
          solana,
          evm: evmCount > 0 ? evmSum : null,
          evmChainCount: evmCount,
          chains: evmChains.sort((a, b) => b.tvl - a.tvl).slice(0, 12),
          lastUpdated: new Date().toISOString(),
          loading: false,
        };
        setState(fresh);
        writeCache(fresh);
      } catch {
        if (!cancelled) setState(prev => ({ ...prev, loading: false }));
      }
    }

    fetchAll();
    const interval = setInterval(fetchAll, 10 * 60 * 1000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  return state;
}
