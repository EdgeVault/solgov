// Read-only audit of the dashboard's static protocol data against on-chain state.
//
// The dashboard overlays live state from the API, but protocols.ts is the source of truth that
// the notes, snapshots and README counts are written from, and it drifts between sweeps. This
// script reports every difference so the file can be brought back in line by hand:
//
//   1. Multisig config: for each Squads V4 multisig in protocols.ts (headline entry and every
//      governanceRoles row marked verified), compare threshold, member count, voter count,
//      timelock, configAuthority and the member list with the on-chain account.
//   2. Program authority: for each listed program, read the ProgramData upgrade authority and
//      check it matches the listed authority and derives from one of the protocol's listed
//      multisigs (Squads V4 vault 0..3). A program whose authority derives from no listed
//      multisig is either mis-attributed or governed by a multisig the entry does not show.
//
//   3. Coverage: a protocol with no programs listed, or a listed program ID with no ProgramData on
//      chain, has an upgrade key nobody is checking.
//
// Known findings that are not drift are listed in KNOWN below and never alerted.
//
// Run from sentinel/: npm run audit:static. With --telegram (the daily VPS cron) it also writes
// data/static-drift.json and posts new or changed findings to the internal risk-team thread.

import { decodeCouncil } from './utils/council';
import * as fs from 'fs';
import * as path from 'path';
import { PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import bs58 from 'bs58';
import * as crypto from 'crypto';
import { getConnection } from './utils/connection';
import { BPF_UPGRADEABLE_LOADER, SQUADS_V3_ALT, SQUADS_V3_PROGRAM, SQUADS_V4_PROGRAM } from './utils/constants';
import { protocolsSourcePath } from './utils/protocols-source';
import { readJsonStrict, writeJsonAtomic } from './utils/json-file';
import { escapeHtml, splitTelegramHtml } from './utils/telegram-html';
import { count } from './utils/count';
import { readCcip, readWormhole } from './signer-groups';

const OUT_FILE = path.join(__dirname, '..', 'data', 'static-drift.json');
const RISK_TEAM_THREAD = 75;
// Findings checked by hand and accepted (2026-12-16): Raydium's Treasury role is a Squads V3 account;
// deBridge's program authority is a PDA of its own governance program, two layers above the vault.
const KNOWN = new Set(['Raydium|role-not-v4', 'deBridge|no-linked-program']);
// Models with no Solana program to check.
const NO_PROGRAM_MODELS = new Set(['Appchain']);
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface Entry {
  name: string; version?: string; multisigAddress?: string; authorityAddress?: string;
  threshold: number; totalMembers: number; activeVoters: number; timelockSeconds: number; configAuthority?: string;
  members: { key: string; role: string }[];
  roles: { role: string; threshold: number; total: number; timelock: string; address: string }[];
  daoRoles: { role: string; address: string; threshold: number; seats: number }[];
  groupRoles: { role: string; address: string; timelock: string; sets: string }[];   // Signer Groups entries only
  programs: { name: string; id: string; authority: string | null }[];
}

// Splits the PROTOCOLS array into entry source blocks and pulls the audited fields out of each.
// A text parse rather than an import so the script needs no TS/JSX toolchain for the dashboard.
export function parseEntries(src: string): Entry[] {
  const start = src.indexOf('export const PROTOCOLS');
  const body = src.slice(src.indexOf('= [', start) + 2);
  const blocks: string[] = [];
  let depth = 0, cur: number | null = null;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '{') { if (depth === 1) cur = i; depth++; }
    else if (c === '}') { depth--; if (depth === 1 && cur !== null) { blocks.push(body.slice(cur, i + 1)); cur = null; } }
    else if (c === '[' && depth === 0) depth = 1;
    else if (c === ']' && depth === 1) break;
  }
  const out: Entry[] = [];
  for (const e of blocks) {
    const name = /^\s*name:\s*'([^']+)'/m.exec(e)?.[1];
    if (!name) continue;
    const num = (k: string) => Number(new RegExp(`^\\s{4}${k}:\\s*(-?\\d+)`, 'm').exec(e)?.[1] ?? 0);
    const str = (k: string) => new RegExp(`^\\s{4}${k}:\\s*'([^']*)'`, 'm').exec(e)?.[1];
    const membersBlock = /^\s{4}members:\s*\[([\s\S]*?)^\s{4}\]/m.exec(e)?.[1] || '';
    const members = [...membersBlock.matchAll(/key:\s*'([^']+)',\s*role:\s*'([^']+)'/g)].map(m => ({ key: m[1], role: m[2] }));
    const roles = [...e.matchAll(/\{\s*role:\s*'([^']+)'[^}]*?threshold:\s*'(\d+)\/(\d+)'[^}]*?timelock:\s*'([^']+)'[^}]*?address:\s*'([1-9A-HJ-NP-Za-km-z]{32,44})'[^}]*?status:\s*'verified'/g)]
      .map(m => ({ role: m[1], threshold: +m[2], total: +m[3], timelock: m[4], address: m[5] }));
    const daoRoles = [...e.matchAll(/\{\s*role:\s*'([^']+)'[^}]*?threshold:\s*null[^}]*?address:\s*'([1-9A-HJ-NP-Za-km-z]{32,44})'[^}]*?council:\s*'(\d+)\/(\d+)'/g)]
      .map(m => ({ role: m[1], address: m[2], threshold: +m[3], seats: +m[4] }));
    const version = str('version');
    // "2/16, 2/17, 2/6" from the groups on the row, or its plain threshold when it has one list of signers.
    const groupRoles = version !== 'Signer Groups' ? [] : e.split('\n').filter(l => /^\s*\{ role: '/.test(l)).map(l => {
      const at = (k: string) => new RegExp(`${k}: '([^']+)'`).exec(l)?.[1] ?? '';
      const sets = [...l.matchAll(/\{ need: (\d+), of: (\d+)/g)].map(m => `${m[1]}/${m[2]}`).join(', ');
      const need = /groups: \{ need: (\d+)/.exec(l)?.[1] ?? '1';
      return { role: at('role'), address: at('address'), timelock: at('timelock'), sets: `${need} of ${sets || at('threshold')}` };
    });
    const programsBlock = /^\s{4}programs:\s*\[([\s\S]*?)^\s{4}\]/m.exec(e)?.[1] || '';
    const programs = [...programsBlock.matchAll(/\{\s*name:\s*'([^']+)',\s*id:\s*'([^']+)'(?:,\s*authority:\s*'([^']+)')?/g)]
      .map(m => ({ name: m[1], id: m[2], authority: m[3] || null }));
    out.push({
      name, version, multisigAddress: str('multisigAddress'), authorityAddress: str('authorityAddress'),
      threshold: num('threshold'), totalMembers: num('totalMembers'), activeVoters: num('activeVoters'), timelockSeconds: num('timelockSeconds'),
      configAuthority: str('configAuthority'), members, roles, daoRoles, groupRoles, programs,
    });
  }
  return out;
}

const roleOf = (mask: number) =>
  mask === 7 ? 'Full' : mask === 1 ? 'Propose' : mask === 2 ? 'Vote' : mask === 4 ? 'Execute'
  : mask === 3 ? 'Propose + Vote' : mask === 5 ? 'Propose + Execute' : mask === 6 ? 'Vote + Execute' : 'None';

// Matches the timelock labels used in governanceRoles rows ('None', '24h', '10min', ...).
const timelockLabel = (s: number) =>
  s === 0 ? 'None' : s % 3600 === 0 ? `${s / 3600}h` : s % 60 === 0 ? `${s / 60}min` : `${s}s`;

export function vaultsOf(ms: string): Set<string> {
  const out = new Set<string>();
  let pk: PublicKey;
  try { pk = new PublicKey(ms); } catch { return out; }
  out.add(ms);
  for (let i = 0; i < 4; i++) out.add(multisig.getVaultPda({ multisigPda: pk, index: i })[0].toBase58());
  return out;
}

// A council inside a DAO has no multisig account. Its rules sit on the governance account whose treasury holds
// the program, and its seats are the supply of the council token.
export const COUNCILS: Record<string, { governance: string; seats: string }> = {
  '4ivLcnNLhe4cKdpV9b4jyEmxgbYWFgktHcTyyBvYavsD': { governance: 'EA4eoKGvoHK7ouJ2HnFbZPm18LuhUsoYVJEmETCVduvs', seats: 'CscwCYoM9JoHaJrszmcEx4oGbnSahTF9DHqKWpw3GdLN' },
  // Roles where a vote of token holders is enough as well.
  '5eosrve6LktMZgVNszYzebgmmC7BjLK8NoWyRQtcmGTF': { governance: '8cEhMTswovtkzQKWZx7h66bL2ZKF8fBADyzfL6MPt4PK', seats: 'CscwCYoM9JoHaJrszmcEx4oGbnSahTF9DHqKWpw3GdLN' },
  '899YG3yk4F66ZgbNWLHriZHTXSKk9e1kvsKEquW7L6Mo': { governance: '6egAu2HDLcSgeUYmiBvNLgp7Bd4nPk16gX9MvWuJpeX2', seats: '6MGwpuJ5YE1c8jJaF8FKurQdDJeYRf1adX76dovkXxRs' },
  '6YAju4nd4t7kyuHV6NvVpMepMk11DgWyYjKVJUak2EEm': { governance: '7iUtTuZAh2Len8LiC1u68gUMPMsKh9kce9bcbdGwtBZY', seats: '6MGwpuJ5YE1c8jJaF8FKurQdDJeYRf1adX76dovkXxRs' },
  'AjGjLWx7vbzgPNxPSQUPjLNjeavQCHVS9VoJNWpnyP6n': { governance: 'AnLvKtpy8Z3GWKgpZsCHuo2kykGKj1VoZBLVfthqfZx3', seats: 'Am9svf9wapN84GUqiQGhQYTcbnvcNGUSW1HMBXWj85d' },
};

interface Finding { protocol: string; kind: string; detail: string }

// Squads V3 MsAccount: 8-byte discriminator, threshold u16, authority_index u16, transaction_index u32,
// ms_change_index u32, bump u8, create_key 32 bytes, allow_external_execute bool, then keys as a Vec<Pubkey>.
export function decodeV3(data: Buffer): { threshold: number; keys: string[] } | null {
  const KEYS_AT = 8 + 2 + 2 + 4 + 4 + 1 + 32 + 1;
  if (data.length < KEYS_AT + 4) return null;
  const n = data.readUInt32LE(KEYS_AT);
  if (n === 0 || n > 64 || data.length < KEYS_AT + 4 + 32 * n) return null;
  const threshold = data.readUInt16LE(8);
  if (threshold === 0 || threshold > n) return null;
  const keys: string[] = [];
  for (let i = 0; i < n; i++) keys.push(bs58.encode(data.subarray(KEYS_AT + 4 + 32 * i, KEYS_AT + 36 + 32 * i)));
  return { threshold, keys };
}

async function sendRiskTeam(html: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  for (const part of splitTelegramHtml(html)) {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: part, parse_mode: 'HTML', message_thread_id: RISK_TEAM_THREAD, disable_web_page_preview: true }),
    }).catch(() => undefined);
  }
}

async function main() {
  const telegram = process.argv.includes('--telegram');
  const conn = getConnection();
  const entries = parseEntries(fs.readFileSync(protocolsSourcePath(), 'utf-8'));
  if (!entries.length) throw new Error('no entries parsed from protocols.ts');
  console.log(`protocols.ts: ${entries.length} entries, ${entries.reduce((n, e) => n + e.programs.length, 0)} programs\n`);
  const found: Finding[] = [];
  const add = (protocol: string, kind: string, detail: string) => {
    console.log(`  ${protocol}: ${detail}`);
    if (!KNOWN.has(`${protocol}|${kind}`)) found.push({ protocol, kind, detail });
  };
  let rpcErrors = 0; // reads that failed; those items were not checked and are not findings
  const councilNow = async (c: { governance: string; seats: string }) => {
    const g = await conn.getAccountInfo(new PublicKey(c.governance));
    const seats = Number((await conn.getTokenSupply(new PublicKey(c.seats))).value.amount);
    const on = g ? decodeCouncil(g.data, seats) : null;
    return on && { ...on, seats };
  };

  console.log('== Multisig config vs on-chain');
  // DAO roles where the council can act as well as token holders.
  for (const e of entries) for (const r of e.daoRoles) {
    if (!COUNCILS[r.address]) { add(e.name, 'multisig-undecodable', `[role:${r.role}] ${r.address}: no council account on record to check against`); continue; }
    try {
      const on = await councilNow(COUNCILS[r.address]);
      if (!on) { add(e.name, 'multisig-undecodable', `[role:${r.role}] ${r.address}: council rules not readable`); continue; }
      const diffs: string[] = [];
      if (r.threshold !== on.threshold || r.seats !== on.seats) diffs.push(`council ${r.threshold}/${r.seats}->${on.threshold}/${on.seats}`);
      if (!on.communityVote) diffs.push('token holders can no longer vote');
      if (diffs.length) add(e.name, 'multisig-drift', `[role:${r.role}] ${r.address.slice(0, 8)}: ${diffs.join('; ')}`);
    } catch (err: any) { console.log(`  ${e.name} [role:${r.role}]: RPC read failed (${String(err?.message || err).slice(0, 100)}); not checked`); rpcErrors++; }
  }
  // The two bridges have no Squads multisig, so their signers are read the way the live scan reads them.
  for (const e of entries) {
    if (e.version !== 'Signer Groups' && e.version !== 'Guardian Network') continue;
    try {
      const diffs: string[] = [];
      if (e.version === 'Guardian Network') {
        const g = await readWormhole(conn);
        if (e.threshold !== g.need || e.totalMembers !== g.of) diffs.push(`guardians ${e.threshold}/${e.totalMembers}->${g.need}/${g.of}`);
      } else {
        const { rules } = await readCcip(conn);
        for (const [role, r] of Object.entries(rules)) {
          const row = e.groupRoles.find(x => x.role === role), sets = `${r.need} of ${r.sets.map(s => `${s.need}/${s.of}`).join(', ')}`;
          if (!row) { diffs.push(`${role} not listed`); continue; }
          if (row.sets !== sets) diffs.push(`${role} ${row.sets}->${sets}`);
          if (row.address !== r.address) diffs.push(`${role} signer list ${row.address.slice(0, 8)}->${r.address.slice(0, 8)}`);
          if (row.timelock !== timelockLabel(r.waitSeconds)) diffs.push(`${role} wait ${row.timelock}->${timelockLabel(r.waitSeconds)}`);
        }
        const main = Object.values(rules)[0];
        if (e.threshold !== main.least || e.totalMembers !== main.signers || e.timelockSeconds !== main.waitSeconds) diffs.push(`headline ${e.threshold}/${e.totalMembers}->${main.least}/${main.signers}`);
        e.roles = e.roles.filter(r => !rules[r.role]);
      }
      if (diffs.length) add(e.name, 'multisig-drift', diffs.join('; '));
    } catch (err: any) { console.log(`  ${e.name}: signers not read (${String(err?.message || err).replace(/api-key=[^&\s"]+/g, 'api-key=x').slice(0, 100)}); not checked`); rpcErrors++; }
  }
  for (const e of entries) {
    const checks: { label: string; addr: string; role?: Entry['roles'][number] }[] = [];
    if ((e.version === 'Squads V4' || e.version === 'Squads V3') && BASE58.test(e.multisigAddress || '')) checks.push({ label: 'headline', addr: e.multisigAddress! });
    for (const r of e.roles) if (r.address !== e.multisigAddress) checks.push({ label: `role:${r.role}`, addr: r.address, role: r });
    for (const c of checks) {
      // The account read and the decode are separate steps so an RPC error is reported as such and
      // never as "not a Squads V4 multisig", which would read as a data finding.
      let info: Awaited<ReturnType<typeof conn.getAccountInfo>>;
      try { info = await conn.getAccountInfo(new PublicKey(c.addr)); }
      catch (err: any) { console.log(`  ${e.name} [${c.label}] ${c.addr}: RPC read failed (${String(err?.message || err).slice(0, 100)}); not checked`); rpcErrors++; continue; }
      await sleep(120);
      const council = COUNCILS[c.addr];
      if (council && c.role) {
        try {
          const on = await councilNow(council);
          if (!on) { add(e.name, 'multisig-undecodable', `[${c.label}] ${council.governance}: council rules not readable`); continue; }
          const diffs: string[] = [];
          if (c.role.threshold !== on.threshold) diffs.push(`threshold ${c.role.threshold}->${on.threshold}`);
          if (c.role.total !== on.seats) diffs.push(`seats ${c.role.total}->${on.seats}`);
          if (c.role.timelock !== timelockLabel(on.holdSeconds)) diffs.push(`hold time ${c.role.timelock}->${timelockLabel(on.holdSeconds)}`);
          if (on.communityVote) diffs.push('token holders can now vote too');
          if (diffs.length) add(e.name, 'multisig-drift', `[${c.label}] ${c.addr.slice(0, 8)}: ${diffs.join('; ')}`);
        } catch (err: any) { console.log(`  ${e.name} [${c.label}]: RPC read failed (${String(err?.message || err).slice(0, 100)}); not checked`); rpcErrors++; }
        continue;
      }
      if (!info) { add(e.name, 'multisig-missing', `[${c.label}] ${c.addr}: account not found on chain`); continue; }
      if (info.owner.equals(SQUADS_V3_PROGRAM) || info.owner.equals(SQUADS_V3_ALT)) {
        // Squads V3 has no roles or timelock, so threshold, member count and the member list are compared.
        const v3 = decodeV3(info.data);
        if (!v3) { add(e.name, 'multisig-undecodable', `[${c.label}] ${c.addr}: Squads V3 account that does not decode as a multisig`); continue; }
        const diffs: string[] = [];
        if (c.role) {
          if (c.role.threshold !== v3.threshold) diffs.push(`threshold ${c.role.threshold}->${v3.threshold}`);
          if (c.role.total !== v3.keys.length) diffs.push(`members ${c.role.total}->${v3.keys.length}`);
        } else {
          if (e.threshold !== v3.threshold) diffs.push(`threshold ${e.threshold}->${v3.threshold}`);
          if (e.totalMembers !== v3.keys.length) diffs.push(`members ${e.totalMembers}->${v3.keys.length}`);
          if (e.activeVoters !== v3.keys.length) diffs.push(`voters ${e.activeVoters}->${v3.keys.length}`);
          // Some V3 entries store no member list; the count above still covers them.
          const gone = e.members.filter(x => !v3.keys.includes(x.key)).map(x => x.key.slice(0, 6));
          const added = e.members.length ? v3.keys.filter(k => !e.members.some(x => x.key === k)).map(k => k.slice(0, 6)) : [];
          if (gone.length) diffs.push(`members gone ${gone.join(',')}`);
          if (added.length) diffs.push(`members new ${added.join(',')}`);
        }
        if (diffs.length) add(e.name, 'multisig-drift', `[${c.label}] ${c.addr.slice(0, 8)}: ${diffs.join('; ')}`);
        continue;
      }
      if (!info.owner.equals(SQUADS_V4_PROGRAM)) { add(e.name, 'role-not-v4', `[${c.label}] ${c.addr}: not a Squads V4 multisig account (owner ${info.owner.toBase58()})`); continue; }
      let m: multisig.accounts.Multisig;
      try { [m] = multisig.accounts.Multisig.fromAccountInfo(info); }
      catch { add(e.name, 'role-not-v4', `[${c.label}] ${c.addr}: Squads V4 account that does not decode as a Multisig`); continue; }
      const onT = m.threshold, onN = m.members.length, onTl = Number(m.timeLock);
      const onV = m.members.filter(x => x.permissions.mask & 2).length;
      const onCfg = m.configAuthority.toBase58() === '11111111111111111111111111111111' ? 'autonomous' : m.configAuthority.toBase58();
      const diffs: string[] = [];
      if (c.role) {
        if (c.role.threshold !== onT) diffs.push(`threshold ${c.role.threshold}->${onT}`);
        // Written as "3/6" where 6 can be every member or only those able to vote.
        if (c.role.total !== onN && c.role.total !== onV) diffs.push(`members ${c.role.total}->${onN}`);
        if (c.role.timelock !== timelockLabel(onTl) && !(c.role.timelock === '24h' && onTl === 86400)) diffs.push(`timelock ${c.role.timelock}->${timelockLabel(onTl)}`);
      } else {
        if (e.threshold !== onT) diffs.push(`threshold ${e.threshold}->${onT}`);
        if (e.totalMembers !== onN) diffs.push(`members ${e.totalMembers}->${onN}`);
        if (e.activeVoters !== onV) diffs.push(`voters ${e.activeVoters}->${onV}`);
        if (e.timelockSeconds !== onTl) diffs.push(`timelock ${e.timelockSeconds}->${onTl}`);
        if (e.configAuthority && e.configAuthority !== onCfg) diffs.push(`configAuthority ${e.configAuthority.slice(0, 8)}->${onCfg.slice(0, 8)}`);
        const onKeys = new Map(m.members.map(x => [x.key.toBase58(), roleOf(x.permissions.mask)]));
        const gone = e.members.filter(x => !onKeys.has(x.key)).map(x => x.key.slice(0, 6));
        const added = [...onKeys.keys()].filter(k => !e.members.some(x => x.key === k)).map(k => k.slice(0, 6));
        const roleDiff = e.members.filter(x => onKeys.has(x.key) && onKeys.get(x.key) !== x.role).map(x => `${x.key.slice(0, 6)}:${x.role}->${onKeys.get(x.key)}`);
        if (gone.length) diffs.push(`members gone ${gone.join(',')}`);
        if (added.length) diffs.push(`members new ${added.join(',')}`);
        if (roleDiff.length) diffs.push(`roles ${roleDiff.join(',')}`);
      }
      if (diffs.length) add(e.name, 'multisig-drift', `[${c.label}] ${c.addr.slice(0, 8)}: ${diffs.join('; ')}`);
    }
  }

  console.log('\n== Program upgrade authority vs on-chain');
  const all = entries.flatMap(e => e.programs.filter(p => BASE58.test(p.id)).map(p => ({ e, p })));
  const pdas = all.map(a => PublicKey.findProgramAddressSync([new PublicKey(a.p.id).toBuffer()], BPF_UPGRADEABLE_LOADER)[0]);
  const infos: (Awaited<ReturnType<typeof conn.getMultipleAccountsInfo>>[number])[] = [];
  // Only the 45-byte ProgramData header (state, slot, authority option, authority) is needed; the
  // program bytes that follow can be megabytes per account.
  for (let i = 0; i < pdas.length; i += 100) { infos.push(...await conn.getMultipleAccountsInfo(pdas.slice(i, i + 100), { dataSlice: { offset: 0, length: 45 } })); await sleep(300); }
  const linkedPerProtocol: Record<string, { total: number; linked: number; immutable: number }> = {};
  all.forEach((a, i) => {
    const info = infos[i];
    let onChain = 'no-programdata';
    if (info && info.data.length >= 45) onChain = info.data[12] === 1 ? new PublicKey(info.data.subarray(13, 45)).toBase58() : 'immutable';
    // For a Squads V4 entry the key must derive from a listed multisig; counting the listed authority
    // address itself would pass an entry whose headline multisig is the wrong one. Other models (V3,
    // DAO, single key) have no V4 vault derivation, so their listed authority stands in.
    const v4 = a.e.version === 'Squads V4' && BASE58.test(a.e.multisigAddress || '');
    const linkSet = new Set<string>([
      ...(v4 ? vaultsOf(a.e.multisigAddress!) : vaultsOf(a.e.authorityAddress || '')),
      ...a.e.roles.flatMap(r => [...vaultsOf(r.address)]),
    ]);
    const linked = linkSet.has(onChain);
    const st = linkedPerProtocol[a.e.name] = linkedPerProtocol[a.e.name] || { total: 0, linked: 0, immutable: 0 };
    st.total++; if (onChain === 'immutable') st.immutable++; else if (linked) st.linked++;
    const listed = a.p.authority === 'IMMUTABLE' ? 'immutable' : a.p.authority;
    if (onChain === 'no-programdata') {
      add(a.e.name, 'program-missing', `${a.p.name} ${a.p.id}: no ProgramData on chain (wrong ID or closed program)`);
    } else if (listed && listed !== onChain) {
      add(a.e.name, 'authority-moved', `${a.p.name} ${a.p.id}: listed ${listed} on-chain ${onChain}${linked ? '' : ' (not derived from a listed multisig)'}`);
    } else if (!listed && !linked && onChain !== 'immutable') {
      add(a.e.name, 'authority-unlinked', `${a.p.name}: on-chain ${onChain} not derived from a listed multisig`);
    }
  });
  const unlinked = Object.entries(linkedPerProtocol).filter(([, s]) => s.linked === 0 && s.total > s.immutable);
  if (unlinked.length) console.log('\n== Protocols where no listed program derives from a listed multisig (check attribution or add the governing multisig)');
  for (const [n, s] of unlinked) add(n, 'no-linked-program', `${s.total} programs, ${s.immutable} immutable`);

  console.log('\n== Coverage');
  for (const e of entries) {
    if (!e.programs.length && !NO_PROGRAM_MODELS.has(e.version || '')) add(e.name, 'no-programs', 'no programs listed, so its upgrade key and deploys are not checked');
  }

  console.log(`\n${count(found.length, 'finding')} to review.${rpcErrors ? ` ${rpcErrors} multisig read(s) failed and were not checked; re-run before relying on this result.` : ''}`);
  if (!telegram) return;
  // A run with failed reads is incomplete: do not overwrite the last full result or alert on it.
  if (rpcErrors) { console.log('Not written: some reads failed.'); return; }
  let previous: { fingerprint?: string } = {};
  try { previous = readJsonStrict<any>(OUT_FILE, {}); } catch {}
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify(found.map(f => [f.protocol, f.kind, f.detail]))).digest('hex');
  writeJsonAtomic(OUT_FILE, { checkedAt: new Date().toISOString(), fingerprint, count: found.length, findings: found });
  if (found.length && fingerprint !== previous.fingerprint) {
    const lines = found.slice(0, 60).map(f => `• <b>${escapeHtml(f.protocol)}</b> ${escapeHtml(f.kind)}: ${escapeHtml(f.detail.slice(0, 200))}`);
    await sendRiskTeam(`<b>Static data vs chain</b>: ${count(found.length, 'item')} to review\n${lines.join('\n')}${found.length > 60 ? `\n…and ${found.length - 60} more in data/static-drift.json` : ''}`);
  }
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
