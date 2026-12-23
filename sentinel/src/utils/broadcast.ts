// Sends a post to the public Telegram channel or to one person: a picture card with a caption and buttons, or the same words
// as text when the card can't be drawn or sent.

import * as path from 'path';
import type { MultisigSnapshot } from '../detectors/multisig-config';
import { cardPng } from './broadcast-card';
import { changePost, type Post } from './broadcast-text';
import { readJsonStrict, writeJsonAtomic } from './json-file';
import { splitTelegramHtml } from './telegram-html';
import { postTelegram } from './telegram-post';

const PUBLIC_THREAD = 21;

function place(): Place {
  const channel = process.env.TELEGRAM_PUBLIC_CHANNEL_ID;
  return channel ? { chat_id: channel } : { chat_id: process.env.TELEGRAM_CHAT_ID || '', message_thread_id: PUBLIC_THREAD };
}

type Place = Record<string, string | number>;
type Key = { text: string; url: string } | { text: string; callback_data: string };
interface Ready { html: string; markup: { inline_keyboard: Key[][] }; photo: Buffer | string | null }

/** A post with its card drawn. After the first send `photo` is Telegram's own id for the picture, so it's uploaded once. */
export const ready = (post: Post, more: Key[][] = []): Ready => ({ html: post.html, markup: { inline_keyboard: [post.buttons, ...more].filter(r => r.length) }, photo: cardPng(post.card) });

export async function sendPost(to: Place, m: Ready, tag: string): Promise<'picture' | 'text' | 'failed'> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) { console.log(tag, m.html); return 'failed'; }
  for (let attempt = 1; m.photo && attempt <= 2; attempt++) {
    try {
      const form = new FormData();
      for (const [k, v] of Object.entries({ ...to, caption: m.html, parse_mode: 'HTML', reply_markup: JSON.stringify(m.markup) })) form.append(k, String(v));
      if (typeof m.photo === 'string') form.append('photo', m.photo);
      else form.append('photo', new Blob([new Uint8Array(m.photo)], { type: 'image/png' }), 'solgov.png');
      const resp = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
      const answer: any = await resp.json().catch(() => null);
      if (resp.ok) { m.photo = answer?.result?.photo?.at(-1)?.file_id ?? m.photo; return 'picture'; }
      console.error(`${tag} picture refused: ${resp.status} ${String(answer?.description ?? '').slice(0, 160)}`);
      if (resp.status === 403) return 'failed';                   // the person has blocked the bot
      if (resp.status !== 429 || attempt === 2) break;
      await new Promise(r => setTimeout(r, Math.min(Number(answer?.parameters?.retry_after) || 1, 60) * 1000));
    } catch (e: any) {
      // The picture may have arrived even though the answer didn't, and a repeat is worse than a gap here.
      if (e?.name === 'TimeoutError') { console.error(`${tag} no answer to the picture post; not repeated`); return 'failed'; }
      console.error(`${tag} picture post failed:`, String(e?.message).slice(0, 120));
      break;
    }
  }
  const sent = await postTelegram({ ...to, text: splitTelegramHtml(m.html)[0], parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: m.markup }, tag);
  return sent ? 'text' : 'failed';
}

export const broadcast = (post: Post) => sendPost(place(), ready(post), '[PUBLIC]');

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
