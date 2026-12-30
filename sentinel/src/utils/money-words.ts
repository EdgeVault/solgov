// The amounts the bot and the alerts put beside a key or a program. They are the ones solgov.xyz shows: the
// daily count in program-money.json and DefiLlama's total for the whole protocol. An amount that is missing
// or old is left out, so a gap is never told as no money.

import * as fs from 'fs';
import * as path from 'path';
import { joined, whoIs } from './broadcast-text';
import { withA } from './event-words';
import { readJsonLoose } from './json-file';
import { escapeHtml } from './telegram-html';

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const TOO_OLD_MS = 3 * 86_400_000;
const WORTH_SAYING = 1000;

export interface ProgramAmount { usd: number; how: 'read' | 'llama' | 'none'; readAt: string; key?: { address: string; multisig: string | null; wallet: boolean } }
type Amounts = Record<string, ProgramAmount>;
interface Role { role: string; threshold?: string; timelock?: string; address?: string }
interface Entry { name: string; programs?: { name: string; id: string; authority?: string }[]; governanceRoles?: Role[] }

/** $8.43B, $285M, $5.2M, $165K, $53, written as on the site. */
export function usd(n: number): string {
  if (n >= 999.95e6) return `$${+(n / 1e9).toFixed(2)}B`;
  if (n >= 999_500) return `$${+(n / 1e6).toFixed(1)}M`;
  return n < 999.5 ? `$${Math.round(n)}` : `$${Math.round(n / 1000)}K`;
}
const day = (t: string | number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The daily count, without any amount that is more than three days old. */
export function programAmounts(dataDir = DATA_DIR, now = Date.now()): Amounts {
  const all: Amounts = readJsonLoose<any>(path.join(dataDir, 'program-money.json'), null)?.programs ?? {};
  return Object.fromEntries(Object.entries(all).filter(([, m]) => now - Date.parse(m?.readAt) < TOO_OLD_MS && m.usd >= 0));
}

// DefiLlama's names for each protocol, from the same list the site uses. The server keeps a copy in data/.
let slugs: Record<string, string[]> | null = null;
function slugsOf(name: string): string[] {
  if (!slugs) {
    const at = [path.join(__dirname, '..', '..', '..', 'public-dashboard', 'src', 'data', 'tvl-slugs.json'), path.join(DATA_DIR, 'tvl-slugs.json')].find(f => fs.existsSync(f));
    slugs = (at && readJsonLoose<any>(at, null)?.tvl) || {};
  }
  return slugs![name] ?? [];
}

/** The total for a protocol from what DefiLlama lists, or null when it lists none of it. */
export function totalFrom(tvl: Record<string, number>, name: string): number | null {
  const found = slugsOf(name).map(s => tvl[s]).filter((n): n is number => n > 0);
  return found.length ? found.reduce((a, b) => a + b, 0) : null;
}

// The last list the API gave. It is asked again after five minutes and used for a day when there is no answer.
let list: { at: string; tvl: Record<string, number> } | null = null, askedAt = 0;

/** The same total, asked of solgov's own API, which keeps DefiLlama's list. Null when there is no list from the last day. */
export async function totalValue(name: string, now = Date.now()): Promise<number | null> {
  if (!slugsOf(name).length) return null;
  if (!list || now - askedAt > 5 * 60_000) {
    try {
      const r = await fetch(process.env.SOLGOV_TVL_URL ?? `http://127.0.0.1:${process.env.SOLGOV_API_PORT || 3847}/api/tvl`, { signal: AbortSignal.timeout(5000) });
      const got: any = r.ok ? await r.json() : null;
      if (got?.tvl && got.at) { list = got; askedAt = now; }
    } catch { /* the last list is used */ }
  }
  return list && now - Date.parse(list.at) < 86_400_000 ? totalFrom(list.tvl, name) : null;
}

/** Protocols whose total is mostly SOL staked behind their own token, which their programs here don't hold. */
export const MOSTLY: Record<string, string> = { Drift: 'dSOL', 'Jupiter Agg': 'jupSOL', Jito: 'jitoSOL' };

/** What was counted in a program, to follow its name. Null when nobody counted it, so nothing is claimed about it. */
export function heldSay(programId: string, amounts: Amounts): string | null {
  const m = amounts[programId];
  if (!m) return null;
  if (m.how === 'none') return 'holds no money itself';
  const by = m.how === 'llama' ? 'DefiLlama' : 'solgov', on = day(m.readAt);
  return m.usd < 1 ? `had no money in it when ${by} counted on ${on}` : `holds ${usd(m.usd)}, which ${by} counted on ${on}`;
}

/** The total for a protocol in a sentence. Left out where most of it isn't in the programs. */
export const worthSay = (protocol: string, total: number | null): string | null =>
  (total && total >= WORTH_SAYING && !MOSTLY[protocol] ? `DefiLlama puts the total value of ${whoIs(protocol).name} at ${usd(total)}` : null);

// Why the amounts can differ from DefiLlama's total for the protocol.
const NOTE: Record<string, string> = {
  Orca: "DefiLlama gives one figure for all of Orca's pools, so the older ones can be counted twice.",
  Perena: 'DefiLlama gives one figure for the whole of Perena.',
  'Jupiter Lend': "DefiLlama's total is lower because it counts what Ethena supplied under Ethena.",
  Solayer: "DefiLlama's total is lower because it leaves out endoLNCK.",
  Kamino: 'Tokens staked in KFarms can stand for money already counted in another program here.',
};

/**
 * The programs each key can replace and the money inside them, for a protocol with more than one key. Null when
 * any of its programs has no recent amount or no known key. `rule` gives the live approvals of a multisig.
 */
export function moneyBehindKeys(entry: Entry | null, amounts: Amounts, rule: (multisig: string) => { need: number; of: number; wait: string | null } | null): string | null {
  const keys = new Map<string, { who: string; usd: number; programs: { name: string; usd: number }[] }>();
  let oldest = Infinity;
  for (const p of entry?.programs ?? []) {
    if (p.authority === 'IMMUTABLE') continue;
    const m = amounts[p.id], id = m?.key?.multisig ?? m?.key?.address;
    if (!m?.key || !id) return null;
    let k = keys.get(id);
    if (!k) {
      const role = entry!.governanceRoles?.find(r => r.address === id), live = m.key.multisig ? rule(id) : null;
      const listed = /^(\d+)\/(\d+)/.exec(role?.threshold ?? '');
      const r = live ?? (listed ? { need: +listed[1], of: +listed[2], wait: role?.timelock && role.timelock !== 'None' ? role.timelock : null } : null);
      if (!m.key.wallet && !r) return null;
      const name = role?.role.replace(/\s*\(.*\)\s*$/, '');
      k = { who: m.key.wallet ? `One ordinary wallet (${id.slice(0, 6)}...)` : `${name ?? 'The main multisig'}, ${r!.need} of ${r!.of} with ${r!.wait ? `${withA(r!.wait)} wait` : 'no wait'}`, usd: 0, programs: [] };
      keys.set(id, k);
    }
    k.usd += m.usd;
    k.programs.push({ name: p.name.replace(/ \((?=\w+[A-Z0-9])\w{5,6}\)$/, ''), usd: m.usd });
    oldest = Math.min(oldest, Date.parse(m.readAt));
  }
  if (keys.size < 2) return null;
  const rows = [...keys.values()].sort((a, b) => b.usd - a.usd).map(k => {
    const full = k.programs.filter(p => p.usd >= 1).sort((a, b) => b.usd - a.usd), empty = k.programs.length - full.length;
    const inside = !full.length ? `No money was found in ${k.programs.length > 2 ? `its ${k.programs.length} programs` : joined(k.programs.map(p => p.name))}`
      : `In ${joined(full.map(p => (full.length > 1 ? `${p.name} (${usd(p.usd)})` : p.name)))}${empty ? `, and ${empty} other${empty === 1 ? '' : 's'} with none` : ''}`;
    return `<b>${full.length ? usd(k.usd) : 'No money'}</b> · ${escapeHtml(k.who)}\n${escapeHtml(inside)}`;
  });
  return `<b>The money behind each key</b>\n${rows.join('\n')}\n\nThis is what sits in the programs each key can replace, counted on ${day(oldest)}.${NOTE[entry!.name] ? ` ${escapeHtml(NOTE[entry!.name])}` : ''}`;
}
