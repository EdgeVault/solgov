// Programs found on-chain under the same upgrade keys as the ones listed for a protocol. The scan runs once a
// day (sentinel/src/utils/key-programs.ts), so something new shows up here before anyone adds it by hand.

import type { ProgramDeploys } from '../hooks/useLiveData';

export interface FoundProgram { id: string; name: string | null; authority: string; lastDeploy: string | null; lastUsed: string | null; sharedWith: string[] }

// A program names itself in code, like merkle_distributor or gmsol_evm_proxy.
const sentence = (name: string, owner: string) => { const s = name.replace(/[_-]+/g, ' ').trim().split(' ').map(w => (/^(amm|clmm|cpmm|dlmm|evm|nft|dao|otc)$/i.test(w) ? w.toUpperCase() : w.toLowerCase() === owner.toLowerCase() ? owner : w)).join(' '); return s.charAt(0).toUpperCase() + s.slice(1); };
const day = (t: string | null) => (t ?? '').slice(0, 10);

// The most recently used first. `listed` holds every program id the site already names.
export function programsUnderKeys(name: string, found: ProgramDeploys['keyPrograms'], listed: ReadonlySet<string>): FoundProgram[] {
  return Object.entries(found?.programs ?? {})
    .filter(([id, x]) => !listed.has(id) && found!.protocols[x.key]?.includes(name))
    .map(([id, x]) => ({ id, name: x.name ? sentence(x.name, name) : null, authority: x.key, lastDeploy: x.deployedAt, lastUsed: x.lastUsedAt, sharedWith: found!.protocols[x.key].filter(n => n !== name) }))
    .sort((a, b) => day(b.lastUsed).localeCompare(day(a.lastUsed)) || Number(!a.name) - Number(!b.name) || day(b.lastDeploy).localeCompare(day(a.lastDeploy)));
}
