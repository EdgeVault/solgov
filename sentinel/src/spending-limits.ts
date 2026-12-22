// Spending limits on tracked Squads V4 multisigs. A limit lets the wallets named in it send up to a set
// amount from a vault without the multisig's usual approvals. Each run is compared with the last one, so
// a limit that was added or removed is reported once.

import * as path from 'path';
import type { Connection } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import bs58 from 'bs58';
import type { Severity } from './detectors/multisig-config';
import { readJsonLoose, writeJsonAtomic } from './utils/json-file';
import { protocolOf } from './utils/protocol-names';
import { readAccounts, readProgramAccounts } from './utils/rpc-read';
import { WATCH_LIST } from './watch-list';

const FILE = path.join(__dirname, '..', 'data', 'spending-limits.json');
const NATIVE_SOL = '11111111111111111111111111111111';
const SYMBOLS: Record<string, string> = {
  [NATIVE_SOL]: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
};
// Per period. Below `small` a limit is a routine payment whoever it can pay; from `large` it is always
// worth an alert. Other tokens have no known value, so only an open destination counts for them.
const SIZES: Record<string, { small: number; large: number }> = {
  USDC: { small: 1_000, large: 10_000 },
  USDT: { small: 1_000, large: 10_000 },
  SOL: { small: 10, large: 100 },
};
const PERIODS = ['one-time', 'daily', 'weekly', 'monthly'] as const;
const PERIOD_TEXT: Record<string, string> = { 'one-time': 'in total', daily: 'a day', weekly: 'a week', monthly: 'a month' };

export interface SpendingLimitRow {
  address: string;
  protocol: string;
  multisigName: string;
  multisig: string;
  vaultIndex: number;
  mint: string;
  symbol: string | null;    // null when the token is not one solgov names
  amount: number | null;    // whole tokens per period, null when the token's decimals could not be read
  remaining: number | null; // left in the current period when it was last used
  period: (typeof PERIODS)[number];
  wallets: string[];        // any of these can use the limit
  destinations: string[];   // empty means it can pay any address
  text: string;             // the limit as one plain sentence
}
export interface SpendingLimitSnapshot {
  scannedAt: string;
  complete: boolean;
  read: string[];           // multisigs read in this run
  failed: string[];
  limits: SpendingLimitRow[];
}
export interface SpendingLimitChange { protocol: string; multisig: string; type: 'SpendingLimitAdded' | 'SpendingLimitRemoved'; severity: Severity; detail: string }

export function limitSeverity(l: Pick<SpendingLimitRow, 'symbol' | 'amount' | 'destinations'>): Severity {
  const size = l.symbol ? SIZES[l.symbol] : undefined;
  if (size && l.amount !== null) {
    if (l.amount >= size.large) return 'HIGH';
    if (l.amount < size.small) return 'MONITOR';
  }
  return l.destinations.length === 0 ? 'HIGH' : 'MONITOR';
}

export function limitText(l: Omit<SpendingLimitRow, 'text'>): string {
  const token = l.symbol ?? `of token ${l.mint.slice(0, 8)}...`;
  const figure = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  const amount = l.amount === null ? `an amount ${token}` : `${figure(l.amount)} ${token}`;
  // Only a one-time limit is never topped up again, so what is left of it is what can still be sent.
  const left = l.period === 'one-time' && l.remaining !== null && l.remaining !== l.amount ? ` (${figure(l.remaining)} left)` : '';
  const n = l.destinations.length;
  const to = n === 0 ? 'any address' : n === 1 ? 'one set address' : `${n} set addresses`;
  return `${l.wallets.length === 1 ? 'one wallet' : `${l.wallets.length} wallets`} can send up to ${amount} ${PERIOD_TEXT[l.period]}${left} to ${to} without the usual approvals`;
}

// A multisig is compared only when both runs read it, so neither a failed read nor a newly tracked
// multisig looks like a change.
export function diffLimits(prev: SpendingLimitSnapshot | null, now: SpendingLimitSnapshot): SpendingLimitChange[] {
  if (!prev) return [];
  const comparable = (l: SpendingLimitRow) => prev.read.includes(l.multisig) && now.read.includes(l.multisig);
  const before = new Set(prev.limits.map(l => l.address)), after = new Set(now.limits.map(l => l.address));
  const change = (l: SpendingLimitRow, type: SpendingLimitChange['type'], severity: Severity, detail: string) => ({ protocol: l.multisigName, multisig: l.multisig, type, severity, detail });
  return [
    ...now.limits.filter(l => comparable(l) && !before.has(l.address)).map(l => change(l, 'SpendingLimitAdded', limitSeverity(l), `Spending limit added: ${l.text}`)),
    ...prev.limits.filter(l => comparable(l) && !after.has(l.address)).map(l => change(l, 'SpendingLimitRemoved', 'MONITOR', `Spending limit removed: before this, ${l.text}`)),
  ];
}

const whole = (raw: { toString(): string }, decimals: number | undefined) => (decimals === undefined ? null : Number(raw.toString()) / 10 ** decimals);

export async function scanSpendingLimits(conn: Connection, prev: SpendingLimitSnapshot | null): Promise<SpendingLimitSnapshot> {
  const discriminator = bs58.encode(Buffer.from(multisig.generated.spendingLimitDiscriminator));
  const found: { item: { name: string; address: string }; address: string; account: multisig.generated.SpendingLimit }[] = [];
  const read: string[] = [], failed: string[] = [];
  for (const item of WATCH_LIST.filter(w => w.type === 'v4')) {
    try {
      const rows = await readProgramAccounts(conn, multisig.PROGRAM_ID.toBase58(), [{ memcmp: { offset: 0, bytes: discriminator } }, { memcmp: { offset: 8, bytes: item.address } }]);
      const decoded = rows.map(r => ({ item, address: r.pubkey, account: multisig.accounts.SpendingLimit.deserialize(r.data)[0] }));
      found.push(...decoded);
      read.push(item.address);
    } catch (e: any) {
      console.error(`  Spending limits: ${item.name} not read (${String(e?.message).slice(0, 80)})`);
      failed.push(item.address);
    }
    await new Promise(r => setTimeout(r, 150));
  }

  const decimals = new Map<string, number>([[NATIVE_SOL, 9]]);
  const mints = [...new Set(found.map(f => f.account.mint.toBase58()))].filter(m => m !== NATIVE_SOL);
  for (const [mint, info] of await readAccounts(conn, mints, { offset: 44, length: 1 })) if (info?.data.length) decimals.set(mint, info.data[0]);

  const limits = found.map(({ item, address, account: a }): SpendingLimitRow => {
    const mint = a.mint.toBase58();
    const row = {
      address, protocol: protocolOf(item.name), multisigName: item.name, multisig: item.address, vaultIndex: a.vaultIndex, mint, symbol: SYMBOLS[mint] ?? null,
      amount: whole(a.amount, decimals.get(mint)), remaining: whole(a.remainingAmount, decimals.get(mint)), period: PERIODS[a.period],
      wallets: a.members.map(k => k.toBase58()), destinations: a.destinations.map(k => k.toBase58()),
    };
    return { ...row, text: limitText(row) };
  });
  // A multisig that could not be read keeps what was last known about it.
  if (prev) limits.push(...prev.limits.filter(l => failed.includes(l.multisig)));
  return { scannedAt: new Date().toISOString(), complete: failed.length === 0, read, failed, limits };
}

export async function updateSpendingLimits(conn: Connection): Promise<SpendingLimitChange[]> {
  const prev = readJsonLoose<SpendingLimitSnapshot | null>(FILE, null);
  const now = await scanSpendingLimits(conn, prev);
  if (!now.read.length) throw new Error('no multisig could be read');
  // One that failed this time is still compared with its last good read on the next run.
  const known = prev ? now.failed.filter(a => prev.read.includes(a)) : [];
  writeJsonAtomic(FILE, { ...now, read: [...now.read, ...known] });
  return diffLimits(prev, now);
}
