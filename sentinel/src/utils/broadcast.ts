// Sends posts to the public Telegram channel: a picture card with a caption and buttons, or the same words
// as text when the card can't be drawn or sent.

import * as path from 'path';
import type { MultisigSnapshot } from '../detectors/multisig-config';
import { cardPng } from './broadcast-card';
import { changePost, type Post } from './broadcast-text';
import { readJsonStrict, writeJsonAtomic } from './json-file';
import { postTelegram } from './telegram-post';

const PUBLIC_THREAD = 21;

function place(): Record<string, string | number> {
  const channel = process.env.TELEGRAM_PUBLIC_CHANNEL_ID;
  return channel ? { chat_id: channel } : { chat_id: process.env.TELEGRAM_CHAT_ID || '', message_thread_id: PUBLIC_THREAD };
}

export async function broadcast(post: Post): Promise<'picture' | 'text' | 'failed'> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) { console.log('[PUBLIC]', post.html); return 'failed'; }
  const markup = { inline_keyboard: [post.buttons.map(b => ({ text: b.text, url: b.url }))] };
  const png = cardPng(post.card);
  if (png) {
    try {
      const form = new FormData();
      for (const [k, v] of Object.entries({ ...place(), caption: post.html, parse_mode: 'HTML', reply_markup: JSON.stringify(markup) })) form.append(k, String(v));
      form.append('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'solgov.png');
      const resp = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
      if (resp.ok) return 'picture';
      console.error(`[PUBLIC] picture refused: ${resp.status} ${(await resp.text().catch(() => '')).slice(0, 160)}`);
    } catch (e: any) {
      // The picture may have arrived even though the answer didn't, and a repeat is worse than a gap here.
      if (e?.name === 'TimeoutError') { console.error('[PUBLIC] no answer to the picture post; not repeated'); return 'failed'; }
      console.error('[PUBLIC] picture post failed:', String(e?.message).slice(0, 120));
    }
  }
  const sent = await postTelegram({ ...place(), text: post.html, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: markup }, '[PUBLIC]');
  return sent ? 'text' : 'failed';
}

// ---- Multisig changes -------------------------------------------------------------------------------

// Teams often change a multisig in several transactions, such as adding one signer and then removing
// another. The channel waits until it has been still for a while and then posts the whole change once.
const STILL_MS = 2 * 60_000, LONGEST_MS = 10 * 60_000;
const FILE = path.join(__dirname, '..', '..', 'data', 'broadcast-waiting.json');

interface Waiting { label: string; address: string; before: MultisigSnapshot; after: MultisigSnapshot; first: string; last: string; older?: boolean; named: Record<string, string> }
const waiting = new Map<string, Waiting>();
const timers = new Map<string, NodeJS.Timeout>();

// Kept on disk so a restart in the middle doesn't lose the post.
const save = () => { try { writeJsonAtomic(FILE, Object.fromEntries(waiting)); } catch (e: any) { console.error('[PUBLIC] waiting posts not saved:', e?.message); } };

/** The change so far with a newer one added: it starts where the first began and ends where the last did. */
export function addChange(sofar: Waiting | undefined, next: Omit<Waiting, 'first' | 'last'>, at: string): Waiting {
  return sofar ? { ...next, before: sofar.before, first: sofar.first, last: at, named: { ...sofar.named, ...next.named } } : { ...next, first: at, last: at };
}

async function send(address: string): Promise<void> {
  const w = waiting.get(address);
  timers.delete(address);
  if (!w) return;
  waiting.delete(address);
  save();
  await broadcast(changePost({ ...w, at: new Date(w.last) }));
}

function schedule(w: Waiting): void {
  const old = timers.get(w.address);
  if (old) clearTimeout(old);
  const due = Math.min(Date.parse(w.last) + STILL_MS, Date.parse(w.first) + LONGEST_MS);
  timers.set(w.address, setTimeout(() => { send(w.address).catch(e => console.error('[PUBLIC] post failed:', e?.message)); }, Math.max(0, due - Date.now())));
}

export function queueMultisigChange(next: Omit<Waiting, 'first' | 'last'>, at = new Date()): void {
  const w = addChange(waiting.get(next.address), next, at.toISOString());
  waiting.set(next.address, w);
  save();
  schedule(w);
}

/** Called once when the listener starts. */
export function resumeWaiting(): void {
  try {
    for (const w of Object.values(readJsonStrict<Record<string, Waiting>>(FILE, {}))) { waiting.set(w.address, w); schedule(w); }
    if (waiting.size) console.log(`[PUBLIC] ${waiting.size} waiting post(s) picked up`);
  } catch (e: any) { console.error('[PUBLIC] waiting posts not read:', e?.message); }
}
