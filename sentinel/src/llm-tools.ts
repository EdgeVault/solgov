// Matches the names people and alerts use to tracked protocols, and finds durable nonce instructions.

import { REBRAND_ALIASES } from './utils/display-names';

/** Lowercase letters and digits only, so "BisonFi (AMM)" and "bisonfi-amm" match. */
export function normaliseName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Normalised forms of a name: the whole name, the name without a parenthesised part, and the
// parenthesised part on its own. "Save (Solend)" yields savesolend / save / solend, and an alert label
// such as "BisonFi (AMM)" yields bisonfiamm / bisonfi, so it still reaches the plain "BisonFi" entry.
function nameForms(s: string): string[] {
  const forms = [normaliseName(s), normaliseName(s.replace(/\([^)]*\)/g, ' '))];
  for (const m of s.matchAll(/\(([^)]*)\)/g)) forms.push(normaliseName(m[1]));
  return Array.from(new Set(forms.filter(Boolean)));
}

// Shortest query that may match by prefix; shorter queries must match exactly.
const MIN_PREFIX_LEN = 3;

function matchRank(key: string, query: string): 0 | 1 | 2 {
  const keyForms = nameForms(key);
  const queryForms = nameForms(query).map(q => REBRAND_ALIASES[q] ?? q);
  if (queryForms.some(q => keyForms.includes(q))) return 2;
  if (queryForms.some(q => q.length >= MIN_PREFIX_LEN && keyForms.some(k => k.startsWith(q)))) return 1;
  return 0;
}

// One-directional: the query must equal, or be a prefix of, the protocol name (or one of its forms).
// A longer query never matches a shorter name, so "Drift BonkDAO" does not resolve to "Drift".
export function nameMatches(key: string, query: string): boolean {
  return matchRank(key, query) > 0;
}

// Exact normalised match only (rebrand aliases included); no prefix matching.
export function resolveExactName(keys: string[], query: string): string | undefined {
  return keys.find(k => matchRank(k, query) === 2);
}

// Picks the best key for a query: the whole name as written, then an exact match on part of a name, then the
// first prefix match. "Onre Finance" has to reach that row and not "Onre Finance (treasury)".
export function resolveName(keys: string[], query: string): string | undefined {
  const whole = keys.find(k => normaliseName(k) === normaliseName(query));
  if (whole) return whole;
  let prefixHit: string | undefined;
  for (const k of keys) {
    const r = matchRank(k, query);
    if (r === 2) return k;
    if (r === 1 && prefixHit === undefined) prefixHit = k;
  }
  return prefixHit;
}

// System Program instructions that operate on a durable nonce account, as named by the jsonParsed
// encoding. The System Program does not log instruction names, so log scanning never sees these.
const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
const NONCE_IX_TYPES = new Set(['advanceNonce', 'initializeNonce', 'authorizeNonce', 'withdrawFromNonce']);

// Returns the first durable-nonce instruction type in a jsonParsed transaction (outer or inner), or null.
export function findNonceInstruction(tx: any): string | null {
  const outer: any[] = tx?.transaction?.message?.instructions || [];
  const inner: any[] = (tx?.meta?.innerInstructions || []).flatMap((i: any) => i?.instructions || []);
  for (const ix of [...outer, ...inner]) {
    const pid = typeof ix?.programId === 'string' ? ix.programId : ix?.programId?.toBase58?.();
    const t = ix?.parsed?.type;
    if (pid === SYSTEM_PROGRAM_ID && typeof t === 'string' && NONCE_IX_TYPES.has(t)) return t;
  }
  return null;
}
