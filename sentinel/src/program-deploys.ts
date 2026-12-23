// Latest deploy of every tracked program, read from its ProgramData account.
//
// ProgramData stores the slot of the last deploy or upgrade, so this is the authoritative source for
// a protocol's "last upgrade" date. The activity log only holds recent events and misses upgrades that
// scrolled out of it. Slot times are cached in the output, so a run only looks up slots it has not
// seen: normally two batched account reads and nothing else.
//
// Output: data/program-deploys.json
//   programs[programId] = { protocol, name, deploySlot, deployedAt, authority, sizeKB }
//   protocols[name]     = { lastDeployAt, programId }   (latest deploy across the protocol's programs)
//   multisigs[address]  = { version, threshold, voters, members, timelockSeconds, roleSeparation }
//                         for every governance role multisig listed in protocols.ts, so role rows on the
//                         dashboard show the live configuration rather than the value typed in.
//   keyPrograms           = once a day, every other program the same keys can replace (utils/key-programs.ts)

import * as fs from 'fs';
import * as path from 'path';
import { PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import 'dotenv/config';
import { readJsonStrict, writeJsonAtomic } from './utils/json-file';
import { protocolsSourcePath } from './utils/protocols-source';
import { openConnection, readAccounts } from './utils/rpc-read';
import { writeSignerGroups } from './signer-groups';
import { KeyPrograms, isDue, readKeyPrograms, vaultsOf } from './utils/key-programs';

const OUT_FILE = path.join(__dirname, '..', 'data', 'program-deploys.json');
const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const SQUADS_V4 = 'SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf';
const SQUADS_V3 = 'SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu';

export interface RoleMultisig { version: 'V4' | 'V3'; threshold: number; voters: number; members: number; timelockSeconds: number; roleSeparation: boolean }

interface TrackedProgram { protocol: string; name: string; id: string }
interface ProgramDeploy { protocol: string; name: string; deploySlot: number | null; deployedAt: string | null; authority: string | null; sizeKB?: number; readError?: string }
interface Snapshot {
  scannedAt: string;
  complete: boolean;
  programs: Record<string, ProgramDeploy>;
  protocols: Record<string, { lastDeployAt: string; programId: string }>;
  multisigs: Record<string, RoleMultisig>;
  keyPrograms?: KeyPrograms;
  slotTimes: Record<string, string>;
}

// Addresses of the governance role multisigs listed as read on-chain ('verified') in protocols.ts.
export function rolesFromProtocolsSource(src: string): { protocol: string; address: string }[] {
  return src.split(/\n    name: '/).slice(1).flatMap(block => {
    const protocol = block.slice(0, block.indexOf("'"));
    return [...block.matchAll(/\{\s*role:[^}]*?address:\s*'([1-9A-HJ-NP-Za-km-z]{32,44})'[^}]*?status:\s*'verified'/g)].map(m => ({ protocol, address: m[1] }));
  });
}

// Squads V4 via the SDK; Squads V3 by layout (disc 8, threshold u16, authority_index u16,
// transaction_index u32, ms_change_index u32, bump u8, create_key 32, allow_external_execute bool,
// keys Vec<Pubkey>). V3 has no per-member permissions and no timelock.
export function decodeRoleMultisig(owner: string, data: Buffer): RoleMultisig | null {
  try {
    if (owner === SQUADS_V4) {
      const [ms] = multisig.accounts.Multisig.fromAccountInfo({ data } as any);
      const masks = ms.members.map((m: any) => Number(m.permissions.mask));
      return { version: 'V4', threshold: ms.threshold, voters: masks.filter((x: number) => (x & 2) !== 0).length, members: masks.length, timelockSeconds: ms.timeLock, roleSeparation: new Set(masks).size > 1 };
    }
    if (owner === SQUADS_V3) {
      const threshold = data.readUInt16LE(8);
      const n = data.readUInt32LE(54);
      if (n > 64) return null;
      return { version: 'V3', threshold, voters: n, members: n, timelockSeconds: 0, roleSeparation: false };
    }
  } catch {}
  return null;
}

export function programsFromProtocolsSource(src: string): TrackedProgram[] {
  const out: TrackedProgram[] = [];
  for (const block of src.split(/\n    name: '/).slice(1)) {
    const protocol = block.slice(0, block.indexOf("'"));
    const programs = /\n    programs: \[([\s\S]*?)\n    \]/.exec(block)?.[1] || '';
    for (const m of programs.matchAll(/\{ name: '([^']+)', id: '([1-9A-HJ-NP-Za-km-z]{32,44})'/g)) out.push({ protocol, name: m[1], id: m[2] });
  }
  return out;
}

// Latest deploy per protocol from per-program results.
export function latestByProtocol(programs: Record<string, ProgramDeploy>): Snapshot['protocols'] {
  const out: Snapshot['protocols'] = {};
  for (const [id, p] of Object.entries(programs)) {
    if (!p.deployedAt) continue;
    const cur = out[p.protocol];
    if (!cur || p.deployedAt > cur.lastDeployAt) out[p.protocol] = { lastDeployAt: p.deployedAt, programId: id };
  }
  return out;
}

async function main() {
  const rpc = process.env.HELIUS_RPC_URL;
  if (!rpc) throw new Error('HELIUS_RPC_URL is not set');
  const conn = openConnection(rpc);
  const source = fs.readFileSync(protocolsSourcePath(), 'utf-8');
  const tracked = programsFromProtocolsSource(source);
  if (!tracked.length) throw new Error('no programs parsed from protocols.ts; snapshot not written');

  let previous: Snapshot | null = null;
  try { previous = readJsonStrict<Snapshot | null>(OUT_FILE, null); } catch { previous = null; }
  const slotTimes: Record<string, string> = { ...(previous?.slotTimes || {}) };

  const pdas = tracked.map(t => PublicKey.findProgramAddressSync([new PublicKey(t.id).toBuffer()], LOADER)[0]);
  const programs: Record<string, ProgramDeploy> = {};
  let complete = true;
  for (let i = 0; i < pdas.length; i += 100) {
    const batch = pdas.slice(i, i + 100).map(k => k.toBase58());
    const infos = await readAccounts(conn, batch, { offset: 0, length: 45 });
    if (batch.some(a => !infos.has(a))) {
      complete = false;
      tracked.slice(i, i + 100).forEach(t => { programs[t.id] = { protocol: t.protocol, name: t.name, deploySlot: null, deployedAt: null, authority: null, readError: 'batch read failed' }; });
      continue;
    }
    batch.forEach((address, j) => {
      const info = infos.get(address);
      const t = tracked[i + j];
      if (!info || info.data.length < 45 || info.data.readUInt32LE(0) !== 3) {
        // Not an upgradeable program (or closed): no deploy slot to report.
        programs[t.id] = { protocol: t.protocol, name: t.name, deploySlot: null, deployedAt: null, authority: null, readError: info ? 'not a ProgramData account' : 'no ProgramData account' };
        return;
      }
      const deploySlot = Number(info.data.readBigUInt64LE(4));
      const authority = info.data[12] === 1 ? new PublicKey(info.data.subarray(13, 45)).toBase58() : 'IMMUTABLE';
      programs[t.id] = { protocol: t.protocol, name: t.name, deploySlot, deployedAt: null, authority, sizeKB: Math.round((info.space - 45) / 1024) };
    });
  }

  // Governance role multisigs, one batched read.
  const roles = rolesFromProtocolsSource(source);
  const roleAddrs = [...new Set(roles.map(r => r.address))];
  const multisigs: Record<string, RoleMultisig> = {};
  for (let i = 0; i < roleAddrs.length; i += 100) {
    try {
      const infos = await conn.getMultipleAccountsInfo(roleAddrs.slice(i, i + 100).map(a => new PublicKey(a)));
      infos.forEach((info, j) => {
        const decoded = info ? decodeRoleMultisig(info.owner.toBase58(), Buffer.from(info.data)) : null;
        if (decoded) multisigs[roleAddrs[i + j]] = decoded;
      });
    } catch { complete = false; }
  }

  let keyPrograms = previous?.keyPrograms;
  const keys: Record<string, string[]> = {};
  const add = (key: string, protocol: string) => { if (!(keys[key] ??= []).includes(protocol)) keys[key].push(protocol); };
  for (const p of Object.values(programs)) if (p.authority && p.authority !== 'IMMUTABLE') add(p.authority, p.protocol);
  for (const block of source.split(/\n    name: '/).slice(1)) {
    const main = /\n    authorityAddress: '([1-9A-HJ-NP-Za-km-z]{32,44})'/.exec(block);
    if (main) add(main[1], block.slice(0, block.indexOf("'")));
  }
  for (const { protocol, address } of roles) if (multisigs[address]) vaultsOf(address, multisigs[address].version).forEach(v => add(v, protocol));
  if (isDue(keyPrograms, Object.keys(keys))) keyPrograms = await readKeyPrograms(conn, keys, tracked.map(t => t.id), keyPrograms);
  const deployed = [...Object.values(programs), ...Object.values(keyPrograms?.programs ?? {})];

  let lookups = 0;
  for (const p of deployed) {
    if (p.deploySlot === null) continue;
    const key = String(p.deploySlot);
    if (!slotTimes[key]) {
      try {
        const t = await conn.getBlockTime(p.deploySlot);
        lookups++;
        if (t) slotTimes[key] = new Date(t * 1000).toISOString();
      } catch { complete = false; }
      await new Promise(r => setTimeout(r, 60));
    }
    p.deployedAt = slotTimes[key] || null;
  }

  // Keep only slot times still referenced, so the cache does not grow without bound.
  const used = new Set(deployed.map(p => String(p.deploySlot)));
  for (const k of Object.keys(slotTimes)) if (!used.has(k)) delete slotTimes[k];

  const snapshot: Snapshot = { scannedAt: new Date().toISOString(), complete, programs, protocols: latestByProtocol(programs), multisigs, keyPrograms, slotTimes };
  writeJsonAtomic(OUT_FILE, snapshot);
  await writeSignerGroups(conn).catch(e => console.error(`Signer groups not written: ${String(e?.message).slice(0, 120)}`));
  console.log(`${tracked.length} programs, ${Object.keys(snapshot.protocols).length} protocols with a deploy date, ${Object.keys(multisigs).length}/${roleAddrs.length} role multisigs, ${Object.keys(keyPrograms?.programs ?? {}).length} other programs under the same keys, ${lookups} new slot lookup(s)${complete ? '' : ' (incomplete)'}. Wrote ${OUT_FILE}`);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
