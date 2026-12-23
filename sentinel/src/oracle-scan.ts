// Reads which price oracles each protocol uses by sampling its recent transactions. Reports the sources
// only. A protocol's own price checks live in its program and can't be seen from account state.

import fs from 'fs';
import path from 'path';
import { Connection, PublicKey } from '@solana/web3.js';
import { readTransaction } from './utils/rpc-read';

const NETWORK_ORACLES: Record<string, string> = {
  'rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ': 'Pyth (Pull)',
  'pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT': 'Pyth (Push)',
  'FsJ3A3u2vn5cTVofAjvy6y5kwABJAqYWpe4975bi2epH': 'Pyth (Legacy)',
  'pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt': 'Pyth (Lazer)',
  'DoVEsk76QybCEHQGzkvYPWLQu9gzNoZZZt3TPiL597e': 'Dove (Chaos Labs)',
  'REDSTBDUecGjwXd6YGPzHSvEUBHQqVRfCcjUVgPiHsr': 'RedStone',
  'SBondMDrcV3K4kxZR1HNVT7osZxAHVHgYXL5Ze1oMUv': 'Switchboard (On-Demand)',
  'SW1TCH7qEPTdLsDHRgPuMQjbQxKdH2aBStViMFnt64f': 'Switchboard (v2)',
  'G6EoTTTgpkNBtVXo96EQp2m6uwwVh2Kt6YidjkmQqoha': 'Pyth (Drift receiver)',
};

const INFRA = new Set([
  '11111111111111111111111111111111',
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
  'ComputeBudget111111111111111111111111111111',
  'AddressLookupTab1e1111111111111111111111111',
  'BPFLoaderUpgradeab1e11111111111111111111111',
  'NativeLoader1111111111111111111111111111111',
  'BPFLoader2111111111111111111111111111111111',
  'Sysvar1111111111111111111111111111111111111',
]);

// Protocols, DEXes and aggregators that are not oracles.
const KNOWN_NON_ORACLE = new Set([
  'dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH', 'PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu',
  'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD', 'So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo',
  'MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA', 'CarrotwivhMpDnm27EHmRLeQ683Z1PufuqEmBZvD282s',
  'onreuGhHHgVzMWSkj2oQDLDtvvGvoepBPkqyaubFcwe', 'aVoLTRCRt3NnnchvLYH6rMYehJHwM5m45RmLBZq7PGz',
  'FLASH6Lo6h3iasJKWDs2F8TkW2UKf3s15C8PMGuVfgBn', 'Gmso1uvJnLbawvw7yezdfCDcPydwW2s2iqG3w6MDucLo',
  'tuna4uSQZncNeeiAMKbstuxA9CUkHH6HmC64wgmnogD',
  'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc',
  'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8',
  'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo',
  'PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY', 'fUSioN9YKKSa3CUC2YUc4tPkHJ5Y6XW1yz8y6F7qWz9',
]);

interface OracleSource { program: string; name: string; sampleFeed: string; refs: number; }

interface OracleScanResult {
  protocol: string;
  program: string;
  networks: string[];            // distinct oracle networks (Pyth, Switchboard, RedStone, Dove)
  sources: OracleSource[];       // the specific oracle programs read (one network can appear via several)
  unclassified: string[];        // unknown feed-sized read-only programs (needs manual review)
  status: 'multi-source' | 'single-network' | 'review' | 'unresolved';
  scannedAt: string;
}

const ORACLE_PROTOCOLS: { name: string; program: string }[] = [
  { name: 'Drift', program: 'dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH' },
  { name: 'Jupiter Perps', program: 'PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu' },
  { name: 'Kamino', program: 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD' },
  { name: 'Save (Solend)', program: 'So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo' },
  { name: 'Project 0', program: 'MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA' },
  { name: 'Carrot', program: 'CarrotwivhMpDnm27EHmRLeQ683Z1PufuqEmBZvD282s' },
  { name: 'Onre Finance', program: 'onreuGhHHgVzMWSkj2oQDLDtvvGvoepBPkqyaubFcwe' },
  { name: 'Voltr', program: 'aVoLTRCRt3NnnchvLYH6rMYehJHwM5m45RmLBZq7PGz' },
  { name: 'Flash Trade', program: 'FLASH6Lo6h3iasJKWDs2F8TkW2UKf3s15C8PMGuVfgBn' },
  { name: 'GMSOL', program: 'Gmso1uvJnLbawvw7yezdfCDcPydwW2s2iqG3w6MDucLo' },
  { name: 'DefiTuna', program: 'tuna4uSQZncNeeiAMKbstuxA9CUkHH6HmC64wgmnogD' },
];

async function scanProtocolOracles(conn: Connection, p: { name: string; program: string }, scannedAt: string): Promise<OracleScanResult> {
  const base: OracleScanResult = { protocol: p.name, program: p.program, networks: [], sources: [], unclassified: [], status: 'unresolved', scannedAt };
  const prog = await conn.getAccountInfo(new PublicKey(p.program)).catch(() => null);
  if (!prog) return base;
  const sigs = (await conn.getSignaturesForAddress(new PublicKey(p.program), { limit: 100 }))
    .filter(s => !s.err).slice(0, 14).map(s => s.signature);
  if (!sigs.length) return base;

  const acct = new Map<string, boolean>(); // pubkey -> writable
  for (const sig of sigs) {
    const tx = await readTransaction(conn, sig).catch(() => null);
    if (!tx) continue;
    tx.transaction.message.accountKeys.forEach(k => acct.set(k.pubkey.toBase58(), k.writable));
    tx.meta?.loadedAddresses?.readonly?.forEach(k => acct.set(k.toBase58(), false));
    tx.meta?.loadedAddresses?.writable?.forEach(k => acct.set(k.toBase58(), true));
  }
  const keys = Array.from(acct.keys());
  const owner = new Map<string, string>();
  const size = new Map<string, number>();
  for (let i = 0; i < keys.length; i += 100) {
    const infos = await conn.getMultipleAccountsInfo(keys.slice(i, i + 100).map(k => new PublicKey(k)));
    infos.forEach((info, idx) => { if (info) { owner.set(keys[i + idx], info.owner.toBase58()); size.set(keys[i + idx], info.data.length); } });
  }
  const srcMap = new Map<string, { name: string; sample: string; refs: number }>();
  const unclassified = new Set<string>();
  for (const k of keys) {
    const o = owner.get(k); if (!o) continue;
    if (NETWORK_ORACLES[o]) {
      const e = srcMap.get(o) || { name: NETWORK_ORACLES[o], sample: k, refs: 0 };
      e.refs++; srcMap.set(o, e);
    } else if (!INFRA.has(o) && !KNOWN_NON_ORACLE.has(o) && o !== p.program && acct.get(k) === false) {
      const sz = size.get(k) || 0;
      if (sz >= 40 && sz <= 3000) unclassified.add(o);
    }
  }
  base.sources = Array.from(srcMap.entries()).map(([program, e]) => ({ program, name: e.name, sampleFeed: e.sample, refs: e.refs }));
  base.unclassified = Array.from(unclassified);
  base.networks = Array.from(new Set(base.sources.map(s => s.name.split(' (')[0])));
  base.status = base.networks.length >= 2 ? 'multi-source'
    : base.networks.length === 1 ? 'single-network'
      : base.unclassified.length ? 'review'
        : 'unresolved';
  return base;
}

async function scanAllOracles(conn: Connection, scannedAt: string): Promise<OracleScanResult[]> {
  const out: OracleScanResult[] = [];
  for (const p of ORACLE_PROTOCOLS) {
    try { out.push(await scanProtocolOracles(conn, p, scannedAt)); }
    catch { out.push({ protocol: p.name, program: p.program, networks: [], sources: [], unclassified: [], status: 'unresolved', scannedAt }); }
  }
  return out;
}

interface WindowEntry { history: string[][]; confirmed: string[]; }
type DebounceState = Record<string, WindowEntry>;
const NET_WINDOW = 32; // scans kept per protocol

// A rarely used feed can be missing from one sample, so the sources shown are those seen in any recent scan.
// For the same reason a missing source is never reported as a change.
function stabilizeNetworks(results: OracleScanResult[], state: DebounceState): { results: OracleScanResult[]; state: DebounceState } {
  const next: DebounceState = {};
  const out: OracleScanResult[] = [];
  for (const r of results) {
    const nets = Array.from(r.networks).sort();
    const prev = state[r.protocol] && Array.isArray(state[r.protocol].history) ? state[r.protocol] : { history: [], confirmed: [] };
    const history = [...prev.history, nets].slice(-NET_WINDOW);
    const seen = new Set<string>();
    for (const set of history) for (const n of set) seen.add(n);
    const stable = Array.from(seen).sort();
    next[r.protocol] = { history, confirmed: stable };
    out.push({ ...r, networks: stable, status: stable.length >= 2 ? 'multi-source' : stable.length === 1 ? 'single-network' : r.status });
  }
  return { results: out, state: next };
}

export async function writeOracleSnapshot(conn: Connection): Promise<void> {
  const dataDir = path.join(__dirname, '..', 'data');
  const scannedAt = new Date().toISOString();
  const raw = await scanAllOracles(conn, scannedAt);
  let state: DebounceState = {};
  try { state = JSON.parse(fs.readFileSync(path.join(dataDir, 'oracle-state.json'), 'utf-8')); } catch { /* first run */ }
  const stable = stabilizeNetworks(raw, state);
  fs.writeFileSync(path.join(dataDir, 'oracle-sources.json'), JSON.stringify({ scannedAt, results: stable.results }, null, 2));
  fs.writeFileSync(path.join(dataDir, 'oracle-state.json'), JSON.stringify(stable.state, null, 2));
}
