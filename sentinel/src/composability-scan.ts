// Finds protocols that hold borrowed collateral in a position account owned by another DEX, where that
// DEX's own instructions can act on it. Looks for a large stablecoin balance change landing in a token
// account whose authority belongs to the DEX. Snapshot only, nothing is alerted from it.

import fs from 'fs';
import path from 'path';
import { Connection, PublicKey } from '@solana/web3.js';
import { readTransaction } from './utils/rpc-read';

// Only DEXes whose position accounts hold the tokens. Whirlpool, CLMM and DLMM positions hold none.
const DEXES: Record<string, string> = {
  'fUSioN9YKKSa3CUC2YUc4tPkHJ5Y6XW1yz8y6F7qWz9': 'Fusion AMM',
};
const STABLES = new Set(['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
const BIG = 50_000;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Read from past transactions. A paused protocol has no recent ones to sample.
const KNOWN_SHAPES: Record<string, string> = {
  'DefiTuna': 'Fusion AMM (verified: the July 2026 exploit drained a Fusion position via DecreaseLimitOrder, bypassing repayment)',
};

interface ComposabilityResult {
  protocol: string;
  program: string;
  shape: 'external-dex-positions' | 'internal' | 'unresolved';
  dex?: string;
  detail?: string;
  verified?: boolean;
  scannedAt: string;
}

const PROTOCOLS: { name: string; program: string }[] = [
  { name: 'DefiTuna', program: 'tuna4uSQZncNeeiAMKbstuxA9CUkHH6HmC64wgmnogD' },
  { name: 'Jupiter Perps', program: 'PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu' },
  { name: 'Kamino', program: 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD' },
  { name: 'Drift', program: 'dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH' },
  { name: 'Flash Trade', program: 'FLASH6Lo6h3iasJKWDs2F8TkW2UKf3s15C8PMGuVfgBn' },
  { name: 'GMSOL', program: 'Gmso1uvJnLbawvw7yezdfCDcPydwW2s2iqG3w6MDucLo' },
  { name: 'Carrot', program: 'CarrotwivhMpDnm27EHmRLeQ683Z1PufuqEmBZvD282s' },
];

async function txSignal(conn: Connection, sig: string, program: string): Promise<{ hit: boolean; detail: string } | null> {
  const tx = await readTransaction(conn, sig).catch(() => null);
  if (!tx) return null;
  const progs = new Set<string>();
  (tx.transaction.message.instructions as any[]).forEach(ix => { const p = ix.programId?.toString?.() ?? ix.programId; if (p) progs.add(p); });
  (tx.meta?.innerInstructions || []).forEach(ii => ii.instructions.forEach((ix: any) => { const p = ix.programId?.toString?.() ?? ix.programId; if (p) progs.add(p); }));
  const dex = Array.from(progs).find(p => DEXES[p]);
  if (!dex || !progs.has(program)) return { hit: false, detail: '' };
  const keys = tx.transaction.message.accountKeys.map(k => k.pubkey.toBase58());
  const changed = new Map<number, { mint: string; delta: number }>();
  (tx.meta?.preTokenBalances || []).forEach(b => changed.set(b.accountIndex, { mint: b.mint, delta: -Number(b.uiTokenAmount.uiAmount || 0) }));
  (tx.meta?.postTokenBalances || []).forEach(b => { const e = changed.get(b.accountIndex) || { mint: b.mint, delta: 0 }; e.delta += Number(b.uiTokenAmount.uiAmount || 0); changed.set(b.accountIndex, e); });
  const bigOnes = Array.from(changed.entries()).filter(([, e]) => STABLES.has(e.mint) && Math.abs(e.delta) >= BIG);
  if (!bigOnes.length) return { hit: false, detail: '' };
  await sleep(200);
  const tokenInfos = await conn.getMultipleAccountsInfo(bigOnes.map(([i]) => new PublicKey(keys[i])));
  const authorities: { auth: string; idx: number; delta: number }[] = [];
  tokenInfos.forEach((info, j) => { if (info && info.data.length >= 64) authorities.push({ auth: new PublicKey(info.data.subarray(32, 64)).toBase58(), idx: bigOnes[j][0], delta: bigOnes[j][1].delta }); });
  if (!authorities.length) return { hit: false, detail: '' };
  await sleep(200);
  const authInfos = await conn.getMultipleAccountsInfo(authorities.map(a => new PublicKey(a.auth)));
  for (let i = 0; i < authInfos.length; i++) {
    const owner = authInfos[i]?.owner.toBase58();
    if (owner && DEXES[owner]) return { hit: true, detail: `${DEXES[owner]} position took ${authorities[i].delta.toFixed(0)} stablecoin` };
  }
  return { hit: false, detail: '' };
}

async function scanProtocolComposability(conn: Connection, p: { name: string; program: string }, scannedAt: string): Promise<ComposabilityResult> {
  const base: ComposabilityResult = { protocol: p.name, program: p.program, shape: 'unresolved', scannedAt };
  const prog = await conn.getAccountInfo(new PublicKey(p.program)).catch(() => null);
  if (!prog) return base;
  const sigs = (await conn.getSignaturesForAddress(new PublicKey(p.program), { limit: 200 })).filter(s => !s.err).slice(0, 20).map(s => s.signature);
  if (!sigs.length) return base;
  let sawTx = false;
  for (const sig of sigs) {
    const r = await txSignal(conn, sig, p.program);
    await sleep(120);
    if (r === null) continue;
    sawTx = true;
    if (r.hit) return { ...base, shape: 'external-dex-positions', detail: r.detail };
  }
  if (KNOWN_SHAPES[p.name]) return { ...base, shape: 'external-dex-positions', detail: KNOWN_SHAPES[p.name], verified: true };
  return { ...base, shape: sawTx ? 'internal' : 'unresolved' };
}

export async function writeComposabilitySnapshot(conn: Connection): Promise<void> {
  const scannedAt = new Date().toISOString();
  const results: ComposabilityResult[] = [];
  for (const p of PROTOCOLS) {
    try { results.push(await scanProtocolComposability(conn, p, scannedAt)); }
    catch { results.push({ protocol: p.name, program: p.program, shape: 'unresolved', scannedAt }); }
    await sleep(400);
  }
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'composability.json'), JSON.stringify({ scannedAt, results }, null, 2));
}
