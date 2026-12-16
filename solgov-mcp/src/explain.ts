// Plain-English descriptions built from the data, using the same labels and wording as the solgov.xyz
// table and its tooltips. Statements describe the configuration; none rates a protocol as safe or unsafe.

import { effectiveVoters, meetsSquadsBenchmark, meetsSquadsRatio, meetsSquadsSignerCount, ratioPct } from '../../public-dashboard/src/lib/benchmark';
import { BREAKER_LABEL, type CircuitBreaker } from '../../public-dashboard/src/data/circuit-breakers';
import type { Protocol } from '../../public-dashboard/src/data/protocols';

const MULTISIG_VERSIONS = new Set(['Squads V4', 'Squads V3', 'Squads Mesh', 'Serum Multisig']);

// $285M, $5.2M, $165K, $53.
export function usd(n: number): string {
  if (n >= 1e6) {
    const m = Math.round(n / 1e5) / 10;
    return `$${Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (n < 1e3) return `$${Math.round(n)}`;
  return `$${Math.round(n / 1e3)}K`;
}

export type BenchmarkLabel = 'Meets' | 'Partial' | 'Below' | 'Not applicable';

// Same verdict and wording as the Signers column.
export function benchmark(p: Protocol): { label: BenchmarkLabel; detail: string } {
  if (p.version === 'Single Signer') {
    return { label: 'Not applicable', detail: 'No multisig: the upgrade authority is one wallet key. The Squads figure is a multisig threshold, so no label is given here; in the guide comparison (solgov_security_guides) one key is shown as Below each guide\'s threshold.' };
  }
  if (!MULTISIG_VERSIONS.has(p.version) || !(p.threshold > 0)) {
    return { label: 'Not applicable', detail: `Different governance model (${p.version}). The Squads benchmark does not apply.` };
  }
  const n = effectiveVoters(p);
  const ratio = `${p.threshold}/${n} (${ratioPct(p.threshold, n)}%)`;
  if (meetsSquadsBenchmark(p.threshold, n)) return { label: 'Meets', detail: `${ratio}. Meets the Squads benchmark of 4/6+ (67%+).` };
  if (meetsSquadsSignerCount(p.threshold)) return { label: 'Partial', detail: `${ratio}. Meets signer count but below 67% ratio. The Squads benchmark is 4/6+ (67%+).` };
  if (p.threshold >= 3 && meetsSquadsRatio(p.threshold, n)) return { label: 'Partial', detail: `${ratio}. Ratio meets 67%+ but fewer than 4 signers. The Squads benchmark is 4/6+ (67%+).` };
  return { label: 'Below', detail: `${ratio}. Below the Squads benchmark of 4/6+ (67%+).` };
}

export function rolesLabel(p: Protocol): string {
  if (p.hasRoleSeparation === null || !MULTISIG_VERSIONS.has(p.version)) return 'N/A';
  if (p.hasRoleSeparation && p.threshold >= 2) return 'Separated';
  if (p.hasRoleSeparation) return 'Split (trivial)';
  return 'All equal';
}

export function insuranceLabel(p: Protocol): string {
  const f = p.insuranceFund;
  if (!f || f.fundType === 'none') return 'Not found';
  if (f.fundType === 'stablecoin') return 'Stablecoin fund';
  if (f.fundType === 'socialized_loss') return 'Socialised';
  if (f.fundType === 'token_treasury') return 'Token';
  return 'Mixed';
}

export function timelockText(p: Protocol): string {
  if (p.timelockSeconds === -1) return p.timelockLabel || 'Not applicable';
  // No Solana multisig has been verified for an appchain, so "None" would overstate what was read.
  if (p.version === 'Appchain') return 'Not verified (appchain)';
  return p.hasTimelock && p.timelockSeconds > 0 ? p.timelockLabel : 'None';
}

// One sentence per topic, in the order a reader would ask about them.
export function plainEnglish(p: Protocol, label: string, extras: {
  breaker: CircuitBreaker;
  adminKeys: string | null;
  pending: { recent: number; old: number; proposed: number };
  exploits: { date: string; amountUsd: number; protocol: string; affected: boolean }[];
}): string[] {
  const lines: string[] = [];
  // Short current name for sentences: "Velocity (formerly Drift)" reads as "Velocity".
  label = label.replace(/\s*\(formerly [^)]*\)\s*$/, '');
  const n = effectiveVoters(p);
  const members = p.totalMembers;

  // Who controls upgrades and settings.
  switch (p.version) {
    case 'Squads V4':
    case 'Squads V3':
    case 'Squads Mesh':
    case 'Serum Multisig':
      lines.push(`${label}'s upgrade authority is a ${p.version.replace(/ Multisig$/, '')} multisig: ${p.threshold} of ${n} voting signers must approve a change${members > n ? ` (${members} members in total, some without a vote)` : ''}.`);
      break;
    case 'Realms DAO':
      lines.push(`${label} is governed by token-holder voting through Realms (SPL Governance), not a multisig. Changes pass by DAO vote, so the Squads signer benchmark does not apply.`);
      break;
    case 'Single Signer':
      lines.push(`No multisig holds ${label}'s program upgrade authority on-chain. The upgrade authority is a regular wallet address; whether one key or an off-chain process controls it cannot be confirmed from outside.`);
      break;
    case 'Immutable':
      lines.push(`${label}'s program has no upgrade authority, so its code cannot be changed.`);
      break;
    case 'Appchain':
      lines.push(`${label} is an appchain: most of its logic runs outside Solana mainnet. solgov has not verified a governance multisig for it on Solana mainnet.`);
      break;
  }

  const b = benchmark(p);
  if (b.label !== 'Not applicable') {
    const verdict = b.label === 'Meets' ? 'meets it'
      : b.label === 'Below' ? 'is below it'
      : meetsSquadsSignerCount(p.threshold) ? 'meets the signer count but not the 67% ratio'
      : 'meets the 67% ratio but requires fewer than 4 signers';
    lines.push(`Squads' Advanced Security Best Practices, as published until December 2026, recommended a threshold of 4/6 or higher, which solgov applies as at least 4 signers at a 67% or higher ratio. Squads' general setup guidance recommends 2-of-3 or 3-of-5; solgov uses the stricter figure because these multisigs control protocol upgrade keys. This multisig ${verdict} (${b.label}).`);
  }

  // Timelock.
  if (p.timelockSeconds !== -1 && MULTISIG_VERSIONS.has(p.version)) {
    lines.push(p.hasTimelock && p.timelockSeconds > 0
      ? `There is a ${p.timelockLabel} timelock: once enough signers approve, the change waits ${p.timelockLabel} before it can be executed.`
      : `There is no timelock: once enough signers approve, a change can be executed straight away.`);
  }
  if (p.programTimelock === 'verified') lines.push('The program code itself also has a timelock, verified in code.');
  else if (p.programTimelock === 'self-reported') lines.push('The protocol documents a program-level timelock as well; solgov has not verified it on-chain.');

  // Roles.
  const r = rolesLabel(p);
  if (r === 'Separated') lines.push('Proposing, approving and executing are split between different signers.');
  else if (r === 'Split (trivial)') lines.push('Permissions are split, but with a threshold of 1 a single signer can still execute without co-approval.');
  else if (r === 'All equal') lines.push('Every signer can propose, approve and execute.');

  // Last upgrade and recent cadence.
  if (p.lastUpgrade && /^\d{4}-\d{2}-\d{2}/.test(p.lastUpgrade)) {
    lines.push(`The most recent program upgrade on-chain was ${p.lastUpgrade}, with ${p.upgradesLast30d} observed in the last 30 days.`);
  }

  // Pending proposals.
  const { recent, old, proposed } = extras.pending;
  if (recent) lines.push(`${recent} approved change${recent === 1 ? ' is' : 's are'} waiting to be carried out (approved in the last 30 days).`);
  if (old) lines.push(`${old} change${old === 1 ? ' was' : 's were'} approved more than 30 days ago and ${old === 1 ? 'has' : 'have'} not been carried out; Squads still allows ${old === 1 ? 'it' : 'them'} to execute.`);
  if (proposed) lines.push(`${proposed} proposed change${proposed === 1 ? ' is' : 's are'} still collecting approvals.`);

  // Circuit breaker.
  const cb = extras.breaker;
  if (cb.kind === 'winding-down') lines.push(`Status: winding down. ${cb.summary}`);
  else lines.push(`Circuit breaker: ${BREAKER_LABEL[cb.kind]}. ${cb.summary}`);

  // Admin keys.
  lines.push(extras.adminKeys
    ? `solgov watches ${label}'s admin keys live (separate from the upgrade key): ${extras.adminKeys}.`
    : `solgov does not yet watch ${label}'s admin keys live.`);

  // Insurance.
  const ins = insuranceLabel(p);
  lines.push(ins === 'Not found'
    ? 'No insurance fund or reimbursement mechanism was found in public documentation.'
    : `Insurance: ${ins}. ${p.insuranceFund?.reimbursementPolicy ?? ''}`.trim());

  // Exploit history.
  for (const e of extras.exploits) {
    const amt = usd(e.amountUsd);
    lines.push(e.affected
      ? `solgov's exploit data lists ${label} as affected by the ${e.protocol} exploit on ${e.date} (${amt} in that incident).`
      : `solgov's exploit data records an exploit at ${e.protocol} on ${e.date} (${amt}).`);
  }
  return lines;
}

// Definitions for the terms solgov uses. Wording matches the dashboard.
export const GLOSSARY: Record<string, string> = {
  'upgrade authority': 'The key that can replace a Solana program\'s code. Whoever holds it can change how the protocol works, so it matters who holds it and how many people must agree to use it.',
  'multisig': 'A wallet that needs several people to approve before anything happens. "3 of 5" means 3 of its 5 signers must approve, so no single person can act alone.',
  'threshold': 'How many signers must approve a change, shown as approvals needed over voting signers, e.g. 4/6. A higher share means more people would have to agree, or be compromised, before a change goes through. When some members cannot vote, the total is shown separately.',
  'squads benchmark': 'Squads, the main multisig provider on Solana, recommends a threshold of 4 of 6 or higher; solgov applies it as at least 4 signers and a two-thirds (67%) or higher ratio. solgov compares each multisig with it: Meets, Partial (one half met) or Below. It is a published reference, not a safety rating.',
  'timelock': 'A waiting period between a change being approved and it being able to run. During the wait the approved change is visible on-chain, which gives users and the team time to notice it before it takes effect. On Squads V4, signers can still cancel an approved change before it runs if enough of them vote to cancel. "None" means an approved change can run straight away.',
  'program timelock': 'A delay built into the program\'s own code, separate from the multisig\'s timelock.',
  'role separation': 'Whether proposing, approving and executing are held by different signers ("Separated") or every signer can do everything ("All equal").',
  'config authority': 'The key that can change the multisig itself (signers, threshold, timelock). "Autonomous" means only the multisig\'s own vote can change it.',
  'pending upgrade': 'A Squads proposal to upgrade a program, move an upgrade authority or change a multisig that has not been executed yet. Approved ones can still be executed; old approvals stay executable until used or cancelled.',
  'circuit breaker': 'A limit or pause built into the protocol\'s program that can slow or stop funds leaving. Outflow limit: a withdrawal, borrow or outflow cap is set on-chain. Available, off: supported but not set. Pause only: a pause switch exists, no outflow limit found. Not found: the interface was checked and none found. Not checked: no published interface. Winding down: the protocol is closing.',
  'admin keys': 'Keys inside a protocol\'s own settings accounts that control parameters such as caps or fees. They are separate from the upgrade authority. solgov watches some of them live and reports who holds them.',
  'verified build': 'Proof, via the OtterSec verify registry, that the deployed program matches public source code.',
  'insurance fund': 'Money set aside to cover losses. solgov labels: Not found, Stablecoin fund (held in stablecoins; size varies), Socialised (losses shared by a class of depositors), Token (protocol token treasury).',
  'realms dao': 'Governance by token-holder voting through SPL Governance instead of a multisig. The Squads benchmark does not apply.',
  'signer independence': 'For teams with several multisigs, how many signers sit on more than one of them. 100% means no shared signers.',
  'tvl': 'Total value locked: the value of assets deposited in a protocol on Solana, as reported by DefiLlama, which reads it from on-chain balances. It gives a sense of how much money depends on the protocol\'s code and settings.',
  'vault': 'An account a Squads multisig controls. A multisig can have several vaults; all of them are controlled by the same signers.',
  'security guides': 'Public security guidance solgov compares against: Squads\' Advanced Security Best Practices (as published until December 2026; an archived copy is linked), the STRIDE control framework from Asymmetric Research, and the Security Alliance (SEAL) multisig pages. solgov is independent of all three.',
  'shared minimum': 'The floor the three guides share. Each asks for the upgrade key on a multisig, at least half of the signers needed to approve (never 1-of-n), and a time lock. The minimum of 3 signers is SEAL\'s figure; Squads\' 4/6 is above it and STRIDE sets no signer count.',
  'strongest': 'For each topic, the strictest figure among the three guides, for example the 67% ratio solgov takes from Squads\' 4/6, SEAL\'s 7-day time lock for upgrades and 7+ signers above $1M. No single guide asks for all of these together; it shows how far a setup is from the strictest published figure.',
};
