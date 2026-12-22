// Reads what the upgrade multisig of each Squads V4 protocol holds, for the "upgrades kept apart
// from treasury" check.
//
// For every Squads V4 entry in protocols.ts it reads SOL and token balances (SPL Token and
// Token-2022) in vaults 0 to 3 of the listed multisig and prices them with coins.llama.fi. The dashboard
// derives the authorityRole label from the result: a multisig whose vaults hold upgrade authority for a
// listed program and hold $100k or more is labelled upgrades and treasury; below $100k, upgrades only.
// The $100k line is the bottom of SEAL's Medium impact tier (Low is under $100k):
// https://frameworks.securityalliance.org/multisig-for-protocols/planning-and-classification
//
// Not counted: native stake accounts, positions held inside other programs, and tokens with no
// price or a low-confidence price on coins.llama.fi (their count is recorded per protocol).
//
// It also reads every other multisig on the watch list and in the entries, such as a separate treasury,
// so the money each one holds can be shown beside who controls it.
//
// The monitor runs this once a day and the API serves it. From sentinel/, `npm run scan:upgrade-holdings`
// also refreshes the copy built into the dashboard.

import * as fs from 'fs';
import * as path from 'path';
import { PublicKey, type Connection } from '@solana/web3.js';
import { parseEntries } from './audit-static-data';
import { BPF_UPGRADEABLE_LOADER, SQUADS_V3_ALT, SQUADS_V3_PROGRAM, SQUADS_V4_PROGRAM } from './utils/constants';
import { readJsonLoose, writeJsonAtomic } from './utils/json-file';
import { protocolsSourcePath } from './utils/protocols-source';
import { readAccounts } from './utils/rpc-read';
import { tokensHeldBy, type TokenBalance } from './utils/token-accounts';
import { tokenPrices, WSOL } from './utils/token-prices';
import { vaultPda, vaultPdaV3 } from './utils/vault-pda';
import { WATCH_LIST } from './watch-list';

export const HOLDINGS_FILE = path.join(__dirname, '..', 'data', 'upgrade-holdings.json');
const DASHBOARD_COPY = path.join(__dirname, '..', '..', 'public-dashboard', 'src', 'data', 'upgrade-holdings.json');
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const VAULTS = [0, 1, 2, 3];
const VAULTS_V3 = [1, 2, 3, 4]; // Squads V3 numbers its vaults from 1
const SERUM_MULTISIG = 'msigmtwzgXJHj2ext4XJjCDmpbcMuufFb5cHuwg6Xdt';
const VAULT_MS = 300; // two calls for each vault
const THRESHOLD_USD = 100_000;
const LIST_TOKENS_FROM_USD = 1_000;
// Upgrade authority is a PDA of the protocol's own governance program, which the listed multisig
// controls, so no listed program derives directly from a vault (see the deBridge authorityRoleNote).
const UPGRADE_VIA_GOVERNANCE_PROGRAM = new Set(['deBridge']);

interface VaultHoldings { index: number; address: string; sol: number; usd: number; tokens: { mint: string; symbol: string | null; amount: number; usd: number }[] }
interface ProtocolHoldings {
  multisig: string;
  upgradeAuthority: 'vault' | 'governance-program' | null; // null: no listed program derives from this multisig
  programsUpgraded: string[];
  usd: number;
  unpricedTokens: number;
  vaults: VaultHoldings[];
  readAt: string;
}
// One multisig on its own, whatever it is for. Every vault of a multisig answers to the same signers.
export interface MultisigMoney { version: 'V4' | 'V3' | 'Serum'; usd: number; unpricedTokens: number; vaults: VaultHoldings[]; readAt: string }
export interface UpgradeHoldings {
  scannedAt: string; readAt: string; priceSource: string; solUsd: number; thresholdUsd: number; thresholdSource: string; thresholdNote: string; counted: string;
  protocols: Record<string, ProtocolHoldings>;
  multisigs: Record<string, MultisigMoney>;
}

// The program that owns the account says what kind of multisig it is. Anything else is left out.
export function vaultsFor(address: string, owner: string | undefined): { version: 'V4' | 'V3' | 'Serum'; vaults: { index: number; address: string }[] } | null {
  if (owner === SQUADS_V4_PROGRAM.toBase58()) return { version: 'V4', vaults: VAULTS.map(index => ({ index, address: vaultPda(address, index) })) };
  if (owner === SQUADS_V3_PROGRAM.toBase58() || owner === SQUADS_V3_ALT.toBase58()) return { version: 'V3', vaults: VAULTS_V3.map(index => ({ index, address: vaultPdaV3(address, index, new PublicKey(owner)) })) };
  // A Serum multisig has one vault.
  if (owner === SERUM_MULTISIG) return { version: 'Serum', vaults: [{ index: 0, address: PublicKey.findProgramAddressSync([new PublicKey(address).toBuffer()], new PublicKey(owner))[0].toBase58() }] };
  return null;
}

async function scanHoldings(conn: Connection, before: UpgradeHoldings | null): Promise<UpgradeHoldings> {
  const readAt = new Date().toISOString();
  const all = parseEntries(fs.readFileSync(protocolsSourcePath(), 'utf-8'));
  const entries = all.filter(e => e.version === 'Squads V4' && BASE58.test(e.multisigAddress || ''));

  const listed = [...new Set([
    ...entries.map(e => e.multisigAddress!), ...all.flatMap(e => e.roles.map(r => r.address)),
    ...WATCH_LIST.filter(w => w.type === 'v4' || w.type === 'v3').map(w => w.address),
  ])];
  const owners = await readAccounts(conn, listed, { offset: 0, length: 0 });
  const kinds = new Map(listed.flatMap(a => { const k = vaultsFor(a, owners.get(a)?.owner); return k ? [[a, k] as const] : []; }));

  // Upgrade authority of every listed program, from the 45-byte ProgramData header.
  const programs = entries.flatMap(e => e.programs.filter(p => BASE58.test(p.id)).map(p => ({
    protocol: e.name, name: p.name, data: PublicKey.findProgramAddressSync([new PublicKey(p.id).toBuffer()], BPF_UPGRADEABLE_LOADER)[0].toBase58(),
  })));
  const headers = await readAccounts(conn, programs.map(p => p.data), { offset: 0, length: 45 });
  const lamports = new Map<string, number>();
  const addresses = [...kinds.values()].flatMap(k => k.vaults.map(v => v.address));
  for (let i = 0; i < addresses.length; i += 100) {
    const batch = addresses.slice(i, i + 100);
    (await conn.getMultipleAccountsInfo(batch.map(a => new PublicKey(a)))).forEach((a, k) => lamports.set(batch[k], a?.lamports ?? 0));
  }

  const tokens = new Map<string, TokenBalance[]>();
  // One vault at a time and no faster than the provider allows, because a call it turns away has to be made again.
  for (const { vaults } of kinds.values()) {
    try {
      for (const v of vaults) {
        const pause = new Promise(ok => setTimeout(ok, VAULT_MS));
        tokens.set(v.address, await tokensHeldBy(conn, v.address));
        await pause;
      }
    } catch { /* keeps its last figures below */ }
  }
  const mints = [...new Set([...tokens.values()].flat().map(t => t.mint))];
  const decimals = await readAccounts(conn, mints, { offset: 44, length: 1 });
  const prices = await tokenPrices([WSOL, ...mints]);
  const solUsd = prices.get(WSOL)?.price;
  if (!solUsd) throw new Error('no SOL price; nothing written');

  const multisigs: UpgradeHoldings['multisigs'] = {};
  for (const address of listed) {
    const kind = kinds.get(address);
    // One that could not be read keeps its last figures and the time they were read.
    if (!kind || kind.vaults.some(v => !tokens.has(v.address))) { const last = before?.multisigs?.[address]; if (last && owners.get(address) !== null) multisigs[address] = last; continue; }
    let total = 0, unpriced = 0;
    const vaults = kind.vaults.map((v): VaultHoldings => {
      const sol = lamports.get(v.address)! / 1e9;
      // One line for each token, with SOL and wrapped SOL together and several accounts of one token added up.
      const amounts = new Map<string, number>([[WSOL, sol]]);
      for (const t of tokens.get(v.address)!) {
        const d = decimals.get(t.mint)?.data[0];
        if (!prices.get(t.mint) || d === undefined) { unpriced++; continue; }
        amounts.set(t.mint, (amounts.get(t.mint) ?? 0) + t.raw / 10 ** d);
      }
      const held = [...amounts].map(([mint, amount]) => ({ mint, symbol: mint === WSOL ? 'SOL' : prices.get(mint)!.symbol, amount, usd: Math.round(amount * prices.get(mint)!.price) }));
      const usd = held.reduce((n, t) => n + t.amount * prices.get(t.mint)!.price, 0), named = held.filter(t => t.usd >= LIST_TOKENS_FROM_USD);
      total += usd;
      return { index: v.index, address: v.address, sol: Math.round(sol * 1000) / 1000, usd: Math.round(usd), tokens: named.sort((a, b) => b.usd - a.usd) };
    });
    multisigs[address] = { version: kind.version, usd: Math.round(total), unpricedTokens: unpriced, vaults, readAt };
  }

  const protocols: UpgradeHoldings['protocols'] = {};
  for (const e of entries) {
    const money = multisigs[e.multisigAddress!], last = before?.protocols[e.name];
    if (!money || programs.some(p => p.protocol === e.name && !headers.has(p.data))) { if (last && last.multisig === e.multisigAddress) protocols[e.name] = { ...last, readAt: last.readAt ?? before!.readAt }; continue; }
    const mine = money.vaults.map(v => v.address);
    const linked = programs.filter(p => {
      const d = headers.get(p.data)?.data;
      return p.protocol === e.name && d && d.length >= 45 && d[12] === 1 && mine.includes(new PublicKey(d.subarray(13, 45)).toBase58());
    }).map(p => p.name);
    protocols[e.name] = {
      multisig: e.multisigAddress!,
      upgradeAuthority: linked.length ? 'vault' : UPGRADE_VIA_GOVERNANCE_PROGRAM.has(e.name) ? 'governance-program' : null,
      programsUpgraded: linked, usd: money.usd, unpricedTokens: money.unpricedTokens, vaults: money.vaults, readAt: money.readAt,
    };
  }
  return {
    scannedAt: readAt,
    readAt,
    priceSource: 'coins.llama.fi',
    solUsd: Math.round(solUsd * 100) / 100,
    thresholdUsd: THRESHOLD_USD,
    thresholdSource: 'https://frameworks.securityalliance.org/multisig-for-protocols/planning-and-classification',
    thresholdNote: 'SEAL impact tiers: Low under $100k, Medium $100k to $1M.',
    counted: 'SOL and SPL/Token-2022 balances in the first four vaults. Stake accounts, positions in other programs and unpriced tokens are not counted.',
    protocols,
    // Empty vaults are left out here, so the copy the site downloads stays small.
    multisigs: Object.fromEntries(Object.entries(multisigs).map(([a, m]) => [a, { ...m, vaults: m.vaults.filter(v => v.usd >= 1) }])),
  };
}

export async function writeUpgradeHoldings(conn: Connection): Promise<UpgradeHoldings> {
  const out = await scanHoldings(conn, readJsonLoose<UpgradeHoldings | null>(HOLDINGS_FILE, null));
  writeJsonAtomic(HOLDINGS_FILE, out, false);
  console.log(`  Multisig balances: ${Object.keys(out.protocols).length} protocols and ${Object.keys(out.multisigs).length} multisigs read`);
  return out;
}

if (require.main === module) {
  const { getConnection } = require('./utils/connection') as typeof import('./utils/connection');
  writeUpgradeHoldings(getConnection()).then(out => {
    for (const [name, r] of Object.entries(out.protocols)) console.log(name.padEnd(22), (r.upgradeAuthority ?? 'not linked').padEnd(18), `$${r.usd.toLocaleString('en-GB').padStart(12)}`, r.unpricedTokens ? `(${r.unpricedTokens} unpriced)` : '');
    const named = new Map(WATCH_LIST.map(w => [w.address, w.name]));
    for (const [address, m] of Object.entries(out.multisigs)) if (m.usd >= 1000) console.log((named.get(address) ?? address).padEnd(42), m.version, `$${m.usd.toLocaleString('en-GB').padStart(12)}`, m.vaults.filter(v => v.usd >= 1000).map(v => `vault ${v.index} $${v.usd.toLocaleString('en-GB')}`).join(', '));
    if (fs.existsSync(path.dirname(DASHBOARD_COPY))) fs.writeFileSync(DASHBOARD_COPY, JSON.stringify(out, null, 1) + '\n');
  }).catch(e => { console.error(String(e?.message)); process.exit(1); });
}
