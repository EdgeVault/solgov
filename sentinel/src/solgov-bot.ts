// Telegram bot with severity-filtered subscriptions, /check lookups, and LLM triage on critical alerts.

import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { exec } from 'child_process';
import {
  upsertSubscription,
  addProtocolsToSubscription,
  removeProtocolFromSubscription,
  getSubscription,
  deleteSubscription,
  Severity,
  EventType,
} from './subscriptions';
import { readActivityLog } from './activity-log';
import { resolveName, findNonceInstruction } from './llm-tools';
import { follows } from './utils/protocol-names';
import { addTracked, verifySquadsMultisig, releaseUnfollowed, isTrackedName, MAX_PER_SUBMITTER } from './user-tracked-multisigs';
import { currentRows } from './utils/live-rows';
import { followableName } from './utils/followable';
import { Connection } from '@solana/web3.js';
import { escapeHtml, splitTelegramHtml } from './utils/telegram-html';
import { pendingText, verifiedText, adminText, recentText, healthText, executableProposalCount, timelockShort } from './bot-lookups';
import { eventLabel, threatLabel, authorityText } from './utils/event-labels';
import { alertName } from './utils/display-names';

const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN!;
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID!;
const STATE_FILE = path.join(__dirname, '..', 'data', 'monitor-state.json');

const ADMIN_IDS: Set<number> = new Set(
  (process.env.SOLGOV_BOT_ADMIN_IDS || '').split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n))
);
function isAdmin(userId: number): boolean { return ADMIN_IDS.has(userId); }

let lastOffset = 0;
let scanning = false;

let botUsername: string | null = null;

async function fetchBotUsername(): Promise<void> {
  try {
    const resp = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/getMe`);
    const data = await resp.json() as any;
    if (data?.ok && data.result?.username) {
      botUsername = data.result.username;
      console.log(`[BOT] Resolved username: @${botUsername}`);
    } else {
      console.warn('[BOT] getMe did not return a username; deep links will fall back to plain text');
    }
  } catch (e: any) {
    console.warn('[BOT] getMe failed:', e?.message);
  }
}

function dmOnlyMessage(action: string, humanLabel: string): string {
  const base = `Subscriptions are per-user and DM-only. ${humanLabel} there instead of this group.`;
  if (!botUsername) return base;
  const url = `https://t.me/${botUsername}?start=${encodeURIComponent(action)}`;
  return `${base}\n\n<a href="${url}">👉 Open a chat with me</a> (taps straight through).`;
}

let drySink: ((m: { text: string; chatId?: number | string; threadId?: number; replyMarkup?: any }) => void) | null = null;

export function setDryRunSink(fn: typeof drySink) { drySink = fn; }

async function sendMessage(text: string, chatIdOverride?: number | string, threadId?: number, replyMarkup?: any): Promise<{ messageId: number; chatId: number | string } | null> {
  if (drySink || process.env.SOLGOV_BOT_DRY_RUN === '1') {
    const entry = { text, chatId: chatIdOverride, threadId, replyMarkup };
    if (drySink) drySink(entry);
    else console.log('[DRY]', JSON.stringify(entry).slice(0, 400));
    return null;
  }
  const chatId = chatIdOverride ?? TG_CHAT_ID;
  if (chatId === undefined || chatId === null || chatId === '') {
    const stack = new Error('sendMessage with no chat_id').stack?.split('\n').slice(1, 5).join(' | ');
    console.error(`[BOT] sendMessage skipped: chat_id resolved to ${JSON.stringify(chatId)}, TG_CHAT_ID=${JSON.stringify(TG_CHAT_ID)}. Text=${text.slice(0, 80)}. Stack: ${stack}`);
    return null;
  }
  const body: any = { chat_id: chatId, text, parse_mode: 'HTML' };
  if (threadId !== undefined) body.message_thread_id = threadId;
  if (replyMarkup) body.reply_markup = replyMarkup;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const resp = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text();
      console.error(`[BOT] sendMessage failed: ${resp.status} chat=${body.chat_id} thread=${body.message_thread_id || 'default'} body=${errText.slice(0, 200)}`);
      return null;
    }
    const data = await resp.json() as { result?: { message_id?: number } };
    const messageId = data?.result?.message_id;
    return typeof messageId === 'number' ? { messageId, chatId } : null;
  } catch (e: any) {
    console.error('[BOT] sendMessage exception:', e.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Sends text that may exceed Telegram's 4096-char limit as several messages, split on line
// boundaries. The reply markup, if any, goes on the last part.
async function sendLongMessage(text: string, chatIdOverride?: number | string, threadId?: number, replyMarkup?: any): Promise<void> {
  const parts = splitTelegramHtml(text);
  for (let i = 0; i < parts.length; i++) {
    await sendMessage(parts[i], chatIdOverride, threadId, i === parts.length - 1 ? replyMarkup : undefined);
  }
}

async function editMessage(chatId: number | string, messageId: number, text: string, replyMarkup?: any): Promise<void> {
  if (drySink || process.env.SOLGOV_BOT_DRY_RUN === '1') {
    const entry = { edit: true, messageId, chatId, text, replyMarkup };
    if (drySink) drySink(entry);
    return;
  }
  const body: any = { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML' };
  if (replyMarkup) body.reply_markup = replyMarkup;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const resp = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text();
      console.error(`[BOT] editMessage failed: ${resp.status} body=${errText.slice(0, 200)}`);
    }
  } catch (e: any) {
    console.error('[BOT] editMessage exception:', e.message);
  } finally {
    clearTimeout(timer);
  }
}

async function answerCallbackQuery(callbackQueryId: string) {
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: callbackQueryId }),
    });
  } catch {}
}

// House style (shared with the VAULTAGE bot): HTML only, one bold header with at most one emoji,
// "label · value" lines, short plain copy, and stateless callback data so old buttons keep working.
const SITE_URL = 'https://solgov.xyz';
type Button = { text: string; callback_data?: string; url?: string };
const MENU_BUTTON: Button = { text: '‹ Menu', callback_data: 'cmd:main_menu' };
const SITE_BUTTON: Button = { text: '🌐 Open solgov.xyz', url: SITE_URL };

function mainMenuKeyboard(userId: number) {
  const rows: Button[][] = [
    [
      { text: '🔎 Look up a protocol', callback_data: 'cmd:check_prompt' },
      { text: '🔔 Get alerts', callback_data: 'cmd:subscribe_prompt' },
    ],
    [
      { text: '📋 What changed today', callback_data: 'cmd:recent' },
      { text: '📂 My alerts', callback_data: 'cmd:mysubs' },
    ],
    [SITE_BUTTON, { text: '❓ Help', callback_data: 'cmd:help_full' }],
  ];
  if (isAdmin(userId)) rows.push([{ text: '🛠 Admin tools', callback_data: 'cmd:admin_menu' }]);
  return { inline_keyboard: rows };
}

function adminMenuKeyboard() {
  const rows: Button[][] = [
    [
      { text: '🔍 Full scan', callback_data: 'cmd:scan' },
      { text: '🏆 Tier 1 scan', callback_data: 'cmd:tier1' },
    ],
    [
      { text: '🔬 Deep scan', callback_data: 'cmd:deep' },
      { text: '🎯 Nonce check', callback_data: 'cmd:nonce_prompt' },
    ],
    [
      { text: '📊 Status', callback_data: 'cmd:status' },
      { text: '📋 Report', callback_data: 'cmd:report_prompt' },
    ],
    [MENU_BUTTON],
  ];
  return { inline_keyboard: rows };
}

function backKeyboard(extra: Button[] = []) {
  return { inline_keyboard: [[...extra, MENU_BUTTON]] };
}

function welcomeText(): string {
  return `🟢 <b>solgov</b>\n` +
    `Who can change Solana DeFi protocols, read straight from the chain.\n\n` +
    `Look one up, or get a message when something changes in one you use.`;
}

function helpText(): string {
  return `❓ <b>How to use solgov</b>\n\n` +
    `Look up a protocol · /check kamino\n` +
    `What's waiting to go live · /pending kamino\n` +
    `Who holds the admin keys · /admin kamino\n` +
    `Verified code · /verified kamino\n` +
    `What changed recently · /recent or /recent 7d\n` +
    `A short briefing · /report kamino 7d\n` +
    `Overall numbers · /status\n\n` +
    `<b>Alerts</b> (in a private chat with the bot)\n` +
    `Get alerts for a protocol · /subscribe kamino\n` +
    `Stop them · /unsubscribe kamino\n` +
    `See yours · /mysubs\n` +
    `Choose which alerts · /filters\n` +
    `Watch any Squads V4 multisig · /track address\n` +
    `Stop watching it · /untrack address\n\n` +
    `Everything here is read on-chain. None of it is a rating or advice.`;
}

// Alert levels in plain words. The levels themselves (CRITICAL, HIGH, MONITOR) are unchanged.
function alertsLabel(sevs: string[]): string {
  if (!sevs || sevs.length === 0) return 'everything';
  const s = new Set(sevs);
  if (s.size === 1 && s.has('CRITICAL')) return 'critical only';
  if (s.size === 2 && s.has('CRITICAL') && s.has('HIGH')) return 'critical and high';
  return sevs.map(x => x.toLowerCase()).join(', ');
}

function subscriptionText(sub: { protocols: string[]; severities: string[]; types: string[]; createdAt: string }): string {
  const kinds = sub.types.includes('*') ? 'all kinds' : sub.types.map(t => eventLabel(t).toLowerCase()).join(', ');
  return `📂 <b>Your alerts</b>\n` +
    `Following · ${sub.protocols.map((p: string) => escapeHtml(alertName(p))).join(', ') || 'nothing yet'}\n` +
    `Which alerts · ${alertsLabel(sub.severities)}\n` +
    `Kinds · ${escapeHtml(kinds)}\n` +
    `Since · ${sub.createdAt.slice(0, 10)}`;
}

function subscriptionKeyboard() {
  return { inline_keyboard: [
    [{ text: '⚙️ Choose which alerts', callback_data: 'cmd:filters_help' }, { text: '🚫 Stop one', callback_data: 'cmd:unsubscribe_prompt' }],
    [MENU_BUTTON],
  ] };
}

function filtersKeyboard() {
  return { inline_keyboard: [
    [{ text: 'Critical only', callback_data: 'flt:c' }, { text: 'Critical + high', callback_data: 'flt:ch' }],
    [{ text: 'Everything', callback_data: 'flt:all' }],
    [MENU_BUTTON],
  ] };
}

type PendingAction = 'report' | 'subscribe' | 'check' | 'nonce' | 'unsubscribe';
const pendingActions: Map<number, { action: PendingAction; createdAt: number }> = new Map();
const PENDING_ACTION_TTL_MS = 5 * 60 * 1000;

// Returns null when the poll failed (network error or a Telegram error such as 409 when a second bot
// instance is polling), so the loop can back off instead of retrying immediately.
async function getUpdates(): Promise<any[] | null> {
  try {
    const allowed = encodeURIComponent(JSON.stringify(['message', 'callback_query']));
    const resp = await fetch(
      `https://api.telegram.org/bot${TG_TOKEN}/getUpdates?offset=${lastOffset}&timeout=30&allowed_updates=${allowed}`
    );
    const data = await resp.json() as any;
    if (!data.ok) {
      console.error(`[BOT] getUpdates failed: ${resp.status} ${String(data.description || '').slice(0, 120)}`);
      return null;
    }
    if (data.result.length > 0) {
      lastOffset = data.result[data.result.length - 1].update_id + 1;
    }
    return data.result;
  } catch (e: any) {
    console.error('[BOT] getUpdates error:', e?.message?.slice(0, 120));
    return null;
  }
}

function runScan(mode: string): Promise<string> {
  return new Promise((resolve) => {
    exec(
      `node -r ts-node/register/transpile-only src/solgov-monitor.ts ${mode}`,
      { cwd: path.join(__dirname, '..'), timeout: 300000 },
      (error, stdout, stderr) => {
        if (error) {
          resolve(`Scan error: ${escapeHtml(error.message.slice(0, 100))}`);
        } else {
          const lines = stdout.split('\n');
          const hasChanges = lines.some((l) => l.includes('changes'));
          resolve(hasChanges ? 'Scan complete. See alert above for details.' : 'Scan complete.');
        }
      }
    );
  });
}

const STATUS_NAME_MAP: Record<string, string> = {
  'Pumpfun': 'Pumpfun + PumpSwap',
  'Huma': 'Huma Finance',
  'Onre Finance (treasury)': 'Onre Finance',
  'Drift (interim recovery)': 'Drift',
  'Voltr (former 3/5)': 'Voltr',
  'Jito (program upgrade)': 'Jito',
  'deBridge (governance multisig)': 'deBridge',
  'Raydium (treasury)': 'Raydium',
};

function getStatus(): string {
  try {
    if (!fs.existsSync(STATE_FILE)) return 'No scan data yet. Run /scan first.';
    const state = currentRows(JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')));
    const rawNames = Object.keys(state).filter(k => !k.startsWith('_'));
    if (rawNames.length === 0) return 'No scan data yet. Run /scan first.';

    const byCanonical = new Map<string, any>();
    const rawSet = new Set(rawNames);
    for (const name of rawNames) {
      if (/\(historical/i.test(name)) continue;
      // A secondary multisig ("Name (role)") counts under its protocol when that protocol is tracked.
      const family = name.replace(/\s*\([^)]*\)\s*$/, '').trim();
      const canonical = STATUS_NAME_MAP[name] || (family !== name && rawSet.has(family) ? family : name);
      const isPrimary = name === canonical;
      const existing = byCanonical.get(canonical);
      const existingIsPrimary = existing?.__rawName === canonical;
      const incoming = { ...state[name], __rawName: name };
      if (!existing) {
        byCanonical.set(canonical, incoming);
      } else if (isPrimary && !existingIsPrimary) {
        byCanonical.set(canonical, incoming);
      } else if (!isPrimary && existingIsPrimary) {
      } else if ((incoming.lastChecked ?? '') > (existing.lastChecked ?? '')) {
        byCanonical.set(canonical, incoming);
      }
    }

    let latest = '';
    let withTimelock = 0;
    let noTimelock = 0;
    let threatCount = 0;
    let criticalCount = 0;
    for (const p of byCanonical.values()) {
      if (p.lastChecked > latest) latest = p.lastChecked;
      if (typeof p.timeLock === 'number' && p.timeLock > 0) withTimelock++;
      else noTimelock++;
      if (p.threatAlerts?.length > 0) {
        threatCount += p.threatAlerts.length;
        criticalCount += p.threatAlerts.filter((t: any) => t.severity === 'CRITICAL').length;
      }
    }

    return `📊 <b>solgov status</b>\n` +
      `Tracking · ${byCanonical.size} protocols\n` +
      `With a waiting time on changes (timelock) · ${withTimelock}\n` +
      `Without one · ${noTimelock}\n` +
      `Signer flags · ${threatCount === 0 ? 'none' : `${threatCount}, ${criticalCount === 0 ? 'none critical' : `${criticalCount} critical`}`}\n` +
      `Last read on-chain · ${latest.split('T')[0]} ${latest.split('T')[1]?.slice(0, 5)} UTC`;
  } catch {
    return 'Error reading state.';
  }
}

// solgov.xyz's published entries, for the governance model and for protocols the live record has no
// multisig figures for (Squads Mesh, Realms, single keys). Cached for ten minutes; a failed fetch
// falls back to the last copy.
let staticCache: { at: number; data: any } | null = null;
async function loadStatic(): Promise<any | null> {
  if (staticCache && Date.now() - staticCache.at < 10 * 60_000) return staticCache.data;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const r = await fetch(`${SITE_URL}/data/solgov-static.json`, { signal: ctrl.signal });
    if (!r.ok) return staticCache?.data ?? null;
    const data = await r.json();
    staticCache = { at: Date.now(), data };
    return data;
  } catch {
    return staticCache?.data ?? null;
  } finally {
    clearTimeout(timer);
  }
}

function shortDate(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const d = new Date(String(raw).replace(' GMT', 'Z').replace(' ', 'T'));
  return Number.isNaN(d.getTime())
    ? String(raw).slice(0, 10)
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// Newest deploy of any listed program, from the same deploy log the website reads.
function latestDeploy(names: Set<string>): string | null {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(path.dirname(STATE_FILE), 'program-deploys.json'), 'utf-8'));
    let best: string | null = null;
    for (const p of Object.values(j.programs || {}) as any[]) {
      if (names.has(p.protocol) && p.deployedAt && (!best || p.deployedAt > best)) best = p.deployedAt;
    }
    return best;
  } catch {
    return null;
  }
}

async function checkProtocol(name: string): Promise<{ text: string; key: string | null }> {
  try {
    if (!fs.existsSync(STATE_FILE)) return { text: 'No data yet. Try again in a few minutes.', key: null };
    const state = currentRows(JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')));

    const match = resolveName(Object.keys(state).filter((k) => !k.startsWith('_')), name);
    if (!match) return { text: `Couldn't find "${escapeHtml(name)}". Try the name as it appears on solgov.xyz, for example Kamino or Jupiter Lend.`, key: null };

    const p = state[match];
    const stat = await loadStatic();
    const sp = (Array.isArray(stat?.protocols) ? stat.protocols : []).find((x: any) => x.name === match) ?? null;
    const version: string = sp?.version ?? '';

    // Same denominator as the website: members with a vote (Squads V4 permission), all members otherwise.
    const members = p.members?.length || 0;
    const perms = p.memberPerms ? Object.values(p.memberPerms) as string[] : [];
    const liveVoters = perms.length > 0 ? perms.filter(x => x === 'Full' || x.includes('Vote')).length : members;
    const fromLive = p.threshold > 0 && members > 0;
    const t: number = fromLive ? p.threshold : (sp?.threshold || 0);
    const voters: number = fromLive ? liveVoters : (sp?.activeVoters || sp?.totalMembers || 0);
    const total: number = fromLive ? members : (sp?.totalMembers || 0);
    const tlSec: number = fromLive ? (p.timeLock ?? 0) : (sp?.hasTimelock ? sp.timelockSeconds : 0);
    const tl = tlSec > 0 ? timelockShort(tlSec) : null;
    const cannotTimelock = sp?.canAddTimelock === false;

    let lead: string;
    let signers: string;
    let wait: string | null;
    if (version === 'Single Signer') {
      lead = 'One wallet key can upgrade the code, with no multisig and no waiting time. Whether one person or an off-chain setup holds that key is not visible on-chain.';
      signers = 'one wallet key';
      wait = 'none';
    } else if (version === 'Realms DAO') {
      const council = (sp?.governanceRoles ?? []).find((r: any) => r.address === sp.authorityAddress)?.council?.split('/');
      lead = council
        ? `Changes go through a vote of token holders or through the DAO's council when ${council[0]} of its ${council[1]} seats agree, not a multisig.`
        : 'Changes go through a token-holder vote (Realms DAO), not a multisig.';
      signers = council ? `DAO vote or ${council[0]}/${council[1]} council` : 'DAO vote';
      wait = null;
    } else if (version === 'Signer Groups') {
      const g = sp?.signerGroups, wait3 = sp?.hasTimelock ? sp.timelockLabel : null;
      lead = `Its signers are split into groups${g ? ` and ${g.need} of the ${g.sets.length} groups have to agree to a change` : ''}${wait3 ? `, which then waits ${wait3}. A faster route with more signatures skips the wait` : ''}.`;
      signers = g ? `${g.need} of ${g.sets.length} groups, at least ${g.least} signatures` : 'signer groups';
      wait = wait3 ?? 'none';
    } else if (version === 'Guardian Network') {
      lead = `Changes need ${sp.threshold} of its ${sp.totalMembers} guardians to sign and can go live straight away.`;
      signers = `${sp.threshold} of ${sp.totalMembers} guardians`;
      wait = 'none';
    } else if (version === 'Appchain') {
      lead = 'Most of it runs outside Solana mainnet. solgov has not verified a multisig for it yet.';
      signers = 'not verified';
      wait = 'not verified';
    } else if (t > 0 && voters > 0) {
      lead = tl
        ? `Changes need ${t} of ${voters} signers to agree, then wait ${tl} before they can go live.`
        : `Changes need ${t} of ${voters} signers to agree and can go live straight away.${cannotTimelock ? ' This type of multisig cannot set a waiting time.' : ''}`;
      signers = `${t} of ${voters} voting${total > voters ? `, ${total} in total` : ''}${fromLive ? '' : ' (from solgov.xyz)'}`;
      wait = tl ?? 'none';
    } else {
      lead = 'No multisig figures in the latest read. solgov.xyz shows how it is governed.';
      signers = 'not available';
      wait = null;
    }

    const last = shortDate(latestDeploy(new Set([match])) ?? (sp?.lastUpgrade !== 'Unknown' ? sp?.lastUpgrade : null));
    const open = executableProposalCount(match);
    const threats: any[] = p.threatAlerts || [];

    let msg = `<b>${escapeHtml(alertName(match))}</b>\n${escapeHtml(lead)}\n\n`;
    msg += `Signers · ${escapeHtml(signers)}\n`;
    if (wait) msg += `Waiting time · ${escapeHtml(wait)}\n`;
    if (last) msg += `Last code change · ${escapeHtml(last)}\n`;
    if (open === null) msg += 'Open proposals · not read\n';
    else msg += `Open proposals · ${open === 0 ? 'none' : `${open}, see /pending ${escapeHtml(match.toLowerCase())}`}\n`;
    if (threats.length === 0) {
      msg += `Signer flags · none\n`;
    } else {
      const bySev = new Map<string, number>();
      for (const x of threats) bySev.set(String(x.severity || 'unknown').toLowerCase(), (bySev.get(String(x.severity || 'unknown').toLowerCase()) || 0) + 1);
      msg += `Signer flags · ${[...bySev].map(([s, n]) => `${n} ${s}`).join(', ')}\n`;
      for (const x of threats.slice(0, 5)) {
        msg += `  • ${escapeHtml(threatLabel(x.category))} · ${escapeHtml(x.detail)} · ${escapeHtml(String(x.signer || '').slice(0, 8))}... · ${escapeHtml(x.detectedAt)}\n`;
      }
      if (threats.length > 5) msg += `  • and ${threats.length - 5} more\n`;
    }
    msg += `Read on-chain · ${escapeHtml(p.lastChecked ? `${p.lastChecked.replace('T', ' ').slice(0, 16)} UTC` : 'unknown')}`;

    if (p.programAuthorities) {
      const auths = Object.entries(p.programAuthorities) as [string, string][];
      if (auths.length > 0) {
        msg += `\n\n<b>Who can upgrade the code</b>\n`;
        const byAuth = new Map<string, string[]>();
        for (const [prog, auth] of auths) {
          const list = byAuth.get(auth) || [];
          list.push(prog);
          byAuth.set(auth, list);
        }
        for (const [auth, progs] of byAuth) {
          const holder = auth === 'IMMUTABLE' ? escapeHtml(authorityText(auth)) : `key ${escapeHtml(String(auth).slice(0, 8))}...`;
          msg += `${progs.map(escapeHtml).join(', ')} · ${holder}\n`;
        }
      }
    }
    return { text: msg, key: match };
  } catch {
    return { text: 'Something went wrong reading the data. Try again in a minute.', key: null };
  }
}

function lookupKeyboard(key: string | null) {
  if (!key) return backKeyboard();
  const data = `sub:${key}`;
  const row: Button[] = Buffer.byteLength(data) <= 64 ? [{ text: `🔔 Alerts for ${alertName(key)}`.slice(0, 60), callback_data: data }] : [];
  return { inline_keyboard: [[...row, SITE_BUTTON], [MENU_BUTTON]] };
}

async function checkNonce(address: string): Promise<string> {
  try {
    const resp = await fetch(process.env.HELIUS_RPC_URL!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1,
        method: 'getSignaturesForAddress',
        params: [address, { limit: 20 }],
      }),
    });
    const data = await resp.json() as any;
    const sigs = data.result || [];
    const twoWeeksAgo = Date.now() / 1000 - 14 * 86400;
    const recent = sigs.filter((s: any) => s.blockTime && s.blockTime > twoWeeksAgo);

    let nonceFound = false;
    let nonceTime = '';
    let nonceSig = '';
    let nonceIx = '';
    let inspected = 0;

    for (const sig of recent.slice(0, 5)) {
      const txResp = await fetch(process.env.HELIUS_RPC_URL!, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0', id: 1,
          method: 'getTransaction',
          params: [sig.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }],
        }),
      });
      const txData = await txResp.json() as any;
      if (!txData?.result) continue;
      inspected++;
      // The System Program does not log instruction names, so read the parsed instructions.
      const found = findNonceInstruction(txData.result);
      if (found) {
        nonceFound = true;
        nonceIx = found;
        nonceTime = sig.blockTime
          ? new Date(sig.blockTime * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
          : 'unknown';
        nonceSig = sig.signature.slice(0, 20);
        break;
      }
    }

    const shortAddr = escapeHtml(`${address.slice(0, 8)}...${address.slice(-4)}`);
    if (nonceFound) {
      return `🚨 <b>Pre-signed transaction activity found</b>\n` +
        `<i>This address used a durable nonce: a transaction signed now that can be submitted later.</i>\n\n` +
        `Address: ${shortAddr}\n` +
        `Technical detail: ${escapeHtml(nonceIx)}\n` +
        `Detected: ${nonceTime}\n` +
        `Transaction: ${escapeHtml(nonceSig)}...`;
    } else {
      return `✅ <b>No pre-signed transaction activity found</b>\n\n` +
        `Address: ${shortAddr}\n` +
        `Checked: the ${inspected} most recent of ${recent.length} transactions from the last 14 days\n` +
        `Durable nonce use (sign now, submit later): none found`;
    }
  } catch (e: any) {
    return `Error checking address: ${escapeHtml(e.message?.slice(0, 60))}`;
  }
}

const reportCache = new Map<string, { text: string; createdAt: number }>();
const REPORT_CACHE_MAX_AGE_MS = 30 * 60 * 1000;

function pruneReportCache() {
  const cutoff = Date.now() - REPORT_CACHE_MAX_AGE_MS;
  for (const [k, v] of reportCache) if (v.createdAt < cutoff) reportCache.delete(k);
}

const REPORT_USER_WINDOW_MS = 60 * 60 * 1000;
const REPORT_USER_LIMIT = 5;
const reportUserHits: Map<number, number[]> = new Map();

function checkReportRateLimit(userId: number): { allowed: boolean; retryAfterMin?: number } {
  if (isAdmin(userId)) return { allowed: true };
  const now = Date.now();
  const cutoff = now - REPORT_USER_WINDOW_MS;
  const hits = (reportUserHits.get(userId) || []).filter(t => t > cutoff);
  if (hits.length >= REPORT_USER_LIMIT) {
    const retryAfterMin = Math.ceil((hits[0] + REPORT_USER_WINDOW_MS - now) / 60000);
    return { allowed: false, retryAfterMin };
  }
  return { allowed: true };
}

function recordReportHit(userId: number): void {
  if (isAdmin(userId)) return;
  const now = Date.now();
  const cutoff = now - REPORT_USER_WINDOW_MS;
  const hits = (reportUserHits.get(userId) || []).filter(t => t > cutoff);
  hits.push(now);
  reportUserHits.set(userId, hits);
}

// Drops rate-limit hits and pending prompts older than their windows so the maps do not grow
// with every user who ever tapped a button. Called from the poll loop.
function pruneBotState(): void {
  const now = Date.now();
  const hitCutoff = now - REPORT_USER_WINDOW_MS;
  for (const [userId, hits] of reportUserHits) {
    const live = hits.filter(t => t > hitCutoff);
    if (live.length === 0) reportUserHits.delete(userId);
    else if (live.length !== hits.length) reportUserHits.set(userId, live);
  }
  for (const [userId, p] of pendingActions) {
    if (now - p.createdAt > PENDING_ACTION_TTL_MS) pendingActions.delete(userId);
  }
}

async function generateReport(protocol: string, window: '24h' | '7d', userId?: number): Promise<string> {
  try {
    const state = fs.existsSync(STATE_FILE) ? currentRows(JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'))) : {};
    const protocolName = resolveName(Object.keys(state).filter(k => !k.startsWith('_')), protocol);
    const protocolState = protocolName ? state[protocolName] : null;

    let activity: any[] = readActivityLog();
    if (state._activityLog && Array.isArray(state._activityLog)) {
      activity = activity.concat(state._activityLog);
    }
    const cutoffMs = Date.now() - (window === '7d' ? 7 : 1) * 86400 * 1000;
    const cutoff = new Date(cutoffMs).toISOString().slice(0, 10);
    const cutoffIso = new Date(cutoffMs).toISOString();
    const relevant = activity.filter((e: any) => {
      const protoMatch = e.protocol && follows(e.protocol, protocolName || protocol);
      if (!protoMatch) return false;
      if (e.timestamp) return e.timestamp >= cutoffIso;
      return e.date >= cutoff;
    });
    const seen = new Set<string>();
    const deduped = relevant.filter((e: any) => {
      const key = `${e.timestamp || e.date}|${e.type}|${e.detail || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    deduped.sort((a: any, b: any) => (b.timestamp || b.date || '').localeCompare(a.timestamp || a.date || ''));

    const newestEventTs = deduped[0]?.timestamp || deduped[0]?.date || 'none';
    const cacheKey = `${protocolName || protocol}:${window}:${newestEventTs}:${protocolState?.lastChecked || 'nostate'}`;
    pruneReportCache();
    const cached = reportCache.get(cacheKey);
    if (cached) return cached.text;

    // protocol is user input when nothing resolved, so the display name is always escaped.
    const displayName = escapeHtml(alertName(protocolName || protocol));

    if (!protocolState) {
      const miss = `<b>${displayName} - ${window} briefing</b>\n\nNot tracked in monitor-state. Try /status for the full list.`;
      reportCache.set(cacheKey, { text: miss, createdAt: Date.now() });
      return miss;
    }

    const lastCheckedIso: string | null = protocolState.lastChecked ?? null;
    const lastCheckedAgeH = lastCheckedIso
      ? (Date.now() - new Date(lastCheckedIso).getTime()) / 3600_000
      : null;
    const freshness = lastCheckedAgeH === null
      ? 'no timestamp'
      : lastCheckedAgeH < 1
        ? `${Math.round(lastCheckedAgeH * 60)} min ago`
        : lastCheckedAgeH < 48
          ? `${Math.round(lastCheckedAgeH)} h ago`
          : `${Math.round(lastCheckedAgeH / 24)} d ago (stale)`;

    const memberCount = protocolState.members?.length ?? 0;
    // Same denominator as /check and the website: members with a vote.
    const permList = protocolState.memberPerms ? Object.values(protocolState.memberPerms) as string[] : [];
    const voterCount = permList.length > 0 ? permList.filter(x => x === 'Full' || x.includes('Vote')).length : memberCount;
    const thresh = protocolState.threshold ?? '?';
    const tlSec = protocolState.timeLock ?? 0;
    const tlLabel = timelockShort(tlSec);
    const threats = (protocolState.threatAlerts || []) as Array<any>;
    // Proposals that can still execute, from the pending-upgrades scan (not monitor-state's activity count).
    const pendingProposals = executableProposalCount(protocolName || protocol);

    const lines: string[] = [];
    lines.push(`<b>${displayName} - ${window} briefing</b>`);
    lines.push('');
    lines.push(`<b>Governance</b>`);
    lines.push(`• Multisig: ${escapeHtml(thresh)} of ${voterCount} voting signers${memberCount > voterCount ? ` (${memberCount} in total)` : ''}`);
    lines.push(`• Timelock: ${tlLabel}`);
    lines.push(`• State freshness: ${freshness}`);
    if (pendingProposals === null) lines.push('• Pending proposals: not read, this check covers Squads V4 multisigs only');
    else if (pendingProposals > 0) {
      lines.push(`• <b>Pending proposals</b>: ${pendingProposals} queued in the multisig (not yet executed)`);
    }
    if (threats.length > 0) {
      lines.push('');
      lines.push(`<b>Signer flags (${threats.length})</b>`);
      for (const t of threats.slice(0, 6)) {
        const icon = t.severity === 'CRITICAL' ? '🚨' : t.severity === 'HIGH' ? '⚠️' : 'ℹ️';
        const signer = t.signer ? ` · ${escapeHtml(String(t.signer).slice(0, 8))}…` : '';
        lines.push(`${icon} ${escapeHtml(threatLabel(t.category))} · ${escapeHtml(t.detail)}${signer}`);
      }
      if (threats.length > 6) lines.push(`<i>…and ${threats.length - 6} more</i>`);
    }

    lines.push('');
    if (deduped.length === 0) {
      lines.push(`<b>Activity (${window})</b>`);
      lines.push(`No on-chain events recorded in this window.`);
    } else {
      lines.push(`<b>Activity (${window}) - ${deduped.length} event${deduped.length === 1 ? '' : 's'}</b>`);
      const shown = deduped.slice(0, 15);
      for (const e of shown) {
        const when = e.date || (e.timestamp ? e.timestamp.slice(0, 10) : '?');
        // Truncate before escaping so the cut never lands inside an entity.
        const detail = e.detail ? ` · ${escapeHtml(String(e.detail).slice(0, 160))}` : '';
        lines.push(`• ${escapeHtml(when)} - <b>${escapeHtml(eventLabel(e.type))}</b>${detail}`);
      }
      if (deduped.length > shown.length) lines.push(`<i>…and ${deduped.length - shown.length} more</i>`);
    }

    if (deduped.length === 0 && threats.length === 0 && !pendingProposals) {
      lines.push('');
      lines.push(`<i>Nothing changed in this window, with no signer flags${pendingProposals === null ? '' : ' and no open proposals'}.</i>`);
    }

    const final = lines.join('\n');
    reportCache.set(cacheKey, { text: final, createdAt: Date.now() });
    if (userId !== undefined) recordReportHit(userId);
    return final;
  } catch (e: any) {
    return `Error generating report: ${escapeHtml(e.message?.slice(0, 100))}`;
  }
}

export async function handleCallback(data: string, ctx: { userId: number; chatId: number; username?: string; isPrivate: boolean; threadId?: number }) {
  const replyTo = ctx.chatId;
  const replyThread = ctx.isPrivate ? undefined : ctx.threadId;

  if (data.startsWith('triage:')) {
    if (!isAdmin(ctx.userId)) {
      await sendMessage('Auto-triage is admin-only. Public alerts include the on-chain facts; the deep-scan playbook is run by the operator and posted as a follow-up when relevant.', replyTo, replyThread);
      return;
    }
    const [, id, stepStr] = data.split(':');
    const stepIndex = parseInt(stepStr, 10);
    if (!id || isNaN(stepIndex)) return;
    const placeholder = await sendMessage('🔎 Scanning deeper...', replyTo, replyThread);
    const { runStoredTriageStep } = await import('./llm-triage');
    const out = await runStoredTriageStep(id, stepIndex);
    const finalText = out
      ? out.text
      : '⚠️ Triage temporarily unavailable. The LLM returned no output. Try the button again in a minute.';
    const finalMarkup = out?.replyMarkup;
    // The placeholder takes the first part; any overflow follows as new messages, with the
    // "Scan deeper" button on the last part.
    const parts = splitTelegramHtml(finalText);
    if (placeholder) {
      await editMessage(placeholder.chatId, placeholder.messageId, parts[0], parts.length === 1 ? finalMarkup : undefined);
      for (let i = 1; i < parts.length; i++) {
        await sendMessage(parts[i], replyTo, replyThread, i === parts.length - 1 ? finalMarkup : undefined);
      }
    } else {
      await sendLongMessage(finalText, replyTo, replyThread, finalMarkup);
    }
    return;
  }

  if (data.startsWith('sub:')) {
    if (!ctx.isPrivate) {
      await sendMessage(dmOnlyMessage('subscribe', 'Get alerts for a protocol'), replyTo, replyThread);
      return;
    }
    await handleCommand(`/subscribe ${data.slice(4)}`, ctx);
    return;
  }

  switch (data) {
    case 'cmd:status':
      await sendMessage(getStatus(), replyTo, replyThread, backKeyboard());
      return;
    case 'cmd:help_full':
      await sendMessage(helpText(), replyTo, replyThread, mainMenuKeyboard(ctx.userId));
      return;
    case 'cmd:admin_menu':
      if (!isAdmin(ctx.userId)) return;
      await sendMessage('🛠 <b>Admin tools</b>', replyTo, replyThread, adminMenuKeyboard());
      return;
    case 'cmd:recent':
      await sendLongMessage(recentText('24h'), replyTo, replyThread, backKeyboard());
      return;
    case 'flt:c':
    case 'flt:ch':
    case 'flt:all': {
      if (!ctx.isPrivate) {
        await sendMessage(dmOnlyMessage('filters', 'Choose which alerts you get'), replyTo, replyThread);
        return;
      }
      const sub = getSubscription(ctx.userId);
      if (!sub) {
        await sendMessage('Pick a protocol to follow first.', replyTo, replyThread,
          backKeyboard([{ text: '🔔 Get alerts', callback_data: 'cmd:subscribe_prompt' }]));
        return;
      }
      const severities: Severity[] = data === 'flt:c' ? ['CRITICAL'] : data === 'flt:ch' ? ['CRITICAL', 'HIGH'] : [];
      upsertSubscription(ctx.userId, { chatId: ctx.chatId, severities, types: sub.types });
      const done = data === 'flt:all' ? 'every alert' : `${alertsLabel(severities)} alerts`;
      await sendMessage(`✅ Done. You'll get ${done}.`, replyTo, replyThread, subscriptionKeyboard());
      return;
    }
    case 'cmd:main_menu':
      await sendMessage(welcomeText(), replyTo, replyThread, mainMenuKeyboard(ctx.userId));
      return;
    case 'cmd:tier1':
      if (!isAdmin(ctx.userId)) {
        await sendMessage('Manual scans are admin-only. /status shows live state from the always-on listener.', replyTo, replyThread);
        return;
      }
      if (scanning) { await sendMessage('Scan already in progress...', replyTo, replyThread); return; }
      scanning = true;
      await sendMessage('🏆 Starting tier 1 scan (11 high-risk protocols)...', replyTo, replyThread);
      await sendMessage(await runScan('tier1'), replyTo, replyThread);
      scanning = false;
      return;
    case 'cmd:deep':
      if (!isAdmin(ctx.userId)) {
        await sendMessage('Deep audit is admin-only (RPC-heavy, 2-3 min). /status shows current state.', replyTo, replyThread);
        return;
      }
      if (scanning) { await sendMessage('Scan already in progress...', replyTo, replyThread); return; }
      scanning = true;
      await sendMessage('🔬 Starting deep audit (member permissions, verified builds, full threat detection). 2-3 minutes...', replyTo, replyThread);
      await sendMessage(await runScan('full'), replyTo, replyThread);
      scanning = false;
      return;
    case 'cmd:check_prompt':
      pendingActions.set(ctx.userId, { action: 'check', createdAt: Date.now() });
      await sendMessage(
        `🔎 <b>Look up a protocol</b>\nSend its name, for example Kamino, Drift or Jupiter Lend.`,
        replyTo, replyThread
      );
      return;
    case 'cmd:nonce_prompt':
      pendingActions.set(ctx.userId, { action: 'nonce', createdAt: Date.now() });
      await sendMessage(
        `🎯 <b>Nonce check</b>\n\nReply with a Solana address to scan the last 14 days for durable-nonce activity.`,
        replyTo, replyThread
      );
      return;
    case 'cmd:unsubscribe_prompt':
      if (!ctx.isPrivate) {
        await sendMessage(dmOnlyMessage('unsubscribe', 'Unsubscribe from'), replyTo, replyThread);
        return;
      }
      pendingActions.set(ctx.userId, { action: 'unsubscribe', createdAt: Date.now() });
      await sendMessage(
        `🚫 <b>Stop alerts</b>\nSend the name of the protocol to stop.`,
        replyTo, replyThread
      );
      return;
    case 'cmd:unsuball':
      if (!ctx.isPrivate) {
        await sendMessage(dmOnlyMessage('unsuball', 'Clear all your subscriptions'), replyTo, replyThread);
        return;
      }
      await handleCommand('/unsuball', ctx);
      return;
    case 'cmd:filters_help':
      await sendMessage(
        `⚙️ <b>Which alerts?</b>\n` +
        `Critical · fewer approvals needed, a waiting time removed, a new outside admin key, or a change to who controls a program holding user funds\n` +
        `High · adds code updates to programs holding user funds, and signer swaps\n` +
        `Everything · adds the routine changes too\n\n` +
        `To choose by kind as well, type /filters.`,
        replyTo, replyThread, filtersKeyboard()
      );
      return;
    case 'cmd:mysubs': {
      const sub = getSubscription(ctx.userId);
      if (!ctx.isPrivate) {
        if (sub?.chatId && sub.chatId !== ctx.chatId) {
          await sendMessage(subscriptionText(sub), sub.chatId, undefined, subscriptionKeyboard());
          await sendMessage('📩 Sent to your DM.', replyTo, replyThread);
          return;
        }
        await sendMessage(dmOnlyMessage('mysubs', 'View your subscriptions'), replyTo, replyThread);
        return;
      }
      if (!sub) {
        await sendMessage("You're not following any protocols yet.", replyTo, replyThread, backKeyboard([{ text: '🔔 Get alerts', callback_data: 'cmd:subscribe_prompt' }]));
      } else {
        await sendMessage(subscriptionText(sub), replyTo, replyThread, subscriptionKeyboard());
      }
      return;
    }
    case 'cmd:subscribe_prompt':
      if (!ctx.isPrivate) {
        await sendMessage(dmOnlyMessage('subscribe', 'Subscribe to a protocol'), replyTo, replyThread);
        return;
      }
      pendingActions.set(ctx.userId, { action: 'subscribe', createdAt: Date.now() });
      await sendMessage(
        `🔔 <b>Get alerts</b>\nSend the name of a protocol you use, for example Kamino. You'll get a message here when its governance changes.`,
        replyTo,
        replyThread
      );
      return;
    case 'cmd:report_prompt':
      pendingActions.set(ctx.userId, { action: 'report', createdAt: Date.now() });
      await sendMessage(
        `📋 <b>Briefing</b>\nSend a protocol name for the last 24 hours. Add 7d for the last week, for example Drift 7d.`,
        replyTo,
        replyThread
      );
      return;
    case 'cmd:scan':
      if (!isAdmin(ctx.userId)) {
        await sendMessage('Manual scans are admin-only. /status shows live state from the always-on listener.', replyTo, replyThread);
        return;
      }
      if (scanning) {
        await sendMessage('Scan already in progress...', replyTo, replyThread);
        return;
      }
      scanning = true;
      await sendMessage('🔍 Starting full scan...', replyTo, replyThread);
      const result = await runScan('full');
      await sendMessage(result, replyTo, replyThread);
      scanning = false;
      return;
  }
}

export async function handleCommand(text: string, ctx: { userId: number; chatId: number; username?: string; isPrivate: boolean; threadId?: number }) {
  const cmd = text.trim().replace(/@\w+/g, '');
  const cmdLower = cmd.toLowerCase();
  const replyTo = ctx.chatId;
  const replyThread = ctx.isPrivate ? undefined : ctx.threadId;

  if (cmdLower === '/help' || cmdLower.startsWith('/start')) {
    const startArg = cmdLower.startsWith('/start')
      ? cmd.slice('/start'.length).trim().toLowerCase()
      : '';
    if (ctx.isPrivate && startArg === 'track') {
      await handleCommand('/track', ctx);
      return;
    }
    if (ctx.isPrivate && startArg) {
      const route: Record<string, string> = {
        subscribe: 'cmd:subscribe_prompt',
        unsubscribe: 'cmd:unsubscribe_prompt',
        unsuball: 'cmd:unsuball',
        mysubs: 'cmd:mysubs',
        filters: 'cmd:filters_help',
      };
      const target = route[startArg];
      if (target) {
        await handleCallback(target, ctx);
        return;
      }
    }
    await sendMessage(cmdLower === '/help' ? helpText() : welcomeText(), replyTo, replyThread, mainMenuKeyboard(ctx.userId));
  } else if (cmdLower === '/myid') {
    await sendMessage(`Your Telegram user ID: <code>${ctx.userId}</code>`, replyTo, replyThread);
  } else if (cmdLower.startsWith('/showcase') || cmdLower.startsWith('/test')) {
    if (!isAdmin(ctx.userId)) return;
    const isShowcase = cmdLower.startsWith('/showcase');
    const prefixLen = isShowcase ? '/showcase'.length : '/test'.length;
    const args = cmd.slice(prefixLen).trim().toLowerCase().split(/\s+/).filter(Boolean);
    const isLive = isShowcase || args.includes('live');
    const group = args.find(a => a !== 'live') || 'all';
    if (isLive) {
      await sendMessage(
        `🟢 <b>solgov live showcase</b>\nA short walkthrough of some features.`,
        replyTo, replyThread,
      );
      const summary = await runInternalTestSweep(group, ctx.threadId, true);
      if (summary) await sendMessage(summary, replyTo, replyThread);
    } else {
      await sendMessage(`🧪 Running bot-flow test (<b>${group}</b>, dry-run)...`, replyTo, replyThread);
      const summary = await runInternalTestSweep(group, ctx.threadId, false);
      if (summary) await sendMessage(summary, replyTo, replyThread);
    }
  } else if (cmdLower.startsWith('/subscribe')) {
    if (!ctx.isPrivate) {
      await sendMessage(dmOnlyMessage('subscribe', 'Subscribe'), replyTo, replyThread);
      return;
    }
    const requested = cmd.slice('/subscribe'.length).trim();
    if (!requested) {
      await sendMessage('Add the protocol name, for example /subscribe kamino', replyTo, replyThread);
      return;
    }
    // Stored under the name alerts carry ("velocity" -> "Drift"). A name solgov sends no alerts for is
    // refused, because confirming it would promise alerts that never come.
    const protocol = followableName(requested);
    if (!protocol) {
      await sendMessage(
        `solgov doesn't send alerts for <b>${escapeHtml(requested.slice(0, 60))}</b>, so nothing was added.\n` +
        `Check the spelling, or follow any Squads multisig by its address with /track.`,
        replyTo,
        replyThread,
        { inline_keyboard: [[MENU_BUTTON]] },
      );
      return;
    }
    const sub = addProtocolsToSubscription(ctx.userId, ctx.chatId, [protocol], ctx.username);
    await sendMessage(
      `✅ You'll get alerts for <b>${escapeHtml(alertName(protocol))}</b> here.\n` +
      `Following · ${sub.protocols.map((p: string) => escapeHtml(alertName(p))).join(', ')}\n` +
      `Which alerts · ${alertsLabel(sub.severities)}`,
      replyTo,
      replyThread,
      { inline_keyboard: [[{ text: '⚙️ Choose which alerts', callback_data: 'cmd:filters_help' }], [MENU_BUTTON]] },
    );
  } else if (cmdLower.startsWith('/unsubscribe')) {
    if (!ctx.isPrivate) {
      await sendMessage(dmOnlyMessage('unsubscribe', 'Unsubscribe'), replyTo, replyThread);
      return;
    }
    let protocol = cmd.slice('/unsubscribe'.length).trim();
    if (!protocol) {
      await sendMessage('Add the protocol name, for example /unsubscribe kamino', replyTo, replyThread);
      return;
    }
    // A short form ("huma", "kamino lend") is matched to the name it was stored under, as /subscribe does.
    const before = getSubscription(ctx.userId)?.protocols ?? [];
    let { found, remaining } = removeProtocolFromSubscription(ctx.userId, protocol);
    if (!found) {
      const stored = resolveName(getSubscription(ctx.userId)?.protocols ?? [], protocol);
      if (stored) { protocol = stored; ({ found, remaining } = removeProtocolFromSubscription(ctx.userId, stored)); }
    }
    releaseUnfollowed(before.filter(p => !remaining.includes(p)));
    if (!found) {
      await sendMessage(`You weren't following ${escapeHtml(alertName(protocol))}.`, replyTo, replyThread);
    } else {
      await sendMessage(
        remaining.length > 0
          ? `Stopped alerts for <b>${escapeHtml(alertName(protocol))}</b>. Still following · ${remaining.map(p => escapeHtml(alertName(p))).join(', ')}`
          : `Stopped alerts for <b>${escapeHtml(alertName(protocol))}</b>. You're not following anything now.`,
        replyTo, replyThread,
      );
    }
  } else if (cmdLower === '/unsuball') {
    if (!ctx.isPrivate) {
      await sendMessage(dmOnlyMessage('unsuball', 'Clear all subscriptions'), replyTo, replyThread);
      return;
    }
    const before = getSubscription(ctx.userId)?.protocols ?? [];
    const ok = deleteSubscription(ctx.userId);
    releaseUnfollowed(before);
    await sendMessage(ok ? 'All alerts stopped.' : "You weren't following anything.", replyTo, replyThread);
  } else if (cmdLower === '/mysubs') {
    const sub = getSubscription(ctx.userId);
    if (!ctx.isPrivate) {
      if (sub?.chatId && sub.chatId !== ctx.chatId) {
        await sendMessage(subscriptionText(sub), sub.chatId, undefined, subscriptionKeyboard());
        await sendMessage('📩 Sent to your DM.', replyTo, replyThread);
        return;
      }
      await sendMessage(dmOnlyMessage('mysubs', 'View your subscriptions'), replyTo, replyThread);
      return;
    }
    if (!sub) {
      await sendMessage("You're not following any protocols yet.", replyTo, replyThread, backKeyboard([{ text: '🔔 Get alerts', callback_data: 'cmd:subscribe_prompt' }]));
    } else {
      await sendMessage(subscriptionText(sub), replyTo, replyThread, subscriptionKeyboard());
    }
  } else if (cmdLower.startsWith('/filters')) {
    if (!ctx.isPrivate) {
      await sendMessage(dmOnlyMessage('filters', 'Adjust your filters'), replyTo, replyThread);
      return;
    }
    const sub = getSubscription(ctx.userId);
    if (!sub) {
      await sendMessage('Subscribe to a protocol first with /subscribe &lt;protocol&gt;.', replyTo, replyThread);
      return;
    }
    const body = cmd.slice('/filters'.length).trim();
    if (!body) {
      await sendMessage(
        `Usage: /filters severity:CRITICAL,HIGH types:AuthorityChange,ProgramUpgrade\n` +
        `Severity options: CRITICAL, HIGH, MONITOR, or omit for all.\n` +
        `Type options: AuthorityChange (who can upgrade a program changed, or a protocol admin key changed),ProgramUpgrade (program code updated), ConfigChange (multisig settings changed), NONCE (pre-signed transaction activity), VaultTx (transaction sent from the multisig), or * for all.`,
        replyTo,
        replyThread
      );
      return;
    }
    let severities = sub.severities;
    let types = sub.types;
    const sevMatch = body.match(/severity:([A-Z,]+)/i);
    const typeMatch = body.match(/types:([A-Za-z*,]+)/);
    if (sevMatch) {
      severities = sevMatch[1].split(',').map(s => s.toUpperCase().trim()).filter(s => ['CRITICAL', 'HIGH', 'MONITOR'].includes(s)) as Severity[];
    }
    if (typeMatch) {
      types = typeMatch[1].split(',').map(t => t.trim()).filter(t => ['ConfigChange', 'AuthorityChange', 'ProgramUpgrade', 'NONCE', 'VaultTx', '*'].includes(t)) as EventType[];
    }
    // Nothing recognisable in the list keeps the earlier choice, so a typo cannot silence every alert.
    if (severities.length === 0) severities = sub.severities;
    if (types.length === 0) types = sub.types;
    upsertSubscription(ctx.userId, { chatId: ctx.chatId, severities, types });
    await sendMessage(
      `Saved.\nWhich alerts · ${alertsLabel(severities)}\nKinds · ${types.includes('*') || types.length === 0 ? 'all kinds' : types.map(t => eventLabel(t).toLowerCase()).join(', ')}`,
      replyTo,
      replyThread
    );
  } else if (cmdLower.startsWith('/track')) {
    if (!ctx.isPrivate) {
      await sendMessage(dmOnlyMessage('track', 'Track a Squads v4 multisig'), replyTo, replyThread);
      return;
    }
    const arg = cmd.slice('/track'.length).trim();
    if (!arg) {
      await sendMessage(
        `<b>Track a Squads V4 multisig</b>\n\n` +
        `Send the address of any Squads V4 multisig (a shared wallet where several signers must approve changes). solgov checks it on-chain, starts watching it, and sends its alerts to you privately in this chat.\n\n` +
        `Usage: <code>/track &lt;address&gt; [optional label]</code>\n` +
        `Stop watching one with <code>/untrack &lt;address&gt;</code>. You can add up to ${MAX_PER_SUBMITTER}.`,
        replyTo, replyThread,
      );
      return;
    }
    const parts = arg.split(/\s+/);
    const address = parts[0];
    const label = parts.slice(1).join(' ').slice(0, 60) || undefined;
    if (!process.env.HELIUS_RPC_URL) {
      console.error('[BOT] /track: HELIUS_RPC_URL not configured');
      await sendMessage('Checking addresses on-chain is temporarily unavailable. Please try again later.', replyTo, replyThread);
      return;
    }
    await sendMessage(`🔎 Verifying <code>${escapeHtml(address.slice(0, 12))}...</code> on-chain...`, replyTo, replyThread);
    const conn = new Connection(process.env.HELIUS_RPC_URL, 'confirmed');
    const verified = await verifySquadsMultisig(conn, address);
    if (!verified.ok) {
      await sendMessage(`❌ ${escapeHtml(verified.error)}`, replyTo, replyThread);
      return;
    }
    const result = addTracked({ address, label, addedBy: `tg:${ctx.userId}`, baseline: verified.baseline });
    if (!result.ok) {
      await sendMessage(`❌ ${escapeHtml(result.error)}`, replyTo, replyThread);
      return;
    }
    addProtocolsToSubscription(ctx.userId, ctx.chatId, [result.entry!.label], ctx.username);
    await sendMessage(
      `✅ <b>Tracking ${escapeHtml(result.entry!.label)}</b>\n` +
      `Address: <code>${escapeHtml(result.entry!.address)}</code>\n` +
      `Read on-chain: ${verified.threshold} of ${verified.memberCount} signers needed to approve\n` +
      `Watching starts within about a minute.\n` +
      `Alerts for it will come to you here, privately.\n` +
      `To stop, send <code>/untrack ${escapeHtml(result.entry!.address)}</code>`,
      replyTo, replyThread,
    );
  } else if (cmdLower.startsWith('/untrack')) {
    if (!ctx.isPrivate) {
      await sendMessage(dmOnlyMessage('track', 'Stop tracking a multisig'), replyTo, replyThread);
      return;
    }
    const mine = (getSubscription(ctx.userId)?.protocols ?? []).filter(isTrackedName);
    const arg = cmd.slice('/untrack'.length).trim();
    if (mine.length === 0) {
      await sendMessage("You're not tracking any multisigs.", replyTo, replyThread);
      return;
    }
    // A tracked name ends with the start and end of its address.
    const hits = arg ? mine.filter(n => n.toLowerCase() === arg.toLowerCase() || (arg.length > 30 && n.endsWith(`(${arg.slice(0, 4)}...${arg.slice(-4)})`))) : [];
    if (hits.length === 0) {
      await sendMessage(`${arg ? "That one isn't on your list. " : ''}Send /untrack followed by the address. You're tracking:\n${mine.map(n => `• ${escapeHtml(n.replace(/^Tracked: /, ''))}`).join('\n')}`, replyTo, replyThread);
      return;
    }
    for (const n of hits) removeProtocolFromSubscription(ctx.userId, n);
    releaseUnfollowed(hits);
    await sendMessage(`Stopped tracking <b>${hits.map(n => escapeHtml(n.replace(/^Tracked: /, ''))).join(', ')}</b>.`, replyTo, replyThread);
  } else if (cmdLower === '/scan') {
    if (!isAdmin(ctx.userId)) {
      await sendMessage('Manual scans are admin-only because each one reads the blockchain for every tracked protocol. The dashboard at solgov.xyz and /status here both show live state already, refreshed automatically by the always-on listener.', replyTo, replyThread);
      return;
    }
    if (scanning) {
      await sendMessage('Scan already in progress...', replyTo, replyThread);
      return;
    }
    scanning = true;
    await sendMessage('🔍 Starting full scan (config + tier 1 threat detection)...', replyTo, replyThread);
    const result = await runScan('full');
    await sendMessage(`${result}`, replyTo, replyThread);
    scanning = false;
  } else if (cmdLower === '/tier1') {
    if (!isAdmin(ctx.userId)) {
      await sendMessage('Manual scans are admin-only. /status shows live state from the always-on listener.', replyTo, replyThread);
      return;
    }
    if (scanning) {
      await sendMessage('Scan already in progress...', replyTo, replyThread);
      return;
    }
    scanning = true;
    await sendMessage('🔍 Starting tier 1 scan (high risk protocols)...', replyTo, replyThread);
    const result = await runScan('tier1');
    await sendMessage(`${result}`, replyTo, replyThread);
    scanning = false;
  } else if (cmdLower === '/deep') {
    if (!isAdmin(ctx.userId)) {
      await sendMessage('Deep audit is admin-only (RPC-heavy, 2-3 min). /status shows current state.', replyTo, replyThread);
      return;
    }
    if (scanning) {
      await sendMessage('Scan already in progress...', replyTo, replyThread);
      return;
    }
    scanning = true;
    await sendMessage('🔬 Starting deep audit. This checks member permissions, verified builds, and runs full threat detection across all tier 1 signers. May take 2-3 minutes...', replyTo, replyThread);
    const result = await runScan('full');
    await sendMessage(`${result}`, replyTo, replyThread);
    scanning = false;
  } else if (cmdLower.startsWith('/nonce ')) {
    if (!isAdmin(ctx.userId)) {
      await sendMessage('This lookup is admin-only because each check reads the blockchain several times. Pre-signed transaction activity (durable nonces) on tracked signers is already reported automatically in the CRITICAL and HIGH alerts.', replyTo, replyThread);
      return;
    }
    const address = cmd.slice(7).trim();
    if (!address || address.length < 32) {
      await sendMessage('Usage: /nonce &lt;solana address&gt;\nChecks the last 14 days for pre-signed transaction activity (durable nonces: transactions signed now that can be submitted later) on an address.', replyTo, replyThread);
      return;
    }
    await sendMessage(`🔍 Checking ${escapeHtml(address.slice(0, 8))}... for durable nonce activity (14 day window)...`, replyTo, replyThread);
    const result = await checkNonce(address);
    await sendMessage(result, replyTo, replyThread);
  } else if (cmdLower === '/status') {
    await sendMessage(getStatus(), replyTo, replyThread, backKeyboard());
  } else if (cmdLower.startsWith('/check ')) {
    const name = cmd.slice(7).trim();
    if (!name) {
      await sendMessage('Add the protocol name, for example /check kamino', replyTo, replyThread);
    } else {
      const card = await checkProtocol(name);
      await sendLongMessage(card.text, replyTo, replyThread, lookupKeyboard(card.key));
    }
  } else if (cmdLower.startsWith('/pending')) {
    const name = cmd.slice('/pending'.length).trim();
    await sendLongMessage(name ? pendingText(name) : 'Usage: /pending &lt;protocol name&gt;\nExample: /pending orca', replyTo, replyThread);
  } else if (cmdLower.startsWith('/verified')) {
    const name = cmd.slice('/verified'.length).trim();
    await sendLongMessage(name ? verifiedText(name) : 'Usage: /verified &lt;protocol name&gt;\nExample: /verified kamino', replyTo, replyThread);
  } else if (cmdLower === '/admin' || cmdLower.startsWith('/admin ')) {
    await sendLongMessage(adminText(cmd.slice('/admin'.length).trim()), replyTo, replyThread);
  } else if (cmdLower.startsWith('/recent')) {
    const arg = cmdLower.slice('/recent'.length).trim();
    await sendLongMessage(recentText(arg === '7d' ? '7d' : '24h'), replyTo, replyThread, backKeyboard());
  } else if (cmdLower === '/health') {
    if (!isAdmin(ctx.userId)) {
      await sendMessage('Data freshness is admin-only. The public API has the same check at /api/v1/health.', replyTo, replyThread);
    } else {
      await sendMessage(healthText(), replyTo, replyThread);
    }
  } else if (cmdLower.startsWith('/report')) {
    const body = cmd.slice('/report'.length).trim();
    const tokens = body.split(/\s+/).filter(Boolean);
    const windowToken = tokens.find(t => /^(7d|24h)$/i.test(t));
    const window: '24h' | '7d' = windowToken?.toLowerCase() === '7d' ? '7d' : '24h';
    const protocol = tokens.filter(t => t !== windowToken).join(' ').trim();
    if (!protocol) {
      await sendMessage('Usage: /report &lt;protocol&gt; [24h|7d]\nExample: /report Drift 7d', replyTo, replyThread);
      return;
    }
    const rate = checkReportRateLimit(ctx.userId);
    if (!rate.allowed) {
      await sendMessage(
        `⏳ Rate limit: 5 reports per hour. Try again in ~${rate.retryAfterMin} min.`,
        replyTo, replyThread,
      );
      return;
    }
    await sendMessage(`📋 Generating ${window} report for <b>${escapeHtml(protocol)}</b>...`, replyTo, replyThread);
    const report = await generateReport(protocol, window, ctx.userId);
    // Split on line boundaries rather than truncating mid-tag.
    await sendLongMessage(report, replyTo, replyThread);
  }
}

async function runInternalTestSweep(group: string, threadIdForCtx?: number, live = false): Promise<string> {
  const adminCtx = { userId: 999001, chatId: parseInt(TG_CHAT_ID, 10), username: 'bot-test', isPrivate: false, threadId: threadIdForCtx };
  const dmCtx = { userId: 999001, chatId: 999001, username: 'bot-test', isPrivate: true };
  if (live) (dmCtx as any).isPrivate = false, (dmCtx as any).chatId = adminCtx.chatId, (dmCtx as any).threadId = adminCtx.threadId;
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  type Flow = { name: string; fn: () => Promise<void> };

  const commandFlows: Flow[] = [
    { name: '/help', fn: () => handleCommand('/help', adminCtx) },
    { name: '/status', fn: () => handleCommand('/status', adminCtx) },
    { name: '/check Drift', fn: () => handleCommand('/check Drift', adminCtx) },
    { name: '/check unknown', fn: () => handleCommand('/check nonexistent-xyz', adminCtx) },
    { name: '/nonce short', fn: () => handleCommand('/nonce abc', adminCtx) },
    { name: '/report no-arg', fn: () => handleCommand('/report', adminCtx) },
  ];
  const callbackFlows: Flow[] = live ? [
    { name: 'cb:status', fn: () => handleCallback('cmd:status', adminCtx) },
    { name: 'cb:help_full', fn: () => handleCallback('cmd:help_full', adminCtx) },
    { name: 'cb:filters_help', fn: () => handleCallback('cmd:filters_help', adminCtx) },
    { name: 'cb:report_prompt', fn: () => handleCallback('cmd:report_prompt', adminCtx) },
  ] : [
    { name: 'cb:status', fn: () => handleCallback('cmd:status', adminCtx) },
    { name: 'cb:help_full', fn: () => handleCallback('cmd:help_full', adminCtx) },
    { name: 'cb:filters_help', fn: () => handleCallback('cmd:filters_help', adminCtx) },
    { name: 'cb:subscribe_prompt', fn: () => handleCallback('cmd:subscribe_prompt', adminCtx) },
    { name: 'cb:report_prompt', fn: () => handleCallback('cmd:report_prompt', adminCtx) },
    { name: 'cb:mysubs', fn: () => handleCallback('cmd:mysubs', dmCtx) },
  ];
  const subFlows: Flow[] = live ? [
    { name: '/subscribe (DM redirect)', fn: () => handleCommand('/subscribe kamino', dmCtx) },
  ] : [
    { name: '/subscribe', fn: () => handleCommand('/subscribe kamino', dmCtx) },
    { name: '/mysubs', fn: () => handleCommand('/mysubs', dmCtx) },
    { name: '/filters', fn: () => handleCommand('/filters severity:CRITICAL', dmCtx) },
    { name: '/unsubscribe', fn: () => handleCommand('/unsubscribe TestProtocol', dmCtx) },
    { name: '/unsuball', fn: () => handleCommand('/unsuball', dmCtx) },
  ];

  const chosen: Flow[] = [];
  if (group === 'all' || group === 'commands') chosen.push(...commandFlows);
  if (group === 'all' || group === 'callbacks') chosen.push(...callbackFlows);
  if (group === 'all' || group === 'subscriptions') chosen.push(...subFlows);

  const results: Array<{ name: string; ok: boolean; count: number; err?: string }> = [];
  for (const f of chosen) {
    let captured = 0;
    if (!live) setDryRunSink(() => { captured++; });
    try {
      await f.fn();
      const ok = live ? true : captured > 0;
      results.push({ name: f.name, ok, count: captured, err: !ok ? 'no response' : undefined });
    } catch (e: any) {
      results.push({ name: f.name, ok: false, count: captured, err: e.message?.slice(0, 80) });
    }
    if (live) await sleep(1100);
  }
  setDryRunSink(null);

  if (live && (group === 'all' || group === 'triage')) {
    // Illustrative only: the showcase shows the shape of a triage step, not findings about any
    // tracked protocol. Real steps are produced by the LLM from live tool results.
    const cannedSteps = [
      {
        label: 'Step 2: Authority check (2 tools)',
        body: 'Example output. This step reads which key can change the program\'s code today, compares it with the multisig recorded for the protocol, and states how many approvals that multisig needs and its waiting time, as read on chain.',
        verdict: 'routine',
        nextLabel: 'Priors (step 3)',
      },
      {
        label: 'Step 3: Priors (2 tools)',
        body: 'Example output. This step counts recent program upgrades and authority changes in the activity feed and lists any durable nonce instructions found on the current signers.',
        verdict: 'routine',
        nextLabel: undefined,
      },
    ];
    for (let i = 0; i < cannedSteps.length; i++) {
      const step = cannedSteps[i];
      const placeholder = await sendMessage('🔎 Scanning deeper...', adminCtx.chatId, adminCtx.threadId);
      await sleep(400);
      const verdictText = `🧠 <b>Auto-triage: example protocol</b> <i>(illustrative)</i>\n${step.label}\n\n${step.body}\n\n<b>Verdict:</b> ${step.verdict}`;
      const markup = step.nextLabel
        ? { inline_keyboard: [[{ text: `🔎 ${step.nextLabel}`, callback_data: 'noop' }]] }
        : undefined;
      if (placeholder) {
        await editMessage(placeholder.chatId, placeholder.messageId, verdictText, markup);
      } else {
        await sendMessage(verdictText, adminCtx.chatId, adminCtx.threadId, markup);
      }
      results.push({ name: `triage step ${i + 2}`, ok: true, count: 1 });
      if (i < cannedSteps.length - 1) await sleep(900);
    }
  } else if (group === 'all' || group === 'triage') {
    const { stashTriage } = await import('./llm-triage');
    const id = stashTriage({
      protocol: 'Drift',
      severity: 'CRITICAL',
      type: 'ProgramUpgrade',
      programId: 'dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH',
      message: '[test] synthetic Drift program upgrade',
      timestamp: new Date().toISOString(),
    });
    for (const step of [1, 2]) {
      let count = 0;
      if (!live) setDryRunSink(() => { count++; });
      try {
        await handleCallback(`triage:${id}:${step}`, adminCtx);
        const ok = live ? true : count > 0;
        results.push({ name: `triage step ${step + 1}`, ok, count, err: !ok ? 'no output (LLM?)' : undefined });
      } catch (e: any) {
        results.push({ name: `triage step ${step + 1}`, ok: false, count, err: e.message?.slice(0, 80) });
      }
      if (live) await sleep(1100);
    }
    setDryRunSink(null);
  }

  if (live) return '';
  const passed = results.filter(r => r.ok).length;
  const icon = (ok: boolean) => ok ? '✓' : '✗';
  const lines = results.map(r => `${icon(r.ok)} ${escapeHtml(r.name)}${r.err ? ` - <i>${escapeHtml(r.err)}</i>` : ''}`);
  return `<b>🧪 Test sweep: ${passed}/${results.length} passed</b>\n\n${lines.join('\n')}`;
}

async function main() {
  console.log('solgov bot started. Listening for commands...');
  await fetchBotUsername();
  await sendMessage('🟢 <b>solgov bot online.</b> Type /help for commands.');

  let failures = 0;
  while (true) {
    try {
      pruneBotState();
      const updates = await getUpdates();
      if (updates === null) {
        failures++;
        await new Promise(r => setTimeout(r, Math.min(30000, 1000 * 2 ** Math.min(failures, 5))));
        continue;
      }
      failures = 0;
      for (const update of updates) {
        // Each update is isolated: the offset has already moved past this batch, so a throw
        // here would otherwise silently drop every later update in it.
        try {
          await handleUpdate(update);
        } catch (e: any) {
          console.error(`[BOT] update ${update?.update_id} failed:`, e?.message?.slice(0, 200));
        }
      }
    } catch (e: any) {
      console.error('Poll error:', e.message);
    }
  }
}

async function handleUpdate(update: any): Promise<void> {
  if (update.callback_query) {
    const cb = update.callback_query;
    const msg = cb.message;
    const ctx = {
      userId: cb.from?.id || 0,
      chatId: msg?.chat?.id || 0,
      username: cb.from?.username || cb.from?.first_name,
      isPrivate: msg?.chat?.type === 'private',
      threadId: msg?.message_thread_id,
    };
    console.log(`Callback: ${cb.data} from @${ctx.username || ctx.userId}`);
    await answerCallbackQuery(cb.id);
    await handleCallback(cb.data || '', ctx);
    return;
  }

  const msg = update.message;
  const text = msg?.text;
  if (!text) return;

  const ctx = {
    userId: msg.from?.id || 0,
    chatId: msg.chat?.id || 0,
    username: msg.from?.username || msg.from?.first_name,
    isPrivate: msg.chat?.type === 'private',
    threadId: msg.message_thread_id,
  };

  const pending = pendingActions.get(ctx.userId);
  if (pending && !text.startsWith('/')) {
    if (Date.now() - pending.createdAt > PENDING_ACTION_TTL_MS) {
      pendingActions.delete(ctx.userId);
    } else {
      pendingActions.delete(ctx.userId);
      const actionToCmd: Record<PendingAction, string> = {
        subscribe: '/subscribe',
        report: '/report',
        check: '/check',
        nonce: '/nonce',
        unsubscribe: '/unsubscribe',
      };
      const cmdPrefix = actionToCmd[pending.action];
      if (cmdPrefix) {
        console.log(`Pending ${pending.action} resolved: ${text} from @${ctx.username || ctx.userId}`);
        await handleCommand(`${cmdPrefix} ${text}`, ctx);
      }
      return;
    }
  }

  if (text.startsWith('/')) {
    console.log(`Command: ${text} from @${ctx.username || ctx.userId} (${ctx.isPrivate ? 'DM' : 'group'})`);
    await handleCommand(text, ctx);
  }
}

if (require.main === module) {
  process.on('unhandledRejection', (reason: any) => {
    const msg = reason?.message || String(reason);
    console.error(`[UNHANDLED-REJECTION] ${String(msg).slice(0, 200)}`);
  });
  process.on('uncaughtException', (err: any) => {
    const msg = err?.message || String(err);
    console.error(`[UNCAUGHT-EXCEPTION] ${String(msg).slice(0, 200)}`);
  });
  main();
}
