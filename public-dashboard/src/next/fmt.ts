// Display helpers only. No facts are derived here; values come from the model.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// An answer that says solgov has nothing to show here. It is drawn quieter than a real one.
export const isBlank = (v: unknown): boolean => typeof v === 'string' && /^(Not (checked|read|found|recorded|published)|None named|N\/A|Loading)$/.test(v)

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

// Stored notes use developer words. On the page they read as the rest of the site does: "upgrade key",
// "transactions", "7 Dec 2026". The stored text is left alone, since the API and the bot use it too.
const SWAPS: [RegExp, string][] = [
  [/; stale \(index [^)]*\)/g, ''],
  [/\(on-chain verified(?:, )?/g, '(read on-chain, '],
  [/\bon-chain verified\b/g, 'read on-chain'],
  [/, \)/g, ')'],
  [/\bupgrade authorities\b/g, 'upgrade keys'],
  [/\bsingle key upgrade authority\b/gi, 'One wallet holds the upgrade key'],
  [/\b(holds?|holding|held|moved|confirms|that|20\d\d) (program )?upgrade authority\b/gi, '$1 the $2upgrade key'],
  [/\bUpgrade authority\b/g, 'Upgrade key'],
  [/\bupgrade authority\b/g, 'upgrade key'],
  [/\b(an? |the )?external configAuthority\b/g, '$1outside admin key'],
  [/\ban outside\b|\ba outside\b/g, 'an outside'],
  [/\bconfigAuthority\b/g, 'admin key'],
  [/\bConfig admin\b/g, 'Settings admin'],
  [/\bconfig(uration)? (changes?|transactions?)\b/g, 'setting $2'],
  [/\bmultisig config\b/g, 'multisig settings'],
  [/\bopsec\b/g, 'security'],
  [/\bLSTs\b/g, 'staking tokens'],
  [/\bLST\b/g, 'staking token'],
  [/\btxs\b/g, 'transactions'],
  [/\btx\b/g, 'transaction'],
  [/\(s\)/g, 's'],
  [/\bsocialised\b/g, 'shared'],
  [/\bmoved to reduce-only\b/g, 'changed so that positions can only be closed'],
  [/\bwhitehat bounty\b/g, 'reward'],
]
export const plain = (t: string): string =>
  SWAPS.reduce((s, [from, to]) => s.replace(from, to), t)
    .replace(/\b20\d\d-\d\d-\d\dT[\d:.]+Z/g, (d) => fmtDateTime(d))
    .replace(/\b(20\d\d-\d\d-\d\d)\b(?!T)/g, (d) => fmtDate(d))

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${fmtDate(iso)} at ${hh}:${mm} UTC`
}

export function fmtTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

export function dayKey(iso: string): string {
  return iso.slice(0, 10)
}

// "live from DefiLlama", or "a snapshot from DefiLlama on 17 December 2026", to follow "TVL is".
export const tvlSay = (source: string): string => source.replace(/^Live/, 'live').replace(/^Snapshot/, 'a snapshot').replace(/, (.*)$/, (_, d: string) => ` on ${fmtDate(d)}`)

export function fmtTvl(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return 'Not reported'
  if (n >= 1e9) return `$${(n / 1e9).toFixed(n >= 1e10 ? 1 : 2).replace(/\.?0+$/, '')}B`
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1).replace(/\.0$/, '')}M`
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`
  return `$${Math.round(n)}`
}

export function fmtDuration(secs: number): string {
  if (secs < 3600) return `${Math.round(secs / 60)} min`
  if (secs % 86400 === 0 && secs >= 2 * 86400) return `${secs / 86400} days`
  const h = secs / 3600
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`
}

// The same length of time in a sentence: "12 hours", "10 minutes".
export function spoken(secs: number): string {
  const one = (n: number, w: string) => `${Number.isInteger(n) ? n : n.toFixed(1)} ${w}${n === 1 ? '' : 's'}`
  return secs < 3600 ? one(Math.round(secs / 60), 'minute') : secs % 86400 === 0 && secs >= 2 * 86400 ? one(secs / 86400, 'day') : one(secs / 3600, 'hour')
}

// "a", "a and b", "a, b and c".
export const joined = (l: string[]): string => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`)

// "Squads V3", "The Serum multisig".
export const noTimelockName = (version?: string | null): string => (!version ? 'This multisig' : / Multisig$/.test(version) ? `The ${version.replace(/ Multisig$/, '')} multisig` : version)

// How long an approved change waits, as the second half of a sentence.
export function waitText(secs: number | null | undefined, text: string | null | undefined, kind: string, version?: string | null): string {
  if (secs != null && secs > 0) return `and then it waits ${spoken(secs)} before it can run`
  if (kind === 'dao') return text && !/none/i.test(text) ? `and the wait is ${lower(text)}` : 'and the wait is set by the DAO rules'
  if (secs === 0) return "and there's no timelock"
  // Squads V3 and the Serum multisig were built without a timelock, so there is no setting to read.
  if (text && /^N\/A/i.test(text)) return `and ${noTimelockName(version).replace(/^Th/, 'th')} has no timelock setting`
  if (text && !/^(none|unknown)$/i.test(text)) return `and the wait is ${lower(text)}`
  return "and the wait isn't recorded"
}

function lower(t: string): string {
  return t.replace(/^N\/A/i, 'not available').replace(/^(DAO governance)$/i, 'set by the DAO rules')
}

export function short(key: string | null | undefined): string {
  if (!key) return ''
  return key.length > 12 ? `${key.slice(0, 4)}...${key.slice(-4)}` : key
}

// "The latest on-chain read was 17 Dec 2026 at 09:00 UTC and the oldest was 16 Dec 2026 at 21:00 UTC."
export function readSpan(newest: string | null, oldest: string | null): string {
  if (!newest) return ''
  const a = fmtDateTime(newest), b = oldest ? fmtDateTime(oldest) : a
    return `The latest on-chain read was ${a}${a === b ? '' : ` and the oldest was ${b}`}.`
}

export const hours = (h: number): string =>
  h >= 48 ? `${Math.round(h / 24)} days` : h >= 1 ? `${h.toFixed(1).replace(/\.0$/, '')}h` : h > 0 ? `${Math.max(1, Math.round(h * 60))} min` : 'under a minute'
export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`
