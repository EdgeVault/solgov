// Which tracked protocol a label belongs to. Alerts, the activity log and the program watch list label
// events by part ("Kamino (kLend)") and still carry names a protocol used earlier ("Marginfi (LIP)").

import { nameMatches, normaliseName } from '../llm-tools';
import { REBRAND_ALIASES } from './display-names';

const FORMER: Record<string, string> = {
  marginfi: 'Project 0',
  save: 'Save (Solend)',
  solend: 'Save (Solend)',
  savesolend: 'Save (Solend)',
  pumpfun: 'Pumpfun + PumpSwap',
  pumpswap: 'Pumpfun + PumpSwap',
  huma: 'Huma Finance',
};

const bare = (label: string) => label.replace(/\s*\(.*\)\s*$/, '').trim();

// "Marginfi (Lending V2)" becomes "Project 0" and "Kamino (kLend)" becomes "Kamino".
export function protocolOf(label: string): string {
  const s = String(label || '').trim();
  const known = FORMER[normaliseName(s)];
  if (known) return known;
  return FORMER[normaliseName(bare(s))] ?? (bare(s) || s);
}

const key = (name: string) => { const n = normaliseName(name); return REBRAND_ALIASES[n] ?? n; };
export const sameProtocol = (a: string, b: string): boolean => key(protocolOf(a)) === key(protocolOf(b));

// Whether someone following `followed` gets an event labelled `label`. A protocol name covers all of its
// parts, a part covers itself and the protocol's own events, and the start of a name covers every
// protocol that begins with it ("jupiter").
export function follows(label: string, followed: string): boolean {
  const isPart = protocolOf(followed) !== followed.trim() && bare(followed) !== followed.trim();
  if (isPart) return normaliseName(label) === normaliseName(followed) || (bare(label) === label.trim() && sameProtocol(label, followed));
  return sameProtocol(label, followed) || nameMatches(protocolOf(label), followed);
}
