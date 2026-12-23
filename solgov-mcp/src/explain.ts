// Plain-English descriptions built from the data, using the same labels and wording as the solgov.xyz
// table and its tooltips. Statements describe the configuration; none rates a protocol as safe or unsafe.

import { effectiveVoters, meetsSquadsBenchmark, meetsSquadsRatio, meetsSquadsSignerCount, ratioPct } from '../../public-dashboard/src/lib/benchmark';
import { BREAKER_LABEL, type CircuitBreaker } from '../../public-dashboard/src/data/circuit-breakers';
import type { Protocol } from '../../public-dashboard/src/data/protocols';

const MULTISIG_VERSIONS = new Set(['Squads V4', 'Squads V3', 'Squads Mesh', 'Serum Multisig']);

// $8.43B, $285M, $5.2M, $165K, $53.
export function usd(n: number): string {
  if (n >= 999.95e6) return `$${+(n / 1e9).toFixed(2)}B`;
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
  if (f.fundType === 'socialized_loss') return 'Losses shared';
  if (f.fundType === 'token_treasury') return 'Token';
  if (f.fundType === 'backstop') return 'Shortfall fund';
  if (f.fundType === 'one_product') return 'One product only';
  if (f.fundType === 'unread') return 'Not checked';
  return 'Mixed';
}

export function timelockText(p: Protocol): string {
  if (p.timelockSeconds === -1) return p.timelockLabel || 'Not applicable';
  // No Solana multisig has been verified for an appchain, so "None" would overstate what was read.
  if (p.version === 'Appchain') return 'Not verified (appchain)';
  return p.hasTimelock && p.timelockSeconds > 0 ? p.timelockLabel : 'None';
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// "2026-12-07" reads as "7 December 2026".
function plainDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : iso;
}

// One sentence per topic, in the order a reader would ask about them.
export type PlainTopic = 'control' | 'figure' | 'wait' | 'roles' | 'upgrade' | 'pending' | 'breaker' | 'admin' | 'insurance' | 'exploits';

export function plainEnglish(p: Protocol, label: string, extras: {
  breaker: CircuitBreaker;
  adminKeys: string | null;
  pending: { recent: number; old: number; proposed: number };
  exploits: { date: string; amountUsd: number; protocol: string; affected: boolean }[];
}, only?: PlainTopic[]): string[] {
  const lines: string[] = [];
  const say = (topic: PlainTopic, line: string) => { if (!only || only.includes(topic)) lines.push(line); };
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
      say('control', `${label}'s code is controlled by a ${p.version.replace(/ Multisig$/, '')} multisig, which is a shared account where ${p.threshold} of the ${n} signers with a vote have to approve each change.${members > n ? ` It has ${members} members in total and some of them have no vote.` : ''}`);
      break;
    case 'Realms DAO': {
      const c = p.governanceRoles?.find(r => r.address === p.authorityAddress)?.council?.split('/');
      say('control', `${label} is changed by a vote of its token holders on Realms ${c ? `or when ${c[0]} of the ${c[1]} seats on the DAO's council agree, ` : ''}rather than by a multisig, so the Squads figure doesn't apply here.`);
      break;
    }
    case 'Single Signer':
      say('control', `One ordinary wallet address can change ${label}'s code and no multisig holds that key on-chain. Whether one person or a wider process controls the wallet can't be seen from outside.`);
      break;
    case 'Signer Groups': {
      const g = p.signerGroups;
      say('control', `${label}'s signers are split into groups${g ? ` and ${g.need} of the ${g.sets.length} groups have to agree to each change, which takes at least ${g.least} of its ${g.signers} signatures` : ' and enough groups have to agree to each change'}. It isn't a Squads multisig so the Squads figure doesn't apply here.`);
      break;
    }
    case 'Guardian Network':
      say('control', `${label}'s code can only be changed when ${p.threshold} of its ${n} guardians sign the same change. The guardians also sign every message it carries. It isn't a Squads multisig so the Squads figure doesn't apply here.`);
      break;
    case 'Immutable':
      say('control', `Nobody holds a key that can change ${label}'s code so it can't be changed.`);
      break;
    case 'Appchain':
      say('control', `${label} mostly runs on its own chain rather than on Solana and solgov hasn't confirmed a multisig for it on Solana.`);
      break;
  }

  const b = benchmark(p);
  if (b.label !== 'Not applicable') {
        const verdict = b.label === 'Meets' ? 'meets that'
      : b.label === 'Below' ? 'has fewer than 4 approvals and is under 67% so it shows as Below'
      : meetsSquadsSignerCount(p.threshold) ? 'needs 4 approvals or more but from less than 67% of its signers so it shows as Partial'
      : 'needs at least 67% of its signers but fewer than 4 approvals so it shows as Partial';
    say('figure', `Squads' security guide recommended 4 of 6 or higher until December 2026, which solgov reads as at least 4 approvals from at least 67% of the signers. This multisig ${verdict}. Squads' current docs give 2 of 3 and 3 of 5 as examples for multisigs in general and solgov compares with the higher figure.`);
  }

  // Timelock.
  if (p.timelockSeconds !== -1 && MULTISIG_VERSIONS.has(p.version)) {
    say('wait', p.hasTimelock && p.timelockSeconds > 0
            ? `There's a ${p.timelockLabel} timelock, so once enough signers approve a change it has to wait that long before it can happen.`
      : `There's no timelock on the multisig so it adds no wait once enough signers approve a change.`);
  }
  if (p.version === 'Signer Groups') {
    const fast = p.governanceRoles?.find(r => r.role === 'Fast route');
    say('wait', `${p.hasTimelock ? `There's a ${p.timelockLabel} timelock on that route and other signers can cancel the change while it waits.` : "There's no timelock on that route."}${fast ? ` A second route skips the wait${fast.groups ? ` and needs at least ${fast.groups.least} signatures from ${fast.groups.need === fast.groups.sets.length ? `all ${fast.groups.need}` : `${fast.groups.need} of ${fast.groups.sets.length}`} of its groups` : ''}.` : ''}`);
  }
  if (p.version === 'Guardian Network') say('wait', "There's no timelock so a change can run as soon as enough guardians have signed it.");
  if (p.programTimelock === 'verified') say('wait', 'The program also has a delay of its own that solgov read in its code.');
  else if (p.programTimelock === 'self-reported') say('wait', "The team says the program also has a delay of its own but solgov hasn't confirmed it on-chain.");

  // Roles.
  const r = rolesLabel(p);
  if (r === 'Separated') say('roles', 'Suggesting, approving and running a change are split between different signers.');
  else if (r === 'Split (trivial)') say('roles', 'Permissions are split, but only one approval is needed so a single signer can still run a change without a second approval.');
  else if (r === 'All equal') say('roles', 'Every signer can suggest a change, approve it and run it.');

  // Last upgrade and recent cadence.
  if (p.lastUpgrade && /^\d{4}-\d{2}-\d{2}/.test(p.lastUpgrade)) {
    say('upgrade', `The code was last changed on ${plainDate(p.lastUpgrade)} and it changed ${p.upgradesLast30d === 1 ? 'once' : `${p.upgradesLast30d} times`} in the last 30 days.`.replace('it changed 0 times', "it hasn't changed"));
  }

  // Pending proposals.
  const { recent, old, proposed } = extras.pending;
  if (recent) say('pending', `${recent} change${recent === 1 ? ' was' : 's were'} approved in the last 30 days and ${recent === 1 ? 'is' : 'are'} waiting to be carried out.`);
  if (old) say('pending', `${old} change${old === 1 ? ' was' : 's were'} approved more than 30 days ago and ${old === 1 ? 'has' : 'have'} not been carried out, but Squads still allows ${old === 1 ? 'it' : 'them'} to run.`);
  if (proposed) say('pending', `${proposed} proposed change${proposed === 1 ? ' is' : 's are'} still collecting approvals.`);

  // Circuit breaker.
  const cb = extras.breaker;
  if (cb.kind === 'winding-down') say('breaker', `It's winding down. ${cb.summary}`);
  else say('breaker', `Its circuit breaker is marked as "${BREAKER_LABEL[cb.kind]}". ${cb.summary}`);

  // Admin keys.
  say('admin', extras.adminKeys
    ? `solgov also watches ${label}'s admin keys live, which are separate from the upgrade key, and ${extras.adminKeys}.`
    : `solgov doesn't watch ${label}'s admin keys live yet.`);

  // Insurance.
  const ins = insuranceLabel(p);
  const cover = p.insuranceFund?.reimbursementPolicy ?? '';
  say('insurance', cover && (ins === 'Not found' || ins === 'Not checked') ? cover : `Its insurance is marked as "${ins}". ${cover}`.trim());

  // Exploit history.
  for (const e of extras.exploits) {
    const amt = usd(e.amountUsd);
    say('exploits', e.affected
      ? `${label} is listed as affected by the ${e.protocol} exploit on ${plainDate(e.date)} where ${amt} was taken.`
      : `An exploit at ${e.protocol} on ${plainDate(e.date)} is on record with ${amt} taken.`);
  }
  return lines;
}

// Definitions for the terms solgov uses. Wording matches the dashboard.
export const GLOSSARY: Record<string, string> = {
  'upgrade authority': 'The key that can replace a Solana program\'s code, also called the upgrade key. Whoever holds it can change how the protocol works, so it matters who that is and how many people have to agree before it\'s used.',
  'multisig': 'A shared account where several people have to approve before anything happens. On a 3 of 5 multisig any 3 of the 5 signers have to approve, so no one person can act alone.',
  'threshold': 'How many signers have to approve a change, so 4/6 means 4 approvals out of the 6 signers who can vote. Members who can\'t vote are counted separately.',
  'squads benchmark': 'Squads makes a multisig that many Solana teams use and its security guide recommended 4 of 6 or higher, as published until December 2026. solgov reads that as at least 4 approvals from at least two thirds (67%) of the signers. A multisig that does both is shown as Meets, one that does only one of them is Partial and the rest are Below.',
  'timelock': 'A waiting time between a change being approved and the change happening. Anyone can see the approved change on-chain while it waits, so users and the team have time to notice it, and on Squads V4 the signers can still cancel it. Where there\'s no timelock an approved change can happen straight away.',
  'program timelock': 'A waiting time written into the program\'s own code, which is separate from the timelock on the multisig.',
  'role separation': 'This shows who can do what on the multisig. Separated means suggesting a change, approving it and running it are split between different signers, while All equal means every signer can do all three.',
  'config authority': 'A key that can change the multisig itself, which covers its signers, the approvals needed and the timelock. Autonomous means there\'s no such key and only a vote by the signers can change it.',
  'pending upgrade': 'A change that has been suggested on a Squads multisig but hasn\'t happened yet, such as new program code, a new upgrade key or a change to the multisig itself. Once it\'s approved it can be run later unless it\'s cancelled.',
  'circuit breaker': 'A limit or an off switch built into the protocol that can slow or stop money leaving. Outflow limit means there\'s a cap on how much can be withdrawn or borrowed, while Available, off means the protocol supports a cap but none is set. Pause only means it can be paused but no cap was found. Not found means solgov looked and found neither, and Not checked means the protocol doesn\'t publish what solgov needs to look. Winding down means the protocol is closing.',
  'admin keys': 'Keys that can change a protocol\'s settings, such as caps or fees, without replacing its code. They\'re separate from the upgrade key and solgov watches some of them live and reports who holds them.',
  'verified build': 'A check that the code running on Solana matches source code anyone can read, which solgov takes from the OtterSec verify registry.',
  'insurance fund': 'Money set aside to cover losses. A Stablecoin fund is held in stablecoins and its size varies, Losses shared means a group of depositors takes the loss between them and Token means it\'s held in the protocol\'s own token. Shortfall fund means a fund steps in when a trader\'s losses are bigger than their deposit, and One product only means the cover is for one of the team\'s products. Not found means solgov searched the team\'s documentation and it doesn\'t describe one, and Not checked means the documentation couldn\'t be read.',
  'realms dao': 'Token holders vote on changes here instead of a fixed group of signers, and Realms is the app most Solana DAOs vote on. The Squads figure doesn\'t apply to these.',
  'guardian': 'One of the independent operators behind Wormhole. They watch other chains and sign what they see, and 13 of the 19 have to sign before Solana accepts a message or a code change. The Squads figure doesn\'t apply to these.',
  'signer groups': 'A way of approving changes that Chainlink CCIP uses. The signers are split into groups, each group has its own number to reach and enough groups have to reach theirs. The Squads figure doesn\'t apply to these.',
  'signer independence': 'For teams with several multisigs this shows how many signers are on more than one of them, where 100% means none are shared.',
  'tvl': 'Total value locked, which is how much money is deposited in a protocol on Solana as reported by DefiLlama. It gives a sense of how much depends on the protocol\'s code and settings.',
  'vault': 'An account that a Squads multisig controls and where its money or keys sit. One multisig can have several vaults and they\'re all controlled by the same signers.',
  'security guides': 'The three public guides solgov compares with. They are Squads\' Advanced Security Best Practices as published until December 2026, which is linked as an archived copy, then STRIDE from Asymmetric Research and the multisig pages from the Security Alliance (SEAL). solgov is independent of all three.',
  'shared minimum': 'What all three guides agree on, which is that the upgrade key sits on a multisig, at least half of the signers have to approve and never just one, and there is a timelock. SEAL also asks for at least 3 signers. Squads\' 4 of 6 is higher than this and STRIDE gives no number of signers.',
  'strongest': 'The strictest figure any of the three guides gives on each topic, such as two thirds of the signers from solgov\'s reading of Squads\' 4 of 6, or a 7-day timelock for upgrades and 7 or more signers above $1M, which both come from SEAL. No single guide asks for all of these, so it shows how far a setup is from the strictest figure published.',
};
