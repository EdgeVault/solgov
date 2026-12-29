// One plain line under each alert saying what the change means for somebody who doesn't know Solana. It says
// what the change makes possible and leaves out whether that's good or bad.

import type { MultisigSnapshot } from '../detectors/multisig-config';

const votersOf = (s: MultisigSnapshot) => s.voterCount ?? s.memberCount;

/** For a multisig, the change that matters most: an outside key, then the wait, then the approvals, then who signs. */
export function multisigMeans(a: MultisigSnapshot, b: MultisigSnapshot): string | null {
  const own = (s: MultisigSnapshot) => s.configAuthority === 'autonomous';
  if (a.configAuthority !== b.configAuthority) return own(b) ? 'Only the signers together can change who signs and how many have to agree now.' : 'That key can change who signs and how many have to agree without asking the signers.';
  if (a.timeLock !== b.timeLock) {
    if (!b.timeLock) return 'A change the signers approve can now happen straight away, where before there was a wait in which people could see it coming.';
    return b.timeLock > a.timeLock ? 'A change the signers approve now has to wait longer, which gives people more time to see it coming.' : 'A change the signers approve now happens sooner, which gives people less time to see it coming.';
  }
  if (a.threshold !== b.threshold) return `${b.threshold < a.threshold ? 'Fewer' : 'More'} signers have to agree now before anything this multisig controls can be changed or moved.`;
  if (votersOf(a) !== votersOf(b) || b.memberKeys.some(k => !a.memberKeys.includes(k)) || a.memberKeys.some(k => !b.memberKeys.includes(k))) return 'The signers are the wallets that have to agree before anything this multisig controls can be changed or moved.';
  return null;
}

export const CODE_MEANS = 'Teams do this for fixes and new features. solgov sees that the code changed and not what was changed in it.';
export const CODE_KEY_MEANS = 'Whoever holds this key can replace the code, which sets the rules for any money kept in it.';
