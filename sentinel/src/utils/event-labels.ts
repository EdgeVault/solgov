// Plain-English labels for event types, threat categories and program roles, used in bot replies and
// alerts so users never see internal code names. Keep in step with public-dashboard/src/lib/activity.ts.

const EVENT_LABELS: Record<string, string> = {
  ConfigChange: 'Multisig settings changed',
  VaultTx: 'Transaction sent from the multisig',
  SpendingLimit: 'Spending limit used',
  SpendingLimitAdded: 'Spending limit added',
  SpendingLimitRemoved: 'Spending limit removed',
  ProgramUpgrade: 'Program code updated',
  Approval: 'Proposal approved',
  Rejection: 'Proposal rejected',
  Cancellation: 'Proposal cancelled',
  ProposalCreated: 'Proposal created',
  TreasuryProposal: 'Proposal to move treasury funds',
  AuthorityActivity: 'Activity by a controlling wallet',
  AuthorityChange: 'Program control changed',
  ProposalPending: 'Proposal waiting',
  GovernanceActivity: 'Governance activity',
  MintAuthorityChange: 'Token minting control changed',
  DVNConfigChange: 'Cross-chain message checks changed',
  OFTRouteChange: 'Cross-chain token route changed',
  IntegrityChange: 'Daily check found a change',
  NONCE: 'Pre-signed transaction activity',
  GovernanceConfigProposal: 'DAO voting rules change proposed',
  TimelockAdded: 'Timelock added',
  TimelockRemoved: 'Timelock removed',
  TimelockChanged: 'Timelock changed',
  ThresholdRaised: 'Threshold raised',
  ThresholdLowered: 'Threshold lowered',
  SignersAdded: 'Signers added',
  SignersRemoved: 'Signers removed',
  SignerRotation: 'Signers swapped',
  ExternalAdminKeyAdded: 'External admin key set',
  ExternalAdminKeyCleared: 'External admin key cleared',
  ExternalAdminKeyChanged: 'External admin key changed',
  AdminKeyChanged: 'Protocol admin key changed',
  AdminHandoverProposed: 'Protocol admin handover proposed',
  AdminHandoverCleared: 'Proposed admin handover cleared',
  VotersChanged: 'Voting members changed',
  VoteConcentration: 'Voting power concentrated',
  Composability: 'Protocol connection changed',
};

// Signer risk categories recorded by the monitor.
const THREAT_LABELS: Record<string, string> = {
  NONCE: 'Pre-signed transaction activity (a transaction signed now that can be submitted later)',
  BRIDGE: 'Signer used a cross-chain bridge',
  DEPLOY: 'Signer deployed or upgraded a program',
  MICRO_TX: 'Pattern of small test transactions',
  GAS_FUNDING: 'Signer wallet topped up with SOL',
};

// What a program does, used when its upgrade key changes.
export const ROLE_LABELS: Record<string, string> = {
  'holds-funds': 'holds user funds',
  'routes-funds': 'routes user funds',
  'peripheral': 'supporting program',
};
// The same, as the end of a sentence about the program.
export const ROLE_SAY: Record<string, string> = {
  'holds-funds': 'holds user funds',
  'routes-funds': 'routes user funds',
  'peripheral': 'is a supporting program',
};

// Anything without a label is split into words ("SomeNewEvent" -> "Some new event"), never shown raw.
function humanise(code: string): string {
  const words = String(code).replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : String(code);
}

export function eventLabel(type: string): string {
  return EVENT_LABELS[type] ?? humanise(type);
}

export function threatLabel(category: string): string {
  return THREAT_LABELS[category] ?? humanise(category);
}

// Sentences the daily check writes. classifyChange below reads them back, so wording and type stay together.
const shortAuth = (a: string, none: string) => (a === 'IMMUTABLE' ? none : `${a.slice(0, 8)}...`);
export const upgradeKeyChanged = (program: string, from: string, to: string): string =>
  `⚠️ ${program}: who can upgrade it changed from ${shortAuth(from, 'nobody')} to ${shortAuth(to, 'nobody (it can no longer be changed)')}`;
export const upgradeKeyUnexpected = (program: string, expected: string, found: string): string =>
  `🚨 ${program}: upgrade key is not the expected one (expected ${shortAuth(expected, 'none')}, found ${shortAuth(found, 'none')})`;

export type ChangeType = 'ConfigChange' | 'AuthorityChange' | 'ProgramUpgrade' | 'NONCE' | 'VaultTx';
export type ChangeSeverity = 'CRITICAL' | 'HIGH' | 'MONITOR';

// Event type and severity of one change line from the daily check.
export function classifyChange(line: string): { type: ChangeType; severity: ChangeSeverity } {
  const marked: ChangeSeverity = line.includes('🚨') ? 'CRITICAL' : line.includes('⚠️') ? 'HIGH' : 'MONITOR';
  if (/^(Threshold|Timelock|Members|Added|Removed):/.test(line)) return { type: 'ConfigChange', severity: 'HIGH' };
  if (line.startsWith('🔄')) return { type: 'ProgramUpgrade', severity: 'MONITOR' };
  if (/: (who can upgrade it changed from|upgrade key is not the expected one) /.test(line)) return { type: 'AuthorityChange', severity: marked };
  if (line.includes(`] ${THREAT_LABELS.NONCE}`)) return { type: 'NONCE', severity: marked };
  return { type: 'VaultTx', severity: marked };
}

// Upgrade authority for display: "IMMUTABLE" becomes a sentence.
export function authorityText(authority: string): string {
  return authority === 'IMMUTABLE' ? 'none (the program can no longer be changed)' : authority;
}
