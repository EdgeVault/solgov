// The three-hourly read of who can change the two bridges, laid over the values on their entries.
// The scan is sentinel/src/signer-groups.ts. Anything it didn't read keeps the value on the entry.
import type { Protocol, SignerGroups } from '../data/protocols';
import type { CircuitBreaker } from '../data/circuit-breakers';
import { formatTimelock } from './time';

interface Rule extends SignerGroups { address: string; waitSeconds: number }
export interface LiveSignerGroups {
  scannedAt: string;
  rules: Record<string, Record<string, Rule>>;
  guardians: Record<string, { set: number; need: number; of: number; account: string }>;
  breakers: Record<string, CircuitBreaker>;
  paused: string[];
  pools?: { total: number; own: number };
}

const waitText = (s: number) => (s > 0 ? formatTimelock(s) : 'None');
export const groupsText = (g: Pick<SignerGroups, 'need' | 'sets'>): string =>
  g.sets.length === 1 ? `${g.sets[0].need}/${g.sets[0].of}` : g.need === g.sets.length ? `All ${g.need} signer groups` : `${g.need} of ${g.sets.length} signer groups`;

export function withSignerGroups(p: Protocol, live: LiveSignerGroups): Protocol {
  const g = live.guardians?.[p.name];
  if (g && p.version === 'Guardian Network' && g.need > 0 && g.of >= g.need) return { ...p, threshold: g.need, totalMembers: g.of, activeVoters: g.of };
  const rules = live.rules?.[p.name];
  if (!rules || p.version !== 'Signer Groups') return p;
  const plain = ({ need, sets, signers, least }: Rule): SignerGroups => ({ need, sets, signers, least });
  const roles = p.governanceRoles?.map(r => {
    const x = rules[r.role];
    return x ? { ...r, address: x.address, threshold: groupsText(x), timelock: waitText(x.waitSeconds), groups: x.sets.length > 1 ? plain(x) : undefined, readAt: live.scannedAt } : r;
  });
  const main = p.governanceRoles?.[0] ? rules[p.governanceRoles[0].role] : undefined;
  if (!main) return { ...p, governanceRoles: roles };
  return { ...p, governanceRoles: roles, signerGroups: plain(main), threshold: main.least, totalMembers: main.signers, activeVoters: main.signers, timelockSeconds: main.waitSeconds, timelockLabel: waitText(main.waitSeconds), hasTimelock: main.waitSeconds > 0 };
}
