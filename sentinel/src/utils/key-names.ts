// Says who holds a key from the start of its address, using the files the scanner already keeps. Nothing is
// read from the chain, so a key that isn't in them gets no name rather than a guess.

import * as path from 'path';
import { buildHolderRegistry, isWallet } from '../admin-watch';
import { describeHolder } from '../detectors/holder';
import type { KeyName } from './event-words';
import { readJsonLoose } from './json-file';
import { isKnownQuantum } from './quantum-keys';

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const votes = (p: unknown) => p === 'Full' || String(p).includes('Vote');

let registry: ReturnType<typeof buildHolderRegistry> | null = null;

/** `rows` is monitor-state.json, for a caller that has already read it. */
export function keyNames(dataDir = DATA_DIR, rows?: Record<string, any>): KeyName {
  registry ??= buildHolderRegistry();
  const reg = registry.reg;
  let state: Record<string, any> | null = rows ?? null, holders: Map<string, string> | null = null;
  const load = () => {
    state ??= readJsonLoose<Record<string, any>>(path.join(dataDir, 'monitor-state.json'), null as any) ?? {};
    if (holders) return holders;
    holders = new Map();
    const snap = readJsonLoose<any>(path.join(dataDir, 'admin-watch.json'), null);
    for (const t of snap?.targets ?? []) for (const f of t.fields ?? []) if (f.kind !== 'pending' && f.value && f.holderText) holders.set(f.value, f.holderText);
    return holders;
  };
  const seen = new Map<string, string | null>();
  const find = (start: string): string | null => {
    const watched = load();
    // Two different keys can share a short start, and then neither is named.
    const starts = (keys: Iterable<string>) => { const hits = new Set([...keys].filter(k => k.startsWith(start))); return hits.size === 1 ? [...hits][0] : null; };
    const vault = starts(reg.keys());
    if (vault) {
      const { name, multisig } = reg.get(vault)!;
      const row: any = Object.values(state!).find((r: any) => r?.address === multisig);
      const perms = row?.memberPerms ? Object.values(row.memberPerms) : null;
      const voters = perms?.length ? perms.filter(votes).length : row?.members?.length;
      if (row?.threshold > 0 && voters) return describeHolder({ kind: 'multisig-vault', address: multisig, multisigName: name, threshold: row.threshold, memberCount: voters, timeLock: row.timeLock ?? 0, configAuthority: row.configAuthority ?? 'autonomous' });
      return watched.get(vault) ?? `${name} vault`;
    }
    const held = starts(watched.keys());
    if (held) return watched.get(held)!;
    const full = starts(Object.values(state!).flatMap((r: any) => (r?.programAuthorities ? (Object.values(r.programAuthorities) as string[]) : [])));
    if (full && isKnownQuantum(full)) return describeHolder({ kind: 'untracked', address: full, quantum: true });
    return full && isWallet(full) ? describeHolder({ kind: 'untracked', address: full, wallet: true }) : null;
  };
  return start => { if (!seen.has(start)) seen.set(start, find(start)); return seen.get(start)!; };
}
