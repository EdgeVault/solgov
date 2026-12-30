// Watches the admin keys held inside protocol settings accounts (data/admin-watch/targets.json).
//
// Only targets marked `verified` and not `live: false` are watched. Every notification re-checks the owner
// and discriminator, so an account whose layout changed is skipped rather than read at the wrong offset.
//
// Each change names who now holds the key: a vault of a tracked multisig, a DAO treasury, or neither.

import * as fs from 'fs';
import * as path from 'path';
import { Connection, PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { readAdminFields, classifyAdminChange, NONE, type AdminTarget } from './detectors/admin-watch';
import { snapshotFromV4, type Severity } from './detectors/multisig-config';
import { describeHolder, type DaoVote, type HolderFacts } from './detectors/holder';
import { SQUADS_MESH } from './detectors/older-multisig';
import { vaultPda } from './utils/vault-pda';
import { WATCH_LIST } from './watch-list';
import { SQUADS_V3_PROGRAM, SQUADS_V4_PROGRAM } from './utils/constants';
import { protocolsSourcePath } from './utils/protocols-source';
import { readJsonStrict, writeJsonAtomic } from './utils/json-file';
import { isKnownQuantum, isQuantumKey } from './utils/quantum-keys';
import { readTransaction } from './utils/rpc-read';
import { councilMintOf, decodeCouncil, decodeGovernanceVotes, mintSupply } from './utils/council';

const DATA = path.join(__dirname, '..', 'data');
const TARGETS_FILE = path.join(DATA, 'admin-watch', 'targets.json');
const STATE_FILE = path.join(DATA, 'listener-admin-state.json');
// Public snapshot served by solgov-api as _adminWatch (dashboard panel, bot /admin).
const SNAPSHOT_FILE = path.join(DATA, 'admin-watch.json');

interface AdminSnapshotField {
  name: string;
  label: string;
  kind: 'active' | 'pending';
  value: string;            // current key, or NONE
  holder: HolderFacts | null;
  holderText: string;       // plain-English holder (same wording as alerts)
  handoverProposed?: boolean; // pending fields only
  watchingSince: string;    // ISO: first time solgov read this field
  lastChange: { at: string; detail: string } | null; // last change seen since watching began
}
export interface AdminSnapshot {
  generatedAt: string;
  targets: { protocol: string; name: string; account: string; programId: string; fields: AdminSnapshotField[] }[];
}

// An SPL Governance account whose native treasury may hold one of the target's keys. Checked live
// before use: the treasury PDA is derived from `governance`, and the governance account must be owned
// by `programId` and point at `realm`.
export interface DaoTreasuryHint { governance: string; realm: string; realmName: string; programId: string }
// hourly: a large account that changes all day is read once an hour instead of being streamed.
export type LiveAdminTarget = AdminTarget & { accountType: string; verified?: string; discriminator?: string; dataSize?: number; live?: boolean; hourly?: boolean; daoTreasuries?: DaoTreasuryHint[] };

export function nativeTreasuryPda(governance: string, programId: string): string {
  return PublicKey.findProgramAddressSync([Buffer.from('native-treasury'), new PublicKey(governance).toBuffer()], new PublicKey(programId))[0].toBase58();
}

// Squads V3 (squads-mpl) vault: seeds ['squad', multisig, authority index (u32 LE), 'authority'].
export function v3VaultPda(address: string, index = 1, program = SQUADS_V3_PROGRAM): string {
  const i = Buffer.alloc(4); i.writeUInt32LE(index);
  return PublicKey.findProgramAddressSync([Buffer.from('squad'), new PublicKey(address).toBuffer(), i, Buffer.from('authority')], program)[0].toBase58();
}

// Squads V3 multisig account: 8 disc, threshold u16, authority index u16, tx index u32, change index
// u32, bump u8, create key 32, allow external execute u8, keys Vec<Pubkey>. V3 has no timelock.
export function parseV3Multisig(data: Buffer): { threshold: number; memberCount: number } | null {
  if (data.length < 8 + 2 + 2 + 4 + 4 + 1 + 32 + 1 + 4) return null;
  const threshold = data.readUInt16LE(8);
  const memberCount = data.readUInt32LE(8 + 2 + 2 + 4 + 4 + 1 + 32 + 1);
  if (!threshold || !memberCount || memberCount > 64 || threshold > memberCount) return null;
  return { threshold, memberCount };
}

export function loadLiveAdminTargets(): LiveAdminTarget[] {
  const all = readJsonStrict<LiveAdminTarget[]>(TARGETS_FILE, []);
  return all.filter(t => t.verified && (t.discriminator || t.dataSize) && t.live !== false);
}

// Multisigs solgov tracks: the listener watch list plus every multisig address in protocols.ts
// (headline multisigs and role entries). Maps vault PDA -> name and multisig address.
export function protocolsMultisigs(src: string): { name: string; address: string }[] {
  const out: { name: string; address: string }[] = [];
  for (const block of src.split(/\n    name: '/).slice(1)) {
    const protocol = block.slice(0, block.indexOf("'"));
    const headline = /\n    multisigAddress: '([1-9A-HJ-NP-Za-km-z]{32,44})'/.exec(block)?.[1];
    if (headline) out.push({ name: protocol, address: headline });
    for (const m of block.matchAll(/role: '([^']+)'[^\n]*?address: '([1-9A-HJ-NP-Za-km-z]{32,44})'/g)) out.push({ name: `${protocol} (${m[1]})`, address: m[2] });
  }
  return out;
}

// A program-owned address such as a multisig vault is never on the curve, so one that is on it is a key pair.
export const isWallet = (key: string) => { try { return PublicKey.isOnCurve(new PublicKey(key).toBytes()); } catch { return false; } };

const V4_VAULTS = 8;
const MESH_PROGRAM = new PublicKey(SQUADS_MESH); // an earlier Squads program with the V3 account layout

// complete=false when protocols.ts could not be read: the registry then misses role-level multisigs,
// so "not a vault of any multisig solgov tracks" must not be claimed.
export function buildHolderRegistry(): { reg: Map<string, { name: string; multisig: string }>; complete: boolean } {
  const reg = new Map<string, { name: string; multisig: string }>();
  const add = (name: string, address: string) => {
    // V4 vault PDAs (the first eight) and the V3 default vault (index 1). Which program actually owns the
    // multisig is checked when the holder is read, so an address that is not V3 never matches as V3.
    for (let i = 0; i < V4_VAULTS; i++) { try { const v = vaultPda(address, i); if (!reg.has(v)) reg.set(v, { name, multisig: address }); } catch {} }
    for (const program of [SQUADS_V3_PROGRAM, MESH_PROGRAM]) { try { const v = v3VaultPda(address, 1, program); if (!reg.has(v)) reg.set(v, { name, multisig: address }); } catch {} }
  };
  for (const w of WATCH_LIST) if (w.type === 'v4' || w.type === 'v3') add(w.name, w.address);
  let complete = false;
  try {
    const found = protocolsMultisigs(fs.readFileSync(protocolsSourcePath(), 'utf-8'));
    for (const m of found) add(m.name, m.address);
    complete = found.length > 0;
  } catch (e: any) { console.error('[ADMIN] protocols.ts not readable; holder lookups will make no tracked/untracked claim:', e.message); }
  return { reg, complete };
}

export interface AdminAlert {
  target: LiveAdminTarget;
  field: string;
  type: string;
  severity: Severity;
  public: boolean;
  detail: string;
  txLink: string | null;
}

export class AdminWatcher {
  private baseline: Record<string, Record<string, string>>;
  private loaded = new Map<string, Awaited<ReturnType<Connection['getAccountInfo']>>>();
  private holderReg = buildHolderRegistry();
  private registry = this.holderReg.reg;
  private untrackedScope: 'live' | 'unchecked' = this.holderReg.complete ? 'live' : 'unchecked';
  private daoHints = new Map<string, DaoTreasuryHint>();                         // treasury PDA -> hint
  private since: Record<string, string> = {};                                  // `${account}:${field}` -> ISO
  private lastChange: Record<string, { at: string; detail: string } | null> = {};
  constructor(private conn: Connection, public targets: LiveAdminTarget[] = loadLiveAdminTargets(), private stateFile: string = STATE_FILE, private snapshotFile: string = SNAPSHOT_FILE) {
    this.baseline = readJsonStrict<Record<string, Record<string, string>>>(this.stateFile, {});
    for (const t of this.targets) for (const h of t.daoTreasuries || []) {
      try { this.daoHints.set(nativeTreasuryPda(h.governance, h.programId), h); } catch {}
    }
    try {
      const prev = readJsonStrict<AdminSnapshot | null>(this.snapshotFile, null);
      for (const t of prev?.targets || []) for (const f of t.fields) {
        this.since[`${t.account}:${f.name}`] = f.watchingSince;
        this.lastChange[`${t.account}:${f.name}`] = f.lastChange;
      }
    } catch { /* a corrupt snapshot is rebuilt from the baseline */ }
  }

  // Writes the public snapshot from the current baseline, resolving each holder from a live read.
  async writeSnapshot(): Promise<AdminSnapshot> {
    const now = new Date().toISOString();
    const snap: AdminSnapshot = { generatedAt: now, targets: [] };
    await this.loadHolders();
    for (const t of this.targets) {
      const vals = this.baseline[t.account];
      if (!vals) continue;
      const fields: AdminSnapshotField[] = [];
      for (const f of t.fields) {
        const value = vals[f.name];
        if (value === undefined) continue;
        const key = `${t.account}:${f.name}`;
        const holder = value === NONE ? null : await this.holder(value);
        const proposed = f.kind === 'pending' ? value !== NONE && !(f.pendingFor && vals[f.pendingFor] === value) : undefined;
        const holderText = f.kind === 'pending' && !proposed ? 'No handover pending' : holder ? describeHolder(holder) : 'none';
        fields.push({
          name: f.name, label: f.label, kind: f.kind, value, holder, holderText,
          ...(f.kind === 'pending' ? { handoverProposed: proposed } : {}),
          watchingSince: this.since[key] || (this.since[key] = now),
          lastChange: this.lastChange[key] ?? null,
        });
      }
      snap.targets.push({ protocol: t.protocol, name: t.name, account: t.account, programId: t.programId, fields });
    }
    this.loaded = new Map();
    try { writeJsonAtomic(this.snapshotFile, snap); } catch (e: any) { console.error('[ADMIN] snapshot write failed:', e.message); }
    return snap;
  }

  // Reads every multisig and governance account behind the current keys in one call for the snapshot.
  private async loadHolders() {
    const wanted = new Set<string>();
    for (const vals of Object.values(this.baseline)) for (const key of Object.values(vals)) {
      const address = this.daoHints.get(key)?.governance ?? this.registry.get(key)?.multisig;
      if (address) wanted.add(address);
    }
    const all = [...wanted];
    this.loaded = new Map();
    for (let i = 0; i < all.length; i += 100) {
      const batch = all.slice(i, i + 100);
      try { (await this.conn.getMultipleAccountsInfo(batch.map(a => new PublicKey(a)))).forEach((info, k) => this.loaded.set(batch[k], info)); } catch { /* read one by one below */ }
    }
  }

  private async account(address: string) {
    if (this.loaded.has(address)) return this.loaded.get(address)!;
    const info = await this.conn.getAccountInfo(new PublicKey(address));
    if (this.loaded.size) this.loaded.set(address, info); // only while a snapshot is being written
    return info;
  }

  private save() {
    try { writeJsonAtomic(this.stateFile, this.baseline); } catch (e: any) { console.error('[ADMIN] baseline save failed:', e.message); }
  }

  // Whether token holders, the council or either can act, with the council's seats counted from its token.
  private async daoVote(realm: string, governance: Buffer): Promise<DaoVote | undefined> {
    const rule = decodeGovernanceVotes(governance);
    if (!rule) return undefined;
    const realmInfo = rule.councilPct ? await this.account(realm) : null;
    const mint = realmInfo ? councilMintOf(realmInfo.data) : null;
    const mintInfo = mint ? await this.account(mint) : null;
    const seats = mintInfo ? mintSupply(mintInfo.data) : 0;
    const council = seats > 0 ? { threshold: decodeCouncil(governance, seats)!.threshold, seats } : undefined;
    if (rule.holders) return { by: council ? 'either' : 'holders', ...(council ? { council } : {}) };
    return council ? { by: 'council', council } : undefined;
  }

  /** Who holds a key, read from the chain. `look` also reads what an unknown address signed lately, for a key that just moved. */
  async holder(key: string, look = false): Promise<HolderFacts> {
    const dao = this.daoHints.get(key);
    if (dao) {
      try {
        const g = await this.account(dao.governance);
        if (g && g.owner.toBase58() === dao.programId && g.data.length >= 33 && new PublicKey(g.data.subarray(1, 33)).toBase58() === dao.realm) {
          const vote = await this.daoVote(dao.realm, g.data).catch(() => undefined);
          return { kind: 'dao-treasury', address: key, realmName: dao.realmName, realm: dao.realm, governance: dao.governance, ...(vote ? { vote } : {}) };
        }
      } catch {}
      // Hinted but the linkage did not check out (or could not be read): make no claim.
      return { kind: 'untracked', address: key, scope: 'unchecked' };
    }
    const r = this.registry.get(key);
    if (!r) {
      const wallet = isWallet(key), quantum = !wallet && (look ? await isQuantumKey(this.conn, key).catch(() => false) : isKnownQuantum(key));
      return { kind: 'untracked', address: key, scope: this.untrackedScope, ...(wallet ? { wallet } : {}), ...(quantum ? { quantum } : {}) };
    }
    try {
      const info = await this.account(r.multisig);
      // Known tracked vault but its multisig could not be read: make no tracked/untracked claim.
      if (!info) return { kind: 'untracked', address: key, scope: 'unchecked' };
      const owner = info.owner.toBase58();
      if (owner === SQUADS_V4_PROGRAM.toBase58() && key !== v3VaultPda(r.multisig, 1)) {
        const [ms] = multisig.accounts.Multisig.fromAccountInfo(info);
        const s = snapshotFromV4(ms);
        return { kind: 'multisig-vault', version: 'v4', address: r.multisig, multisigName: r.name, threshold: s.threshold, memberCount: s.voterCount ?? s.memberCount, timeLock: s.timeLock, configAuthority: s.configAuthority };
      }
      const older = [SQUADS_V3_PROGRAM, MESH_PROGRAM].find(p => p.toBase58() === owner);
      if (older && key === v3VaultPda(r.multisig, 1, older)) {
        const s = parseV3Multisig(info.data);
        if (s) return { kind: 'multisig-vault', version: 'v3', address: r.multisig, multisigName: r.name, threshold: s.threshold, memberCount: s.memberCount, timeLock: 0, configAuthority: 'autonomous' };
      }
      return { kind: 'untracked', address: key, scope: 'unchecked' };
    } catch { return { kind: 'untracked', address: key, scope: 'unchecked' }; }
  }

  // The transaction that executed the change, when it went through a tracked multisig's vault:
  // a recent transaction on that multisig that touched the state account.
  private async executingTx(prevHolder: string, account: string): Promise<string | null> {
    const r = this.registry.get(prevHolder);
    if (!r) return null;
    try {
      const sigs = await this.conn.getSignaturesForAddress(new PublicKey(r.multisig), { limit: 5 });
      for (const s of sigs) {
        if (s.err || !s.blockTime || Date.now() / 1000 - s.blockTime > 3600) continue;
        // One transaction that cannot be read must not end the search.
        const tx = await readTransaction(this.conn, s.signature).catch(() => null);
        const keys = tx?.transaction.message.accountKeys.map(k => k.pubkey.toBase58()) ?? [];
        if (keys.includes(account)) return `https://solscan.io/tx/${s.signature}`;
      }
    } catch {}
    return null;
  }

  // Validates and reads the target's fields from raw account data. Null = skip (wrong owner,
  // discriminator or size), never treated as a change.
  read(t: LiveAdminTarget, owner: string, data: Buffer): Record<string, string> | null {
    if (owner !== t.programId) return null;
    // A program without Anchor's 8 bytes at the front is recognised by a shorter marker or by its size.
    if (t.discriminator && !data.toString('hex', 0, t.discriminator.length / 2).startsWith(t.discriminator)) return null;
    if (t.dataSize && data.length !== t.dataSize) return null;
    if (!t.discriminator && !t.dataSize) return null;
    return readAdminFields(t, data);
  }

  // Compares a fresh read with the baseline and returns classified alerts. First read only baselines.
  async observe(t: LiveAdminTarget, fields: Record<string, string>): Promise<AdminAlert[]> {
    const prev = this.baseline[t.account];
    this.baseline[t.account] = fields;
    if (JSON.stringify(prev) !== JSON.stringify(fields)) this.save();
    if (!prev) return [];
    const alerts: AdminAlert[] = [];
    for (const f of t.fields) {
      const before = prev[f.name];
      const after = fields[f.name];
      if (before === undefined || after === undefined || before === after) continue;
      const ch = classifyAdminChange({
        target: t, field: f.name, before, after,
        currentActive: f.pendingFor ? fields[f.pendingFor] : undefined,
        beforeHolder: before === NONE ? null : await this.holder(before),
        afterHolder: after === NONE ? { kind: 'untracked', address: NONE, scope: this.untrackedScope } : await this.holder(after, true),
      });
      const txLink = f.kind === 'active' && before !== NONE ? await this.executingTx(before, t.account) : null;
      alerts.push({ target: t, field: f.name, ...ch, txLink });
      this.lastChange[`${t.account}:${f.name}`] = { at: new Date().toISOString(), detail: ch.detail };
    }
    return alerts;
  }

  // Startup read of every target; a change made while the listener was down is reported now.
  async initialRead(): Promise<AdminAlert[]> {
    if (!this.targets.length) return [];
    const infos = await this.conn.getMultipleAccountsInfo(this.targets.map(t => new PublicKey(t.account)));
    const out: AdminAlert[] = [];
    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i];
      const info = infos[i];
      const fields = info ? this.read(t, info.owner.toBase58(), info.data) : null;
      if (!fields) { console.error(`[ADMIN] ${t.name}: initial read failed validation; not baselined`); continue; }
      out.push(...await this.observe(t, fields));
    }
    return out;
  }
}
