// The live read of stake pools (sentinel/src/stake-pools-scan.ts).
import type { Key } from './issuers';

export interface PoolFees { rewards: number; delayed: number | null; instant: number | null; deposit: number | null; next?: { rewards?: number; delayed?: number; instant?: number } } // as parts of 1, null when not read
export interface StakePool { mint: string; pool: string; program: string; sol: number; usd: number; fees: PoolFees; manager: Key; staker: Key | null; instantNeeds: boolean; readAt: string }
export interface LiveStakePools { scannedAt: string; solUsd: number; pools: StakePool[]; small: { count: number; sol: number }; failed: string[] }

export const isStakePools = (x: unknown): x is LiveStakePools => {
  const s = x as LiveStakePools | null;
  return !!s && typeof s === 'object' && typeof s.scannedAt === 'string' && s.solUsd > 0 && !!s.small && Array.isArray(s.pools) && s.pools.length > 0 && s.pools.every(p => !!p?.manager && !!p.fees);
};

// 0.05 as "5%", and small fees with the digits they need.
export const feeText = (n: number | null): string => (n === null ? 'Not read' : n === 0 ? 'None' : `${+(n * 100).toPrecision(2)}%`);
