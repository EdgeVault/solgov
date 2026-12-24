// Staked SOL held in stake pools: how much is in each one, what it charges and who can change that.
//
// Nearly every pool on Solana runs on one of three programs, which are the SPL stake pool program and two
// copies of it run by Sanctum, so reading their accounts covers all of them. Marinade has a program of its own.
// The manager sets the fees and can hand the pool to a new manager. The staker chooses the validators. Neither
// can take the staked SOL out, but whoever can change the program's code decides what all of them can do.

import * as path from 'path';
import type { Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { codeOwners, readKeys, type Key } from './issuers-scan';
import { readJsonLoose, writeJsonAtomic } from './utils/json-file';
import { readAccounts, readProgramAccounts } from './utils/rpc-read';
import { tokenPrices, WSOL } from './utils/token-prices';

export const STAKE_POOLS_FILE = path.join(__dirname, '..', 'data', 'stake-pools.json');
export const PROGRAMS = { spl: 'SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy', sanctum: 'SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY', sanctumMulti: 'SPMBzsVUuoHA4Jm6KunbsotaahvVikZs1JyTW6iJvbn' } as const;
const MARINADE = { program: 'MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD', state: '8szGkuLTAux9XMgZ2vtY39jVSowEcpBfFfD8hXSEqdGC', mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So' };
// Pools smaller than this are counted but not listed.
export const LEAST_SOL = 30_000;

export interface PoolFees { rewards: number; delayed: number | null; instant: number | null; deposit: number | null; next?: Partial<Record<'rewards' | 'delayed' | 'instant', number>> } // as parts of 1, null when not read
export interface StakePool { mint: string; pool: string; program: keyof typeof PROGRAMS | 'marinade'; sol: number; usd: number; fees: PoolFees; manager: Key; staker: Key | null; instantNeeds: boolean; readAt: string }
export interface StakePoolsSnapshot { scannedAt: string; solUsd: number; pools: StakePool[]; small: { count: number; sol: number }; code: Partial<Record<StakePool['program'], Key | null>>; failed: string[] }

// Fields are written one after another with no padding, and an optional one takes a single byte when empty.
export function decodeStakePool(d: Buffer) {
  let o = 0;
  const key = () => bs58.encode(d.subarray(o, (o += 32)));
  const u64 = () => { const v = d.readBigUInt64LE(o); o += 8; return v; };
  const fee = () => { const bottom = Number(u64()), top = Number(u64()); return bottom ? top / bottom : 0; };
  const later = () => (d[o++] ? fee() : undefined);
  const option = () => (d[o++] ? key() : null);
  if (d[o++] !== 1) return null;
  const manager = key(), staker = key();
  key(); o += 1; key(); key(); // stake deposit authority, its bump, validator list, reserve
  const mint = key();
  key(); key(); // manager's fee account, token program
  const lamports = u64(), supply = u64(), epoch = u64();
  o += 8 + 8 + 32; // lockup
  const rewards = fee(), nextRewards = later();
  option(); option(); // preferred validators
  const stakeDeposit = fee(), delayed = fee(), nextDelayed = later();
  o += 1;
  option();
  const solDeposit = fee();
  o += 1;
  const withdrawer = option(), instant = fee(), nextInstant = later();
  const next = Object.fromEntries(Object.entries({ rewards: nextRewards, delayed: nextDelayed, instant: nextInstant }).filter(([, v]) => v !== undefined));
  return {
    manager, staker, mint, sol: Number(lamports) / 1e9, supply: Number(supply) / 1e9, epoch: Number(epoch), withdrawer,
    fees: { rewards, delayed, instant, deposit: Math.max(stakeDeposit, solDeposit), ...(Object.keys(next).length ? { next } : {}) } as PoolFees,
  };
}

const LONGEST = 611;

async function readMarinade(conn: Connection, prices: Map<string, { price: number }>, sol: number) {
  const read = await readAccounts(conn, [MARINADE.state, MARINADE.mint]);
  const s = read.get(MARINADE.state), m = read.get(MARINADE.mint), price = prices.get(MARINADE.mint)?.price;
  if (s?.owner !== MARINADE.program || !m || !price || bs58.encode(s.data.subarray(8, 40)) !== MARINADE.mint) throw new Error('state, token or price not read');
  const usd = (Number(m.data.readBigUInt64LE(36)) / 1e9) * price;
  return { manager: bs58.encode(s.data.subarray(40, 72)), rewards: s.data.readUInt32LE(146) / 10_000, usd, sol: usd / sol };
}

export async function scanStakePools(conn: Connection, before: StakePoolsSnapshot | null): Promise<StakePoolsSnapshot> {
  const prices = await tokenPrices([WSOL, MARINADE.mint]), sol = prices.get(WSOL)?.price ?? before?.solUsd;
  if (!sol) throw new Error('no SOL price');
  const failed: string[] = [], found: { pool: string; program: StakePool['program']; at: NonNullable<ReturnType<typeof decodeStakePool>> }[] = [];
  const small = { count: 0, sol: 0 };
  for (const [name, id] of Object.entries(PROGRAMS) as [keyof typeof PROGRAMS, string][]) {
    const rows = await readProgramAccounts(conn, id, [{ memcmp: { offset: 0, bytes: bs58.encode(Buffer.from([1])) } }], { offset: 0, length: LONGEST });
    if (!rows.length) throw new Error(`no pools read for ${name}`);
    for (const r of rows) {
      if (r.data.length < LONGEST) continue;
      const at = decodeStakePool(r.data);
      if (!at || !at.sol) continue;
      if (at.sol >= LEAST_SOL) found.push({ pool: r.pubkey, program: name, at }); else { small.count++; small.sol += at.sol; }
    }
  }
  const marinade = await readMarinade(conn, prices, sol).catch((e: any) => { failed.push('marinade'); console.error(`  Marinade not read: ${String(e?.message).slice(0, 80)}`); return null; });
  const owners = await codeOwners(conn, [...Object.values(PROGRAMS), MARINADE.program]);
  const keys = await readKeys(conn, [...new Set([...found.flatMap(f => [f.at.manager, f.at.staker]), ...(marinade ? [marinade.manager] : []), ...[...owners.values()].filter((o): o is string => !!o)])]);
  const readAt = new Date().toISOString();
  const pools: StakePool[] = found.map(({ pool, program, at }) => ({
    mint: at.mint, pool, program, sol: Math.round(at.sol), usd: Math.round(at.sol * sol), fees: at.fees, manager: keys.get(at.manager)!, staker: keys.get(at.staker)!, instantNeeds: !!at.withdrawer, readAt,
  }));
  if (marinade) pools.push({ mint: MARINADE.mint, pool: MARINADE.state, program: 'marinade', sol: Math.round(marinade.sol), usd: Math.round(marinade.usd), fees: { rewards: marinade.rewards, delayed: null, instant: null, deposit: null }, manager: keys.get(marinade.manager)!, staker: null, instantNeeds: false, readAt });
  else pools.push(...(before?.pools.filter(p => p.program === 'marinade') ?? []));
  const code = Object.fromEntries([...Object.entries(PROGRAMS), ['marinade', MARINADE.program]].flatMap(([n, id]) => { const o = owners.get(id); return o === undefined ? [] : [[n, o === null ? null : keys.get(o)!]]; }));
  return { scannedAt: readAt, solUsd: sol, pools: pools.sort((a, b) => b.sol - a.sol), small: { count: small.count, sol: Math.round(small.sol) }, code, failed };
}

export async function writeStakePools(conn: Connection): Promise<StakePoolsSnapshot> {
  const s = await scanStakePools(conn, readJsonLoose<StakePoolsSnapshot | null>(STAKE_POOLS_FILE, null));
  writeJsonAtomic(STAKE_POOLS_FILE, s, false);
  console.log(`  Staked SOL: ${s.pools.length} pools listed and ${s.small.count} smaller ones counted${s.failed.length ? `, ${s.failed.join(', ')} kept from the last read` : ''}`);
  return s;
}

if (require.main === module) {
  const { getConnection } = require('./utils/connection') as typeof import('./utils/connection');
  writeStakePools(getConnection()).then(() => process.exit(0), e => { console.error(String(e?.message)); process.exit(1); });
}
