// Who can change the two bridges that don't use a Squads multisig, read from their own accounts.
//
// Chainlink CCIP: a waiting account (a timelock) holds the upgrade keys. Each list of who may use it points
// at a signer list where the signers are split into groups, and enough groups have to reach their own number.
// Wormhole: a set of guardians signs each change, and the program checks that two thirds of them did.
//
// Output: data/signer-groups.json, served by the API as _signerGroups
//   rules[protocol][role]  = the approvals a role needs, under the same role name as protocols.ts
//   guardians[protocol]    = the current guardian set
//   breakers[protocol]     = the limits and pauses in place, in the shape of circuit-breakers.ts
// Called by program-deploys.ts every three hours. Changes go to the activity log.

import * as path from 'path';
import { createHash } from 'crypto';
import { PublicKey, type Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { appendActivity } from './activity-log';
import { readJsonLoose, writeJsonAtomic } from './utils/json-file';
import { readAccounts, readProgramAccounts } from './utils/rpc-read';

export const SIGNER_GROUPS_FILE = path.join(__dirname, '..', 'data', 'signer-groups.json');

export const CCIP = 'Chainlink CCIP', WORMHOLE = 'Wormhole';
const ROUTER = 'Ccip842gzYHhvdDkSyi2YVCoAWPbYJoApMFzSxQroE9C';
const PAUSES = 'RmnXLft1mSEwDgMKu2okYuHkiazxntFFcZFrrcXxYg7';
const SIGNER_LISTS = '5vNJx78mz7KVMjhuipyr9jKBKcMrKYGdjGkgE4LUmjKk';
const TIMELOCKS = 'DoajfR5tK24xVw51fWcawUZWhAXD8yrBJVacc13neVQA';
const LOCK_POOLS = '8eqh8wppT9c5rw4ERqNCffvU6cNFJWff9WmkcYtmGiqC';
const MINT_POOLS = '41FGToCmdaWa1dgZLKFAjvmx6e6AjVTX7SVRibvsMGVB';
const CORE = 'worm2ZoG2kUd4vFXhvjh93UUH596ayRfgQ2MgjNMTth';
const GOVERNOR = 'https://api.wormholescan.io/api/v1/governor/limit';
const SOLANA_IN_WORMHOLE = 1;

// The pools run by CCIP itself that hold or mint the most on Solana.
const POOLS = [
  { symbol: 'PST', mint: '59obFNBzyTBGowrkif5uK7ojS58vsuWz3ZCvg6tfZAGw', program: LOCK_POOLS, decimals: 6 },
  { symbol: 'USD1', mint: 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', program: MINT_POOLS, decimals: 6 },
  { symbol: 'syrupUSDC', mint: 'AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj', program: MINT_POOLS, decimals: 6 },
];

// Chainlink's number for each chain, from github.com/smartcontractkit/chain-selectors.
const CHAINS: Record<string, string> = {
  '16448340667252469081': 'TON', '5009297550715157269': 'Ethereum', '4949039107694359620': 'Arbitrum', '15971525489660198786': 'Base',
  '3734403246176062136': 'Optimism', '4051577828743386545': 'Polygon', '6433500567565415381': 'Avalanche', '11344663589394136015': 'BNB Chain',
};

// ── Accounts ──

export interface GroupSet { need: number; of: number; groups?: true }        // groups: made of smaller groups, not signers
export interface GroupRule { need: number; sets: GroupSet[]; signers: number; least: number }

const key = (b: Buffer, o: number) => bs58.encode(b.subarray(o, o + 32));
const typed = (name: string) => createHash('sha256').update(`account:${name}`).digest().subarray(0, 8);
const pda = (seeds: (Buffer | string)[], program: string) => PublicKey.findProgramAddressSync(seeds.map(s => (typeof s === 'string' ? Buffer.from(s) : s)), new PublicKey(program))[0].toBase58();
function check(b: Buffer | undefined, name: string): Buffer {
  if (!b || !b.subarray(0, 8).equals(typed(name))) throw new Error(`${name} account not in the expected form`);
  return b;
}

const SLOTS = 32, QUORUMS = 112, PARENTS = 144, COUNT = 176, SIGNERS = 180, SIGNER_SIZE = 22;
// A signer list is a tree. Group 0 is the top, and every other group counts as one approval for its parent.
export function decodeSignerList(d: Buffer): GroupRule {
  const quorum = [...d.subarray(QUORUMS, QUORUMS + SLOTS)], parent = [...d.subarray(PARENTS, PARENTS + SLOTS)];
  const n = d.readUInt32LE(COUNT);
  const direct = new Array<number>(SLOTS).fill(0);
  for (let i = 0; i < n; i++) direct[d[SIGNERS + i * SIGNER_SIZE + 21]]++;
  const under = (g: number) => quorum.flatMap((q, i) => (i && q && parent[i] === g ? [i] : []));
  const least = (g: number): number => [...new Array<number>(direct[g]).fill(1), ...under(g).map(least)].sort((a, b) => a - b).slice(0, quorum[g]).reduce((a, b) => a + b, 0);
  const size = (g: number) => direct[g] + under(g).length;
  const all = (g: number) => quorum[g] === size(g);
  // Where every part of the top is needed, a part that needs all of its own groups is shown as those groups.
  const open = (g: number): number[] => (all(0) && !direct[g] && under(g).length && all(g) ? under(g).flatMap(open) : [g]);
  const parts = direct[0] ? [] : under(0).flatMap(open);
  const sets = parts.length ? parts.map((g): GroupSet => ({ need: quorum[g], of: size(g), ...(direct[g] ? {} : { groups: true as const }) })) : [{ need: quorum[0], of: direct[0] }];
  return { need: !parts.length ? 1 : all(0) ? sets.length : quorum[0], sets, signers: n, least: least(0) };
}

export interface Timelock { signer: string; config: string; delay: number; lists: { propose: string; cancel: string; bypass: string } }
export function decodeTimelock(config: string, d: Buffer): Timelock {
  return {
    signer: pda(['timelock_signer', d.subarray(8, 40)], TIMELOCKS), config, delay: Number(d.readBigUInt64LE(232)),
    lists: { propose: key(d, 104), cancel: key(d, 168), bypass: key(d, 200) },
  };
}

const LIST_SLOTS = 64;
export function decodeAccessList(d: Buffer): string[] {
  const n = Number(d.readBigUInt64LE(72 + LIST_SLOTS * 32));
  if (n > LIST_SLOTS) throw new Error('access list not in the expected form');
  return Array.from({ length: n }, (_, i) => key(d, 72 + i * 32));
}

export const decodePaused = (d: Buffer): string[] => Array.from({ length: d.readUInt32LE(9) }, (_, i) => d.readBigUInt64LE(13 + i * 16).toString());

export interface Bucket { on: boolean; most: number; perSecond: number }
// What one token pool lets through from and to one other chain. `into` is money released on Solana.
export function decodePoolChain(d: Buffer, decimals: number): { into: Bucket; out: Bucket } {
  let o = 8;
  const pools = d.readUInt32LE(o);
  o += 4;
  for (let i = 0; i < pools; i++) o += 4 + d.readUInt32LE(o);
  o += 4 + d.readUInt32LE(o) + 1;
  const bucket = (at: number): Bucket => ({ on: d[at + 16] === 1, most: Number(d.readBigUInt64LE(at + 17)) / 10 ** decimals, perSecond: Number(d.readBigUInt64LE(at + 25)) / 10 ** decimals });
  return { into: bucket(o), out: bucket(o + 33) };
}

export interface Guardians { set: number; need: number; of: number; account: string; keys: string[] }
export function decodeGuardians(account: string, d: Buffer): Guardians {
  const of = d.readUInt32LE(4);
  return { set: d.readUInt32LE(0), need: Math.floor((of * 2) / 3) + 1, of, account, keys: Array.from({ length: of }, (_, i) => `0x${d.subarray(8 + i * 20, 28 + i * 20).toString('hex')}`) };
}

// ── Words ──

const millions = (n: number) => `${+(n / 1e6).toFixed(1)}M`;
const hours = (secs: number) => { const h = Math.round(secs / 3600); return h === 1 ? 'an hour' : `${h} hours`; };
const listed = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);

// "PST: up to 7.7M from each of 6 chains at once, which refills over an hour"
export function limitText(symbol: string, chains: Bucket[]): string | null {
  if (!chains.length || chains.some(c => !c.on || !c.perSecond)) return null;
  const most = Math.max(...chains.map(c => c.most)), refill = Math.max(...chains.map(c => c.most / c.perSecond));
  return `${symbol}: up to ${millions(most)} at once from ${chains.length === 1 ? 'one other chain' : `each of ${chains.length} other chains`}, which refills over ${hours(refill)}`;
}

// ── Reading ──

export interface Rule extends GroupRule { address: string; waitSeconds: number }
export interface Breaker { kind: 'outflow-limit'; summary: string; limits: string[]; controllers: { role: string; holder: string; address?: string }[]; offChain?: true; readAt: string }
export interface SignerGroups {
  scannedAt: string;
  rules: Record<string, Record<string, Rule>>;
  guardians: Record<string, Guardians>;
  breakers: Record<string, Breaker>;
  paused: string[];
  pools?: { total: number; own: number };
}

export const ROLES = { main: 'Main route', fast: 'Fast route', pause: 'Pause', lift: 'Lift a pause' } as const;
const ruleText = (r: Pick<GroupRule, 'need' | 'sets'>) => (r.sets.length === 1 ? `${r.sets[0].need} of ${r.sets[0].of} signers` : `${r.need} of ${r.sets.length} signer groups`);

export async function readCcip(conn: Connection) {
  const state = await readAccounts(conn, [pda(['config'], ROUTER), pda(['config'], PAUSES), pda(['curses'], PAUSES)]);
  const [router, pauses, curses] = [...state.values()].map(x => x?.data);
  if (!router || !pauses || !curses || pauses[8] < 3) throw new Error('CCIP settings accounts not in the expected form');
  const holders = { code: key(router, 18), pause: key(pauses, 74), lift: key(pauses, 9) };
  const rows = await readProgramAccounts(conn, TIMELOCKS, [{ memcmp: { offset: 0, bytes: bs58.encode(typed('Config')) } }], { offset: 0, length: 240 });
  const locks = new Map(rows.map(r => decodeTimelock(r.pubkey, r.data)).map(t => [t.signer, t]));
  const lists = await readProgramAccounts(conn, SIGNER_LISTS, [{ memcmp: { offset: 0, bytes: bs58.encode(typed('MultisigConfig')) } }]);
  const bySigner = new Map(lists.map(l => [pda(['multisig_signer', l.data.subarray(16, 48)], SIGNER_LISTS), l]));
  const lock = (holder: string) => { const t = locks.get(holder); if (!t) throw new Error('a CCIP key is no longer held by a timelock'); return t; };
  const code = lock(holders.code), pause = lock(holders.pause), lift = lock(holders.lift);
  const access = await readAccounts(conn, [code.lists.propose, code.lists.bypass, pause.lists.bypass, lift.lists.propose]);
  const rule = (list: string, waitSeconds: number): Rule => {
    const who = decodeAccessList(check(access.get(list)?.data, 'AccessController'));
    const found = who.map(w => bySigner.get(w));
    if (found.length !== 1 || !found[0]) throw new Error('a CCIP role is not held by one signer list');
    return { address: found[0].pubkey, waitSeconds, ...decodeSignerList(found[0].data) };
  };
  const rules: Record<string, Rule> = {
    [ROLES.main]: rule(code.lists.propose, code.delay), [ROLES.fast]: rule(code.lists.bypass, 0),
    [ROLES.pause]: rule(pause.lists.bypass, 0), [ROLES.lift]: rule(lift.lists.propose, lift.delay),
  };

  const chains = (await readProgramAccounts(conn, ROUTER, [{ memcmp: { offset: 0, bytes: bs58.encode(typed('DestChain')) } }], { offset: 9, length: 8 })).map(c => c.data);
  const slots = POOLS.flatMap(p => chains.map(c => ({ p, at: pda(['ccip_tokenpool_chainconfig', c, new PublicKey(p.mint).toBuffer()], p.program) })));
  const read = await readAccounts(conn, slots.map(s => s.at));
  if (slots.some(s => !read.has(s.at))) throw new Error('CCIP pool limits could not be read');
  const limits = POOLS.map(p => limitText(p.symbol, slots.filter(s => s.p === p && read.get(s.at)).map(s => decodePoolChain(read.get(s.at)!.data, p.decimals).into))).filter((x): x is string => !!x);
  const paused = decodePaused(curses).map(s => CHAINS[s] ?? `chain ${s}`);

  const states = await Promise.all([LOCK_POOLS, MINT_POOLS].map(program => readProgramAccounts(conn, program, [{ memcmp: { offset: 0, bytes: bs58.encode(typed('State')) } }], { offset: 138, length: 32 })));
  const owners = states.flat().map(s => key(s.data, 0));
  return { rules, limits, paused, pools: { total: owners.length, own: owners.filter(o => o === holders.code).length } };
}

export function ccipBreaker(r: { rules: Record<string, Rule>; limits: string[]; paused: string[] }, readAt: string): Breaker {
  const pause = r.rules[ROLES.pause], lift = r.rules[ROLES.lift];
  return {
    kind: 'outflow-limit',
    summary: `The largest tokens have a limit on how much can cross in a set time, and ${pause.need === 1 && pause.sets.length === 1 && pause.sets[0].need === 1 ? 'any one' : ruleText(pause)} of ${pause.signers} keys can pause a chain straight away. ${r.paused.length ? `Transfers with ${listed(r.paused)} are paused now.` : 'No chain is paused now.'}`,
    limits: r.limits,
    controllers: [
      { role: 'Pause a chain', holder: `${ruleText(pause)}, no wait`, address: pause.address },
      { role: 'Lift a pause', holder: `${ruleText(lift)}, ${lift.waitSeconds / 3600}h wait`, address: lift.address },
    ],
    readAt,
  };
}

export async function readWormhole(conn: Connection): Promise<Guardians> {
  const config = pda(['Bridge'], CORE);
  const d = (await readAccounts(conn, [config])).get(config)?.data;
  if (!d) throw new Error('Wormhole settings not read');
  const index = Buffer.alloc(4);
  index.writeUInt32BE(d.readUInt32LE(0));
  const account = pda(['GuardianSet', index], CORE);
  const g = (await readAccounts(conn, [account])).get(account)?.data;
  if (!g) throw new Error('Wormhole guardian set not read');
  return decodeGuardians(account, g);
}

interface Governor { day: number; single: number }
async function readGovernor(): Promise<Governor> {
  const r = await fetch(GOVERNOR, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`wormholescan answered ${r.status}`);
  const row = ((await r.json()) as any).data?.find((x: any) => x.chainId === SOLANA_IN_WORMHOLE);
  if (!(row?.notionalLimit > 0) || !(row?.maxTransactionSize > 0)) throw new Error('no limit given for Solana');
  return { day: row.notionalLimit, single: row.maxTransactionSize };
}
export const wormholeBreaker = (g: Governor, readAt: string): Breaker => ({
  kind: 'outflow-limit', offChain: true,
  summary: `The guardians let through $${millions(g.day)} a day out of Solana and hold any single transfer above $${millions(g.single)} for 24 hours. They apply this themselves and the Solana program has no limit or pause of its own.`,
  limits: [`All tokens: $${millions(g.day)} a day out of Solana`, `One transfer: held for 24 hours above $${millions(g.single)}`],
  controllers: [{ role: 'Set and apply the limits', holder: 'The Wormhole guardians' }],
  readAt,
});

// ── Changes ──

export interface Change { protocol: string; type: string; detail: string }
const wait = (s: number) => (s ? `${s / 3600}h` : 'none');
export function changesBetween(was: SignerGroups | null, is: SignerGroups): Change[] {
  if (!was) return [];
  const out: Change[] = [];
  for (const [protocol, rules] of Object.entries(is.rules)) for (const [role, r] of Object.entries(rules)) {
    const old = was.rules[protocol]?.[role], on = `${protocol} (${role})`;
    if (!old) continue;
    const full = (x: Rule) => `${ruleText(x)}${x.sets.length > 1 ? ` (${x.sets.map(s => `${s.need}/${s.of}`).join(', ')})` : ''}`;
    if (full(old) !== full(r)) out.push({ protocol: on, type: 'SignerGroupsChange', detail: `They went from ${full(old)} to ${full(r)}` });
    if (old.waitSeconds !== r.waitSeconds) out.push({ protocol: on, type: 'TimelockChange', detail: `Timelock: ${wait(old.waitSeconds)} → ${wait(r.waitSeconds)}` });
  }
  for (const [protocol, g] of Object.entries(is.guardians)) {
    const old = was.guardians[protocol];
    if (!old || old.set === g.set) continue;
    const swapped = g.keys.filter(k => !old.keys.includes(k)).length;
    out.push({ protocol, type: 'GuardianChange', detail: `Guardian set ${g.set} replaced set ${old.set}, with ${swapped} new guardian key${swapped === 1 ? '' : 's'} and ${g.need} of ${g.of} needed` });
  }
  for (const c of is.paused) if (!was.paused.includes(c)) out.push({ protocol: CCIP, type: 'PauseChange', detail: `Transfers with ${c} were paused` });
  for (const c of was.paused) if (!is.paused.includes(c)) out.push({ protocol: CCIP, type: 'PauseChange', detail: `The pause on ${c} was lifted` });
  return out;
}

// Each part keeps its last figures when it can't be read, with the time those were read.
export async function writeSignerGroups(conn: Connection): Promise<SignerGroups> {
  const was = readJsonLoose<SignerGroups | null>(SIGNER_GROUPS_FILE, null);
  const now = new Date().toISOString();
  const is: SignerGroups = { scannedAt: now, rules: { ...was?.rules }, guardians: { ...was?.guardians }, breakers: { ...was?.breakers }, paused: was?.paused ?? [], pools: was?.pools };
  const part = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e: any) { is.scannedAt = was?.scannedAt ?? now; console.error(`  ${name} not read: ${String(e?.message).replace(/api-key=[^&\s"]+/g, 'api-key=x').slice(0, 140)}`); } };
  await part(CCIP, async () => {
    const r = await readCcip(conn);
    is.rules[CCIP] = r.rules; is.paused = r.paused; is.pools = r.pools; is.breakers[CCIP] = ccipBreaker(r, now);
  });
  await part(WORMHOLE, async () => { is.guardians[WORMHOLE] = await readWormhole(conn); });
  await part('Wormhole limits', async () => { is.breakers[WORMHOLE] = wormholeBreaker(await readGovernor(), now); });
  for (const c of changesBetween(was, is)) appendActivity(c.protocol, c.type, c.detail);
  writeJsonAtomic(SIGNER_GROUPS_FILE, is, false);
  return is;
}

if (require.main === module) {
  require('dotenv/config');
  const { openConnection } = require('./utils/rpc-read') as typeof import('./utils/rpc-read');
  writeSignerGroups(openConnection()).then(s => console.log(JSON.stringify(s, null, 1))).catch(e => { console.error(String(e?.message)); process.exit(1); });
}
