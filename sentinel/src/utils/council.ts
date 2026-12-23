// Who can act for a DAO: a governance account can be open to a vote of token holders, to a vote of a small
// council, or to either. Both rules are stored on the governance account and a rule can be switched off.

import { PublicKey } from '@solana/web3.js';
import { readVoteThreshold, VOTE_THRESHOLD_DISABLED } from './spl-governance-ix';

// GovernanceV2: type, realm, governed account and proposal count (69 bytes), then the community threshold,
// min weight u64, hold time u32, voting time u32, vote tipping u8 and the council threshold.
export function decodeGovernanceVotes(governance: Buffer): { holders: boolean; councilPct: number | null; holdSeconds: number } | null {
  if (governance.length < 95) return null;
  const community = readVoteThreshold(governance, 69);
  const council = readVoteThreshold(governance, community.next + 17);
  // Accounts made by an older version hold 0 here and the program then uses the community figure for both.
  if (council.kind === 0 && council.pct === 0) council.pct = community.kind === 0 ? community.pct : null;
  if (council.pct !== null && (council.pct < 1 || council.pct > 100)) return null;
  return {
    holders: community.kind !== VOTE_THRESHOLD_DISABLED,
    councilPct: council.kind === 0 ? council.pct : null,
    holdSeconds: governance.readUInt32LE(community.next + 8),
  };
}

export function decodeCouncil(governance: Buffer, seats: number): { threshold: number; holdSeconds: number; communityVote: boolean } | null {
  const v = decodeGovernanceVotes(governance);
  if (!v || !v.councilPct) return null;
  return { threshold: Math.ceil((seats * v.councilPct) / 100), holdSeconds: v.holdSeconds, communityVote: v.holders };
}

// How many council seats can approve a proposal in a DAO, from the rules on each of its accounts. The figure
// is for the accounts that hold its treasury (type 18) and `lowest` is the smallest on any account.
export function councilOfDao(accounts: { type: number; councilPct: number | null }[], seats: number): { seats: number; threshold: number; lowest: number } | null {
  const need = (list: typeof accounts) => list.flatMap(a => (a.councilPct ? [Math.ceil((seats * a.councilPct) / 100)] : []));
  const all = need(accounts), main = need(accounts.filter(a => a.type === 18));
  if (!seats || !all.length) return null;
  return { seats, threshold: Math.min(...(main.length ? main : all)), lowest: Math.min(...all) };
}

// RealmV2: type, community mint, 8 reserved bytes, min weight u64, weight source (9 bytes), then the optional
// council mint. The number of seats is the supply of that mint.
export function councilMintOf(realm: Buffer): string | null {
  if (realm.length < 91 || realm[0] !== 16 || realm[58] !== 1) return null;
  return new PublicKey(realm.subarray(59, 91)).toBase58();
}

export const mintSupply = (mint: Buffer): number => (mint.length >= 45 ? Number(mint.readBigUInt64LE(36)) / 10 ** mint[44] : 0);
