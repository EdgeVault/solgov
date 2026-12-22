// Refreshes the governance token figures on each protocol page: supply, price, who can mint or freeze, and
// the ten largest accounts.
//
// The names of known holders come from the saved file and are kept by address. A holder that is new to the
// top ten is named only when it is the vault of a multisig solgov tracks; any other shows as not identified.
// The provider does not answer for tokens with very many holders, such as JUP. For those the balances of the
// ten already listed are read one by one, and listFrom says when the list itself was last read in full.
// A token that cannot be read at all keeps its last figures and the time they were read.

import * as fs from 'fs';
import * as path from 'path';
import type { Connection } from '@solana/web3.js';
import { PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { readJsonLoose, writeJsonAtomic } from './utils/json-file';
import { readAccounts } from './utils/rpc-read';
import { balancesOf, largestAccounts, ownersOf, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from './utils/token-accounts';
import { tokenPrices } from './utils/token-prices';
import { vaultPda } from './utils/vault-pda';
import { WATCH_LIST } from './watch-list';

export const HOLDERS_FILE = path.join(__dirname, '..', 'data', 'token-custody.json');
const DASHBOARD_COPY = path.join(__dirname, '..', '..', 'public-dashboard', 'src', 'data', 'token-custody.json');
const TOP = 10;

interface Holder { owner: string; pctOfSupply: number; ownerCustody: string; usdValue?: number; identityName?: string; identityTags?: string[] }
interface Token {
  mint: string; symbol: string; fetchedAt: string; listFrom?: string;
  mintAuthority: string | null; mintAuthorityCustody: string | null; freezeAuthority: string | null; freezeAuthorityCustody: string | null;
  priceUsd: number | null; marketCapUsd: number | null; summary: { topNPct: number }; topHolders: Holder[];
  fundingClusters: { funder: string; count: number; holderOwners: string[] }[];
}
type Named = Pick<Holder, 'ownerCustody' | 'identityName' | 'identityTags'>;
export interface TokenHolders { scannedAt?: string; asOf: string; snapshots: Record<string, Token>; known?: Record<string, Named> }

const CUSTODY: Record<string, string> = {
  SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf: 'squads-v4', SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu: 'squads-v3',
  msigmtwzgXJHj2ext4XJjCDmpbcMuufFb5cHuwg6Xdt: 'serum-multisig', GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw: 'spl-governance',
  [TOKEN_PROGRAM]: 'token-account', [TOKEN_2022_PROGRAM]: 'token-account',
};
const SYSTEM = '11111111111111111111111111111111';
// A plain account can be an ordinary wallet or an address only a program can sign for.
export const custodyOf = (address: string, program: string | undefined): string => {
  if (program && program !== SYSTEM) return CUSTODY[program] ?? 'program-pda';
  return PublicKey.isOnCurve(address) ? 'single-key' : 'program-pda';
};

export function decodeMint(d: Buffer) {
  const authority = (o: number) => (d.readUInt32LE(o) === 1 ? bs58.encode(d.subarray(o + 4, o + 36)) : null);
  return { mintAuthority: authority(0), supply: Number(d.readBigUInt64LE(36)) / 10 ** d[44], decimals: d[44], freezeAuthority: authority(46) };
}

async function refresh(conn: Connection, saved: TokenHolders): Promise<TokenHolders> {
  const now = new Date().toISOString();
  const vaults = new Map<string, string>();
  for (const w of WATCH_LIST) if (w.type === 'v4') for (const i of [0, 1, 2, 3]) vaults.set(vaultPda(w.address, i), w.name);
  const known: Record<string, Named> = { ...saved.known };
  for (const t of Object.values(saved.snapshots)) for (const h of t.topHolders) known[h.owner] = { ownerCustody: h.ownerCustody, ...(h.identityName ? { identityName: h.identityName } : {}), ...(h.identityTags?.length ? { identityTags: h.identityTags } : {}) };

  const list = Object.entries(saved.snapshots), mints = list.map(([, t]) => t.mint);
  const [info, prices] = [await readAccounts(conn, mints, { offset: 0, length: 82 }), await tokenPrices(mints)];
  const out: TokenHolders = { scannedAt: now, asOf: now, snapshots: {}, known };
  for (const [name, was] of list) {
    const account = info.get(was.mint), top = account ? await largestAccounts(conn, was.mint, 3) : null;
    const rows = top ? await ownersOf(conn, top) : account ? await balancesOf(conn, was.mint, was.topHolders.map(h => h.owner)).catch(() => []) : [];
    if (!account || !rows.length || (top && rows.length < top.length)) { out.snapshots[name] = was; console.log(`  ${name} token not read, last figures kept`); continue; }
    const mint = decodeMint(account.data);
    const price = prices.get(was.mint)?.price ?? null;
    const largest = rows.sort((a, b) => b.raw - a.raw).slice(0, TOP);
    const keys = [mint.mintAuthority, mint.freezeAuthority].filter((x): x is string => !!x);
    const programs = await readAccounts(conn, [...largest.map(r => r.owner), ...keys], { offset: 0, length: 0 });
    const custody = (a: string) => (vaults.has(a) ? 'squads-v4' : custodyOf(a, programs.get(a)?.owner));
    const authorityCustody = (a: string | null, before: string | null, beforeCustody: string | null) => (a === null ? null : a === before && beforeCustody ? beforeCustody : custody(a));
    const topHolders = largest.map((r): Holder => {
      const amount = r.raw / 10 ** mint.decimals, vault = vaults.get(r.owner);
      return {
        owner: r.owner, pctOfSupply: mint.supply ? (amount / mint.supply) * 100 : 0, ...(price ? { usdValue: amount * price } : {}),
        ...(vault ? { ownerCustody: 'squads-v4', identityName: known[r.owner]?.identityName ?? `${vault} multisig vault` } : known[r.owner] ?? { ownerCustody: custody(r.owner) }),
      };
    });
    const shown = new Set(topHolders.map(h => h.owner));
    out.snapshots[name] = {
      mint: was.mint, symbol: was.symbol, fetchedAt: now, ...(top ? {} : { listFrom: was.listFrom ?? was.fetchedAt }),
      mintAuthority: mint.mintAuthority, mintAuthorityCustody: authorityCustody(mint.mintAuthority, was.mintAuthority, was.mintAuthorityCustody),
      freezeAuthority: mint.freezeAuthority, freezeAuthorityCustody: authorityCustody(mint.freezeAuthority, was.freezeAuthority, was.freezeAuthorityCustody),
      priceUsd: price, marketCapUsd: price ? price * mint.supply : null,
      summary: { topNPct: topHolders.reduce((n, h) => n + h.pctOfSupply, 0) }, topHolders,
      fundingClusters: (was.fundingClusters ?? []).map(c => ({ ...c, holderOwners: c.holderOwners.filter(o => shown.has(o)) })).filter(c => c.holderOwners.length > 1).map(c => ({ ...c, count: c.holderOwners.length })),
    };
  }
  return out;
}

export async function writeTokenHolders(conn: Connection): Promise<TokenHolders> {
  const saved = readJsonLoose<TokenHolders | null>(HOLDERS_FILE, null) ?? readJsonLoose<TokenHolders | null>(DASHBOARD_COPY, null);
  if (!saved) throw new Error('no saved token holders to refresh');
  const out = await refresh(conn, saved);
  writeJsonAtomic(HOLDERS_FILE, out, false);
  console.log(`  Token holders: ${Object.values(out.snapshots).filter(t => t.fetchedAt === out.asOf).length} of ${Object.keys(out.snapshots).length} tokens read`);
  return out;
}

if (require.main === module) {
  const { getConnection } = require('./utils/connection') as typeof import('./utils/connection');
  writeTokenHolders(getConnection()).then(({ asOf, snapshots }) => {
    if (fs.existsSync(path.dirname(DASHBOARD_COPY))) fs.writeFileSync(DASHBOARD_COPY, JSON.stringify({ asOf, snapshots }, null, 1) + '\n');
  }).catch(e => { console.error(String(e?.message)); process.exit(1); });
}
