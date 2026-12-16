// Reads what the upgrade multisig of each Squads V4 protocol holds, for the "upgrades kept apart
// from treasury" check.
//
// For every Squads V4 entry in protocols.ts it reads SOL and token balances (SPL Token and
// Token-2022) in vaults 0 to 3 of the listed multisig, prices them with coins.llama.fi and writes
// the totals to public-dashboard/src/data/upgrade-holdings.json. protocols.ts derives the
// authorityRole label from that file: a multisig whose vaults hold upgrade authority for a listed
// program and hold $100k or more is labelled upgrades and treasury; below $100k, upgrades only.
// The $100k line is the bottom of SEAL's Medium impact tier (Low is under $100k):
// https://frameworks.securityalliance.org/multisig-for-protocols/planning-and-classification
//
// Not counted: native stake accounts, positions held inside other programs, and tokens with no
// price or a low-confidence price on coins.llama.fi (their count is recorded per protocol).
//
// Run from sentinel/: npm run scan:upgrade-holdings

import * as fs from 'fs';
import * as path from 'path';
import { PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { getConnection } from './utils/connection';
import { BPF_UPGRADEABLE_LOADER } from './utils/constants';
import { parseEntries } from './audit-static-data';

const DATA = path.join(__dirname, '..', '..', 'public-dashboard', 'src', 'data');
const PROTOCOLS_TS = path.join(DATA, 'protocols.ts');
const OUT = path.join(DATA, 'upgrade-holdings.json');
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const TOKEN = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022 = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const WSOL = 'So11111111111111111111111111111111111111112';
const THRESHOLD_USD = 100_000;
const MIN_PRICE_CONFIDENCE = 0.9;
const LIST_TOKENS_FROM_USD = 1_000;
// Upgrade authority is a PDA of the protocol's own governance program, which the listed multisig
// controls, so no listed program derives directly from a vault (see the deBridge authorityRoleNote).
const UPGRADE_VIA_GOVERNANCE_PROGRAM = new Set(['deBridge']);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

interface Balance { mint: string; amount: number }

async function main() {
  const conn = getConnection();
  const entries = parseEntries(fs.readFileSync(PROTOCOLS_TS, 'utf-8'))
    .filter(e => e.version === 'Squads V4' && BASE58.test(e.multisigAddress || ''));

  // Upgrade authority of every listed program, from the 45-byte ProgramData header.
  const progs = entries.flatMap(e => e.programs.filter(p => BASE58.test(p.id)).map(p => ({ e, p })));
  const pdas = progs.map(a => PublicKey.findProgramAddressSync([new PublicKey(a.p.id).toBuffer()], BPF_UPGRADEABLE_LOADER)[0]);
  const auth: (string | null)[] = [];
  for (let i = 0; i < pdas.length; i += 100) {
    const infos = await conn.getMultipleAccountsInfo(pdas.slice(i, i + 100), { dataSlice: { offset: 0, length: 45 } });
    for (const info of infos) auth.push(info && info.data.length >= 45 && info.data[12] === 1 ? new PublicKey(info.data.subarray(13, 45)).toBase58() : null);
    await sleep(300);
  }

  const mints = new Set<string>([WSOL]);
  const rows: { name: string; ms: string; linked: string[]; via: string | null; vaults: { index: number; address: string; sol: number; tokens: Balance[] }[] }[] = [];
  for (const e of entries) {
    const msPk = new PublicKey(e.multisigAddress!);
    const vaults = [0, 1, 2, 3].map(i => multisig.getVaultPda({ multisigPda: msPk, index: i })[0].toBase58());
    const linked = progs.map((a, i) => ({ a, au: auth[i] })).filter(x => x.a.e === e && x.au && vaults.includes(x.au)).map(x => x.a.p.name);
    const via = linked.length ? 'vault' : UPGRADE_VIA_GOVERNANCE_PROGRAM.has(e.name) ? 'governance-program' : null;
    const vrows = [];
    for (let i = 0; i < 4; i++) {
      const pk = new PublicKey(vaults[i]);
      const sol = (await conn.getBalance(pk)) / 1e9;
      const tokens: Balance[] = [];
      for (const programId of [TOKEN, TOKEN_2022]) {
        const r = await conn.getParsedTokenAccountsByOwner(pk, { programId });
        for (const t of r.value) {
          const info = t.account.data.parsed.info;
          const amount = Number(info.tokenAmount.uiAmountString);
          if (amount > 0) { tokens.push({ mint: info.mint, amount }); mints.add(info.mint); }
        }
      }
      vrows.push({ index: i, address: vaults[i], sol, tokens });
      await sleep(120);
    }
    rows.push({ name: e.name, ms: e.multisigAddress!, linked, via, vaults: vrows });
  }

  const prices: Record<string, { price: number; symbol?: string; confidence?: number }> = {};
  const ids = [...mints];
  for (let i = 0; i < ids.length; i += 60) {
    const r = await fetch('https://coins.llama.fi/prices/current/' + ids.slice(i, i + 60).map(m => 'solana:' + m).join(','));
    if (!r.ok) throw new Error(`coins.llama.fi ${r.status}`);
    const j: any = await r.json();
    for (const [k, v] of Object.entries<any>(j.coins)) prices[k.slice('solana:'.length)] = v;
  }
  const solUsd = prices[WSOL]?.price;
  if (!solUsd) throw new Error('no SOL price; nothing written');
  const priced = (m: string) => { const p = prices[m]; return p && p.price > 0 && (p.confidence ?? 1) >= MIN_PRICE_CONFIDENCE ? p : null; };

  const protocols: Record<string, unknown> = {};
  for (const r of rows) {
    let total = 0, unpriced = 0;
    const vaults = r.vaults.map(v => {
      let usd = v.sol * solUsd;
      const listed: { mint: string; symbol: string | null; amount: number; usd: number }[] = [];
      for (const t of v.tokens) {
        const p = priced(t.mint);
        if (!p) { unpriced++; continue; }
        const tUsd = t.amount * p.price;
        usd += tUsd;
        if (tUsd >= LIST_TOKENS_FROM_USD) listed.push({ mint: t.mint, symbol: p.symbol ?? null, amount: t.amount, usd: Math.round(tUsd) });
      }
      total += usd;
      return { index: v.index, address: v.address, sol: Math.round(v.sol * 1000) / 1000, usd: Math.round(usd), tokens: listed.sort((a, b) => b.usd - a.usd) };
    });
    protocols[r.name] = {
      multisig: r.ms,
      upgradeAuthority: r.via,          // 'vault' | 'governance-program' | null (no listed program derives from this multisig)
      programsUpgraded: r.linked,
      usd: Math.round(total),
      unpricedTokens: unpriced,
      vaults,
    };
    console.log(r.name.padEnd(22), (r.via ?? 'not linked').padEnd(18), `$${Math.round(total).toLocaleString('en-GB').padStart(12)}`, unpriced ? `(${unpriced} unpriced)` : '');
  }

  const out = {
    readAt: new Date().toISOString(),
    priceSource: 'coins.llama.fi',
    solUsd: Math.round(solUsd * 100) / 100,
    thresholdUsd: THRESHOLD_USD,
    thresholdSource: 'https://frameworks.securityalliance.org/multisig-for-protocols/planning-and-classification',
    thresholdNote: 'SEAL impact tiers: Low under $100k, Medium $100k to $1M.',
    counted: 'SOL and SPL/Token-2022 balances in Squads vaults 0 to 3. Stake accounts, positions in other programs and unpriced tokens are not counted.',
    protocols,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
  console.log(`\nSOL $${out.solUsd}. Wrote ${Object.keys(protocols).length} protocols to ${OUT}`);
}

main().catch(e => { console.error(e); process.exit(1); });
