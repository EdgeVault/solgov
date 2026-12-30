// A closer look at a critical alert. Fixed rules read the chain and solgov's own log and write the answer, so the
// same facts always give the same report. It goes to the internal thread only when one of the rules finds something.

import 'dotenv/config';
import * as path from 'path';
import type { Connection } from '@solana/web3.js';
import { readActivityLog, type ActivityEvent } from './activity-log';
import { isWallet } from './admin-watch';
import { findNonceInstruction } from './llm-tools';
import { dayOf, fullName, joined, timeOf, whoIs } from './utils/broadcast-text';
import { EVENT_LABELS, sayEvent, times, type KeyName } from './utils/event-words';
import { readJsonLoose } from './utils/json-file';
import { keyNames } from './utils/key-names';
import { sameProtocol } from './utils/protocol-names';
import { isKnownQuantum } from './utils/quantum-keys';
import { openConnection, readTransaction, rpcCall } from './utils/rpc-read';
import { escapeHtml, splitTelegramHtml } from './utils/telegram-html';

const RISK_THREAD = 75;
const DEPLOYS = path.join(__dirname, '..', 'data', 'program-deploys.json');
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const NEW_WALLET = 14 * DAY;       // a wallet first used within this is said to be new
const RECENT_CHANGE = 14 * DAY;    // how far back to look for other changes to who is in control
const LONG_QUIET = 90 * DAY;       // code left alone for this long before the update
const SAME_EVENT = 10 * MINUTE;    // the alert's own row in the log
const NOT_AGAIN = 6 * HOUR;
const HISTORY = 1000, NONCE_LOOKS = 5, SHOWN = 5;

// Changes to who is in control. An ordinary transaction or approval is not one.
const CONTROL = /^(Signer|Voters|Threshold|Timelock|TimeLock|Config|Authority|GovernanceConfig|ExternalAdminKey|Admin)/;

export interface Alert { protocol: string; type: string; programId?: string; authority?: string; at: Date }
export interface Seen {
  wallet: { firstUsed: number | null; nonceAt: number | null } | null; // null when a wallet isn't behind the alert
  updates: number[];               // earlier code updates of this program, newest first
  changes: ActivityEvent[];        // other changes to who is in control, oldest first
  logFrom: number | null;          // how far back the log goes
}

const agoWords = (ms: number): string => {
  const n = ms < 2 * HOUR ? Math.max(1, Math.round(ms / MINUTE)) : ms < 2 * DAY ? Math.round(ms / HOUR) : Math.round(ms / DAY);
  return `${n} ${ms < 2 * HOUR ? 'minute' : ms < 2 * DAY ? 'hour' : 'day'}${n === 1 ? '' : 's'}`;
};
const isUpdate = (a: Alert) => a.type === 'ProgramUpgrade';
const isVote = (a: Alert) => a.type === 'VoteConcentration';

/** What the log and the last deploy scan already know about the alert. */
export function fromLog(a: Alert, log: ActivityEvent[], lastDeploy: string | null): Omit<Seen, 'wallet'> {
  const at = a.at.getTime(), own = (e: ActivityEvent) => sameProtocol(e.protocol, a.protocol);
  const when = (e: ActivityEvent) => Date.parse(e.timestamp);
  const before = log.filter(e => when(e) <= at).sort((x, y) => when(x) - when(y));
  const updates = before.filter(e => e.type === 'ProgramUpgrade' && own(e) && !!a.programId && e.detail.includes(a.programId.slice(0, 12))).map(when);
  if (lastDeploy) updates.push(Date.parse(lastDeploy));
  const earlier = [...new Set(updates)].filter(t => at - t > SAME_EVENT).sort((x, y) => y - x);
  return {
    updates: earlier,
    changes: before.filter(e => own(e) && CONTROL.test(e.type) && at - when(e) < RECENT_CHANGE && !(e.type === a.type && at - when(e) < SAME_EVENT)),
    logFrom: before.length ? when(before[0]) : null,
  };
}

/** What stands out, and what was checked and didn't. */
export function findings(a: Alert, s: Seen, nameOf: KeyName = () => null): { odd: string[]; rest: string[] } {
  const odd: string[] = [], rest: string[] = [], at = a.at.getTime(), who = whoIs(a.protocol).name;
  const wallet = isVote(a) ? 'The wallet with the most yes votes' : 'The wallet that can upgrade it';
  if (a.type === 'AuthorityChange') odd.push('The key that can upgrade this program changed');
  if (s.wallet) {
    const age = s.wallet.firstUsed === null ? null : at - s.wallet.firstUsed;
    if (age !== null && age < NEW_WALLET) odd.push(`${wallet} was first used only ${agoWords(age)} before this`);
    else rest.push(age === null ? `${wallet} has made ${HISTORY.toLocaleString('en-GB')} transactions or more` : `${wallet} was first used on ${dayOf(new Date(s.wallet.firstUsed!))}`);
    if (s.wallet.nonceAt !== null) rest.push(`A transaction with that wallet on ${dayOf(new Date(s.wallet.nonceAt))} used a durable nonce which lets a transaction be signed now and sent later`);
  }
  // A change that an earlier update already followed was reported then, so it is only listed again.
  const say = (e: ActivityEvent) => `${e.type === 'AuthorityChange' ? 'An upgrade key changed' : sayEvent(e, nameOf)} on ${dayOf(new Date(e.timestamp))}`;
  const said = (fresh: boolean) => [...new Set(s.changes.filter(e => (Date.parse(e.timestamp) > (s.updates[0] ?? 0)) === fresh).map(say))];
  const told = said(false), fresh = said(true).filter(x => !told.includes(x));
  odd.push(...fresh.slice(-SHOWN));
  if (fresh.length > SHOWN) odd.push(`solgov logged ${fresh.length - SHOWN} earlier changes to who controls ${who} in the 14 days before this`);
  rest.push(...told.slice(-SHOWN));
  const back = s.logFrom === null ? 0 : Math.min(14, Math.floor((at - s.logFrom) / DAY));
  if (!s.changes.length && back > 0) rest.push(`solgov logged no other change to who controls ${who} in the ${back} days before this`);
  if (isUpdate(a) && s.updates.length) {
    const quiet = at - s.updates[0], month = s.updates.filter(t => at - t < 30 * DAY).length;
    if (quiet >= LONG_QUIET) odd.push(`This is the first update to its code in ${agoWords(quiet)}`);
    else rest.push(month ? `Its code was also updated ${times(month)} in the 30 days before this` : `Its code was last updated on ${dayOf(new Date(s.updates[0]))}`);
  }
  return { odd, rest };
}

export function report(a: Alert, f: { odd: string[]; rest: string[] }): string {
  const list = (xs: string[]) => xs.map(x => `• ${escapeHtml(x)}`).join('\n');
  const what = isUpdate(a) ? 'Code updated' : a.type === 'AuthorityChange' ? 'Upgrade key changed' : isVote(a) ? 'One wallet holds most of the yes vote' : EVENT_LABELS[a.type] ?? 'Alert';
  return [
    `🔎 <b>A closer look at ${escapeHtml(fullName(a.protocol))}</b>\n${what} on ${timeOf(a.at)}`,
    ...(f.odd.length ? [`<b>What stands out</b>\n${list(f.odd)}`] : []),
    ...(f.rest.length ? [`<b>Also checked</b>\n${list(f.rest)}`] : []),
  ].join('\n\n');
}

async function readWallet(conn: Connection, address: string): Promise<Seen['wallet']> {
  const rows = await rpcCall(conn, 'getSignaturesForAddress', [address, { limit: HISTORY }]) as { signature: string; blockTime: number | null }[];
  const oldest = rows.length < HISTORY ? rows[rows.length - 1]?.blockTime ?? null : null;
  let nonceAt: number | null = null;
  for (const r of rows.slice(0, NONCE_LOOKS)) {
    const tx = await readTransaction(conn, r.signature);
    if (tx && findNonceInstruction(tx)) { nonceAt = (r.blockTime ?? 0) * 1000 || null; break; }
  }
  return { firstUsed: oldest === null ? null : oldest * 1000, nonceAt };
}

export async function look(a: Alert, conn: Connection = openConnection()): Promise<{ odd: string[]; rest: string[] }> {
  const deploys = readJsonLoose<any>(DEPLOYS, null);
  const known = fromLog(a, readActivityLog(), (a.programId && deploys?.programs?.[a.programId]?.deployedAt) || null);
  const wallet = a.authority && (isWallet(a.authority) || isKnownQuantum(a.authority)) ? await readWallet(conn, a.authority) : null;
  return findings(a, { ...known, wallet }, keyNames());
}

async function post(html: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) { console.log(html); return; }
  for (const text of splitTelegramHtml(html)) {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', message_thread_id: RISK_THREAD }),
    });
    if (!r.ok) console.error(`[LOOK] Telegram said ${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
  }
}

const lately = new Map<string, number>();

/** Called on a critical alert. Nothing is posted when none of the rules finds anything. */
export async function lookAndPost(a: Alert): Promise<void> {
  const key = `${a.protocol}|${a.programId ?? ''}|${a.type}`, now = Date.now();
  for (const [k, t] of lately) if (now - t > NOT_AGAIN) lately.delete(k);
  if (lately.has(key)) return;
  lately.set(key, now);
  try {
    const f = await look(a);
    console.log(`[LOOK] ${a.protocol} ${a.type}: ${f.odd.length ? joined(f.odd) : 'nothing stands out'}`);
    if (f.odd.length) await post(report(a, f));
  } catch (e: any) {
    lately.delete(key);
    console.error(`[LOOK] ${a.protocol} could not be read: ${String(e?.message).slice(0, 120)}`);
  }
}
