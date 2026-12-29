// Reads solgov's own health check every 15 minutes and messages the solgov admins privately when some
// data has stopped updating, then again once it's back. A problem has to be there on two checks in a
// row before anything is sent, and one that lasts is repeated once a day.
//
//   npx tsx src/stale-watch.ts            check and send
//   npx tsx src/stale-watch.ts --dry      check and print only

import 'dotenv/config';
import * as path from 'path';
import { readJsonLoose, writeJsonAtomic } from './utils/json-file';
import { escapeHtml } from './utils/telegram-html';
import { postTelegram } from './utils/telegram-post';

const STATE_FILE = path.join(__dirname, '..', 'data', 'stale-watch.json');
const HEALTH_URL = process.env.SOLGOV_HEALTH_URL || 'http://localhost:3847/api/v1/health';
const RISK_TEAM_THREAD = 75;
const HOUR = 3_600_000;
const REPEAT_AFTER = 24 * HOUR - 5 * 60_000; // a little under a day, so the same check a day later sends it
export const API_DOWN = 'api';

export interface Surface { name: string; expectedHours: number; stampAt: string | null; stale: boolean; oldestEntry?: string }
export interface Problem { firstSeen: string; toldAt: string | null }
export type Problems = Record<string, Problem>;

const LABELS: Record<string, string> = {
  listener: 'The live listener',
  monitorState: 'Multisig signers and settings',
  adminWatch: 'Protocol settings and keys',
  integrity: 'The daily token and bridge check',
  activityLog: 'The activity log',
  govActivity: 'Multisig and DAO activity',
  programDeploys: 'Program code updates',
  independence: 'Signer independence',
  pendingUpgrades: 'Open proposals',
  verifiedBuilds: 'Verified builds',
  tokenTransparency: 'Who can create or freeze each token',
  oracleSources: 'Price sources',
  oracleConfig: 'Price source settings',
  daoRisk: 'DAO settings',
  composability: 'Links between protocols',
  spendingLimits: 'Multisig spending limits',
  exposure: 'Money on the map',
  issuers: 'Money from outside',
  stakePools: 'Staked SOL pools',
  programMoney: 'The money behind each key',
  multisigBalances: 'Multisig balances',
  chainRisk: 'The exploit list totals',
  tokenHolders: 'Where tokens are held',
  adminPath: 'Who controls the settings keys',
  circuitBreakers: 'Pause switches and limits',
  publicFixWatch: 'Public code fixes',
};
const label = (name: string) => LABELS[name] ?? name;

const span = (hours: number) => {
  if (hours < 1) { const m = Math.max(1, Math.round(hours * 60)); return `${m} minute${m === 1 ? '' : 's'}`; }
  const days = hours >= 48;
  const n = Math.round(days ? hours / 24 : hours);
  return `${n} ${days ? 'day' : 'hour'}${n === 1 ? '' : 's'}`;
};

// `surfaces` is null when the API gave no usable answer. What was already wrong with the data is then
// kept as it was, because nothing is known about it until the API answers again.
export function step(before: Problems, surfaces: Surface[] | null, now: number) {
  const at = new Date(now).toISOString();
  const wrong = surfaces ? surfaces.filter(s => s.stale).map(s => s.name) : [...Object.keys(before).filter(n => n !== API_DOWN), API_DOWN];
  const next: Problems = {}, tell: string[] = [];
  for (const name of wrong) {
    const was = before[name];
    next[name] = was ? { ...was } : { firstSeen: at, toldAt: null };
    if (!surfaces && name !== API_DOWN) continue;
    if (was && (!was.toldAt || now - Date.parse(was.toldAt) >= REPEAT_AFTER)) tell.push(name);
  }
  // Only something that was reported is worth saying is back.
  const back = Object.keys(before).filter(n => !next[n] && before[n].toldAt);
  return { next, tell, back };
}

export function message(tell: string[], back: string[], surfaces: Surface[] | null, problems: Problems, now: number): string {
  const parts: string[] = [];
  if (tell.includes(API_DOWN)) {
    parts.push(`<b>The solgov API isn't answering</b>\n\nIt hasn't answered for at least ${span((now - Date.parse(problems[API_DOWN].firstSeen)) / HOUR)}, so the site and the bot may be showing older data.`);
  }
  const stale = tell.filter(n => n !== API_DOWN);
  if (stale.length) {
    const lines = stale.map(n => {
      const s = surfaces!.find(x => x.name === n)!;
      const oldest = s.oldestEntry ? ` for ${escapeHtml(s.oldestEntry)}` : '';
      if (!s.stampAt) return `• <b>${escapeHtml(label(n))}</b> has no readable data at all`;
      const ago = span((now - Date.parse(s.stampAt)) / HOUR);
      return n === 'listener'
        ? `• <b>${label(n)}</b> was last connected ${ago} ago, so changes only show up when the next scan runs`
        : `• <b>${escapeHtml(label(n))}</b> last updated ${ago} ago${oldest} and the limit is ${span(s.expectedHours)}`;
    });
    parts.push(`<b>Some solgov data has stopped updating</b>\n\n${lines.join('\n')}`);
  }
  if (back.length) {
    const lines = back.map(n => `• <b>${n === API_DOWN ? 'The solgov API' : escapeHtml(label(n))}</b>`);
    parts.push(`<b>Working again</b>\n\n${lines.join('\n')}`);
  }
  return parts.join('\n\n');
}

async function readHealth(): Promise<Surface[] | null> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const list = ((await r.json()) as { surfaces?: Surface[] })?.surfaces;
      if (!Array.isArray(list) || !list.length) throw new Error('no list of data in the answer');
      return list;
    } catch (e: any) {
      console.error(`[stale-watch] attempt ${attempt}: ${e?.message}`);
      if (attempt < 3) await new Promise(done => setTimeout(done, 10_000));
    }
  }
  return null;
}

// To each admin's own chat with the bot, or to the risk team thread when no admin is set.
async function send(text: string): Promise<boolean> {
  const ids = (process.env.SOLGOV_BOT_ADMIN_IDS || '').split(',').map(s => s.trim()).filter(s => /^\d+$/.test(s));
  const rest = { text, parse_mode: 'HTML', disable_web_page_preview: true };
  const sent = await Promise.all(ids.map(chat_id => postTelegram({ chat_id, ...rest }, '[stale-watch]')));
  if (sent.some(Boolean)) return true;
  const chat = process.env.TELEGRAM_CHAT_ID;
  return !!chat && postTelegram({ chat_id: chat, message_thread_id: RISK_TEAM_THREAD, ...rest }, '[stale-watch]');
}

async function main() {
  const dry = process.argv.includes('--dry');
  const surfaces = (await readHealth())?.filter(s => s.name !== 'staleWatch') ?? null;
  const now = Date.now();
  // An unreadable file is treated as empty: the worst outcome is one repeated message.
  const before = readJsonLoose<{ problems?: Problems }>(STATE_FILE, {}).problems ?? {};
  const { next, tell, back } = step(before, surfaces, now);
  console.log(`[stale-watch] ${new Date(now).toISOString()} ${surfaces ? `${surfaces.length} read, ${surfaces.filter(s => s.stale).length} stale` : 'API not answering'}, ${tell.length} to report, ${back.length} back`);
  const text = tell.length || back.length ? message(tell, back, surfaces, next, now) : '';
  if (dry) { console.log(text || 'nothing to send'); return; }

  let failed = false;
  if (text) {
    if (await send(text)) for (const n of tell) next[n].toldAt = new Date(now).toISOString();
    else { failed = true; for (const n of back) next[n] = before[n]; } // both are tried again next time
  }
  writeJsonAtomic(STATE_FILE, { checkedAt: new Date(now).toISOString(), problems: next });
  if (failed) throw new Error('the message was not delivered');
}

if (require.main === module) main().catch(e => { console.error(`[stale-watch] ${e.message}`); process.exit(1); });
