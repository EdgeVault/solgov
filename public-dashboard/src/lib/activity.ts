// Plain-English labels for activity events, shared by the classic dashboard and the new view.

export const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  ConfigChange: 'Multisig settings changed',
  VaultTx: 'Transaction sent from the multisig',
  SpendingLimit: 'Spending limit used',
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

// Governance-change event types where the detail string is more informative
// than the generic label (e.g. "Signers: 8 → 7"). cleanLiveActivity surfaces
// detail for these so the feed shows what actually changed, not just the kind.
export const GOV_CHANGE_TYPES: Set<string> = new Set([
  'ConfigChange',
  'TimelockAdded', 'TimelockRemoved', 'TimelockChanged',
  'ThresholdRaised', 'ThresholdLowered',
  'SignersAdded', 'SignersRemoved', 'SignerRotation', 'VotersChanged',
  'ExternalAdminKeyAdded', 'ExternalAdminKeyCleared', 'ExternalAdminKeyChanged',
  'AdminKeyChanged', 'AdminHandoverProposed', 'AdminHandoverCleared',
]);

// Fallback for an event type with no label yet: "SomeNewEvent" or "SOME_EVENT" becomes "Some new event",
// so a raw code name never reaches the public feed.
export function humaniseEventType(t: string): string {
  const words = t.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : t;
}
