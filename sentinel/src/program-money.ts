// How much money sits inside each program of a protocol that has more than one upgrade key, so the
// dashboard can show what is behind each key. The balance of a multisig says little about this: its own
// vaults can be almost empty while the program it can replace holds millions.
//
// A program is read in one of three ways. `vaults` lists the fields of its accounts that name a token
// vault. `holders` lists the accounts of the program that own the tokens directly. `llama` takes the total
// DefiLlama publishes for that one product, where most of the money sits in positions at other protocols.
// `none` marks a program that was looked at and holds no money, with what it is for.
//
// Not counted: tokens with no price or a low-confidence price on coins.llama.fi, and money a program has
// placed at another protocol, except where the total comes from DefiLlama.
//
// The monitor runs this once a day and the API serves it. From sentinel/: `npx tsx src/program-money.ts`

import * as path from 'path';
import bs58 from 'bs58';
import { PublicKey, type Connection } from '@solana/web3.js';
import { readJsonLoose, writeJsonAtomic } from './utils/json-file';
import { programDataOf } from './utils/key-programs';
import { readAccounts, readProgramAccounts } from './utils/rpc-read';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, tokensHeldBy } from './utils/token-accounts';
import { tokenPrices } from './utils/token-prices';
import { vaultPda } from './utils/vault-pda';
import { WATCH_LIST } from './watch-list';

export const PROGRAM_MONEY_FILE = path.join(__dirname, '..', 'data', 'program-money.json');

interface Layout { space: number; at: number[] }
type Rule =
  | { vaults: Layout[] }
  | { holders: string[] }
  | { own: true }   // every account of the program is asked what it holds, for small programs
  | { llama: string }
  | { none: true };

export const RULES: Record<string, Rule> = {
  // Orca
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: { llama: 'orca-dex' },
  '9W959DqEETiGZocYWCQPaJ6sBmUzgfxXfqGeTEdp3aQP': { vaults: [{ space: 324, at: [35, 67] }] },
  waveQX2yP3H1pVU8djGvEHmYg8uamQ84AuyGtpsrXTF: { none: true },
  StaKE6XNKVVhG8Qu9hDJBqCW3eRe7MDGLz17nJZetLT: { holders: ['CSqKhyW1cpdyjheAx5HXx4ibcnYrzpL5JywEMAkZixBK'] },
  // Drift, now run by Velocity
  vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P: { vaults: [{ space: 1064, at: [104] }] },
  dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH: { vaults: [{ space: 776, at: [104] }] },
  J1TPRoXCtGuMcWiWFE6RB9eZU8U35PBMETCwNQLCNPhQ: { none: true },
  vAuLTsyrvSfZRuRB3XgvkPwNGgYSs9YRYymVebLKoxR: { vaults: [{ space: 536, at: [104] }] },
  // Kamino
  KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD: { llama: 'kamino-lend' },
  KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd: { vaults: [{ space: 62552, at: [120] }] },
  '6LtLpnUFNByNXLyCoK9wA2MykKAmQNZKBdY8s47dehDc': { llama: 'kamino-liquidity' },
  HFn8GnPADiny6XqUoWE8uRPPxb29ikn4yTuPa9MF2fWJ: { none: true },
  // Each farm names the vault its staked tokens sit in and one vault for each of its ten rewards.
  FarmsPZpWu9i7Kky8tPN37rs2TpmMrAZrC7S7vJa91Hr: { vaults: [{ space: 8336, at: [7256, ...Array.from({ length: 10 }, (_, i) => 312 + 704 * i)] }] },
  LiMoM9rMhrdYrfzUCxQppvxCSG1FcrUK9G8uLq4A1GF: { holders: ['DJGVEH2F5DdwQVNgxtCEVSpC2Qu5sEjRmBHfa22tAnYY'] },
  // Jupiter Lend, where one account of each liquidity program holds every deposit
  jupeiUmn818Jg1ekPURTpr4mFo29p46vygyykFJ3wZC: { holders: ['7s1da8DduuBFqGra5bJBjpnvL5E9mGzCuMk1Qkh4or2Z'] },
  jup6QF1sNDGpkkcu6F4qaFHcRBmnSS1VgyB4uFbBvNS: { holders: ['6GjquP3CKxb9G6RDsDsbMRjvomhzzeDq9twa9mS8AumL'] },
  jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9: { none: true },
  jup7TthsMgcR9Y3L277b8Eo9uboVSmu1utkuXHNUKar: { none: true },
  jupr81YtYssSyPt8jbnGuiWon5f6x9TcDEFxYe3Bdzi: { none: true },
  jupnw4B6Eqs7ft6rxpzYLJZYSnrpRgPcr589n5Kv4oc: { none: true },
  jupgfSgfuAXv4B6R2Uxu85Z1qdzgju79s6MfZekN6XS: { none: true },
  jupZ4m2GqUCJ5iueMfzQf8khFfH31d4XAQt3RzCT9Vd: { none: true },
  jup97Zx1NixM8UJMQFw8TtKzqTiRT3ETAJR7cVx3PfQ: { none: true },
  jupGBUJYXuzz2hVSoqjrxoEwJUB6uuHJsQqkzmYyQ7n: { none: true },
  jupo974WCqAUMD3RtpayTap1me7StQCWtEkBbDb6Ba3: { none: true },
  jupKxkab7RTnQJ6wXStXg6WY4rcReV3maiUNwByciFF: { none: true },
  // Solayer
  sSo1iU21jBrU9VaJ8PJib1MtorefUV4fzC9GURa2KNn: { own: true },
  endoLNCKTqDn8gSVnN2hDdpgACUPWHZTwoYnnMybpAT: { vaults: [{ space: 443, at: [105] }] },
  s1aysqpEyZyijPybUV89oBGeooXrR22wMNLjnG2SWJA: { own: true },
  // Perena
  save8RQVPMWNTzU18t3GBvBkN9hT7jsGjiCQ28FpD9H: { llama: 'perena' },
  NUMERUNsFCP3kuNmWZuXtm1AaQCPj9uw6Guv2Ekoi5P: { own: true },
  Hobbakk1LmW2DhE4nAKnCeU1iK7V7pKHTq3ihaE2i8qG: { own: true },
  // Scorch, where one account of the first program holds the tokens both programs trade with
  SCoRcH8c2dpjvcJD6FiPbCSQyQgu3PcUAWj2Xxx3mqn: { holders: ['EHcege7dok1iYs7SxL2XzDPvhg6XzMVcx2V5SkMUurJP'] },
  ojh19ojaKduoJZuaJADhcVGp4xt1TcdAvZmpVsCorch: { none: true },
  // PancakeSwap
  HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq: { vaults: [{ space: 1544, at: [137, 169] }] },
  PFeeGEsSaZCYyhPFQPwwBekbZAyZECXF2WLTvTX6yFE: { none: true },
};

// Who can replace the program: the multisig behind the key where it is on the watch list, or an ordinary key pair.
export interface UpgradeKey { address: string; multisig: string | null; wallet: boolean }
export interface ProgramMoney { usd: number; how: 'read' | 'llama' | 'none'; unpriced: number; readAt: string; key?: UpgradeKey }
export interface ProgramMoneySnapshot { scannedAt: string; programs: Record<string, ProgramMoney>; failed: string[] }

const TOKENS = new Set([TOKEN_PROGRAM, TOKEN_2022_PROGRAM]);
const DECIMALS_AT = 44;

async function llamaTotal(slug: string): Promise<number> {
  const r = await fetch(`https://api.llama.fi/tvl/${slug}`, { signal: AbortSignal.timeout(20_000) });
  const n = Number(await r.text());
  if (!r.ok || !(n > 0)) throw new Error(`api.llama.fi gave no total for ${slug}`);
  return n;
}

// Raw amounts by token. A vault named by two accounts counts once.
async function rawIn(conn: Connection, program: string, rule: Rule): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const add = (mint: string, raw: number) => out.set(mint, (out.get(mint) ?? 0) + raw);
  if ('vaults' in rule) {
    const vaults = new Set<string>();
    for (const { space, at } of rule.vaults) {
      const from = Math.min(...at);
      const rows = await readProgramAccounts(conn, program, [{ dataSize: space }], { offset: from, length: Math.max(...at) - from + 32 });
      for (const r of rows) for (const o of at) vaults.add(bs58.encode(r.data.subarray(o - from, o - from + 32)));
    }
    const read = await readAccounts(conn, [...vaults], { offset: 0, length: 72 });
    if (read.size < vaults.size) throw new Error(`${vaults.size - read.size} vaults could not be read`);
    for (const v of read.values()) if (v && TOKENS.has(v.owner) && v.data.length === 72) add(bs58.encode(v.data.subarray(0, 32)), Number(v.data.readBigUInt64LE(64)));
    return out;
  }
  const holders = 'holders' in rule ? rule.holders : (await readProgramAccounts(conn, program, [], { offset: 0, length: 0 })).map(r => r.pubkey);
  for (const h of holders) for (const t of await tokensHeldBy(conn, h)) add(t.mint, t.raw);
  return out;
}

// The upgrade key of each program as the chain has it now. A closed or locked program has none.
async function upgradeKeys(conn: Connection, ids: string[]): Promise<Map<string, UpgradeKey>> {
  const rows = await readAccounts(conn, ids.map(programDataOf), { offset: 12, length: 33 });
  const owner = new Map(WATCH_LIST.filter(w => w.type === 'v4').flatMap(w => [0, 1].map(i => [vaultPda(w.address, i), w.address] as const)));
  const out = new Map<string, UpgradeKey>();
  for (const id of ids) {
    const d = rows.get(programDataOf(id))?.data;
    if (d?.length !== 33 || d[0] !== 1) continue;
    const address = bs58.encode(d.subarray(1));
    out.set(id, { address, multisig: owner.get(address) ?? null, wallet: PublicKey.isOnCurve(address) });
  }
  return out;
}

export async function scanProgramMoney(conn: Connection, before: ProgramMoneySnapshot | null, only?: string): Promise<ProgramMoneySnapshot> {
  const programs: ProgramMoneySnapshot['programs'] = {}, failed: string[] = [];
  const raw = new Map<string, Map<string, number>>();
  const now = () => new Date().toISOString();
  for (const [id, rule] of Object.entries(RULES)) {
    if (only && !id.startsWith(only)) continue;
    try {
      if ('none' in rule) programs[id] = { usd: 0, how: 'none', unpriced: 0, readAt: now() };
      else if ('llama' in rule) programs[id] = { usd: Math.round(await llamaTotal(rule.llama)), how: 'llama', unpriced: 0, readAt: now() };
      else raw.set(id, await rawIn(conn, id, rule));
    } catch (e: any) {
      console.error(`  ${id.slice(0, 6)}: ${String(e?.message).slice(0, 120)}`);
      failed.push(id);
    }
  }
  const price = await tokenPrices([...raw.values()].flatMap(m => [...m].filter(([, n]) => n > 0).map(([mint]) => mint)));
  const mints = await readAccounts(conn, [...price.keys()], { offset: DECIMALS_AT, length: 1 });
  for (const [id, held] of raw) {
    let usd = 0, unpriced = 0;
    for (const [mint, n] of held) {
      if (!n) continue;
      const p = price.get(mint), d = mints.get(mint);
      if (p && d) usd += (n / 10 ** d.data[0]) * p.price; else unpriced++;
    }
    programs[id] = { usd: Math.round(usd), how: 'read', unpriced, readAt: now() };
  }
  // A program that could not be read keeps its last figure and the time it was read.
  for (const id of failed) if (before?.programs[id]) programs[id] = before.programs[id];
  for (const [id, key] of await upgradeKeys(conn, Object.keys(programs))) programs[id] = { ...programs[id], key };
  return { scannedAt: now(), programs, failed };
}

export async function writeProgramMoney(conn: Connection): Promise<ProgramMoneySnapshot> {
  const s = await scanProgramMoney(conn, readJsonLoose<ProgramMoneySnapshot | null>(PROGRAM_MONEY_FILE, null));
  writeJsonAtomic(PROGRAM_MONEY_FILE, s, false);
  console.log(`  Money in programs: ${Object.keys(s.programs).length} read${s.failed.length ? `, ${s.failed.length} kept from the last read` : ''}`);
  return s;
}

if (require.main === module) {
  const { getConnection } = require('./utils/connection') as typeof import('./utils/connection');
  writeProgramMoney(getConnection()).then(s => {
    for (const [id, m] of Object.entries(s.programs)) console.log(id.slice(0, 8), m.how, m.usd.toLocaleString('en-GB'), m.unpriced ? `(${m.unpriced} without a price)` : '');
    process.exit(0);
  }, e => { console.error(String(e?.message)); process.exit(1); });
}
