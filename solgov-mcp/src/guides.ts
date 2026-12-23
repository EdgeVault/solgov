// Compares a protocol's on-chain setup with three published security guides, side by side:
//   Squads   - Advanced Security Best Practices (docs.squads.so, taken down Dec 2026; archived copy linked)
//   STRIDE   - control framework, controls.json (stride.asymmetric.re)
//   SEAL     - Security Frameworks, multisig pages (frameworks.securityalliance.org), CC BY-SA 4.0
// Only items readable on-chain get a status. Where a guide does not cover a topic the cell says so.
// The shared minimum is what all three agree on. solgov's own reads are reported as facts, with no status.

import { BREAKER_LABEL, type CircuitBreaker } from '../../public-dashboard/src/data/circuit-breakers';
import type { Protocol } from '../../public-dashboard/src/data/protocols';
import { effectiveVoters, meetsSquadsBenchmark, meetsSquadsRatio, meetsSquadsSignerCount } from '../../public-dashboard/src/lib/benchmark';
import { insuranceLabel, rolesLabel, usd } from './explain.js';

export const GUIDES = {
  squads: { name: 'Squads', title: 'Advanced Security Best Practices, as published until December 2026 (archived copy). Squads\' general setup guidance recommends 2-of-3 or 3-of-5, and its current docs do not repeat the 4/6 figure. solgov uses the stricter figure because these multisigs control protocol upgrade keys.', url: 'https://web.archive.org/web/20260815214044/https://docs.squads.so/main/additional-resources/advanced-security-best-practices' },
  stride: { name: 'STRIDE', title: 'STRIDE control framework (Asymmetric Research)', url: 'https://stride.asymmetric.re/framework' },
  seal: {
    name: 'SEAL', title: 'Security Alliance Security Frameworks, multisig pages (v0.0.4, CC BY-SA 4.0)',
    url: 'https://frameworks.securityalliance.org/wallet-security/secure-multisig-best-practices',
    also: 'https://frameworks.securityalliance.org/multisig-for-protocols/use-case-specific-requirements',
  },
} as const;

export const INDEPENDENCE =
  'solgov is independent and not affiliated with Squads, Asymmetric Research (STRIDE) or the Security Alliance (SEAL). ' +
    'Each guide is linked and the statuses are solgov\'s reading of public on-chain data against them.';

export const CORRECTIONS =
    'If a fact here is wrong or missing context the protocol team can contact solgov on X at @SolGov_ (https://x.com/SolGov_) ' +
  'and it gets checked on-chain or against a public source before the data changes.';

type Status = 'Meets' | 'Partly' | 'Below' | 'Not covered' | 'Not applicable' | 'Not assessed';
interface Cell { status: Status; asks: string | null; note?: string }
export interface Topic { topic: string; onChain: string; squads: Cell; stride: Cell; seal: Cell }

const MULTISIG = new Set(['Squads V4', 'Squads V3', 'Squads Mesh', 'Serum Multisig']);
const NC: Cell = { status: 'Not covered', asks: null };
const NA: Cell = { status: 'Not applicable', asks: null };
const cell = (status: Status, asks: string | null, note?: string): Cell => note ? { status, asks, note } : { status, asks };

const tlText = (s: number) => s >= 86400 && s % 86400 === 0 ? `${s / 86400} day${s === 86400 ? '' : 's'}`
  : s >= 3600 ? `${Math.round(s / 360) / 10}h` : `${Math.round(s / 60)} minutes`;

// What the team operates off-chain, from the same three guides. Listed for the team to confirm, not as missing.
export const NOT_VISIBLE_ON_CHAIN = [
  'Signers use hardware wallets only for signing, from more than one maker (Squads; STRIDE G4.8)',
  'The team keeps a record of who each signer is (STRIDE G4.3), and no one person or company holds enough keys to approve alone (STRIDE G4.7)',
  'There is a set way to replace keys and remove signers (STRIDE G4.5, G4.6), and changing signers never lowers the number of signers or approvals needed (SEAL)',
  'Signers test each transaction first, and check the programs and amounts in it before approving (Squads)',
  'Approving a change and running it are two separate steps, and signers talk live while approving (Squads)',
  'Signers follow the two-minute rule, and check that no signer has a pre-signing account (a durable nonce) they did not expect (Squads)',
  'The treasury is split: a reserve account with 85-95% of the money, and a day-to-day account with 5-15% (Squads)',
  'It is written down when the timelock can be skipped in an emergency (STRIDE G3.2), and how a circuit breaker is triggered and reset (STRIDE M2.3)',
];

interface Ctx { p: Protocol; tvl: number | null; breaker: CircuitBreaker }

function topics({ p, tvl, breaker }: Ctx): Topic[] {
  const ms = MULTISIG.has(p.version) && p.threshold > 0;
  const single = p.version === 'Single Signer';
  const immutable = p.version === 'Immutable';
  const t = p.threshold, n = ms ? effectiveVoters(p) : 0;
  const hasMsTl = ms && p.hasTimelock && p.timelockSeconds > 0;
  const progTl = p.programTimelock === 'verified';
  const out: Topic[] = [];

  // 1. Upgrade key on a multisig.
  if (immutable) {
    out.push({ topic: 'Upgrade key on a multisig', onChain: 'No upgrade key: the program cannot be changed', squads: NA, stride: NA, seal: NA });
  } else if (ms) {
    out.push({ topic: 'Upgrade key on a multisig', onChain: p.version, squads: cell('Meets', 'Guide is written for multisig setups'), stride: cell('Meets', 'G2.2 (critical): upgrade authority is multisig-controlled'), seal: cell('Meets', 'Multisig setups') });
  } else if (single) {
    out.push({ topic: 'Upgrade key on a multisig', onChain: 'No multisig found on the upgrade key', squads: cell('Below', 'Guide is written for multisig setups'), stride: cell('Below', 'G2.2 (critical): upgrade authority is multisig-controlled'), seal: cell('Below', 'Multisig setups') });
  } else {
    const dao = p.version === 'Realms DAO';
    const own = p.version === 'Guardian Network' ? `${p.threshold} of ${p.totalMembers} guardians` : p.signerGroups ? `${p.signerGroups.need} of ${p.signerGroups.sets.length} signer groups` : `Not a multisig (${p.version})`;
    out.push({ topic: 'Upgrade key on a multisig', onChain: own, squads: NA, stride: dao ? cell('Meets', 'G2.3: upgrade authority is governance-gated') : cell('Not assessed', 'G2.2 / G2.3'), seal: NA });
  }

  // 2. Approval threshold.
  if (ms) {
    const sq: Status = meetsSquadsBenchmark(t, n) ? 'Meets' : (meetsSquadsSignerCount(t) || (t >= 3 && meetsSquadsRatio(t, n))) ? 'Partly' : 'Below';
    const half = t * 2 >= n && t > 1;
    const nOfN = t === n && n > 1;
    out.push({
      topic: 'Approval threshold',
      onChain: `${t} of ${n} (${Math.round((t / n) * 100)}%)`,
      squads: cell(sq, '4/6 or higher (solgov applies this as 4+ signers at a 67%+ ratio)'),
      stride: cell(half ? 'Meets' : 'Below', 'G4.4 (critical): at least half the signers, never 1-of-n'),
      seal: nOfN ? cell('Partly', '50% or more; avoid N-of-N', 'N-of-N: losing one key locks the multisig') : cell(t > 1 && t * 2 >= n ? 'Meets' : 'Below', '50% or more; avoid N-of-N'),
    });
  } else if (single) {
    out.push({ topic: 'Approval threshold', onChain: 'One key', squads: cell('Below', '4/6 or higher (solgov applies this as 4+ signers at a 67%+ ratio)'), stride: cell('Below', 'G4.4 (critical): at least half the signers, never 1-of-n'), seal: cell('Below', '50% or more') });
  }

  // 3. Signer count, with SEAL's asset-based figure applied to the TVL the upgrade key controls.
  if (ms || single) {
    const signers = ms ? n : 1;
    const big = tvl != null && tvl >= 1e6;
    const asks = big || tvl == null ? '7+ signers for multisigs holding $1M+; otherwise a minimum of 3' : 'Minimum of 3 signers';
    const sealSigners: Status = signers >= 7 ? 'Meets' : signers < 3 ? 'Below' : tvl == null ? 'Not assessed' : big ? 'Below' : 'Meets';
    const sealNote = tvl == null && signers >= 3 && signers < 7 ? 'TVL not available, so it is unknown whether the 7+ figure applies; the 3-signer minimum is met'
      : big ? 'SEAL states this for multisigs holding assets; solgov applies it to the TVL the upgrade key controls' : undefined;
    out.push({
      topic: 'Signers',
      onChain: `${signers} voting signer${signers === 1 ? '' : 's'}${tvl != null ? `; ${usd(tvl)} TVL` : ''}`,
      squads: cell(ms && meetsSquadsSignerCount(t) ? 'Meets' : 'Below', 'At least 4 to approve (part of 4/6)'),
      stride: NC,
      seal: cell(sealSigners, asks, sealNote),
    });
  }

  // 4. Time lock.
  if (ms || single) {
    const has = hasMsTl || progTl;
    const onChain = hasMsTl ? `${p.timelockLabel || tlText(p.timelockSeconds)} on the multisig` : progTl ? 'In the program code (verified); duration not read' : 'None';
    const sealStatus: Status = !has ? 'Below' : hasMsTl ? (p.timelockSeconds >= 7 * 86400 ? 'Meets' : 'Partly') : 'Not assessed';
    out.push({
      topic: 'Time lock',
      onChain,
      squads: cell(has ? 'Meets' : 'Below', 'Time lock on approved changes (10-15 min upgrade example)'),
      stride: cell(has ? 'Meets' : 'Below', 'G3.1: enforced on-chain timelocks, duration proportional to impact', has ? 'Duration against impact not assessed' : undefined),
      seal: cell(sealStatus, '7-14+ days for contract upgrades (3-day general default)'),
    });
  }

  // 5. Role separation.
  if (ms) {
    const r = rolesLabel(p);
    const st: Status = r === 'Separated' ? 'Meets' : r === 'Split (trivial)' ? 'Partly' : r === 'All equal' ? 'Below' : 'Not assessed';
    const onChain = r === 'Separated' ? 'Suggesting, approving and running a change are split between members' : r === 'Split (trivial)' ? 'Split, but a threshold of 1' : r === 'All equal' ? 'Every member can suggest, approve and run a change' : 'Not read';
    out.push({ topic: 'Who can do what', onChain, squads: cell(st, 'Separate Proposer, Voter and Executor'), stride: NC, seal: NC });
  }

  // 6. Upgrades kept apart from treasury, from what the upgrade multisig's vaults hold (protocols.ts overlay
  // from upgrade-holdings.json). $100k, the bottom of SEAL's Medium impact tier, is where holdings count as funds.
  // Squads asks for a dedicated upgrade account, so its cell reads the vault holding the upgrade key. SEAL asks
  // for a separate signer set: every vault of one multisig shares its signers, so holdings anywhere in it count;
  // a separate treasury multisig's signers are not compared, so below the line SEAL is not assessed.
  if (ms) {
    const h = p.upgradeHoldings;
    if (!h || !h.upgradeLinked) {
      const onChain = h
        ? `Not classified: no listed program's upgrade key was traced to this multisig. Its vaults held ${usd(h.usd)} in SOL and priced tokens (read ${h.readAt})`
        : 'Not classified yet';
      out.push({ topic: 'Upgrades apart from treasury', onChain, squads: cell('Not assessed', 'A dedicated program upgrade account, separate from reserve and operations funds'), stride: NC, seal: cell('Not assessed', 'Treasury on a separate signer set from protocol admin') });
    } else {
      const tier = `$100K is the bottom of SEAL's Medium impact tier (${h.thresholdSource})`;
      const key = h.upgradeKeyVaultUsd;
      const sqSt: Status = key == null ? 'Not assessed' : key >= h.thresholdUsd ? 'Below' : 'Meets';
      const sealSt: Status = p.authorityRole === 'both' ? 'Below' : 'Not assessed';
      const unpriced = h.unpricedTokens ? `; ${h.unpricedTokens} token balance${h.unpricedTokens === 1 ? '' : 's'} with no reliable price not counted` : '';
      const onChain = `${key != null ? `Upgrade key vault held ${usd(key)}; ` : ''}vaults 0 to 3 of the upgrade multisig held ${usd(h.usd)} in SOL and priced tokens (read ${h.readAt})${unpriced}`;
      out.push({
        topic: 'Upgrades apart from treasury', onChain,
        squads: cell(sqSt, 'A dedicated program upgrade account, separate from reserve and operations funds', `solgov counts $100K or more in the upgrade key's vault as funds; ${tier}`),
        stride: NC,
        seal: cell(sealSt, 'Treasury on a separate signer set from protocol admin', sealSt === 'Below'
          ? `The upgrade multisig's vaults, which share its signers, held $100K or more; ${tier}`
          : 'solgov does not compare the signers of a separate treasury multisig, so this is not assessed'),
      });
    }
  }

  // 7. Verified build.
  if (!immutable) {
    const vb = p.verifiedBuild;
    const st: Status = vb === true ? 'Meets' : vb === 'partial' ? 'Partly' : 'Below';
    const onChain = vb === true ? 'All tracked programs' : vb === 'partial' ? 'Some tracked programs' : p.verifiedBuildNote ? 'Published, but does not match the deployed code' : 'None found';
    out.push({ topic: 'Verified build', onChain, squads: cell(st, 'Verifiable builds'), stride: cell(st, 'G2.4: deployed version verifiable against source'), seal: NC });
  }

  // 8. Circuit breaker.
  const k = breaker.kind;
  const cbStatus: Status = k === 'outflow-limit' ? (breaker.offChain ? 'Partly' : 'Meets') : k === 'available-off' ? 'Partly' : k === 'pause-only' || k === 'not-found' ? 'Below' : k === 'winding-down' ? 'Not applicable' : 'Not assessed';
  out.push({
    topic: 'Circuit breaker',
    onChain: BREAKER_LABEL[k],
    squads: NC,
    stride: cell(cbStatus, 'M2.1: on-chain safeguards trigger automatically when thresholds are breached', k === 'pause-only' ? 'A pause switch needs someone to act; M2.1 asks for automatic triggers' : breaker.offChain ? 'The limit is applied by the people running it and is not in the program; M2.1 asks for on-chain safeguards' : undefined),
    seal: NC,
  });

  return out;
}

// The floor the three guides share; the 3-signer minimum is SEAL's (Squads asks more, STRIDE sets none).
function sharedMinimum(p: Protocol): { meets: boolean | null; missing: string[] } {
  if (p.version === 'Immutable') return { meets: null, missing: [] };
  const ms = MULTISIG.has(p.version) && p.threshold > 0;
  if (!ms && p.version !== 'Single Signer') return { meets: null, missing: [] };
  const missing: string[] = [];
  if (!ms) missing.push('upgrade key on a multisig');
  const t = p.threshold, n = ms ? effectiveVoters(p) : 1;
  if (n < 3) missing.push('at least 3 signers');
  if (!(ms && t > 1 && t * 2 >= n)) missing.push('at least half must approve, never 1-of-n');
  if (!((ms && p.hasTimelock && p.timelockSeconds > 0) || p.programTimelock === 'verified')) missing.push('a time lock');
  return { meets: missing.length === 0, missing };
}

export const SHARED_MINIMUM = 'The floor the three guides share. Each asks for the upgrade key on a multisig, at least half of the signers needed to approve (never 1-of-n), and a time lock. The minimum of 3 signers is SEAL\'s figure; Squads\' 4/6 is above it and STRIDE sets no signer count.';

function tally(ts: Topic[], g: 'squads' | 'stride' | 'seal') {
  const scored = ts.map(x => x[g].status).filter(s => s === 'Meets' || s === 'Partly' || s === 'Below');
  return { meets: scored.filter(s => s === 'Meets').length, of: scored.length };
}

export interface ExtraFacts { breaker: CircuitBreaker; adminKeys: string | null }

function extras(p: Protocol, x: ExtraFacts): { item: string; onChain: string }[] {
  const out: { item: string; onChain: string }[] = [];
  if (MULTISIG.has(p.version)) {
    if (p.configAuthority === 'autonomous') out.push({ item: 'Who can change the multisig', onChain: 'Only the multisig\'s own vote can change its signers, threshold or time lock.' });
    else if (typeof p.configAuthority === 'string' && p.configAuthority) out.push({ item: 'Who can change the multisig', onChain: `A separate account (${p.configAuthority}) can change this multisig's signers, threshold and time lock.` });
  }
  const cb = x.breaker;
  const controllers = (cb.controllers ?? []).length ? ` Keys that control it: ${(cb.controllers ?? []).map(c => `${c.role}: ${c.holder}`).join('; ')}.` : '';
  out.push({ item: 'Circuit breaker', onChain: `${BREAKER_LABEL[cb.kind]}. ${cb.summary}${controllers}` });
  if (x.adminKeys) out.push({ item: 'Admin keys', onChain: x.adminKeys });
  const ins = insuranceLabel(p);
  out.push({ item: 'Insurance fund (from public documentation)', onChain: `${ins}. ${p.insuranceFund?.reimbursementPolicy ?? ''}`.trim() });
  return out;
}

// Per topic, the strictest result among the guides that cover it (Below beats Partly beats Meets).
const RANK: Partial<Record<Status, number>> = { Below: 0, Partly: 1, Meets: 2 };
function strongest(x: Topic): Status | null {
  const scored = [x.squads, x.stride, x.seal].map(c => c.status).filter(st => RANK[st] !== undefined);
  if (!scored.length) return null;
  return scored.reduce((a, b) => (RANK[b]! < RANK[a]! ? b : a));
}
function tallyStrongest(ts: Topic[]) {
  const s = ts.map(strongest).filter((v): v is Status => v !== null);
  return { meets: s.filter(v => v === 'Meets').length, of: s.length };
}

export const STRONGEST =
  'For each topic, the strictest figure among the three guides: for example the 67% ratio solgov takes from Squads\' 4/6, SEAL\'s 7-day time lock for upgrades and 7+ signers above $1M. No single guide asks for all of these together.';

const esc = (s: string) => s.replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const sc = (c: Cell) => c.status;

function guidesTable(label: string, ts: Topic[]): string {
  return [
    `| Topic | ${esc(label)} on-chain | Squads | STRIDE | SEAL | Strongest |`,
    '|---|---|---|---|---|---|',
    ...ts.map(x => `| ${x.topic} | ${esc(x.onChain)} | ${sc(x.squads)} | ${sc(x.stride)} | ${sc(x.seal)} | ${strongest(x) ?? 'n/a'} |`),
  ].join('\n');
}

export function guidesCheck(p: Protocol, label: string, tvl: number | null, x: ExtraFacts) {
  const ts = topics({ p, tvl, breaker: x.breaker });
  const min = sharedMinimum(p);
  const short = label.replace(/\s*\(formerly [^)]*\)\s*$/, '');
  return {
    sharedMinimum: {
      definition: SHARED_MINIMUM,
      result: min.meets === null ? `Does not apply (${p.version})` : min.meets ? 'Meets the shared minimum' : `Below the shared minimum on: ${min.missing.join(', ')}`,
    },
    byGuide: { squads: tally(ts, 'squads'), stride: tally(ts, 'stride'), seal: tally(ts, 'seal') },
    strongest: { definition: STRONGEST, ...tallyStrongest(ts) },
    table: guidesTable(short, ts),
    topics: ts,
    notVisibleOnChain: { note: 'These depend on how the team operates and cannot be seen on-chain. Listed for the team to confirm, not as missing.', items: NOT_VISIBLE_ON_CHAIN },
    solgovAlsoReads: extras(p, x),
  };
}

export function guidesRow(p: Protocol, label: string, tvl: number | null, x: ExtraFacts) {
  const r = guidesCheck(p, label, tvl, x);
  const f = (g: { meets: number; of: number }) => g.of ? `${g.meets} of ${g.of}` : 'n/a';
  return { protocol: label, governanceModel: p.version, tvlUsd: tvl, sharedMinimum: r.sharedMinimum.result, squads: f(r.byGuide.squads), stride: f(r.byGuide.stride), seal: f(r.byGuide.seal), strongest: f(r.strongest) };
}
