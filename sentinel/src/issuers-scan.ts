// Tokens on Solana that are issued from outside it, and what exchanges hold there.
//
// For every token this reads who can create more of it, freeze it, take it back or pause it. A key is one of:
//   multisig  several people have to approve (Squads, or the token program's own kind)
//   key       one ordinary key, and how it is stored isn't visible on-chain
//   program   code decides, and `by` says who can change that code
// For exchanges it adds up the main tokens in the wallets each one has published. DefiLlama's figure is
// kept beside that, because it also covers smaller tokens and staked SOL.

import * as fs from 'fs';
import * as path from 'path';
import { PublicKey, type Connection } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import bs58 from 'bs58';
import { readJsonLoose, writeJsonAtomic } from './utils/json-file';
import { readAccounts, type ReadAccount } from './utils/rpc-read';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from './utils/token-accounts';
import { tokenPrices, WSOL } from './utils/token-prices';
import { vaultPda } from './utils/vault-pda';
import { WATCH_LIST } from './watch-list';

export const ISSUERS_FILE = path.join(__dirname, '..', 'data', 'issuers.json');
const SYSTEM = '11111111111111111111111111111111';
const SQUADS_V4 = 'SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf';
const LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111';
const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

// `llama` is the DefiLlama id of a stablecoin, whose figure leaves out tokens the issuer hasn't released yet.
export interface Outside { symbol: string; mint: string; llama?: string; dollar?: boolean }
export const OUTSIDE: Outside[] = [
  { symbol: 'USDC', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', llama: '2' },
  { symbol: 'USDT', mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', llama: '1' },
  { symbol: 'USDGO', mint: '72puLt71H93Z9CzHuBRTwFpL4TG3WZUhnoCC7p8gxigu', llama: '347' },
  { symbol: 'PYUSD', mint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', llama: '120' },
  { symbol: 'SoFiUSD', mint: 'APhcqtzE73es3KAGiVksZFMLGwJDiAey5qZKUrQHEHfS', llama: '430' },
  { symbol: 'USD1', mint: 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', llama: '262' },
  { symbol: 'USDG', mint: '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH', llama: '286' },
  { symbol: 'USDe', mint: 'DEkqHyPN7GMRJ5cArtQFAWefqbZb33Hyf6s5iCwjEonT', llama: '146' },
  { symbol: 'BUIDL', mint: 'GyWgeqpy5GueU2YbkE8xqUeVEokCMMCEeUrfbtMw6phr', dollar: true },
  { symbol: 'OUSD', mint: 'ousd2mJsPEckLHcSCDxyKD7NDGARZcfLbDZkKiatYHB', llama: '443' },
  { symbol: 'sUSDai', mint: 'sUSDai6Y3GxysDEtA9BVcEFTaog6UZpYUVxJiMhAKYE' },
  { symbol: 'cbBTC', mint: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij' },
  { symbol: 'CASH', mint: 'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH', llama: '316' },
  { symbol: 'EURC', mint: 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr', llama: '50' },
  { symbol: 'WBTC', mint: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh' },
  { symbol: 'WETH', mint: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs' },
  { symbol: 'syrupUSDC', mint: 'AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj' },
  { symbol: 'PAXG', mint: '5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW' },
  { symbol: 'xBTC', mint: 'CtzPWv73Sn1dMGVU3ZtLv9yWSyUAanBni19YWDaznnkn' },
  { symbol: 'USDPT', mint: 'HVWf8JmLoHs99Lw8Psf3fyqAtA4crWxCPkrmSdNjhNH3', llama: '386' },
  { symbol: 'FDUSD', mint: '9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u', llama: '119' },
  { symbol: 'XAUt0', mint: 'AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P' },
  { symbol: 'USDY', mint: 'A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6' },
  { symbol: 'USDS', mint: 'USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA', llama: '209' },
  { symbol: 'JAAA', mint: 'AAAJXeGjpKu7W3X4QTSU4pm1Wbj4G2LPcdg7A6xJLLyG' },
  { symbol: 'SQUSD', mint: '8D9XrAWLNHYY3skSrpgkcwrr3zTp7Jr5pkiQyjfsiv7t', llama: '466' },
  // USD.infra, XO and USDK are made by locking a token called M, which is left out so nothing counts twice.
  { symbol: 'USD.infra', mint: 'dawn7ZUF7h7anFuEsDdAU1Y3HYwikwqNMAENZsQJdNL', llama: '497' },
  { symbol: 'ZEC', mint: 'A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS' },
  { symbol: 'HYPE', mint: '98sMhvDwXj1RQi5c5Mndm3vPe9cBqPrbLaufMXFNMh5g' },
  { symbol: 'CFUSD', mint: '9Qh5igeYVb9ZC6s6BfNaffycTiNTqv9KhL432LdqyT4Y', llama: '499' },
  { symbol: 'USDB', mint: 'ENL66PGy8d8j5KNqLtCcg4uidDUac5ibt45wbjH9REzB', llama: '439' },
  { symbol: 'USDtb', mint: '8yXrtJ54jZtE84xEBzTESKuegjcAkAuDrdAhRd8i8n3T', llama: '221' },
  { symbol: 'nOPAL', mint: 'GArhnnDj3GYhmQeApKVXaRv4TQFwhPcs3SNF6FXsTeXq' },
  { symbol: 'XO', mint: 'xoUSDq85Rjsb6SbUwJyreFgeWQvxdkT7R3c3g7s6p5Y', llama: '496' },
  { symbol: 'USDK', mint: 'usdkbee86pkLyRmxfFCdkyySpxRb5ndCxVsK2BkRXwX', llama: '498' },
  { symbol: 'TAKO', mint: 'He1ZD1o5WTUCHz5QoVMSdfhZjyqecVgYK75TUg95rnhL', llama: '470' },
  { symbol: 'ACRED', mint: 'FubtUcvhSCr3VPXEcxouoQjKQ7NWTCzXyECe76B7L3f8' },
];
// Families of tokenised shares. One token stands for the family, which shares its freeze and take-back keys.
export const SHARES: Outside[] = [
  { symbol: 'xStocks', mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh' },
  { symbol: 'Ondo stocks', mint: 'Fz9edBpaURPPzpKVRR1A8PENYDEgHqwx5D5th28ondo' },
  { symbol: 'Backpack Securities', mint: 'SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb' },
];
// Squads multisigs behind the keys above, beside every one solgov already watches. The vault addresses are
// worked out again on every read, so a wrong pairing is never shown.
const MULTISIGS = [
  ...WATCH_LIST.filter(w => w.type === 'v4').map(w => w.address),
  'CrzPtmcfAGwkCsDfnoEbGHSRsWPiVEiPmryXShy9sfsz', 'Aht5ivj7NnZvAJVKshuMaoaC9hq2FiBiST4fccYaNAn5', '4kw74JZfQSg7wtvZc5h2Guozayb3UUzNiuy8eZUEcqPj', // USD.AI
  '7AyrFeSL72DCB98knQh33hHre1sUmBAQodwmHfX5qP7D', // Ethena
  'CDCCa8yPj9eyE57ZT4NJ1pbNdeFCcJEoTyy4UjNbC3pF', // Ondo
  'BiFqKEtVL9iv2ZYBw4oE7qFysftof69G6N5LTpQ7xitp', // Tether Gold
  '94dzESDV7TjWWmvbY8YLE5AS7LNWfcBELHtndtErQ7gg', // Backpack Securities
  '2W6Gveri4NKVP9P7rczVQFa4b9xGQStmBwyewRbMBKmU', // USD.infra
  'E57YnXh1LBFDiDh1TrqnfxrVLbzDHXbu5Nuu88zZsC5L', 'BKEgAKFUBAYee5JuTAf6HjMHAiFLqvNtAKxxZb5aay5F', // M0, which USD.infra and USDK are built on
  'EyP54gErz7Z5t1ifLnr8DnKhxuK8zReKoS1bDVJPBe4W', // Omni Bridge, which makes ZEC
  'A43j4x8mTpJ1rNjCnNR7NRtKx98PHDnzT2rFZuzZn2RJ', // bbSOL
  '5c8Q4BUTauE4mw7M38ujniEk11Y8hHfAsGWMdhXnby6i', // BGSOL
  '8PifZPW86wSNkoDrEm3n2DHLaekBNUUXYr1VXAPjtkDx', // PSOL
  'EMg4PraoC3Wr4JPjpHzxoYved8YjZtKYQgZwv2BNonLZ', // vSOL
  'GRe1iCBEeAMdEeFmEMavgXJE8Uk8tU82pyxZ4iXXAD1v', // pdSOL and hyloSOL
];
// Program-held keys whose account has no data of its own, with the program that uses them.
const RUN_BY: Record<string, string> = {
  EBArgZpd8iv7QRgUFhCasaHxck5oujhHNCkonoa1kEKA: '8j1GB7MJ1xkbNnaHTboTGynzqQQbYfaRqKFh3NN67Q87',
  H2UbwLLJAen1W2z6oRCYqZCFo6BidkU4QFDw2eWxL9W4: '8j1GB7MJ1xkbNnaHTboTGynzqQQbYfaRqKFh3NN67Q87',
  HJT2TXrhbWta2ax7V86vcnmX7ZmAVzua4v2yrGwchXB7: 'BkP8vo1p69Wj1ZfduswNvyQvKEaMpRtXFY1bYdSmaQVm',
  DtE4jDNfrKXmPs3ghBbdtZpP5CmYA5vaVDkZyZzgbr5f: 'BkP8vo1p69Wj1ZfduswNvyQvKEaMpRtXFY1bYdSmaQVm',
  Hds6p3AKSNTNTD7G4GrJPcRus2uAcf7WLcPbD4rgKu88: 'BkP8vo1p69Wj1ZfduswNvyQvKEaMpRtXFY1bYdSmaQVm', // SQUSD
  EsZgWUDCthE3qZfYN3UxRbwdDfq8JtHkiuXF5TMBn9Jx: 'BkP8vo1p69Wj1ZfduswNvyQvKEaMpRtXFY1bYdSmaQVm',
  '9kLUd9q4PpfwJ6DvhX3Xxh3rpW3mjBq9GXVV8zMtzKy8': 'BkP8vo1p69Wj1ZfduswNvyQvKEaMpRtXFY1bYdSmaQVm', // USDB
  ErBQLk8m3xXRkAUuGFFRfKLt9bCFusKH9nnhXdjbxMi9: 'BkP8vo1p69Wj1ZfduswNvyQvKEaMpRtXFY1bYdSmaQVm',
  '4QS7Jm31ktDzZxxSinFrV7GhgzzxhigkE8vyqUqnDJjQ': 'BkP8vo1p69Wj1ZfduswNvyQvKEaMpRtXFY1bYdSmaQVm', // TAKO
  CA868DLFPmF5ThXERwVmqHR1Z1DLgvZqSwvVDm1oNczt: 'BkP8vo1p69Wj1ZfduswNvyQvKEaMpRtXFY1bYdSmaQVm',
  Am4facCvkQkHjwSArPX8Jqxs1ss14XMoC8JkTV3BDG95: 'mextzNVPUbLbvyBwqBqnC5J1SSwjDLjjR4yppf6EBzc', // USD.infra
  C9eLDmptrnMxFb5QB3J4QuRFYjZFba7393ncm9cM7ot7: 'extaykYu5AQcDm3qZAbiDN3yp6skqn6Nssj7veUUGZw', // USDK
  FvULawNPGBbuwYus74ECaQoV1oH9Tk6XPN7VPN51NYds: 'dahPEoZGXfyV58JqqH85okdHmpN8U2q8owgPUXSCPxe', // ZEC
  '3X46pk5u5gLfppNRyPF5PcKyuHYrA2pHnyJK5HRLPzfi': 'NttMjdaP1RnzrqFMjspEBaqRv7N2X2JTbVmLMSXGHhK', // HYPE
};
// SOL that exchanges have staked for their customers through a stake pool.
const POOLS = [
  { symbol: 'BNSOL', exchange: 'Binance', mint: 'BNso1VUJnh4zcfpZa6986Ea66P6TCp59hvtNJ8b1X85', program: 'SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy' },
  { symbol: 'bbSOL', exchange: 'Bybit', mint: 'Bybit2vBJGhPF52GBdNaQfUJ6ZpThSgHBobjWZpLPb4B', program: 'SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY' },
  { symbol: 'BGSOL', exchange: 'Bitget', mint: 'bgSoLfRx1wRPehwC9TyG568AGjnf1sQG1MYa8s3FbfY', program: 'SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy' },
  { symbol: 'gtSOL', exchange: 'Gate', mint: 'gateMurAxe4YFoUR6J63gXGKtkbTfdkMdLjZrCmThFP', program: 'SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY' },
];
// Counted in exchange wallets beside the tokens above.
const ALSO: Record<string, string> = {
  JitoSOL: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', PUMP: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', TRUMP: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN',
  RENDER: 'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof', BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', RAY: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', PYTH: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
};
const SLUGS: Record<string, string> = { 'binance-cex': 'Binance', bitget: 'Bitget', bybit: 'Bybit', okx: 'OKX', gate: 'Gate', 'backpack-exchange': 'Backpack', mexc: 'MEXC', kucoin: 'KuCoin', bitfinex: 'Bitfinex', bingx: 'BingX', bitstamp: 'Bitstamp', swissborg: 'SwissBorg' };
// These publish no list of wallets that solgov can read, so DefiLlama's own split is used for them.
const SPLIT: Record<string, string> = { Bybit: 'bybit', MEXC: 'mexc', BingX: 'bingx' };

const CIRCLE = {
  code: { bridge: ['CCTPV2Sm4AdWt5296sk4P66VBZ7bEhcARwFaaS9YPbeC', 'CCTPV2vPZJS2u2BBsUoscuikbYjnpFmbFsvVuJdgUMQe'], gateway: ['GATEwy4YxeiEbRJLwB6dXgg7q61e6zBPrMzYj5h1pRXQ', 'GATEm5SoBJiSw1v2Pz1iPBgUYkXzCUJ27XSXhDfSyzVZ'] },
  // Circle calls these pre-mint addresses. What they hold isn't in circulation until Circle releases it.
  premint: ['6xTBTqJMBr5m7BKqVxmW2x11DfqUwtD3TJsqpxELx72L', 'FSxJ85FXVsXSr51SeWf9ciJWTcRnqKFSmBgRDeL3KyWw', 'CkzX3bvAt9PcjCh2QoQdM9ENzUVwH229hFe4dB7Y8qZK'],
};
const circlePda = (seeds: (string | Buffer)[], program: string) => PublicKey.findProgramAddressSync(seeds.map(s => Buffer.from(s as any)), new PublicKey(program))[0].toBase58();
const LOCAL_USDC = circlePda(['local_token', new PublicKey(OUTSIDE[0].mint).toBuffer()], CIRCLE.code.bridge[1]);
const MESSAGES = circlePda(['message_transmitter'], CIRCLE.code.bridge[0]);

export interface Key { address: string; kind: 'multisig' | 'key' | 'program'; m?: number; n?: number; wait?: number; multisig?: string; signers?: Partial<Record<'key' | 'program' | 'multisig', number>>; by?: Key | null } // by: null when the code can't be changed
export interface IssuedToken { symbol: string; mint: string; usd: number | null; everywhere: number | null; supply: number; create: Key | null; freeze: Key | null; takeBack: Key | null; pause: Key | null; paused: boolean; readAt: string }
export interface ExchangeHeld { name: string; usd: number; wallets: number | null; tokens: { symbol: string; usd: number }[]; readAt: string }
export interface ExchangePool { symbol: string; exchange: string; usd: number; manager: Key; readAt: string }
export interface IssuersSnapshot {
  scannedAt: string; tokens: IssuedToken[]; shares: IssuedToken[]; exchanges: ExchangeHeld[]; pools: ExchangePool[]; failed: string[];
  circle: { bridge: Key | null; gateway: Key | null; premint: number; perTransfer: number; checks: { m: number; n: number }; paused: boolean; readAt: string } | null;
}

const at = (b: Buffer, o: number) => bs58.encode(b.subarray(o, o + 32));
const keyAt = (b: Buffer, o: number) => { const s = b.subarray(o, o + 32); return s.length < 32 || s.equals(Buffer.alloc(32)) ? null : bs58.encode(s); };
const ordinary = (a: string) => PublicKey.isOnCurve(new PublicKey(a).toBytes());
const isToken = (owner: string) => owner === TOKEN_PROGRAM || owner === TOKEN_2022_PROGRAM;
const EXT = { permanentDelegate: 12, pausable: 26 };
const SPL_MULTISIG_SIZE = 355;
const VAULTS = [0, 1, 2, 3];

export function decodeMint(d: Buffer) {
  const out = { supply: Number(d.readBigUInt64LE(36)) / 10 ** d[44], decimals: d[44], create: d.readUInt32LE(0) ? keyAt(d, 4) : null, freeze: d.readUInt32LE(46) ? keyAt(d, 50) : null, takeBack: null as string | null, pause: null as string | null, paused: false };
  for (let o = 166; o + 4 <= d.length;) {
    const type = d.readUInt16LE(o), size = d.readUInt16LE(o + 2);
    if (!type) break;
    if (type === EXT.permanentDelegate) out.takeBack = keyAt(d, o + 4);
    if (type === EXT.pausable) { out.pause = keyAt(d, o + 4); out.paused = d[o + 36] === 1; }
    o += 4 + size;
  }
  return out;
}

export function decodeTokenMultisig(d: Buffer): { m: number; signers: string[] } {
  return { m: d[0], signers: Array.from({ length: d[1] }, (_, i) => at(d, 3 + 32 * i)) };
}

// Says what each address is. Programs are followed one step, to whoever can change their code.
export async function readKeys(conn: Connection, addresses: string[]): Promise<Map<string, Key>> {
  const squads = new Map<string, Key>();
  for (const [address, v] of await need(conn, MULTISIGS)) {
    if (v?.owner !== SQUADS_V4) continue;
    const [ms] = multisig.accounts.Multisig.fromAccountInfo({ data: v.data } as any);
    for (const i of VAULTS) { const vault = vaultPda(address, i); squads.set(vault, { address: vault, kind: 'multisig', multisig: address, m: ms.threshold, n: ms.members.filter(x => x.permissions.mask & 2).length, wait: ms.timeLock }); }
  }
  const accounts = await need(conn, addresses);
  const signers = [...accounts.values()].flatMap(v => (v && isToken(v.owner) && v.space === SPL_MULTISIG_SIZE ? decodeTokenMultisig(v.data).signers : []));
  const programOf = (a: string): string | null => { const v = accounts.get(a); return RUN_BY[a] ?? (v && v.owner !== SYSTEM && !isToken(v.owner) ? v.owner : null); };
  const owners = await codeOwners(conn, addresses.flatMap(a => programOf(a) ?? []));
  const plain = (a: string): Key => squads.get(a) ?? { address: a, kind: ordinary(a) ? 'key' : 'program' };
  const out = new Map<string, Key>();
  const seen = await need(conn, signers, 0);
  const isProgram = (a: string) => { const o = seen.get(a)?.owner; return !squads.has(a) && (!ordinary(a) || (!!o && o !== SYSTEM)); };
  for (const a of addresses) {
    const v = accounts.get(a), program = programOf(a);
    if (v && isToken(v.owner) && v.space === SPL_MULTISIG_SIZE) {
      const t = decodeTokenMultisig(v.data), programs = t.signers.filter(isProgram).length, shared = t.signers.filter(s => squads.has(s)).length, keys = t.signers.length - programs - shared;
      out.set(a, { address: a, kind: 'multisig', m: t.m, n: t.signers.length, signers: { ...(keys ? { key: keys } : {}), ...(shared ? { multisig: shared } : {}), ...(programs ? { program: programs } : {}) } });
    } else if (program && !squads.has(a)) {
      const by = owners.get(program);
      out.set(a, { address: a, kind: 'program', ...(by === undefined ? {} : { by: by === null ? null : plain(by) }) });
    } else out.set(a, plain(a));
  }
  return out;
}

// Who can change the code of each program, or null when nobody can.
export async function codeOwners(conn: Connection, programs: string[]): Promise<Map<string, string | null>> {
  const heads = await need(conn, programs, 36);
  const data = new Map([...heads].flatMap(([p, v]) => (v?.owner === LOADER ? [[p, at(v.data, 4)] as const] : [])));
  const read = await need(conn, [...data.values()], 45);
  return new Map([...data].flatMap(([p, d]) => { const v = read.get(d); return v ? [[p, v.data[12] === 1 ? at(v.data, 13) : null] as const] : []; }));
}

// Every account or an error, so a failed batch is never shown as an account that isn't there.
async function need(conn: Connection, addresses: string[], length?: number): Promise<Map<string, ReadAccount | null>> {
  if (!addresses.length) return new Map();
  const read = await readAccounts(conn, addresses, length === undefined ? undefined : { offset: 0, length });
  if (read.size < new Set(addresses).size) throw new Error('some accounts could not be read');
  return read;
}

async function json(url: string): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}

const total = (o: Record<string, number> | undefined) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);

async function readTokens(conn: Connection, prices: Map<string, { price: number }>) {
  const all = [...OUTSIDE, ...SHARES], readAt = new Date().toISOString();
  const [mints, coins] = await Promise.all([need(conn, all.map(t => t.mint)), json('https://stablecoins.llama.fi/stablecoins?includePrices=true')]);
  const listed = new Map<string, any>(coins.peggedAssets.map((a: any) => [String(a.id), a]));
  const decoded = new Map(all.map(t => { const v = mints.get(t.mint); if (!v || !isToken(v.owner)) throw new Error(`${t.symbol} is not a token`); return [t.mint, decodeMint(v.data)]; }));
  const keys = await readKeys(conn, [...new Set([...decoded.values()].flatMap(d => [d.create, d.freeze, d.takeBack, d.pause].filter((k): k is string => !!k)))]);
  const row = (t: Outside, valued: boolean): IssuedToken => {
    const d = decoded.get(t.mint)!, coin = t.llama ? listed.get(t.llama) : undefined, k = (a: string | null) => (a ? keys.get(a) ?? null : null);
    const price = t.dollar ? 1 : prices.get(t.mint)?.price ?? null, rate = Number(coin?.price) || 1;
    const here = coin ? total(coin.chainCirculating?.Solana?.current) * rate : 0;
    return { symbol: t.symbol, mint: t.mint, supply: Math.round(d.supply), usd: !valued ? null : here ? Math.round(here) : price ? Math.round(d.supply * price) : null, everywhere: coin ? Math.round(total(coin.circulating) * rate) : null, create: k(d.create), freeze: k(d.freeze), takeBack: k(d.takeBack), pause: k(d.pause), paused: d.paused, readAt };
  };
  return { tokens: OUTSIDE.map(t => row(t, true)), shares: SHARES.map(t => row(t, false)), decimals: new Map([...mints].map(([m, v]) => [m, { decimals: v!.data[44], program: v!.owner }])) };
}

async function readCircle(conn: Connection): Promise<IssuersSnapshot['circle']> {
  const owners = await codeOwners(conn, [...CIRCLE.code.bridge, ...CIRCLE.code.gateway]);
  const read = await need(conn, [LOCAL_USDC, MESSAGES, ...CIRCLE.premint]);
  const keys = await readKeys(conn, [...owners.values()].filter((o): o is string => !!o));
  const m = read.get(MESSAGES)!.data, key = (p: string) => keys.get(owners.get(p) ?? '') ?? null;
  return {
    bridge: key(CIRCLE.code.bridge[1]), gateway: key(CIRCLE.code.gateway[1]), perTransfer: Number(read.get(LOCAL_USDC)!.data.readBigUInt64LE(72)) / 1e6,
    premint: Math.round(CIRCLE.premint.reduce((n, a) => n + Number(read.get(a)!.data.readBigUInt64LE(64)) / 1e6, 0)), checks: { m: m.readUInt32LE(145), n: m.readUInt32LE(149) }, paused: m[136] === 1, readAt: new Date().toISOString(),
  };
}

const LEAST_SHOWN = 0.5e6, SHOWN = 8, LEAST_EXCHANGE = 25e6;
// DefiLlama's latest split of what an exchange holds on Solana, with token names written the way they are here.
export function lastSplit(protocol: any, known: string[]): { symbol: string; usd: number }[] {
  const days = protocol?.chainTvls?.Solana?.tokensInUsd, last = Array.isArray(days) ? days[days.length - 1]?.tokens : null;
  if (!last) throw new Error('no split for Solana');
  const name = new Map([...known, 'mxSOL'].map(s => [s.toUpperCase(), s]));
  return Object.entries<number>(last).map(([s, usd]) => ({ symbol: name.get(s.toUpperCase()) ?? s, usd: Math.round(usd) }));
}

async function readExchanges(conn: Connection, prices: Map<string, { price: number }>, before: ExchangeHeld[]): Promise<ExchangeHeld[]> {
  const book: Record<string, string[]> = JSON.parse(fs.readFileSync(path.join(__dirname, 'exchange-wallets.json'), 'utf-8'));
  const symbols = new Map([...[...OUTSIDE, ...POOLS].map(t => [t.mint, t.symbol] as const), ...Object.entries(ALSO).map(([s, m]) => [m, s] as const)]);
  const mints = [...symbols.keys()], info = await need(conn, mints), sol = prices.get(WSOL)?.price;
  if (!sol) throw new Error('no SOL price');
  const wallets = await need(conn, Object.values(book).flat());
  const jobs = Object.entries(book).flatMap(([name, list]) => list.flatMap(owner => mints.map(mint => ({ name, mint, account: PublicKey.findProgramAddressSync([new PublicKey(owner).toBuffer(), new PublicKey(info.get(mint)!.owner).toBuffer(), new PublicKey(mint).toBuffer()], ATA_PROGRAM)[0].toBase58() }))));
  const balances = await readAccounts(conn, jobs.map(j => j.account), { offset: 64, length: 8 });
  if (balances.size < new Set(jobs.map(j => j.account)).size) throw new Error('some exchange balances could not be read');
  const held = new Map<string, Map<string, number>>(), seen = new Set<string>();
  const add = (name: string, symbol: string, usd: number) => { const m = held.get(name) ?? held.set(name, new Map()).get(name)!; m.set(symbol, (m.get(symbol) ?? 0) + usd); };
  const value = (mint: string, raw: bigint) => (Number(raw) / 10 ** info.get(mint)!.data[44]) * (prices.get(mint)?.price ?? 0);
  for (const j of jobs) { const v = balances.get(j.account); if (v?.data.length === 8 && !seen.has(j.account)) { seen.add(j.account); add(j.name, symbols.get(j.mint)!, value(j.mint, v.data.readBigUInt64LE(0))); } }
  for (const [name, list] of Object.entries(book)) for (const a of list) {
    const v = wallets.get(a);
    if (!v) continue;
    // Some published addresses are token accounts, and one may be a wallet's own that was counted above.
    if (isToken(v.owner)) { if (v.data.length >= 72 && v.space !== SPL_MULTISIG_SIZE && !seen.has(a) && symbols.has(at(v.data, 0))) { seen.add(a); add(name, symbols.get(at(v.data, 0))!, value(at(v.data, 0), v.data.readBigUInt64LE(64))); } }
    else add(name, 'SOL', (v.lamports / 1e9) * sol);
  }
  const readAt = new Date().toISOString();
  const listed: any[] = await json('https://api.llama.fi/protocols');
  const split = new Map<string, { symbol: string; usd: number }[]>();
  for (const [name, slug] of Object.entries(SPLIT)) {
    try { split.set(name, lastSplit(await json(`https://api.llama.fi/protocol/${slug}`), [...symbols.values()])); }
    catch (e: any) { console.error(`  ${name} split not read: ${String(e?.message).slice(0, 80)}`); split.set(name, before.find(b => b.name === name)?.tokens ?? []); }
  }
  return listed.flatMap(p => {
    const usd = Number(p.chainTvls?.Solana ?? 0), name = SLUGS[p.slug];
    if (!name || usd < LEAST_EXCHANGE) return [];
    const all = split.get(name) ?? [...(held.get(name) ?? [])].map(([symbol, v]) => ({ symbol, usd: Math.round(v) }));
    const tokens = all.filter(t => t.usd >= LEAST_SHOWN).sort((a, b) => b.usd - a.usd).slice(0, SHOWN);
    return [{ name, usd: Math.round(usd), wallets: book[name]?.length ?? null, tokens, readAt }];
  }).sort((a, b) => b.usd - a.usd);
}

const POOL_HEAD = 270;
async function readPools(conn: Connection, sol: number): Promise<ExchangePool[]> {
  const { readProgramAccounts } = await import('./utils/rpc-read');
  const out: { t: (typeof POOLS)[number]; manager: string; usd: number }[] = [];
  for (const t of POOLS) {
    const [row] = await readProgramAccounts(conn, t.program, [{ memcmp: { offset: 162, bytes: t.mint } }], { offset: 0, length: POOL_HEAD });
    if (!row) throw new Error(`${t.symbol} pool not found`);
    out.push({ t, manager: at(row.data, 1), usd: Math.round((Number(row.data.readBigUInt64LE(258)) / 1e9) * sol) });
  }
  const keys = await readKeys(conn, out.map(o => o.manager)), readAt = new Date().toISOString();
  return out.map(o => ({ symbol: o.t.symbol, exchange: o.t.exchange, usd: o.usd, manager: keys.get(o.manager)!, readAt }));
}

// Each part keeps its last read, with its own date, when it fails.
export async function scanIssuers(conn: Connection, before: IssuersSnapshot | null): Promise<IssuersSnapshot> {
  const prices = await tokenPrices([WSOL, ...OUTSIDE.map(t => t.mint), ...POOLS.map(p => p.mint), ...Object.values(ALSO)]);
  const failed: string[] = [];
  const part = async <T>(name: string, run: () => Promise<T>, last: T): Promise<T> => {
    try { return await run(); } catch (e: any) { failed.push(name); console.error(`  ${name} not read: ${String(e?.message).replace(/api-key=[^&\s"]+/g, 'api-key=x').slice(0, 120)}`); return last; }
  };
  const t = await part('tokens', () => readTokens(conn, prices), { tokens: before?.tokens ?? [], shares: before?.shares ?? [], decimals: new Map() });
  const circle = await part('circle', () => readCircle(conn), before?.circle ?? null);
  const pools = await part('pools', () => readPools(conn, prices.get(WSOL)?.price ?? 0), before?.pools ?? []);
  const exchanges = await part('exchanges', () => readExchanges(conn, prices, before?.exchanges ?? []), before?.exchanges ?? []);
  // A price that didn't come through keeps the last amount.
  const tokens = t.tokens.map(x => (x.usd === null ? { ...x, usd: before?.tokens.find(b => b.mint === x.mint)?.usd ?? null } : x));
  return { scannedAt: new Date().toISOString(), tokens, shares: t.shares, circle, pools, exchanges, failed };
}

export async function writeIssuersSnapshot(conn: Connection): Promise<IssuersSnapshot> {
  const s = await scanIssuers(conn, readJsonLoose<IssuersSnapshot | null>(ISSUERS_FILE, null));
  if (!s.tokens.length) throw new Error('no tokens were read, so nothing was written');
  writeJsonAtomic(ISSUERS_FILE, s, false);
  console.log(`  Issuers: ${s.tokens.length + s.shares.length} tokens and ${s.exchanges.length} exchanges read${s.failed.length ? `, ${s.failed.join(', ')} kept from the last read` : ''}`);
  return s;
}

if (require.main === module) {
  const { getConnection } = require('./utils/connection') as typeof import('./utils/connection');
  writeIssuersSnapshot(getConnection()).catch(e => { console.error(String(e?.message)); process.exit(1); });
}
