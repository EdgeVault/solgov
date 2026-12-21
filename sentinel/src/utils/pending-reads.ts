// Queued proposals for one monitor-state row, from the pending-upgrades scan.

const FORMER_KEYS: Record<string, string> = { 'Pumpfun': 'Pumpfun + PumpSwap', 'Huma': 'Huma Finance' };

// Proposals that can still execute, or null when the scan did not read this multisig. The scan covers
// Squads V4 only, so an empty list must not be reported for any other kind of multisig.
export function executableFor(stateKey: string, address: string | null | undefined, snap: any): any[] | null {
  if (!snap || !Array.isArray(snap.results) || !address) return null;
  // Snapshots written before multisigsRead existed: a row with an address is a Squads V4 multisig.
  if (Array.isArray(snap.multisigsRead) && !snap.multisigsRead.some((m: any) => m?.address === address)) return null;
  const names = new Set([stateKey, FORMER_KEYS[stateKey]].filter(Boolean));
  return snap.results.filter((r: any) => r.executable === true && (r.multisig ? r.multisig === address : names.has(r.protocol)));
}
