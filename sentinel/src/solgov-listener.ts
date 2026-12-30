// WebSocket listener that diffs threshold, member, timelock, and configAuthority changes in real time across tracked multisigs.

import 'dotenv/config';
import WebSocket from 'ws';
import { Connection, PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import * as fs from 'fs';
import * as path from 'path';
import { resolveIdentities, formatAddress, labelAddress } from './utils/identity';
import { escapeHtml, splitTelegramHtml } from './utils/telegram-html';
import { postTelegram } from './utils/telegram-post';
import { broadcast, queueMultisigChange, resumeWaiting } from './utils/broadcast';
import { adminSay, changePost, notePost, programPost, type Post } from './utils/broadcast-text';
import { keyNote } from './utils/event-words';
import { queueKeyMove, resumeKeyMoves } from './utils/key-move-posts';
import { sendToFollowers } from './utils/follower-alerts';
import { alertName } from './utils/display-names';
import { readJsonStrict, writeJsonAtomic } from './utils/json-file';
import { isTrackedName, listTracked } from './user-tracked-multisigs';
import { authorityText } from './utils/event-labels';
import { classifyV4Change, overallSeverity, snapshotFromV4, type Severity, type MultisigSnapshot } from './detectors/multisig-config';
import { snapshotFromOlder } from './detectors/older-multisig';
import { readProgramData, decideProgramEvent, classifyProgramSeverity, type ProgramRole } from './detectors/program-upgrade';
import { AdminWatcher, type AdminAlert } from './admin-watch';
import { describeHolder } from './detectors/holder';
import { lookAndPost } from './closer-look';
import { heldSay, programAmounts, totalValue, worthSay } from './utils/money-words';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
const TG_THREADS = {
  CRITICAL: 65,
  HIGH: 67,
  MONITOR: 69,
};

const STATE_FILE = path.join(__dirname, '..', 'data', 'monitor-state.json');
const PREV_STATE_FILE = path.join(__dirname, '..', 'data', 'listener-prev-state.json');
const LISTENER_STATUS_FILE = path.join(__dirname, '..', 'data', 'listener-status.json');
// Last seen deploy slot and upgrade authority per watched program. Persisted so a restart neither
// loses the baseline (a SetAuthority arriving first after restart would otherwise look like no change)
// nor misses a change made while the process was down.
const PROGRAM_STATE_FILE = path.join(__dirname, '..', 'data', 'listener-program-state.json');

import { appendActivity as logActivity } from './activity-log';

import { WATCH_LIST } from './watch-list';

const TRACKED_PROGRAM_WATCH_PATH = path.join(__dirname, '..', 'data', 'programs', 'tracked-program-watch.json');
let PROGRAM_DATA_WATCH: { name: string; programId: string; role: ProgramRole }[] = [];
try {
  PROGRAM_DATA_WATCH = JSON.parse(fs.readFileSync(TRACKED_PROGRAM_WATCH_PATH, 'utf-8'));
  console.log(`[INIT] Loaded ${PROGRAM_DATA_WATCH.length} tracked programs from tracked-program-watch.json`);
} catch (e: any) {
  console.error('[INIT] Could not load tracked-program-watch.json, falling back to minimal hardcoded list:', e.message?.slice(0, 80));
  PROGRAM_DATA_WATCH = [
    { name: 'Drift V2', programId: 'dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH', role: 'holds-funds' },
    { name: 'Kamino kLend', programId: 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD', role: 'holds-funds' },
    { name: 'Jupiter Agg', programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', role: 'routes-funds' },
  ];
}

type PrevEntry = MultisigSnapshot;
const prevState: Record<string, PrevEntry> = {};

let reconnectDelayMs = 5000;

function loadPrevState() {
  try {
    if (!fs.existsSync(PREV_STATE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(PREV_STATE_FILE, 'utf-8'));
    for (const [name, s] of Object.entries(raw)) {
      prevState[name] = s as any;
    }
    console.log(`[PREV] Loaded ${Object.keys(prevState).length} entries from ${path.basename(PREV_STATE_FILE)}`);
  } catch (e: any) {
    console.error('[PREV] Load failed:', e.message);
  }
}

function savePrevState() {
  try {
    writeJsonAtomic(PREV_STATE_FILE, prevState);
  } catch (e: any) {
    console.error('[PREV] Save failed:', e.message);
  }
}

async function sendTelegram(message: string, severity: Severity = 'MONITOR') {
  if (!TG_TOKEN) {
    console.log('[TG]', message);
    return;
  }
  for (const part of splitTelegramHtml(message)) await sendTelegramPart(part, severity);
}

async function sendTelegramPart(message: string, severity: Severity) {
  const threadId = TG_THREADS[severity];
  await postTelegram({ chat_id: TG_CHAT_ID, text: message, parse_mode: 'HTML', message_thread_id: threadId }, `[TG] thread=${threadId}`);
}

async function sendToSubscribers(event: {
  protocol: string;
  severity: Severity;
  type?: 'ConfigChange' | 'AuthorityChange' | 'ProgramUpgrade' | 'NONCE' | 'VaultTx' | '*';
  message: string;         // the text partner webhooks receive
  programId?: string;
  authority?: string;
  trackedAddress?: string; // set for a multisig someone asked solgov to track
}, post: Post | null) {
  if (!TG_TOKEN) return;
  if (post) await sendToFollowers(event, post);
  if (!isTrackedName(event.protocol) || event.trackedAddress) {
    try {
      const { fanoutEvent } = require('./webhook-registry');
      await fanoutEvent({
        protocol: event.protocol,
        severity: event.severity,
        type: event.type || '*',
        message: event.message,
        timestamp: new Date().toISOString(),
        programId: event.programId,
        authority: event.authority,
        trackedAddress: event.trackedAddress,
      });
    } catch (e: any) {
      console.error('[WEBHOOK] fanout error:', e.message);
    }
  }
}

function decodePerms(mask: number): string {
  const parts: string[] = [];
  if (mask & 1) parts.push('Propose');
  if (mask & 2) parts.push('Vote');
  if (mask & 4) parts.push('Execute');
  return parts.length === 3 ? 'Full' : parts.join('+') || 'None';
}

// Account notifications carry the account data and the slot it was read at. Decoding that payload,
// rather than re-fetching, removes the chance of a load-balanced RPC node returning an older state
// than the one notified (which would read as a change and then its reversal). Notifications for one
// account are handled one at a time and older slots are dropped.
const lastSlotByAddress = new Map<string, number>();
const queueByAddress = new Map<string, Promise<void>>();

function enqueue(address: string, task: () => Promise<void>): void {
  const prevTask = queueByAddress.get(address) || Promise.resolve();
  const next = prevTask.then(task, task).catch((e: any) => console.error(`[QUEUE] ${address.slice(0, 8)}:`, e?.message));
  queueByAddress.set(address, next);
}

function isStaleSlot(address: string, slot: number | undefined): boolean {
  if (typeof slot !== 'number') return false;
  const last = lastSlotByAddress.get(address);
  if (last !== undefined && slot < last) return true;
  lastSlotByAddress.set(address, slot);
  return false;
}

async function handleV4Notification(name: string, address: string, conn: Connection, value: any, slot: number | undefined) {
  try {
    if (isStaleSlot(address, slot)) {
      console.log(`[SKIP] ${name}: notification for slot ${slot} is older than one already processed`);
      return;
    }
    const raw = Array.isArray(value?.data) ? value.data[0] : null;
    if (typeof raw === 'string') {
      const info = { data: Buffer.from(raw, 'base64'), executable: !!value.executable, lamports: value.lamports, owner: new PublicKey(value.owner), rentEpoch: value.rentEpoch };
      const [ms] = multisig.accounts.Multisig.fromAccountInfo(info as any);
      await processV4State(name, ms, address);
      return;
    }
    const ms = await multisig.accounts.Multisig.fromAccountAddress(conn, new PublicKey(address));
    await processV4State(name, ms, address);
  } catch (e: any) {
    console.error(`[ERROR] ${name}:`, e.message?.slice(0, 60));
  }
}

const permsOf = (ms: any): Record<string, string> => Object.fromEntries(ms.members.map((m: any) => {
  const mask = m.permissions?.mask ?? m.permissions ?? 0;
  return [m.key.toBase58(), decodePerms(typeof mask === 'number' ? mask : 0)];
}));
const processV4State = (name: string, ms: any, address: string) => processState(name, snapshotFromV4(ms), permsOf(ms), address);

// Decodes a multisig account by the program that owns it. An older multisig has no member permissions.
async function processAccount(name: string, address: string, info: { owner: PublicKey; data: Buffer }) {
  const owner = info.owner.toBase58();
  if (owner === multisig.PROGRAM_ID.toBase58()) {
    const [ms] = multisig.accounts.Multisig.fromAccountInfo(info as any);
    return processV4State(name, ms, address);
  }
  const snap = snapshotFromOlder(owner, info.data);
  if (!snap) { console.error(`[ERROR] ${name}: account not readable as a multisig`); return; }
  return processState(name, snap, null, address);
}

// Older multisigs change one signer per transaction, so replacing three signers arrives as six updates
// within seconds. The latest one is compared after a short wait, which reports it as one change.
const OLDER_SETTLE_MS = 30_000;
const olderLatest = new Map<string, { value: any; slot: number | undefined }>();
function noteOlderChange(name: string, address: string, value: any, slot: number | undefined) {
  const waiting = olderLatest.get(address);
  if (waiting && typeof slot === 'number' && typeof waiting.slot === 'number' && slot < waiting.slot) return;
  olderLatest.set(address, { value, slot });
  if (waiting) return;
  setTimeout(() => {
    const latest = olderLatest.get(address)!;
    olderLatest.delete(address);
    const raw = Array.isArray(latest.value?.data) ? latest.value.data[0] : null;
    if (typeof raw !== 'string' || isStaleSlot(address, latest.slot)) return;
    enqueue(address, () => processAccount(name, address, { owner: new PublicKey(latest.value.owner), data: Buffer.from(raw, 'base64') }));
  }, OLDER_SETTLE_MS);
}

// perms is null for an older multisig.
async function processState(name: string, snap: MultisigSnapshot, perms: Record<string, string> | null, address: string) {
  // User-submitted multisigs (see user-tracked-multisigs.ts) are DM-only: they never write
  // monitor-state, never post to the public channel or the risk-team threads.
  const tracked = isTrackedName(name);
  try {
    const { threshold, memberCount, voterCount, voterKeys, timeLock, configAuthority, memberKeys } = snap;
    // The first read of an older multisig is only a baseline here. Its row is left to the scan, which
    // compares it with the last one stored and so reports a change made before this read.
    const older = perms === null;
    const writeRow = !tracked && WATCH_LIST.find(w => w.address === address)?.stateRow !== false && !(older && !prevState[name]);

    if (writeRow) try {
      const state = readJsonStrict<Record<string, any>>(STATE_FILE, {});
      const dashName = name === 'Pumpfun' ? 'Pumpfun + PumpSwap'
        : name === 'Pump.fun' ? 'Pumpfun + PumpSwap'
        : name === 'Huma' ? 'Huma Finance'
        : name;
      state[dashName] = {
        ...(state[dashName] || {}),
        threshold,
        members: memberKeys,
        timeLock,
        // The API reads an address on a row as "this is Squads V4".
        ...(older ? {} : { memberPerms: perms, configAuthority, address }),
        lastChecked: new Date().toISOString(),
      };
      writeJsonAtomic(STATE_FILE, state);
    } catch (e: any) {
      // A corrupt state file is left for the monitor to rebuild rather than overwritten with one entry.
      console.error(`[STATE] ${name}: state write skipped: ${e.message?.slice(0, 80)}`);
    }

    let prev: (typeof prevState)[string] | undefined = prevState[name];
    // Same name, different multisig: the entry was re-pointed after an on-chain handover. Baseline it
    // fresh rather than reporting the new account's config as changes to the old one.
    if (prev && prev.address && prev.address !== address) {
      console.log(`[INIT] ${name}: multisig address changed ${prev.address.slice(0, 8)} -> ${address.slice(0, 8)}, re-baselining`);
      prev = undefined;
    }
    // A tracked multisig is compared with the settings its owner was shown when they added it, so a
    // change made before the first notification is still reported.
    if (!prev && tracked) prev = listTracked().find(m => m.address === address)?.baseline;
    if (!prev) {
      prevState[name] = { address, threshold, memberCount, voterCount, voterKeys, timeLock, configAuthority, memberKeys };
      savePrevState();
      console.log(`[INIT] ${name}: ${threshold}/${memberCount}, timelock=${timeLock}s, configAuth=${configAuthority === 'autonomous' ? 'autonomous' : configAuthority.slice(0, 12) + '...'}`);
      return;
    }

    const now: PrevEntry = { threshold, memberCount, voterCount, voterKeys, timeLock, configAuthority, memberKeys };
    const typedChanges = classifyV4Change(prev, now);
    const severity = overallSeverity(typedChanges);
    const changes = typedChanges.map(c => c.detail);

    if (typedChanges.length > 0) {
      const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);

      // Log one activity entry per typed change so the feed can distinguish
      // timelock / threshold / rotation / external-key events from one another.
      if (!tracked) for (const c of typedChanges) {
        logActivity(name, c.type, c.detail, address);
      }

      const addedSigners = memberKeys.filter((k: string) => !prev.memberKeys.includes(k));
      const removedSigners = prev.memberKeys.filter((k: string) => !memberKeys.includes(k));
      const lookups = [...addedSigners, ...removedSigners];
      if (configAuthority !== 'autonomous') lookups.push(configAuthority);
      const identities = lookups.length > 0 ? await resolveIdentities(lookups) : {};

      const signerLines: string[] = [];
      for (const s of addedSigners) signerLines.push(`  + ${formatAddress(s, identities[s])}`);
      for (const s of removedSigners) signerLines.push(`  − ${formatAddress(s, identities[s])}`);
      const signerBlock = signerLines.length > 0 ? `\nSigners:\n${signerLines.join('\n')}` : '';

      const caLabelled = configAuthority !== 'autonomous' && identities[configAuthority]?.label
        ? formatAddress(configAuthority, identities[configAuthority])
        : null;
      const changesLabelled = caLabelled
        ? changes.map(c => c.startsWith('External admin key on multisig: none') ? `External admin key on multisig: none → ${caLabelled}` : c)
        : changes;

      const safeName = escapeHtml(alertName(name));
      const sevHeader = severity === 'CRITICAL' ? '🔴 <b>CRITICAL</b>' : severity === 'HIGH' ? '🟡 <b>HIGH ALERT</b>' : '📋 <b>MONITOR</b>';
      const alertMsg = `${sevHeader}\n\n<b>${safeName}</b>\n${changesLabelled.join('\n')}${signerBlock}\n📅 ${timestamp} UTC`;
      console.log(`[${severity}] ${name}:`, changes.join(', '));
      const named = Object.fromEntries(lookups.map(k => [k, formatAddress(k, identities[k])]));
      const change = { label: name, address, before: prev, after: now, named, ...(older ? { older } : {}) };
      if (!tracked) {
        await sendTelegram(alertMsg, severity);
        queueMultisigChange(change);
      }

      await sendToSubscribers({
        protocol: name,
        severity,
        type: 'ConfigChange',
        message: alertMsg,
        ...(tracked ? { trackedAddress: address } : {}),
      }, changePost({ ...change, at: new Date() }));
    }

    prevState[name] = { address, threshold, memberCount, voterCount, voterKeys, timeLock, configAuthority, memberKeys };
    savePrevState();
  } catch (e: any) {
    console.error(`[ERROR] ${name}:`, e.message?.slice(0, 60));
  }
}

let lastReVerify = 0;
async function reVerifyAll(conn: Connection, reason: string) {
  const now = Date.now();
  if (now - lastReVerify < 120000) {
    console.log(`[RE-VERIFY] Skipped (${reason}): last run ${Math.round((now - lastReVerify) / 1000)}s ago`);
    return;
  }
  lastReVerify = now;

  const items = [...MULTISIGS, ...trackedItems()];
  await readMultisigs(conn, items, reason);
}

// The part of a ProgramData account that holds the deploy slot and the upgrade key.
const PROGRAM_DATA_HEADER = { offset: 0, length: 45 };

const MULTISIGS = WATCH_LIST.filter(w => w.type !== 'authority');
const trackedItems = () => listTracked().map(m => ({ name: m.label, address: m.address, type: 'v4' as const }));

// Reads the multisigs in batches of 100, the most one call can take, and compares each with its stored settings, in the same queue as
// live notifications and skipping any read older than one already processed.
async function readMultisigs(conn: Connection, all: { name: string; address: string }[], reason: string) {
  for (let i = 0; i < all.length; i += 100) await readMultisigBatch(conn, all.slice(i, i + 100), reason);
}

async function readMultisigBatch(conn: Connection, items: { name: string; address: string }[], reason: string) {
  try {
    const { context, value: infos } = await conn.getMultipleAccountsInfoAndContext(items.map(w => new PublicKey(w.address)), 'confirmed');
    console.log(`[RE-VERIFY] ${reason}: read ${items.length} multisigs in 1 RPC`);
    items.forEach((item, i) => {
      const info = infos[i];
      if (!info) return;
      enqueue(item.address, async () => {
        if (isStaleSlot(item.address, context.slot)) return;
        await processAccount(item.name, item.address, info);
      });
    });
  } catch (e: any) {
    console.error(`[RE-VERIFY] Batch fetch failed: ${e.message?.slice(0, 60)}`);
  }
}

const recentAlerts: Map<string, number> = new Map();
const ALERT_DEDUPE_MS = 60 * 1000;
function suppressAsDuplicate(key: string): boolean {
  const now = Date.now();
  for (const [k, exp] of recentAlerts) if (exp < now) recentAlerts.delete(k);
  if (recentAlerts.has(key)) return true;
  recentAlerts.set(key, now + ALERT_DEDUPE_MS);
  return false;
}

function protocolFamily(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

async function handleAuthorityChange(name: string, address: string) {
  const family = protocolFamily(name);
  if (recentAlerts.has(`protocol-upgrade:${family}`)) {
    console.log(`[DEDUPE] authority alert for ${name} suppressed; program upgrade for ${family} already alerted`);
    return;
  }
  if (suppressAsDuplicate(`auth:${name}`)) {
    console.log(`[DEDUPE] suppressing duplicate authority alert for ${name}`);
    return;
  }
  const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const hour = new Date().getUTCHours();
  logActivity(name, 'AuthorityActivity', `Authority activity at ${hour}:00 UTC`, address);

  const label = await labelAddress(address);

  // Any lamport transfer into an authority account fires its subscription, so "activity" is not
  // evidence of an authority action and anyone can trigger it. Internal threads only, never public.
  if (name.includes('USD1') || name.includes('PYUSD')) {
    const msg = `🔴 <b>CRITICAL: stablecoin authority activity</b>\n\n<b>${name}</b>\nAddress: <code>${label}</code>\n📅 ${timestamp} UTC`;
    console.log(`[CRITICAL] ${name}: stablecoin authority activity (${label})`);
    await sendTelegram(msg, 'CRITICAL');
    return;
  }

  if (hour < 6 || hour > 18) {
    const msg = `🟡 <b>HIGH: Off-hours authority activity</b>\n\n<b>${name}</b>\nAddress: <code>${label}</code>\nActivity at ${hour}:00 UTC\n📅 ${timestamp} UTC`;
    console.log(`[HIGH] ${name}: off-hours authority activity (${label})`);
    await sendTelegram(msg, 'HIGH');
  } else {
    const msg = `📋 <b>${name}</b>\nAddress: <code>${label}</code>\nAuthority activity at ${hour}:00 UTC\n📅 ${timestamp} UTC`;
    console.log(`[MONITOR] ${name}: authority activity at ${hour}:00 UTC (${label})`);
    await sendTelegram(msg, 'MONITOR');
  }
}

const lastUpgradeAuthority: Record<string, string> = {};
const lastDeploySlot: Record<string, number> = {};

function loadProgramState(): boolean {
  try {
    const raw = readJsonStrict<{ authority?: Record<string, string>; deploySlot?: Record<string, number> } | null>(PROGRAM_STATE_FILE, null);
    if (!raw) return false;
    Object.assign(lastUpgradeAuthority, raw.authority || {});
    Object.assign(lastDeploySlot, raw.deploySlot || {});
    console.log(`[PROGRAMS] Loaded baseline for ${Object.keys(lastDeploySlot).length} programs`);
    return true;
  } catch (e: any) {
    console.error('[PROGRAMS] Baseline load failed:', e.message);
    return false;
  }
}

let programStateTimer: NodeJS.Timeout | null = null;
function saveProgramStateSoon() {
  if (programStateTimer) return;
  programStateTimer = setTimeout(() => {
    programStateTimer = null;
    try { writeJsonAtomic(PROGRAM_STATE_FILE, { authority: lastUpgradeAuthority, deploySlot: lastDeploySlot }); }
    catch (e: any) { console.error('[PROGRAMS] Baseline save failed:', e.message); }
  }, 2000);
}

// Notifications can be lost, so every watched program is compared with its stored deploy slot and
// upgrade key after each connect and every 6 hours. Reads 45 bytes per account, 100 per call.
async function recheckPrograms(conn: Connection, watched: { name: string; address: string }[]) {
  for (let i = 0; i < watched.length; i += 100) {
    const batch = watched.slice(i, i + 100);
    try {
      const { context, value: infos } = await conn.getMultipleAccountsInfoAndContext(batch.map(w => new PublicKey(w.address)), { commitment: 'confirmed', dataSlice: PROGRAM_DATA_HEADER });
      for (let k = 0; k < batch.length; k++) {
        const parsed = infos[k] ? readProgramData(infos[k]!.data) : null;
        const prog = PROGRAM_DATA_WATCH.find(p => p.name === batch[k].name);
        if (!parsed || !prog || lastDeploySlot[prog.programId] === undefined) continue;
        if (parsed.deploySlot > lastDeploySlot[prog.programId] || parsed.authority !== lastUpgradeAuthority[prog.programId]) {
          console.log(`[RECHECK] ${prog.name}: changed without a notification`);
          const header = infos[k]!.data;
          enqueue(batch[k].address, async () => {
            if (!isStaleSlot(batch[k].address, context.slot)) await handleProgramUpgrade(prog.name, conn, prog.programId, header);
          });
        }
      }
    } catch (e: any) {
      console.error('[RECHECK] program batch failed:', e.message?.slice(0, 80));
    }
  }
}

// Who holds an upgrade key now, such as "deBridge vault (2 of 3 signers, no timelock)".
async function holderText(key: string, moved = false): Promise<string> {
  if (key === 'IMMUTABLE') return describeHolder({ kind: 'immutable' });
  try { if (adminWatcher) return describeHolder(await adminWatcher.holder(key, moved)); } catch { /* named by its address below */ }
  return describeHolder({ kind: 'untracked', address: key, scope: 'unchecked' });
}

// `programData` is the start of the ProgramData account when the caller already has it. Reading it again
// could reach a node that has not seen the change yet, and the upgrade would then be missed.
async function handleProgramUpgrade(name: string, conn: Connection, programId: string, programData?: Buffer) {
  try {
    if (!programData) {
      const info = await conn.getAccountInfo(new PublicKey(programId));
      if (!info || !info.executable) return;
      const pdKey = new PublicKey(info.data.slice(4, 36));
      const pdInfo = await conn.getAccountInfo(pdKey, { commitment: 'confirmed', dataSlice: PROGRAM_DATA_HEADER });
      if (!pdInfo) return;
      programData = pdInfo.data;
    }
    const parsed = readProgramData(programData);
    if (!parsed) {
      console.log(`[SKIP] ${name}: ProgramData for ${programId.slice(0, 12)} did not parse`);
      return;
    }
    const authAddr = parsed.authority;

    const progEntry = PROGRAM_DATA_WATCH.find(p => p.programId === programId);
    const role: ProgramRole = progEntry?.role ?? 'peripheral';

    const prevAuth = lastUpgradeAuthority[programId];
    lastUpgradeAuthority[programId] = authAddr;

    // A notification fires on any write to the account; decideProgramEvent uses the deploy slot to tell an
    // upgrade apart (see detectors/program-upgrade.ts).
    const deploySlot = parsed.deploySlot;
    const prevSlot = lastDeploySlot[programId];
    lastDeploySlot[programId] = deploySlot;
    saveProgramStateSoon();
    // Block time of the deploy: used for the "deployed in the last 30 minutes" fallback when there is no
    // baseline, and as the event time so a change found after a restart is reported when it happened.
    let deployTime: number | null = null;
    try { deployTime = await conn.getBlockTime(deploySlot); } catch {}
    const { isAuthorityChange, isRealUpgrade } = decideProgramEvent({
      prevAuthority: prevAuth, authority: authAddr, prevDeploySlot: prevSlot, deploySlot, deployTime, nowSec: Date.now() / 1000,
    });
    if (!isRealUpgrade && !isAuthorityChange) {
      console.log(`[SKIP] ${name}: ProgramData write but deploy slot ${deploySlot} did not advance and is not recent - not an upgrade`);
      return;
    }

    // Dedupe only once the event is confirmed, so a non-upgrade write (rent top-up, ExtendProgram)
    // cannot use up the dedupe window and suppress the real upgrade that follows it.
    const dedupeKey = isAuthorityChange ? `prog-auth:${programId}:${authAddr}` : `prog:${programId}:${deploySlot}`;
    if (suppressAsDuplicate(dedupeKey)) {
      console.log(`[DEDUPE] suppressing duplicate program alert for ${name} (${programId.slice(0, 12)})`);
      return;
    }
    const eventDate = !isAuthorityChange && deployTime ? new Date(deployTime * 1000) : new Date();
    const timestamp = eventDate.toISOString().replace('T', ' ').slice(0, 19);
    const hour = eventDate.getUTCHours();
    const kind = isAuthorityChange ? 'AuthorityChange' : 'ProgramUpgrade';
    const family = protocolFamily(name), held = heldSay(programId, programAmounts());
    const worth = held ? null : worthSay(family, await totalValue(family));
    const holder = await holderText(authAddr, isAuthorityChange), before = isAuthorityChange && prevAuth ? await holderText(prevAuth) : null;
    logActivity(name, kind, isAuthorityChange
      ? `Who can upgrade it: ${before ?? 'unknown'} → ${holder}`
      : `Program code updated at ${hour}:00 UTC (program ${programId.slice(0, 12)}...)`, undefined, eventDate.toISOString());

    recentAlerts.set(`protocol-upgrade:${protocolFamily(name)}`, Date.now() + ALERT_DEDUPE_MS);
    // Only the message is held back for a batch. The record above is always written.
    if (role === 'peripheral' && !isAuthorityChange) {
      const familyKey = `peripheral-batch:${protocolFamily(name)}`;
      if (recentAlerts.has(familyKey)) {
        console.log(`[DEDUPE] peripheral upgrade for ${name} suppressed; ${protocolFamily(name)} batch already alerted within 5min`);
        return;
      }
      recentAlerts.set(familyKey, Date.now() + 5 * 60 * 1000);
    }

    const authLabel = authAddr === 'IMMUTABLE' ? escapeHtml(authorityText(authAddr)) : await labelAddress(authAddr);
    const prevAuthLabel = prevAuth && prevAuth !== 'IMMUTABLE' ? await labelAddress(prevAuth) : prevAuth === 'IMMUTABLE' ? escapeHtml(authorityText(prevAuth)) : 'unknown';

    const { severity, header } = classifyProgramSeverity({ name, role, isAuthorityChange, hourUtc: hour });

    const authLine = isAuthorityChange
      ? `Who can upgrade it now: ${escapeHtml(holder)} <code>${authLabel}</code>\nBefore: ${escapeHtml(before ?? 'unknown')} <code>${prevAuthLabel}</code>`
      : `Who can upgrade it: ${escapeHtml(holder)} <code>${authLabel}</code>`;
    const msg = `${header}\n\n<b>${escapeHtml(alertName(name))}</b>\nProgram: <code>${programId.slice(0, 12)}...</code>\n${authLine}\n${escapeHtml(held ? `This program ${held}` : worth ?? 'solgov has not counted what this program holds')}\n📅 ${timestamp} UTC`;
    console.log(`[${severity}] ${name}: ${isAuthorityChange ? 'auth change' : 'upgrade'} role=${role} (${authLabel})`);

    await sendTelegram(msg, severity);
    // A key that moved goes to the channel and to followers together with any other program that moved with it.
    if (isAuthorityChange) {
      queueKeyMove({
        protocol: family, to: authAddr, holder, from: before, severity,
        programs: [{ id: programId, name: name === family ? null : name.slice(family.length).trim().replace(/^\((.*)\)$/, '$1'), held }], worth,
        already: PROGRAM_DATA_WATCH.filter(p => p.programId !== programId && protocolFamily(p.name) === family && lastUpgradeAuthority[p.programId] === authAddr).length,
      }, eventDate);
    }
    await sendToSubscribers({
      protocol: name,
      severity,
      type: isAuthorityChange ? 'AuthorityChange' : 'ProgramUpgrade',
      message: msg,
      programId,
      authority: authAddr,
    }, isAuthorityChange ? null : programPost({ label: name, programId, holder, held, worth, at: eventDate }));
    if (severity === 'CRITICAL') {
      await lookAndPost({ protocol: name, type: isAuthorityChange ? 'AuthorityChange' : 'ProgramUpgrade', programId, authority: authAddr, at: eventDate });
    }
  } catch (e: any) {
    console.error(`[UPGRADE ERROR] ${name}:`, e.message?.slice(0, 40));
  }
}

// Admin Watch (see admin-watch.ts): admin key fields inside protocol state accounts.
let adminWatcher: AdminWatcher | null = null;

async function dispatchAdminAlert(a: AdminAlert) {
  const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const safeName = escapeHtml(alertName(a.target.protocol));
  const detail = escapeHtml(a.detail);
  const link = a.txLink ? `\n${a.txLink}` : '';
  const sevHeader = a.severity === 'CRITICAL' ? '🔴 <b>CRITICAL: Protocol admin key changed</b>'
    : a.type === 'AdminHandoverProposed' ? '🟠 <b>HIGH: Protocol admin handover proposed</b>'
    : a.severity === 'HIGH' ? '🟠 <b>HIGH: Protocol admin key changed</b>' : '📋 <b>MONITOR</b>';
  const msg = `${sevHeader}\n\n<b>${safeName}</b>\n${detail}\nAccount: <code>${a.target.account.slice(0, 12)}...</code>${link}\n📅 ${timestamp} UTC`;
  console.log(`[${a.severity}] ${a.target.name}: ${a.type} ${a.field}`);
  logActivity(a.target.protocol, a.type, a.detail, a.target.account);
  await sendTelegram(msg, a.severity);
  const can = keyNote(a.detail);
  const post = notePost({ label: a.target.protocol, sub: 'Settings key', say: adminSay(a.detail, a.target.protocol), ...(can ? { lines: ['', escapeHtml(can.charAt(0).toUpperCase() + can.slice(1))] } : {}), at: new Date(), ...(a.txLink ? { link: { text: 'Transaction on Solscan', url: a.txLink } } : {}) });
  if (a.public) await broadcast(post);
  await sendToSubscribers({ protocol: a.target.protocol, severity: a.severity, type: 'AuthorityChange', message: msg }, post);
}

async function handleAdminNotification(account: string, value: any) {
  if (!adminWatcher) return;
  const t = adminWatcher.targets.find(x => x.account === account);
  const raw = Array.isArray(value?.data) ? value.data[0] : null;
  if (!t || typeof raw !== 'string') return;
  const fields = adminWatcher.read(t, String(value.owner), Buffer.from(raw, 'base64'));
  if (!fields) { console.log(`[ADMIN] ${t.name}: notification failed owner/discriminator check; skipped`); return; }
  const alerts = await adminWatcher.observe(t, fields);
  for (const a of alerts) await dispatchAdminAlert(a);
  if (alerts.length) await adminWatcher.writeSnapshot();
}

async function readHourlyAdmin(conn: Connection) {
  const targets = adminWatcher?.targets.filter(t => t.hourly) ?? [];
  if (!targets.length) return;
  try {
    const { context, value } = await conn.getMultipleAccountsInfoAndContext(targets.map(t => new PublicKey(t.account)), 'confirmed');
    targets.forEach((t, i) => {
      const info = value[i];
      if (info) enqueue(t.account, async () => {
        if (!isStaleSlot(t.account, context.slot)) await handleAdminNotification(t.account, { owner: info.owner.toBase58(), data: [info.data.toString('base64'), 'base64'] });
      });
    });
  } catch (e: any) {
    console.error(`[ADMIN] hourly read failed: ${e.message?.slice(0, 80)}`);
  }
}

// Reads every admin account again, so a change missed while the socket was down is reported, and stamps
// the public snapshot with the time of this read.
let lastAdminRead = 0;
async function recheckAdmin(conn: Connection, reason: string) {
  const w = adminWatcher;
  if (!w || !w.targets.length || Date.now() - lastAdminRead < 120000) return;
  lastAdminRead = Date.now();
  try {
    const { context, value: infos } = await conn.getMultipleAccountsInfoAndContext(w.targets.map(t => new PublicKey(t.account)), 'confirmed');
    let read = 0;
    w.targets.forEach((t, i) => {
      const info = infos[i];
      if (!info) return;
      read++;
      enqueue(t.account, async () => {
        if (!isStaleSlot(t.account, context.slot)) await handleAdminNotification(t.account, { owner: info.owner.toBase58(), data: [info.data.toString('base64'), 'base64'] });
      });
    });
    await Promise.all(w.targets.map(t => queueByAddress.get(t.account)));
    // An incomplete read leaves the old time in place, and the health check then shows it as stale.
    if (read === w.targets.length) await w.writeSnapshot();
    console.log(`[ADMIN] ${reason}: read ${read} of ${w.targets.length} admin accounts`);
  } catch (e: any) {
    console.error(`[ADMIN] ${reason}: re-read failed: ${e.message?.slice(0, 80)}`);
  }
}

// Subscriptions are charged by the data they deliver, and a ProgramData account holds the whole program.
function subscribeParams(address: string, type: string) {
  const slice = type === 'program-upgrade' ? { dataSlice: PROGRAM_DATA_HEADER } : {};
  return [address, { encoding: 'base64', commitment: 'confirmed', ...slice }];
}

// The health check reads this file, so a listener that stops or can't stay connected shows up there.
let lastNoted = 0;
function noteConnected() {
  if (Date.now() - lastNoted < 60000) return;
  lastNoted = Date.now();
  try { writeJsonAtomic(LISTENER_STATUS_FILE, { connectedAt: new Date().toISOString() }); }
  catch (e: any) { console.error(`[WS] status file not written: ${e.message?.slice(0, 80)}`); }
}

// Set while a socket is open: starts and stops watching tracked multisigs without reconnecting.
let syncTracked: (() => void) | null = null;

function connectWebSocket(conn: Connection, programDataWatch: { name: string; address: string }[] = []) {
  const wsUrl = process.env.HELIUS_RPC_URL?.replace('https://', 'wss://') || '';
  if (!wsUrl) {
    console.error('No HELIUS_RPC_URL set');
    process.exit(1);
  }

  console.log(`[WS] Connecting to ${wsUrl.slice(0, 40)}...`);
  const ws = new WebSocket(wsUrl);

  const pendingByReqId = new Map<number, { name: string; address: string; type: string }>();
  const itemBySubId = new Map<number, { name: string; address: string; type: string }>();
  let subId = 0;

  ws.on('open', () => {
    // Tracked names are namespaced ("Tracked: ..."), which processV4State keeps out of the public channel.
    const userTracked = trackedItems();
    const allAccounts = [...WATCH_LIST, ...userTracked];
    console.log(`[WS] Connected. Subscribing to ${WATCH_LIST.length} curated + ${userTracked.length} user-tracked accounts...`);

    for (const item of allAccounts) {
      subId++;
      pendingByReqId.set(subId, item);
      ws.send(JSON.stringify({
        jsonrpc: '2.0',
        id: subId,
        method: 'accountSubscribe',
        params: [
          item.address,
          { encoding: 'base64', commitment: 'confirmed' },
        ],
      }));
    }

    for (const pd of programDataWatch) {
      subId++;
      pendingByReqId.set(subId, { name: pd.name + ' (upgrade)', address: pd.address, type: 'program-upgrade' });
      ws.send(JSON.stringify({
        jsonrpc: '2.0',
        id: subId,
        method: 'accountSubscribe',
        params: subscribeParams(pd.address, 'program-upgrade'),
      }));
    }

    for (const t of adminWatcher?.targets || []) {
      if (t.hourly) continue;
      subId++;
      pendingByReqId.set(subId, { name: t.name, address: t.account, type: 'admin-state' });
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: subId, method: 'accountSubscribe', params: [t.account, { encoding: 'base64', commitment: 'confirmed' }] }));
    }

    const watching = new Map(userTracked.map(m => [m.address, m]));
    syncTracked = () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const wanted = new Map(trackedItems().map(m => [m.address, m]));
      const added = [...wanted.values()].filter(m => !watching.has(m.address));
      for (const m of added) {
        watching.set(m.address, m);
        subId++;
        pendingByReqId.set(subId, m);
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: subId, method: 'accountSubscribe', params: [m.address, { encoding: 'base64', commitment: 'confirmed' }] }));
      }
      for (const m of [...watching.values()].filter(x => !wanted.has(x.address))) {
        watching.delete(m.address);
        delete prevState[m.name];
        for (const [server, item] of itemBySubId) if (item.name === m.name) {
          itemBySubId.delete(server);
          subId++;
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: subId, method: 'accountUnsubscribe', params: [server] }));
        }
      }
      savePrevState();
      if (added.length) void readMultisigs(conn, added, 'newly tracked');
    };

    console.log(`[WS] ${allAccounts.length + programDataWatch.length + (adminWatcher?.targets.length || 0)} subscriptions sent`);
    reconnectDelayMs = 5000;
    setTimeout(() => { void reVerifyAll(conn, 'ws-reconnect'); void recheckPrograms(conn, programDataWatch); void recheckAdmin(conn, 'ws-reconnect'); }, 3000);
  });

  ws.on('message', async (data) => {
    try {
      const msg = JSON.parse(data.toString());

      if (msg.id && msg.result !== undefined) {
        const item = pendingByReqId.get(msg.id);
        if (item && typeof msg.result === 'number') {
          itemBySubId.set(msg.result, item);
          pendingByReqId.delete(msg.id);
        }
        return;
      }
      if (msg.id && msg.error) {
        // A rejected subscription would otherwise leave that account unwatched until the next reconnect.
        const item = pendingByReqId.get(msg.id);
        pendingByReqId.delete(msg.id);
        console.error(`[WS] Subscribe failed for ${item?.name || msg.id}: ${JSON.stringify(msg.error).slice(0, 120)}`);
        if (item) setTimeout(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          subId++;
          pendingByReqId.set(subId, item);
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: subId, method: 'accountSubscribe', params: subscribeParams(item.address, item.type) }));
        }, 5000);
        return;
      }

      if (msg.method === 'accountNotification') {
        const serverSubId: number | undefined = msg.params?.subscription;
        const changedItem = typeof serverSubId === 'number' ? itemBySubId.get(serverSubId) : undefined;

        if (!changedItem) {
          console.log(`[WS] Account change on unknown subscription ${serverSubId}`);
          return;
        }

        const notifSlot: number | undefined = msg.params?.result?.context?.slot;
        const notifValue = msg.params?.result?.value;
        if (changedItem.type === 'v4') {
          enqueue(changedItem.address, () => handleV4Notification(changedItem.name, changedItem.address, conn, notifValue, notifSlot));
        } else if (changedItem.type === 'v3' || changedItem.type === 'serum') {
          logActivity(changedItem.name, 'VaultTx', 'Account data changed', changedItem.address);
          noteOlderChange(changedItem.name, changedItem.address, notifValue, notifSlot);
        } else if (changedItem.type === 'authority') {
          await handleAuthorityChange(changedItem.name, changedItem.address);
        } else if (changedItem.type === 'admin-state') {
          if (!isStaleSlot(changedItem.address, notifSlot)) enqueue(changedItem.address, () => handleAdminNotification(changedItem.address, notifValue));
        } else if (changedItem.type === 'program-upgrade') {
          const progName = changedItem.name.replace(' (upgrade)', '');
          const prog = PROGRAM_DATA_WATCH.find(p => p.name === progName);
          if (prog && !isStaleSlot(changedItem.address, notifSlot)) {
            const raw = Array.isArray(notifValue?.data) ? notifValue.data[0] : null;
            const header = typeof raw === 'string' ? Buffer.from(raw, 'base64') : undefined;
            // The wait gives the time of the upgrade's block a moment to become available.
            enqueue(changedItem.address, async () => { await sleep(1000); await handleProgramUpgrade(progName, conn, prog.programId, header); });
          }
        }
      }
    } catch (e: any) {
      console.error('[WS] message handling error:', e?.message?.slice(0, 120));
    }
  });

  ws.on('close', () => {
    const delay = reconnectDelayMs;
    console.log(`[WS] Connection closed. Reconnecting in ${Math.round(delay / 1000)}s...`);
    reconnectDelayMs = Math.min(reconnectDelayMs * 2, 60000);
    setTimeout(() => connectWebSocket(conn, programDataWatch), delay);
  });

  ws.on('error', (err) => {
    console.error('[WS] Error:', err.message);
  });

  // A half-open socket never fires 'close', so monitoring would stop silently. Terminate when pongs
  // stop arriving; the close handler then reconnects and resubscribes.
  let lastPong = Date.now();
  ws.on('pong', () => { lastPong = Date.now(); noteConnected(); });
  const heartbeat = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) {
      clearInterval(heartbeat);
      return;
    }
    if (Date.now() - lastPong > 90000) {
      console.error('[WS] No pong for 90s, terminating socket');
      clearInterval(heartbeat);
      ws.terminate();
      return;
    }
    ws.ping();
  }, 30000);
}

process.on('unhandledRejection', (reason: any) => {
  const msg = reason?.message || String(reason);
  console.error(`[UNHANDLED-REJECTION] ${String(msg).slice(0, 200)}`);
});
process.on('uncaughtException', (err: any) => {
  const msg = err?.message || String(err);
  console.error(`[UNCAUGHT-EXCEPTION] ${String(msg).slice(0, 200)}`);
});

async function main() {
  console.log('=== SolGov Real-Time Listener ===');
  console.log(`Watching ${WATCH_LIST.length} accounts`);
  console.log(`Date: ${new Date().toISOString()}`);
  console.log('');

  const conn = new Connection(process.env.HELIUS_RPC_URL || '', 'confirmed');

  loadPrevState();
  resumeWaiting();
  resumeKeyMoves();

  console.log('Loading initial state (batched)...');
  try {
    const infos: Awaited<ReturnType<Connection['getMultipleAccountsInfo']>> = [];
    for (let i = 0; i < MULTISIGS.length; i += 100) infos.push(...await conn.getMultipleAccountsInfo(MULTISIGS.slice(i, i + 100).map(w => new PublicKey(w.address)), 'confirmed'));
    for (let i = 0; i < MULTISIGS.length; i++) {
      const info = infos[i];
      if (!info) {
        console.error(`  ${MULTISIGS[i].name}: account not found`);
        continue;
      }
      try {
        await processAccount(MULTISIGS[i].name, MULTISIGS[i].address, info);
      } catch (e: any) {
        console.error(`  ${MULTISIGS[i].name}: ${e.message?.slice(0, 40)}`);
      }
    }
    lastReVerify = Date.now();
    await readMultisigs(conn, trackedItems(), 'start-up');
  } catch (e: any) {
    console.error('Initial state batch fetch failed:', e.message?.slice(0, 60));
  }
  savePrevState();

  // Made before the programs are compared, because naming who holds an upgrade key goes through it.
  try { adminWatcher = new AdminWatcher(conn); } catch (e: any) { console.error('[ADMIN] not ready:', e.message); }

  console.log('\nResolving program data accounts...');
  const hadBaseline = loadProgramState();
  const programDataWatch: { name: string; address: string }[] = [];
  const changedWhileDown: { name: string; programId: string }[] = [];
  const valid = PROGRAM_DATA_WATCH.filter(p => { try { new PublicKey(p.programId); return true; } catch { console.error(`[INIT] invalid program id for ${p.name}`); return false; } });
  for (let i = 0; i < valid.length; i += 100) {
    const batch = valid.slice(i, i + 100);
    let progInfos: any[] = [];
    let pdInfos: any[] = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        progInfos = await conn.getMultipleAccountsInfo(batch.map(p => new PublicKey(p.programId)));
        const pdKeys = progInfos.map(info => info && info.executable && info.data.length >= 36 ? new PublicKey(info.data.slice(4, 36)) : null);
        const present = pdKeys.filter((k): k is PublicKey => !!k);
        const fetched = present.length ? await conn.getMultipleAccountsInfo(present, { commitment: 'confirmed', dataSlice: PROGRAM_DATA_HEADER }) : [];
        let j = 0;
        pdInfos = pdKeys.map(k => (k ? { key: k, info: fetched[j++] } : null));
        break;
      } catch (e: any) {
        console.error(`[INIT] ProgramData batch ${i / 100 + 1} attempt ${attempt} failed: ${e.message?.slice(0, 80)}`);
        await sleep(2000 * attempt);
      }
    }
    batch.forEach((prog, k) => {
      const pd = pdInfos[k];
      if (!pd) { console.error(`[INIT] ${prog.name}: program account not resolved, not watched this session`); return; }
      programDataWatch.push({ name: prog.name, address: pd.key.toBase58() });
      const parsed = pd.info ? readProgramData(pd.info.data) : null;
      if (!parsed) return;
      const known = lastDeploySlot[prog.programId] !== undefined;
      if (hadBaseline && known && (lastDeploySlot[prog.programId] !== parsed.deploySlot || lastUpgradeAuthority[prog.programId] !== parsed.authority)) {
        changedWhileDown.push({ name: prog.name, programId: prog.programId });
        return; // keep the stored baseline so handleProgramUpgrade sees the difference
      }
      lastDeploySlot[prog.programId] = parsed.deploySlot;
      lastUpgradeAuthority[prog.programId] = parsed.authority;
    });
    await sleep(300);
  }
  saveProgramStateSoon();
  if (changedWhileDown.length) {
    console.log(`[INIT] ${changedWhileDown.length} program(s) changed while the listener was down; checking each`);
    for (const c of changedWhileDown) { await handleProgramUpgrade(c.name, conn, c.programId); await sleep(500); }
  }

  try {
    adminWatcher ??= new AdminWatcher(conn);
    console.log(`[ADMIN] Watching ${adminWatcher.targets.length} protocol admin account(s)`);
    const changedWhileDownAdmin = await adminWatcher.initialRead();
    for (const a of changedWhileDownAdmin) await dispatchAdminAlert(a);
    await adminWatcher.writeSnapshot();
    lastAdminRead = Date.now();
  } catch (e: any) {
    console.error('[ADMIN] init failed; Admin Watch off this session:', e.message);
    adminWatcher = null;
  }

  console.log(`\nStarting WebSocket listener (${WATCH_LIST.length} accounts + ${programDataWatch.length} program data + ${adminWatcher?.targets.length || 0} admin accounts)...\n`);
  connectWebSocket(conn, programDataWatch);
  setInterval(() => { void reVerifyAll(conn, 'every 6h'); void recheckPrograms(conn, programDataWatch); void recheckAdmin(conn, 'every 6h'); }, 6 * 3600_000);
  setInterval(() => { void readHourlyAdmin(conn); }, 3600_000);

  try {
    const { watchRegistry } = require('./user-tracked-multisigs');
    watchRegistry(() => syncTracked?.());
  } catch (e: any) {
    console.warn('[USER-TRACKED] watchRegistry not available:', e?.message);
  }
}

main().catch(console.error);
