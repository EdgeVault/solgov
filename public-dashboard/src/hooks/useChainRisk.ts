// The twelve month comparison of Solana and EVM chains. The server works it out once a day and the copy in the
// build stands in until that arrives, or if it can't be reached.
import { useEffect, useState } from 'react'
import built from '../data/chain-risk-snapshot.json'

export type ChainRisk = typeof built
const CACHE_KEY = 'solgov:chain-risk:v1'

// Newer than the build and complete enough to draw.
export function usable(x: unknown): x is ChainRisk {
  const c = x as ChainRisk | null
  return !!c && typeof c.updatedAt === 'string' && c.updatedAt >= built.updatedAt && Array.isArray(c.venues) && c.venues.length === built.venues.length
    && [c.chains?.Solana, c.chains?.EVM].every((s) => s?.avgTvl > 0 && s.yieldPaid1y > 0 && s.series?.length > 0)
    && Object.keys(built.chains.EVM.breakdown).every((k) => k in (c.chains.EVM.breakdown ?? {}))
}

function cached(): ChainRisk | null {
  try {
    const c: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null')
    return usable(c) ? c : null
  } catch { return null }
}

export function useChainRisk(): ChainRisk {
  const [data, setData] = useState<ChainRisk>(() => cached() ?? built)
  useEffect(() => {
    const stop = new AbortController()
    fetch('/api/v1/chain-risk', { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: unknown) => {
        if (!usable(d)) return
        setData(d)
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)) } catch { /* private windows can refuse */ }
      })
      .catch(() => {})
    return () => stop.abort()
  }, [])
  return data
}
