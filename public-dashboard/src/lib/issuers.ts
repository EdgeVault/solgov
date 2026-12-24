// The live read of tokens issued from outside Solana (sentinel/src/issuers-scan.ts), and how each key is put in words.

export interface Key { address: string; kind: 'multisig' | 'key' | 'program'; m?: number; n?: number; wait?: number; multisig?: string; signers?: { key?: number; program?: number; multisig?: number }; by?: Key | null }
export interface IssuedToken { symbol: string; mint: string; usd: number | null; everywhere: number | null; supply: number; create: Key | null; freeze: Key | null; takeBack: Key | null; pause: Key | null; paused: boolean; readAt: string }
export interface ExchangeHeld { name: string; usd: number; wallets: number | null; tokens: { symbol: string; usd: number }[]; readAt: string }
export interface ExchangePool { symbol: string; exchange: string; usd: number; manager: Key; readAt: string }
export interface LiveIssuers {
  scannedAt: string; tokens: IssuedToken[]; shares: IssuedToken[]; exchanges: ExchangeHeld[]; pools: ExchangePool[]; failed: string[];
  circle: { bridge: Key | null; gateway: Key | null; premint: number; perTransfer: number; checks: { m: number; n: number }; paused: boolean; readAt: string } | null;
}

export const isIssuers = (x: unknown): x is LiveIssuers => {
  const s = x as LiveIssuers | null;
  return !!s && typeof s === 'object' && typeof s.scannedAt === 'string' && Array.isArray(s.tokens) && s.tokens.length > 0 && Array.isArray(s.shares) && Array.isArray(s.exchanges) && Array.isArray(s.pools);
};

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const hours = (s: number) => `${+(s / 3600).toFixed(1)}h`;

// A short answer to who holds a power, with a second line where there is more to say.
export function keySay(k: Key | null, none = 'Nobody'): { v: string; s?: string } {
  if (!k) return { v: none };
  if (k.kind === 'key') return { v: 'One key' };
  if (k.kind === 'multisig') {
    const of = k.signers && k.m === 1
      ? [k.signers.key ? count(k.signers.key, 'key') : '', k.signers.multisig ? count(k.signers.multisig, 'multisig') : '', k.signers.program ? count(k.signers.program, 'program') : ''].filter(Boolean).join(' and ')
      : k.wait === undefined ? undefined : k.wait > 0 ? `then a ${hours(k.wait)} wait` : 'no timelock';
    return { v: k.m === 1 ? `Any 1 of ${k.n}` : `${k.m} of ${k.n}`, s: of };
  }
  if (k.by === undefined) return { v: 'A program' };
  if (k.by === null) return { v: 'A program', s: "its code can't change" };
  const by = keySay(k.by);
  return { v: 'A program', s: k.by.kind === 'program' ? 'run by another program' : `changed by ${by.v.toLowerCase()}` };
}

// Whether one ordinary key is enough on its own, leaving out keys held by a multisig or a program.
export const oneKey = (k: Key | null): boolean => k?.kind === 'key' || (k?.kind === 'multisig' && k.m === 1 && !!k.signers?.key);

// How much of a token sits in the exchange wallets that were read, largest first.
export const onExchanges = (s: LiveIssuers, symbol: string): { name: string; usd: number }[] =>
  s.exchanges.flatMap(e => { const t = e.tokens.find(x => x.symbol === symbol); return t ? [{ name: e.name, usd: t.usd }] : []; }).sort((a, b) => b.usd - a.usd);

export interface SharedKey { keys: string[]; tokens: IssuedToken[]; can: { what: string[]; tokens: IssuedToken[] }[] }
const POWERS: [keyof Pick<IssuedToken, 'create' | 'freeze' | 'takeBack' | 'pause'>, string][] = [['create', 'create more'], ['freeze', 'freeze'], ['takeBack', 'take back'], ['pause', 'pause']];

// Ordinary keys that reach more than one token, the largest reach first. Keys over the same tokens are put together,
// and each power says which of the tokens it covers.
export function sharedKeys(tokens: IssuedToken[]): SharedKey[] {
  const worth = (l: IssuedToken[]) => l.reduce((n, t) => n + (t.usd ?? 0), 0), bySize = (l: Iterable<IssuedToken>) => [...l].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0)), idOf = (l: Iterable<IssuedToken>) => [...l].map(t => t.mint).sort().join();
  const reach = new Map<string, Map<string, Set<IssuedToken>>>();
  const add = (address: string, what: string, t: IssuedToken) => { const x = reach.get(address) ?? reach.set(address, new Map()).get(address)!; (x.get(what) ?? x.set(what, new Set()).get(what)!).add(t); };
  for (const t of tokens) for (const [k, what] of POWERS) {
    const key = t[k];
    if (key?.kind === 'key') add(key.address, what, t);
    if (key?.kind === 'program' && key.by?.kind === 'key') add(key.by.address, 'change the program', t);
  }
  const groups = new Map<string, { keys: string[]; all: Set<IssuedToken>; can: Map<string, Set<IssuedToken>> }>();
  for (const [address, can] of reach) {
    const all = new Set([...can.values()].flatMap(x => [...x]));
    if (all.size < 2) continue;
    const g = groups.get(idOf(all)) ?? groups.set(idOf(all), { keys: [], all, can: new Map() }).get(idOf(all))!;
    g.keys.push(address);
    for (const [what, l] of can) g.can.set(what, new Set([...(g.can.get(what) ?? []), ...l]));
  }
  return [...groups.values()].map(g => {
    const sets = new Map<string, { what: string[]; tokens: IssuedToken[] }>();
    for (const [what, l] of g.can) (sets.get(idOf(l)) ?? sets.set(idOf(l), { what: [], tokens: bySize(l) }).get(idOf(l))!).what.push(what);
    return { keys: g.keys, tokens: bySize(g.all), can: [...sets.values()].sort((a, b) => b.tokens.length - a.tokens.length) };
  }).sort((a, b) => worth(b.tokens) - worth(a.tokens));
}
