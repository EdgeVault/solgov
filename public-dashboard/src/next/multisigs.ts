// The multisigs a protocol runs, main one first, so a page can draw any of them. Approvals, voters and
// timelock come from the live read of each address. An entry with no address comes from the team's own
// disclosure and is marked as such.

import type { GovernanceRole, Protocol } from '../data/protocols';
import type { GovActivityEntry, LiveDataResult, MultisigMoney } from '../hooks/useLiveData';
import { canVote } from '../lib/roles';
import { formatTimelock } from '../lib/time';
import { joined, plain } from './fmt';
import { usd } from '../../../solgov-mcp/src/explain';
import { parseDuration } from './history';
import type { PathState } from './ChangePath';
import type { SignerView } from './model';

export interface MultisigView {
  id: string;                 // used in the page address: ?multisig=lend-council
  name: string;               // "Lend Deployer"
  scope: string | null;       // what it controls
  address: string | null;
  basis: 'read' | 'recorded' | 'disclosed' | 'announced';
  main: boolean;
  path: PathState;
  signers: SignerView[] | null;
  readAt: string | null;
  use: GovActivityEntry | null;
  money: MultisigMoney | null; // what its own vaults hold
}

export const BASIS: Record<MultisigView['basis'], string> = {
  read: 'Read on-chain',
  recorded: 'Read on-chain',
  disclosed: 'Team disclosure',
  announced: 'Announced by the team',
};

const shortKey = (k: string) => (k.length > 12 ? `${k.slice(0, 4)}...${k.slice(-4)}` : k);
export const signerView = (m: { key: string; role: string }): SignerView => ({
  key: m.key, short: shortKey(m.key), role: m.role, canVote: canVote(m.role), canPropose: /Full|Propose/.test(m.role), canExecute: /Full|Execute/.test(m.role),
});

// "Program upgrade (Steward, Validator History and 5 more)" is named "Program upgrade"; the rest joins the scope.
const split = (role: string) => { const m = /^(.+?)\s*\((.+)\)$/.exec(role); return m ? { name: plain(m[1]), rest: m[2] } : { name: plain(role), rest: null }; };
// The name inside a sentence, without saying multisig twice.
export const called = (name: string) => (name === 'Main multisig' ? 'main multisig' : /multisig$/i.test(name) ? name : `${name} multisig`);
const id = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// "3/6 (10 total)" holds approvals, voting signers and members.
function parseThreshold(t: string | null): { threshold: number; voters: number; members: number } | null {
  const m = /^(\d+)\/(\d+)(?:\s*\((\d+) total\))?/.exec(t ?? '');
  return m ? { threshold: +m[1], voters: +m[2], members: +(m[3] ?? m[2]) } : null;
}

const VERSION = { V4: 'Squads V4', V3: 'Squads V3' } as const;

export const moneyOf = (live: LiveDataResult, address: string | null | undefined): MultisigMoney | null => (address ? live.liveMultisigMoney?.[address] ?? null : null);

const WRITTEN: Record<string, string> = { onyc: 'ONyc', jitosol: 'JitoSOL', hyusd: 'hyUSD', msol: 'mSOL' };
// What it holds by token, the most first. The price source writes some symbols in lower case, such as usdc.
export function tokensIn(m: MultisigMoney): [string, number][] {
  const by = new Map<string, number>();
  for (const v of m.vaults) for (const t of v.tokens) {
    if (!t.symbol) continue;
    const s = WRITTEN[t.symbol.toLowerCase()] ?? (t.symbol === t.symbol.toLowerCase() ? t.symbol.toUpperCase() : t.symbol);
    by.set(s, (by.get(s) ?? 0) + t.usd);
  }
  return [...by].sort((a, b) => b[1] - a[1]);
}

// "It holds $2.1M and most of it is USDC ($1.5M)." for the note under a multisig.
export function moneySay(m: MultisigMoney): string {
  if (m.usd < 1) return m.unpricedTokens ? 'The tokens in its vaults have no reliable price.' : 'Its vaults are empty.';
  const top = tokensIn(m).filter(([, x]) => x >= m.usd / 20).slice(0, 3);
  const spread = m.vaults.filter((v) => v.usd >= m.usd / 100).length;
  return `It holds ${usd(m.usd)}${top.length ? `, mostly ${joined(top.map(([s, x]) => (top.length === 1 ? s : `${s} (${usd(x)})`)))}` : ''}.${spread > 1 ? ` That's in ${spread} vaults and the same signers control each one.` : ''}`;
}

// How far a multisig stands apart from the team's others: the signers with a vote on it who also vote on another one.
export function apart(m: MultisigView, all: MultisigView[]): string | null {
  const mine = m.signers?.filter((s) => s.canVote);
  const rest = all.filter((x) => x !== m && x.signers?.length);
  if (!mine?.length || !rest.length) return null;
  const others = new Set(rest.flatMap((x) => x.signers!.filter((s) => s.canVote).map((s) => s.key)));
  const n = mine.filter((s) => others.has(s.key)).length;
  const where = rest.length === 1 ? `on the ${called(rest[0].name)}` : `on another of the ${rest.length + 1} multisigs solgov has signer lists for`;
  return n === 0 ? `None of its voting signers can vote ${where}.` : `${n === mine.length ? `All ${n} of its` : `${n} of its ${mine.length}`} voting signers can also vote ${where}.`;
}

// The council that can also approve a change for a DAO, from "4/7".
export const councilOf = (r: Pick<GovernanceRole, 'council'> | undefined): { threshold: number; seats: number } | null => {
  const m = /^(\d+)\/(\d+)$/.exec(r?.council ?? '');
  return m ? { threshold: +m[1], seats: +m[2] } : null;
};

function roleView(r: GovernanceRole, live: LiveDataResult): MultisigView | null {
  const read = r.address ? live.liveProgramDeploys?.multisigs?.[r.address] : undefined;
  const state = r.address ? live.liveMultisigs[r.address] : undefined;
  const said = parseThreshold(r.threshold);
  const dao = /dao/i.test(r.role) && !said;
  // A key listed without an address or a figure has nothing to draw. It stays in the table below.
  if (!read && !said && !dao && !r.groups) return null;
  const n = read ?? said;
  const v3 = read?.version === 'V3';
  const secs = read ? read.timelockSeconds : parseDuration(r.timelock ?? '');
  const { name, rest } = split(r.role);
  return {
    id: id(name), name, scope: [rest && !r.scope.includes(rest) ? rest : null, r.scope].filter(Boolean).join('. ') || null, address: r.address, main: false,
    basis: read || r.readAt ? 'read' : r.status === 'verified' ? 'recorded' : r.status,
    path: r.groups
      ? { kind: 'groups', threshold: null, voters: null, members: null, timelockSeconds: parseDuration(r.timelock ?? ''), timelockText: r.timelock, version: null, groups: r.groups }
      : dao
      ? { kind: 'dao', threshold: null, voters: null, members: null, timelockSeconds: null, timelockText: r.timelock, version: null, council: councilOf(r) }
      : {
          kind: 'multisig', threshold: n!.threshold, voters: n!.voters, members: n!.members,
          timelockSeconds: v3 ? null : secs, timelockText: v3 ? 'N/A' : secs !== null ? formatTimelock(secs) : r.timelock,
          version: read ? VERSION[read.version] : null,
        },
    signers: state?.members.length ? state.members.map(signerView) : null,
    readAt: read ? live.liveProgramDeploys?.scannedAt ?? null : r.readAt ?? null,
    use: r.address && live.liveGovActivity?.entries[r.address]?.complete ? live.liveGovActivity.entries[r.address] : null,
    money: moneyOf(live, r.address),
  };
}

export function multisigsOf(p: Protocol, main: Pick<MultisigView, 'path' | 'signers' | 'readAt' | 'address'>, live: LiveDataResult): MultisigView[] {
  const roles = p.governanceRoles ?? [];
  const own = main.address ? roles.find(r => r.address === main.address) : undefined;
  const entry = main.address ? live.liveGovActivity?.entries[main.address] : undefined;
  const name = own ? split(own.role) : null;
  const rest = roles.filter(r => r !== own).map(r => roleView(r, live)).filter((v): v is MultisigView => !!v);
  // A DAO protocol lists its vote as one of its roles, so that role stands in for the main entry.
  const head: MultisigView = {
    ...main, id: name ? id(name.name) : 'main', name: name?.name ?? (main.path.kind === 'multisig' ? 'Main multisig' : main.path.kind === 'guardians' ? 'Guardians' : 'Main setup'),
    scope: own ? [name!.rest && !own.scope.includes(name!.rest) ? name!.rest : null, own.scope].filter(Boolean).join('. ') : null,
    basis: 'read', main: true, use: entry?.complete ? entry : null, money: moneyOf(live, main.address),
  };
  if (main.path.kind === 'dao') {
    const i = rest.findIndex(v => v.path.kind === 'dao');
    if (i >= 0) return [{ ...rest[i], path: main.path, main: true }, ...rest.filter((_, k) => k !== i)];
  }
  // The bridge that uses signer groups lists its main route as a role as well.
  if (main.path.kind === 'groups') return rest.map((v, i) => (i ? v : { ...v, path: { ...main.path, version: null }, main: true }));
  return [head, ...rest];
}
