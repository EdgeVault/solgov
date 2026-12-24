// How much money ties one protocol to another, read from the accounts that hold it.
//
// TVL says how much a protocol holds in total. This says how much of it would be touched through a given
// link: the ONyc held in Kamino, the USDC Voltr has placed in Save, the SOL behind a staked token.
// Three kinds of amount are read:
//   held     tokens issued by one protocol that sit in another's vaults
//   placed   money one protocol has deposited into another
//   behind   everything staked in a pool that runs on another protocol's program
// A borrowed token is not in the vault, so it is not counted. Prices and swaps hold no money, so they have
// no amount. What could not be measured is left out instead of guessed, and each amount keeps the time it
// was read, so a failed read keeps the last figure with its own date.

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PublicKey, type Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { parseEntries } from './audit-static-data';
import { inTurn } from './utils/in-turn';
import { readJsonLoose, writeJsonAtomic } from './utils/json-file';
import { protocolsSourcePath } from './utils/protocols-source';
import { readAccounts, readProgramAccounts } from './utils/rpc-read';
import { largestAccounts, ownersOf, tokensHeldBy, TOKEN_PROGRAM } from './utils/token-accounts';
import { tokenPrices, WSOL } from './utils/token-prices';

export const EXPOSURE_FILE = path.join(__dirname, '..', 'data', 'exposure.json');

const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

const KAMINO = 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD';
const KAMINO_VAULTS = 'KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd';
const PROJECT0 = 'MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA';
const SAVE = 'So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo';
const LOOPSCALE = '1oopBoJG58DgkUVKkEzKgyG9dvRmpgeEm1AVjoHkF78';
const VOLTR = 'vVoLTRjQmtFpiYoegx285Ze4gsLJ8ZxgFKVcuvmG1a8';
// The Voltr adaptor whose positions are Kamino lending accounts.
const VOLTR_KAMINO_ADAPTOR = 'to6Eti9CsC5FGkAtqiPphvKD2hiQiLsS8zWiDBqBPKR';
const EXPONENT = 'ExponentnaRg3CQbW6dqQNZKXp7gtZ9DGMp1cwC4HAS7';
const WRAPPER_MIN_SIZE = 230; // smaller accounts are users' positions, which hold no tokens
const HYLO = 'HYEXCHtHkBagdStcJCp3xbbb9B7sdMdWXFNj6mdsG4hn';
const JUPITER_LENDING = 'jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9';
const JUPITER_LIQUIDITY = '7s1da8DduuBFqGra5bJBjpnvL5E9mGzCuMk1Qkh4or2Z';
const JUPITER_PERPS_AUTHORITY = 'AVzP2GeRmqGphJsMxWoqjpUifPpCret7LqWhD8NWQK49';
const SANCTUM_POOL = 'AYhux5gJzCoeoc1PoJ1VxwPDe22RwcvpHviLDD1oCGvW';
// Runs the vaults Kamino lists as "Neutral Trade USDC Max Yield" and "Neutral Trade USDT Max Yield".
const NEUTRAL_VAULT_ADMIN = 'J134vrjV67fYnkxy9BwaEJNLEJ5S7LQpYCL7JbJZGSXS';
const KAMINO_API = 'https://api.kamino.finance';

// The stake pool program and the two copies of it that Sanctum runs.
const STAKE_POOLS: [string, string][] = [
  ['SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy', 'SPL Stake Pool'],
  ['SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY', 'Sanctum'],
  ['SPMBzsVUuoHA4Jm6KunbsotaahvVikZs1JyTW6iJvbn', 'Sanctum'],
];

interface Issued { symbol: string; mint: string; source: string; pool?: string }
// Tokens issued by a protocol on the map. `pool` is the stake pool token behind a staked token its protocol
// builds on a stake pool, which is usually the same token.
export const ISSUED: Issued[] = [
  { symbol: 'ONyc', mint: '5Y8NV33Vv7WbnLfq3zBcKSdYPrk7g2KoiQoe7M2tcxp5', source: 'Onre Finance' },
  { symbol: 'PRIME', mint: '3b8X44fLF9ooXaUm3hhSgjpmVs6rZZ3pPoGnGahc3Uu7', source: 'Hastra PRIME' },
  { symbol: 'PST', mint: '59obFNBzyTBGowrkif5uK7ojS58vsuWz3ZCvg6tfZAGw', source: 'Huma Finance' },
  { symbol: 'JLP', mint: '27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4', source: 'Jupiter Perps' },
  { symbol: 'JupUSD', mint: 'JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD', source: 'JupUSD' },
  { symbol: 'JitoSOL', mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', source: 'Jito', pool: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn' },
  { symbol: 'mSOL', mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', source: 'Marinade' },
  { symbol: 'INF', mint: '5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm', source: 'Sanctum' },
  { symbol: 'USX', mint: '6FrrzDk5mQARGc1TDYoyVnSyRdds1t4PbtohCD6p3tgG', source: 'Solstice' },
  { symbol: 'eUSX', mint: '3ThdFZQKM6kRyVGLG48kaPg5TRMhYMKY1iCRa9xop1WC', source: 'Solstice' },
  { symbol: 'USD*', mint: 'star9agSpjiFe3M49B3RniVU4CMBBEK3Qnaqn3RGiFM', source: 'Perena' },
  { symbol: 'hyUSD', mint: '5YMkXAYccHSGnHn9nob9xEvv6Pvka9DZWH7nTbotTu9E', source: 'Hylo' },
  { symbol: 'xSOL', mint: '4sWNB8zGWHkh6UnmwiEtzNxL4XrN7uK9tosbESbJFfVs', source: 'Hylo' },
  { symbol: 'hyloSOL', mint: 'hy1oXYgrBW6PVcJ4s6s2FKavRdwgWTXdfE69AxT7kPT', source: 'Hylo', pool: 'hy1oXYgrBW6PVcJ4s6s2FKavRdwgWTXdfE69AxT7kPT' },
  { symbol: 'BulkSOL', mint: 'BULKoNSGzxtCqzwTvg5hFJg8fx6dqZRScyXe5LYMfxrn', source: 'Bulk', pool: 'BULKoNSGzxtCqzwTvg5hFJg8fx6dqZRScyXe5LYMfxrn' },
  { symbol: 'lanternSOL', mint: 'LnTRntk2kTfWEY6cVB8K9649pgJbt6dJLS1Ns1GZCWg', source: 'Wick', pool: 'LnTRntk2kTfWEY6cVB8K9649pgJbt6dJLS1Ns1GZCWg' },
  { symbol: 'sSOL', mint: 'sSo14endRuUbvQaJS3dq36Q829a3A6BEfoeeRGJywEh', source: 'Solayer', pool: 'sSo1wxKKr6zW2hqf5hZrp2CawLibcwi1pMBqk5bg2G4' },
];
const STABLES: Issued[] = [{ symbol: 'USDC', mint: USDC, source: 'USDC' }, { symbol: 'USDT', mint: USDT, source: 'USDT' }];

// Tokens a bridge can create on Solana, read from the mint key of each one. Wormhole is the only one that can
// create its own. A CCIP pool shares that power with the team behind the token.
export const BRIDGED: Issued[] = [
  { symbol: 'WETH', mint: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', source: 'Wormhole' },
  { symbol: 'WBTC', mint: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', source: 'Wormhole' },
  { symbol: 'TRUNK', mint: '9mV4WUukVsva5wYcYW4veo34CNDiF44sh3Ji65JNdvh5', source: 'Wormhole' },
  { symbol: 'syrupUSDC', mint: 'AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj', source: 'Chainlink CCIP' },
  { symbol: 'USD1', mint: 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', source: 'Chainlink CCIP' },
  { symbol: 'reUSD', mint: '2uxaYT1fVrp6Fg2BrxQcyKSW91hefM6dG9krpbeDiirT', source: 'Chainlink CCIP' },
  { symbol: 'apyUSD', mint: 'Ex8hKasfFCfj3yGuN5TyYRUjHePgVs3uYUJRT8geT7rv', source: 'Chainlink CCIP' },
  { symbol: 'apxUSD', mint: 'HAYQtfJEQ9DbDbaHEhxfGsWbSZ3ywthdsVB3PuB72DYe', source: 'Chainlink CCIP' },
];
const BRIDGES = new Set(['Chainlink CCIP', 'Wormhole']);
const CCIP_LOCK_POOLS = '8eqh8wppT9c5rw4ERqNCffvU6cNFJWff9WmkcYtmGiqC';
const WORMHOLE_TOKENS = 'wormDTUJ6AWPNvk59vGQbDvGJmqbDTdgWgAqcLBCgUb';
// PRIME moves through a Wormhole program of its own, whose transfers are checked by the Wormhole guardians.
const PRIME_ON_WORMHOLE = 'XcVU4Nhzjzg69VRcpybnoFWT98oQANV58F7guE6mRza';
// Pool authorities hold no data of their own, so they are worked out from the program they belong to.
const pda = (seeds: string[], program: string) => PublicKey.findProgramAddressSync(seeds.map(s => Buffer.from(s)), new PublicKey(program))[0].toBase58();
const POOL_AUTHORITIES: Record<string, string> = {
  [pda(['amm authority'], '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8')]: 'Raydium',
  [pda(['vault_and_lp_mint_auth_seed'], 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C')]: 'Raydium',
  [pda(['pool_authority'], 'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG')]: 'Meteora',
};

// The price source writes some names in capitals and others in lower case.
const SPELT: Record<string, string> = { jupsol: 'JupSOL', dsol: 'dSOL', hsol: 'hSOL', vsol: 'vSOL', jsol: 'JSOL', psol: 'pSOL', bonksol: 'bonkSOL', strongsol: 'strongSOL', bbsol: 'bbSOL', bnsol: 'BNSOL', stkesol: 'stkeSOL', zippysol: 'zippySOL', pyusd: 'PYUSD', jup: 'JUP', eurc: 'EURC' };
const tidy = (s: string | null | undefined) => (s ? SPELT[s.toLowerCase()] ?? s : undefined);

const LEAST_SHOWN_USD = 1;
const PRICE_MAX_AGE_S = 3 * 86_400;
const PARTS = 6;

// ── Account layouts ────────────────────────────────────────────────────────────────────────────────

const key = (b: Buffer, o: number) => bs58.encode(b.subarray(o, o + 32));
const u64 = (b: Buffer, o: number) => Number(b.readBigUInt64LE(o));
const u128 = (b: Buffer, o: number) => b.readBigUInt64LE(o) + (b.readBigUInt64LE(o + 8) << 64n);
const scaled60 = (b: Buffer, o: number) => Number(u128(b, o)) / 2 ** 60; // Kamino fractions
const scaled48 = (b: Buffer, o: number) => Number(u128(b, o)) / 2 ** 48; // Project 0 fractions
const typeFilter = (name: string) => ({ memcmp: { offset: 0, bytes: bs58.encode(crypto.createHash('sha256').update(`account:${name}`).digest().subarray(0, 8)) } });

export const RESERVE_SLICE = { offset: 0, length: 280 };
export function decodeReserve(d: Buffer) {
  return { mint: key(d, 128), vault: key(d, 160), raw: u64(d, 224), price: scaled60(d, 248), pricedAt: u64(d, 264) };
}
// Tokens in the reserve, lent out included, for each receipt token.
export const receiptRate = (d: Buffer): number => {
  const receipts = u64(d, 2592);
  return receipts ? (u64(d, 224) + scaled60(d, 232)) / receipts : 0;
};

export const BANK_SLICE = { offset: 0, length: 1592 };
export function decodeBank(d: Buffer) {
  return { mint: key(d, 8), vault: key(d, 112), assets: scaled48(d, 272) * scaled48(d, 80), tag: d[785], linked: key(d, 1560) };
}
const BANK_TAG_KAMINO = 3, BANK_TAG_JUPITER = 6;

export function decodeSaveReserve(d: Buffer) {
  return { mint: key(d, 42), vault: key(d, 75), raw: u64(d, 171) };
}

const LOAN_COLLATERAL = 969, COLLATERAL_SIZE = 73, COLLATERAL_SLOTS = 5;
export const LOAN_SLICE = { offset: LOAN_COLLATERAL, length: COLLATERAL_SIZE * COLLATERAL_SLOTS };
// Type 0 is a plain token. The others are shares of a pool, which this scan does not value.
export function decodeLoanCollateral(d: Buffer): { mint: string; raw: number; pool: boolean }[] {
  const out = [];
  for (let o = 0; o + COLLATERAL_SIZE <= d.length; o += COLLATERAL_SIZE) {
    const raw = u64(d, o + 32);
    if (raw) out.push({ mint: key(d, o), raw, pool: d[o + 40] !== 0 });
  }
  return out;
}

export function decodeStakePool(d: Buffer) { // from offset 162
  return { mint: key(d, 0), lamports: u64(d, 96), supply: u64(d, 104) };
}

// ── Reading ────────────────────────────────────────────────────────────────────────────────────────

interface Held { user: string; mint: string; raw: number }
interface Placed { user: string; source: string; mint: string; raw: number; label?: string; least?: boolean }
interface Reported { user: string; source: string; usd: number; label: string }

interface Read { held: Held[]; placed: Placed[]; reported: Reported[]; poolShares: number }
const empty = (): Read => ({ held: [], placed: [], reported: [], poolShares: 0 });

const programAccounts = (conn: Connection, program: string, filters: any[], slice?: { offset: number; length: number }) => readProgramAccounts(conn, program, filters, slice);

const tokenAccount = (owner: string, mint: string, tokenProgram = TOKEN_PROGRAM) =>
  PublicKey.findProgramAddressSync([new PublicKey(owner).toBuffer(), new PublicKey(tokenProgram).toBuffer(), new PublicKey(mint).toBuffer()], ATA_PROGRAM)[0].toBase58();

async function balances(conn: Connection, accounts: string[]): Promise<Map<string, number>> {
  const read = await readAccounts(conn, accounts, { offset: 64, length: 8 });
  if (read.size < new Set(accounts).size) throw new Error('some token accounts could not be read');
  return new Map([...read].map(([k, v]) => [k, v && v.data.length === 8 ? u64(v.data, 0) : 0]));
}

const tokensOf = async (conn: Connection, user: string, owner: string): Promise<Held[]> => (await tokensHeldBy(conn, owner)).map(t => ({ user, ...t }));

async function getJson(url: string): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}

interface JupiterReceipt { address: string; mint: string; receipt: string; rate: number }
async function jupiterReceipts(conn: Connection): Promise<JupiterReceipt[]> {
  const rows = await programAccounts(conn, JUPITER_LENDING, [{ dataSize: 196 }]);
  return rows.map(r => ({ address: r.pubkey, mint: key(r.data, 8), receipt: key(r.data, 40), rate: u64(r.data, 115) / 1e12 }));
}

interface Context { programs: Map<string, string>; wanted: Set<string>; reservePrices: Map<string, number>; jupiter: () => Promise<JupiterReceipt[]> }
type Reader = (conn: Connection, ctx: Context) => Promise<Read>;

const READERS: Record<string, Reader> = {
  // Vault balances of every Kamino lending reserve. Its price is kept for tokens that have no market price.
  Kamino: async (conn, ctx) => {
    const out = empty(), now = Date.now() / 1000, best = new Map<string, number>();
    for (const { data } of await programAccounts(conn, KAMINO, [{ dataSize: 8624 }], RESERVE_SLICE)) {
      const r = decodeReserve(data);
      out.held.push({ user: 'Kamino', mint: r.mint, raw: r.raw });
      if (r.price > 0 && now - r.pricedAt < PRICE_MAX_AGE_S && r.raw > (best.get(r.mint) ?? 0)) { best.set(r.mint, r.raw); ctx.reservePrices.set(r.mint, r.price); }
    }
    return out;
  },
  // Its liquidity vaults, from Kamino's own figures, by the exchange each one uses.
  'Kamino liquidity': async () => {
    const out = empty();
    const [list, metrics] = await Promise.all([getJson(`${KAMINO_API}/strategies?env=mainnet-beta&status=LIVE`), getJson(`${KAMINO_API}/strategies/metrics?env=mainnet-beta&status=LIVE`)]);
    const dex = new Map<string, string>(list.map((s: any) => [s.address, String(s.dex)]));
    const names: Record<string, string> = { ORCA: 'Orca', RAYDIUM: 'Raydium', METEORA: 'Meteora' };
    for (const m of metrics) {
      const source = names[dex.get(m.strategy) ?? ''], usd = Number(m.totalValueLocked);
      if (source && usd > 0) out.reported.push({ user: 'Kamino', source, usd, label: `${m.tokenA}/${m.tokenB}` });
    }
    return out;
  },
  'Jupiter Lend': async conn => ({ ...empty(), held: await tokensOf(conn, 'Jupiter Lend', JUPITER_LIQUIDITY) }),
  'Jupiter Perps': async conn => ({ ...empty(), held: await tokensOf(conn, 'Jupiter Perps', JUPITER_PERPS_AUTHORITY) }),
  Sanctum: async conn => ({ ...empty(), held: await tokensOf(conn, 'Sanctum', SANCTUM_POOL) }),
  'Project 0': async (conn, ctx) => {
    const out = empty();
    const banks = (await programAccounts(conn, PROJECT0, [typeFilter('Bank')], BANK_SLICE)).map(b => decodeBank(b.data));
    const own = banks.filter(b => b.tag !== BANK_TAG_KAMINO && b.tag !== BANK_TAG_JUPITER && ctx.wanted.has(b.mint));
    const held = await balances(conn, own.map(b => b.vault));
    for (const b of own) out.held.push({ user: 'Project 0', mint: b.mint, raw: held.get(b.vault) ?? 0 });
    const viaKamino = banks.filter(b => b.tag === BANK_TAG_KAMINO);
    const reserves = await readAccounts(conn, viaKamino.map(b => b.linked), { offset: 0, length: 2600 });
    for (const b of viaKamino) {
      const r = reserves.get(b.linked);
      if (r && r.data.length === 2600) out.placed.push({ user: 'Project 0', source: 'Kamino', mint: b.mint, raw: b.assets * receiptRate(r.data) });
    }
    const lending = new Map((await ctx.jupiter()).map(j => [j.address, j]));
    for (const b of banks.filter(x => x.tag === BANK_TAG_JUPITER)) {
      const j = lending.get(b.linked);
      if (j) out.placed.push({ user: 'Project 0', source: 'Jupiter Lend', mint: j.mint, raw: b.assets * j.rate });
    }
    return out;
  },
  'Save (Solend)': async conn => {
    const rows = await programAccounts(conn, SAVE, [{ dataSize: 619 }], { offset: 0, length: 179 });
    return { ...empty(), held: rows.map(r => decodeSaveReserve(r.data)).filter(r => r.raw).map(r => ({ user: 'Save (Solend)', mint: r.mint, raw: r.raw })) };
  },
  // Each loan holds its own collateral. Money waiting to be lent can sit in Project 0 meanwhile.
  Loopscale: async conn => {
    const out = empty();
    for (const { data } of await programAccounts(conn, LOOPSCALE, [typeFilter('Loan')], LOAN_SLICE)) {
      for (const c of decodeLoanCollateral(data)) c.pool ? out.poolShares++ : out.held.push({ user: 'Loopscale', mint: c.mint, raw: c.raw });
    }
    const IDLE_IN_PROJECT0 = 1;
    for (const { data } of await programAccounts(conn, LOOPSCALE, [typeFilter('Strategy')], { offset: 42, length: 154 })) {
      const raw = u64(data, 146);
      if (data[65] === IDLE_IN_PROJECT0 && raw) out.placed.push({ user: 'Loopscale', source: 'Project 0', mint: key(data, 0), raw });
    }
    return out;
  },
  // Every Exponent market names the program that wraps its token, and that program's accounts hold it.
  Exponent: async conn => {
    const markets = await programAccounts(conn, EXPONENT, [typeFilter('Vault')], { offset: 8, length: 32 });
    const wrappers = [...new Set(markets.map(m => key(m.data, 0)))];
    const holders = (await Promise.all(wrappers.map(w => programAccounts(conn, w, [], { offset: WRAPPER_MIN_SIZE, length: 1 })))).flat().filter(a => a.data.length).map(a => a.pubkey);
    const mints = ISSUED.map(i => i.mint);
    const programs = await readAccounts(conn, mints, { offset: 0, length: 0 });
    const rows = mints.flatMap(mint => holders.map(h => ({ mint, account: tokenAccount(h, mint, programs.get(mint)?.owner) })));
    const held = await balances(conn, rows.map(r => r.account));
    return { ...empty(), held: rows.filter(r => held.get(r.account)).map(r => ({ user: 'Exponent', mint: r.mint, raw: held.get(r.account)! })) };
  },
  Hylo: async conn => {
    const lists = await programAccounts(conn, HYLO, [typeFilter('LstHeader')], { offset: 8, length: 64 });
    const pairs = (await programAccounts(conn, HYLO, [typeFilter('ExoPair')], { offset: 8, length: 32 })).map(p => key(p.data, 0));
    const programs = await readAccounts(conn, pairs, { offset: 0, length: 0 });
    const vaults = [
      ...lists.map(l => ({ mint: key(l.data, 0), account: key(l.data, 32) })),
      ...pairs.map(mint => ({ mint, account: tokenAccount(PublicKey.findProgramAddressSync([Buffer.from('exo_vault_auth'), new PublicKey(mint).toBuffer()], new PublicKey(HYLO))[0].toBase58(), mint, programs.get(mint)?.owner) })),
    ];
    const held = await balances(conn, vaults.map(v => v.account));
    return { ...empty(), held: vaults.map(v => ({ user: 'Hylo', mint: v.mint, raw: held.get(v.account) ?? 0 })) };
  },
  // A Voltr vault records what each of its positions is worth. The position's own account says where it is.
  Voltr: async (conn, ctx) => {
    const out = empty();
    const vaults = new Map((await programAccounts(conn, VOLTR, [typeFilter('Vault')], { offset: 104, length: 72 })).map(v => [v.pubkey, { mint: key(v.data, 0), total: u64(v.data, 64) }]));
    const positions = (await programAccounts(conn, VOLTR, [typeFilter('StrategyInitReceipt')], { offset: 8, length: 104 })).map(p => ({ vault: key(p.data, 0), at: key(p.data, 32), adaptor: key(p.data, 64), raw: u64(p.data, 96) })).filter(p => p.raw);
    const places = await readAccounts(conn, positions.map(p => p.at), { offset: 0, length: 0 });
    for (const p of positions) {
      const source = p.adaptor === VOLTR_KAMINO_ADAPTOR ? 'Kamino' : ctx.programs.get(places.get(p.at)?.owner ?? ''), v = vaults.get(p.vault);
      if (source && v && source !== 'Voltr' && source !== 'Neutral Trade') out.placed.push({ user: 'Voltr', source, mint: v.mint, raw: p.raw });
    }
    for (const v of vaults.values()) if (v.total) out.placed.push({ user: 'Neutral Trade', source: 'Voltr', mint: v.mint, raw: v.total });
    return out;
  },
  // Everything locked here while a copy of it is used on another chain.
  Wormhole: async conn => ({ ...empty(), held: await tokensOf(conn, 'Wormhole', pda(['custody_signer'], WORMHOLE_TOKENS)) }),
  // Tokens a tracked protocol issues that are locked in a bridge.
  Bridges: async conn => {
    const programs = await readAccounts(conn, ISSUED.map(i => i.mint), { offset: 0, length: 0 });
    const signer = (mint: string) => PublicKey.findProgramAddressSync([Buffer.from('ccip_tokenpool_signer'), new PublicKey(mint).toBuffer()], new PublicKey(CCIP_LOCK_POOLS))[0].toBase58();
    const rows = ISSUED.flatMap(i => [
      { i, source: 'Chainlink CCIP', owner: signer(i.mint) },
      ...(i.symbol === 'PRIME' ? [{ i, source: 'Wormhole', owner: PRIME_ON_WORMHOLE }] : []),
    ]).map(r => ({ ...r, account: tokenAccount(r.owner, r.i.mint, programs.get(r.i.mint)?.owner) }));
    const held = await balances(conn, rows.map(r => r.account));
    return { ...empty(), placed: rows.filter(r => held.get(r.account)).map(r => ({ user: r.i.source, source: r.source, mint: r.i.mint, raw: held.get(r.account)! })) };
  },
  'Neutral Trade': async conn => {
    const rows = await programAccounts(conn, KAMINO_VAULTS, [{ memcmp: { offset: 8, bytes: NEUTRAL_VAULT_ADMIN } }], { offset: 80, length: 216 });
    return { ...empty(), placed: rows.map(r => ({ user: 'Neutral Trade', source: 'Kamino', mint: key(r.data, 0), raw: scaled60(r.data, 200) })) };
  },
};

interface StakePool { mint: string; source: string; sol: number; rate: number }
async function readStakePools(conn: Connection): Promise<StakePool[]> {
  const out: StakePool[] = [];
  for (const [program, source] of STAKE_POOLS) {
    for (const { data } of await programAccounts(conn, program, [{ dataSize: 611 }], { offset: 162, length: 112 })) {
      const p = decodeStakePool(data);
      if (p.supply) out.push({ mint: p.mint, source, sol: p.lamports / 1e9, rate: p.lamports / p.supply });
    }
  }
  return out;
}

// ── Adding up ──────────────────────────────────────────────────────────────────────────────────────

export type LinkKind = 'held' | 'placed' | 'behind';
export interface ExposureLink { usd: number; kind: LinkKind; parts: { label: string; usd: number }[]; overlap?: number; least?: true; reported?: true; readAt: string }
export interface TokenPlaces { symbol: string; source: string; supplyUsd: number; places: { name: string; kind: 'protocol' | 'bridge'; usd: number }[]; readAt: string }
export interface ExposureSnapshot {
  scannedAt: string;
  failed: string[];                                     // readers whose links below are from an earlier run
  links: Record<string, Record<string, ExposureLink>>;  // links[user][source]
  holds: Record<string, number>;                        // everything a protocol has in the others, each token counted once
  tokens: TokenPlaces[];
  read: string[];                                       // protocols whose vaults were all read, so a token link that is absent holds none
}

interface Entry { user: string; source: string; kind: LinkKind; label: string; usd: number; overlap?: boolean; least?: boolean; reported?: boolean }

export function sumLinks(entries: Entry[], readAt: string): ExposureSnapshot['links'] {
  const out: ExposureSnapshot['links'] = {};
  const parts = new Map<ExposureLink, Map<string, number>>();
  for (const e of entries) {
    if (!(e.usd > 0)) continue;
    const link = ((out[e.user] ??= {})[e.source] ??= { usd: 0, kind: e.kind, parts: [], readAt });
    link.usd += e.usd;
    if (e.overlap) link.overlap = (link.overlap ?? 0) + e.usd;
    if (e.least) link.least = true;
    if (e.reported) link.reported = true;
    const p = parts.get(link) ?? parts.set(link, new Map()).get(link)!;
    p.set(e.label, (p.get(e.label) ?? 0) + e.usd);
  }
  for (const [user, sources] of Object.entries(out)) {
    for (const [source, link] of Object.entries(sources)) {
      if (link.usd < LEAST_SHOWN_USD) { delete sources[source]; continue; }
      link.usd = Math.round(link.usd);
      if (link.overlap) link.overlap = Math.round(link.overlap);
      link.parts = [...parts.get(link)!].map(([label, usd]) => ({ label, usd: Math.round(usd) })).filter(x => x.usd).sort((a, b) => b.usd - a.usd).slice(0, PARTS);
    }
    if (!Object.keys(sources).length) delete out[user];
  }
  return out;
}

// A user whose reader failed keeps the links it had, with the time they were read.
export function keepFailed(now: ExposureSnapshot['links'], before: ExposureSnapshot['links'] | undefined, failedUsers: Set<string>): ExposureSnapshot['links'] {
  for (const user of failedUsers) {
    for (const [source, link] of Object.entries(before?.[user] ?? {})) (now[user] ??= {})[source] ??= link;
  }
  return now;
}

const READ_IN_FULL = ['Wormhole', 'Kamino', 'Jupiter Lend', 'Project 0', 'Save (Solend)', 'Loopscale', 'Exponent', 'Sanctum', 'Hylo'];
const READER_USER: Record<string, string[]> = { 'Kamino liquidity': ['Kamino'], Voltr: ['Voltr', 'Neutral Trade'], Bridges: ['Huma Finance', 'Hastra PRIME'] };

export async function scanExposure(conn: Connection, before: ExposureSnapshot | null): Promise<ExposureSnapshot> {
  const scannedAt = new Date().toISOString();
  const programs = new Map(parseEntries(fs.readFileSync(protocolsSourcePath(), 'utf-8')).flatMap(e => e.programs.map(p => [p.id, e.name] as [string, string])));
  const pools = await readStakePools(conn);

  const sources = new Map<string, { source: string; label: string }[]>();
  const issue = (mint: string, source: string, label: string) => sources.set(mint, [...(sources.get(mint) ?? []), { source, label }]);
  for (const t of [...ISSUED, ...STABLES, ...BRIDGED]) issue(t.mint, t.source, t.symbol);
  const symbolOf = new Map([...ISSUED, ...STABLES, ...BRIDGED].map(t => [t.mint, t.symbol]));
  for (const p of pools) issue(p.mint, p.source, symbolOf.get(p.mint) ?? '');
  for (const { data } of await programAccounts(conn, EXPONENT, [typeFilter('Vault')], { offset: 104, length: 32 })) issue(key(data, 0), 'Exponent', 'PT');

  let receipts: Promise<JupiterReceipt[]> | null = null;
  const ctx: Context = { programs, wanted: new Set(sources.keys()), reservePrices: new Map(), jupiter: () => (receipts ??= jupiterReceipts(conn)) };
  const all = empty(), failed: string[] = [], failedUsers = new Set<string>();
  await inTurn(Object.entries(READERS), async ([name, read]) => {
    try {
      const r = await read(conn, ctx);
      all.held.push(...r.held.filter(h => h.raw && ctx.wanted.has(h.mint)));
      all.placed.push(...r.placed);
      all.reported.push(...r.reported);
      if (r.poolShares) console.log(`  ${name}: ${r.poolShares} pool shares held as collateral are not valued`);
    } catch (e: any) {
      failed.push(name);
      for (const u of READER_USER[name] ?? [name]) failedUsers.add(u);
      console.error(`  ${name} not read: ${String(e?.message).replace(/api-key=[^&\s"]+/g, 'api-key=x').slice(0, 120)}`);
    }
  });

  const holders = await topHolders(conn, ctx, all.held);
  all.placed.push(...holders.placed);
  if (holders.missed.has('Lulo')) failedUsers.add('Lulo');

  // Whole tokens and prices.
  const mints = [...new Set([...all.held.map(h => h.mint), ...all.placed.map(p => p.mint), ...ISSUED.map(i => i.mint)])];
  const info = await readAccounts(conn, mints, { offset: 36, length: 9 });
  const market = await tokenPrices([WSOL, ...mints]);
  const sol = market.get(WSOL)?.price;
  if (!sol) throw new Error('no SOL price, so nothing was written');
  const rates = new Map(pools.map(p => [p.mint, p.rate]));
  const priceOf = (mint: string) => (rates.has(mint) ? rates.get(mint)! * sol : market.get(mint)?.price ?? ctx.reservePrices.get(mint) ?? null);
  const usdOf = (mint: string, raw: number): number => {
    const d = info.get(mint)?.data, price = priceOf(mint);
    return d && d.length === 9 && price ? (raw / 10 ** d[8]) * price : 0;
  };
  const symbol = (mint: string) => symbolOf.get(mint) ?? tidy(market.get(mint)?.symbol) ?? (rates.has(mint) ? 'other staked SOL' : 'other tokens');

  // The holder of a staked token and the protocol that built it both rely on the pool program, so a total for
  // the program leaves out what is held (`overlap`) when everything behind the token is already counted.
  const counted = new Set(ISSUED.filter(i => i.pool).map(i => `${pools.find(p => p.mint === i.pool)?.source} ${i.mint}`));
  const holds = new Map<string, number>();
  const hold = (user: string, usd: number) => { if (usd > 0) holds.set(user, (holds.get(user) ?? 0) + usd); };
  const entries: Entry[] = [];
  const issuer = new Map(ISSUED.map(i => [i.mint, i.source]));
  for (const h of all.held) {
    const usd = usdOf(h.mint, h.raw), from = sources.get(h.mint)!.filter(s => s.source !== h.user);
    if (issuer.get(h.mint) === h.user || !from.length) continue;
    hold(h.user, usd);
    for (const s of from) entries.push({ user: h.user, source: s.source, kind: 'held', label: s.label || symbol(h.mint), usd, overlap: counted.has(`${s.source} ${h.mint}`) });
  }
  for (const p of all.placed) if (p.source !== 'Voltr') hold(p.user, usdOf(p.mint, p.raw));
  for (const r of all.reported) hold(r.user, r.usd);
  for (const p of all.placed) entries.push({ user: p.user, source: p.source, kind: p.user === 'Neutral Trade' && p.source === 'Voltr' ? 'behind' : 'placed', label: p.label ?? symbol(p.mint), usd: usdOf(p.mint, p.raw), least: p.least });
  for (const r of all.reported) entries.push({ user: r.user, source: r.source, kind: 'placed', label: r.label, usd: r.usd, reported: true });
  const poolOf = new Map(pools.map(p => [p.mint, p]));
  for (const i of ISSUED) {
    const p = i.pool ? poolOf.get(i.pool) : undefined;
    if (p) entries.push({ user: i.source, source: p.source, kind: 'behind', label: i.symbol, usd: p.sol * sol });
  }

  const tokens: TokenPlaces[] = ISSUED.map(i => {
    const d = info.get(i.mint)?.data;
    const places = new Map<string, { name: string; kind: 'protocol' | 'bridge'; usd: number }>();
    const put = (name: string, kind: 'protocol' | 'bridge', usd: number) => { const p = places.get(name) ?? { name, kind, usd: 0 }; p.usd += usd; places.set(name, p); };
    for (const h of all.held) if (h.mint === i.mint && h.user !== i.source) put(h.user, BRIDGES.has(h.user) ? 'bridge' : 'protocol', usdOf(h.mint, h.raw));
    for (const p of all.placed) if (p.mint === i.mint && p.user === i.source && BRIDGES.has(p.source)) put(p.source, 'bridge', usdOf(p.mint, p.raw));
    for (const h of holders.held) if (h.mint === i.mint && h.user !== i.source) put(h.user, 'protocol', usdOf(h.mint, h.raw));
    if (holders.missed.has(i.mint)) for (const p of before?.tokens.find(t => t.symbol === i.symbol)?.places ?? []) if (!places.has(p.name)) places.set(p.name, p);
    return {
      symbol: i.symbol, source: i.source, supplyUsd: Math.round(d && d.length === 9 ? usdOf(i.mint, u64(d, 0)) : 0),
      places: [...places.values()].map(p => ({ ...p, usd: Math.round(p.usd) })).filter(p => p.usd).sort((a, b) => b.usd - a.usd), readAt: scannedAt,
    };
  }).filter(t => t.supplyUsd);

  return { scannedAt, failed, links: keepFailed(sumLinks(entries, scannedAt), before?.links, failedUsers), holds: Object.fromEntries([...failedUsers].map(u => [u, before?.holds?.[u] ?? 0] as [string, number]).concat([...holds].filter(([u]) => !failedUsers.has(u)).map(([u, usd]) => [u, Math.round(usd)]))), tokens, read: READ_IN_FULL.filter(u => !failed.includes(u)) };
}

// The 20 largest accounts of each token, matched to a protocol by the program that owns the holder. This
// finds pools and Lulo's deposits. A protocol whose balance the readers already have is skipped.
async function topHolders(conn: Connection, ctx: Context, counted: Held[]): Promise<{ held: Held[]; placed: Placed[]; missed: Set<string> }> {
  const jupiter = await ctx.jupiter().catch(() => [] as JupiterReceipt[]);
  const skip = new Set(counted.map(h => `${h.user} ${h.mint}`));
  const seen = new Map<string, string>(); // token account -> mint
  const missed = new Set<string>();
  for (const mint of [...ISSUED.map(i => i.mint), ...jupiter.map(j => j.receipt)]) {
    const list = await largestAccounts(conn, mint);
    if (list) for (const a of list) seen.set(a, mint);
    else missed.add(mint);
  }
  const rows = (await ownersOf(conn, [...seen.keys()])).map(r => ({ ...r, mint: seen.get(r.account)! }));
  const owners = await readAccounts(conn, rows.map(r => r.owner), { offset: 0, length: 0 });
  const receipt = new Map(jupiter.map(j => [j.receipt, j]));
  const held: Held[] = [], placed: Placed[] = [];
  for (const r of rows) {
    const user = POOL_AUTHORITIES[r.owner] ?? ctx.programs.get(owners.get(r.owner)?.owner ?? '');
    if (!user || skip.has(`${user} ${r.mint}`)) continue;
    const j = receipt.get(r.mint);
    if (!j) held.push({ user, mint: r.mint, raw: r.raw });
    else if (user === 'Lulo') placed.push({ user, source: 'Jupiter Lend', mint: j.mint, raw: r.raw * j.rate, least: true });
  }
  if (jupiter.some(j => missed.has(j.receipt)) || !jupiter.length) missed.add('Lulo');
  if (missed.size) console.log(`  largest holders not read for ${missed.size}, last figures kept`);
  return { held, placed: missed.has('Lulo') ? [] : placed, missed };
}

export async function writeExposureSnapshot(conn: Connection): Promise<ExposureSnapshot> {
  const snapshot = await scanExposure(conn, readJsonLoose<ExposureSnapshot | null>(EXPOSURE_FILE, null));
  writeJsonAtomic(EXPOSURE_FILE, snapshot, false);
  const links = Object.values(snapshot.links).reduce((n, s) => n + Object.keys(s).length, 0);
  console.log(`  Exposure: ${links} links and ${snapshot.tokens.length} tokens read${snapshot.failed.length ? `, ${snapshot.failed.join(', ')} kept from the last read` : ''}`);
  return snapshot;
}

if (require.main === module) {
  const { getConnection } = require('./utils/connection') as typeof import('./utils/connection');
  writeExposureSnapshot(getConnection()).catch(e => { console.error(String(e?.message)); process.exit(1); });
}
