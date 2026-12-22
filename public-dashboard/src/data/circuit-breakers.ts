// Circuit breakers: limits or pauses built into each protocol's own program that can slow or stop funds
// leaving, and who can change them. Read on-chain from the published program interface (IDL) and the live
// settings accounts. A limit only protects users if the key that can change it is protected too, so each
// entry names the controlling keys where they were identified.
//
// kind:
//   outflow-limit  - a withdrawal, borrow or outflow cap is set on-chain
//   available-off  - the program supports a limit but it is not set
//   pause-only     - a pause or disable switch exists; no outflow limit found
//   not-found      - the program interface was checked and no limit or pause was found
//   not-checked    - no published program interface, so not read
//   winding-down   - the protocol is closing; not assessed

export type BreakerKind = 'outflow-limit' | 'available-off' | 'pause-only' | 'not-found' | 'not-checked' | 'winding-down';

export interface BreakerController {
  role: string;
  holder: string;
  address?: string;
  changed?: boolean; // live scan: the key differs from the previous weekly read
}

export interface CircuitBreaker {
  kind: BreakerKind;
  summary: string;
  limits?: string[];
  controllers?: BreakerController[];
  note?: string;
  readAt?: string;
  live?: boolean;    // set by breakerFor when the entry comes from the weekly on-chain scan
}

export const BREAKER_LABEL: Record<BreakerKind, string> = {
  'outflow-limit': 'Outflow limit',
  'available-off': 'Available, off',
  'pause-only': 'Pause only',
  'not-found': 'Not found',
  'not-checked': 'Not checked',
  'winding-down': 'Winding down',
};

const READ = '2026-12-14';

export const CIRCUIT_BREAKERS: Record<string, CircuitBreaker> = {
  'Kamino': {
    kind: 'outflow-limit',
    summary: 'Withdrawal caps on 57 of 58 main-market reserves, over a 24-hour window, and borrow caps on 30. Several caps sit above the liquidity currently available in the reserve.',
    limits: [
      'USDC: 90M per 24h (about 8.9M available)',
      'SOL: 1M per 24h (about 502K available)',
      'JitoSOL: 600K per 24h (about 852K available)',
    ],
    controllers: [
      { role: 'Market owner (changes the caps)', holder: 'Squads V4 multisig, 4 of 10, 12h timelock', address: '7idEEVRidWrahZJhxXMqniDbV6ESj7ZjyLrigcMcEt6H' },
      { role: 'Emergency council', holder: 'Squads V4 multisig, 2 of 10, no timelock', address: '9thcmURbz3xgvv362Fy2uGVGoxMnD3ADRuwRp13nuXE5' },
    ],
    readAt: READ,
  },
  'Project 0': {
    kind: 'outflow-limit',
    summary: 'Hourly and/or daily outflow caps on 37 of 166 main-group banks. The group-wide cap exists but is set to zero (off). A panic pause is available; it lifts itself after 30 minutes and can be used at most 3 times a day.',
    limits: [
      'USDC (main bank): about 1.7M per hour, 3.39M per day',
      'SOL (main bank): about 20.3K per hour, 40.6K per day',
    ],
    controllers: [
      { role: 'Limit admin (changes the caps)', holder: 'Squads V4 multisig, 2 of 5, no timelock', address: '7VVPGwvWh37LyhL1tVm6pGUzm3S1u6p17H6ttT9ZEFex' },
      { role: 'Group admin (can also change the caps, and holds the panic pause)', holder: 'Program-derived key, holder not identified', address: 'CYXEgwbPHu2f9cY3mcUkinzDoDcsSan7myh1uBvYRbEw' },
    ],
    readAt: READ,
  },
  'Jupiter Perps': {
    kind: 'outflow-limit',
    summary: 'Hourly withdrawal limit on every JLP pool asset, about 2 to 5% of each asset\'s holdings per hour.',
    limits: [
      'SOL: 100K per hour (about 4.86M held)',
      'USDC: 5M per hour (about 101.7M held)',
      'ETH: 1,000 per hour (about 34.9K held)',
      'WBTC: 36 per hour (about 1,557 held)',
      'JupUSD: 500K per hour (about 12.3M held)',
    ],
    controllers: [
      { role: 'Admin (changes the limits)', holder: 'Jupiter Agg Squads V3 multisig, 4 of 7, no timelock', address: '7ZyDFzet6sKgZLN4D89JLfo7chu2n7nYdkFt5RCFk8Sf' },
      { role: 'Operator (can also change the limits)', holder: 'Separate operator key, holder not identified' },
    ],
    readAt: READ,
  },
  'Loopscale': {
    kind: 'outflow-limit',
    summary: '1-hour and 24-hour withdraw caps are set on 33 of 101 markets, and a 24-hour cap only on 3 more. On 64 markets both caps are at the maximum value, so they do not limit withdrawals. One market has both caps set to zero. A protocol-wide freeze is available and currently off.',
    controllers: [
      { role: 'Protocol admin (signs cap changes, together with the market authority)', holder: 'Single wallet key, also a propose-only member of the Loopscale multisig', address: 'CyNKPfqsSLAejjZtEeNG3pR4SkPhSPHXdGhuNTyudrNs' },
      { role: 'Operations admin', holder: 'Squads V4 multisig, 3 of 8, no timelock', address: 'B8JCgBQFRkvdER8QDDcV6L2UpqJpUzaWUfBCCeQz4PVq' },
    ],
    readAt: READ,
  },
  'Huma Finance': {
    kind: 'outflow-limit',
    summary: 'Per-window caps on total redemptions and on instant withdrawals in the permissionless pool. A protocol pause is available and currently off.',
    controllers: [
      { role: 'Protocol config owner', holder: 'Squads V4 multisig, 5 of 7 voting members (9 in total), 12h timelock', address: 'uGLhzjot32i9nNKZKUoCzr7sG8bFAXQRN3uZPTUr7gX' },
    ],
    readAt: READ,
  },
  'Helium': {
    kind: 'outflow-limit',
    summary: '12 time-windowed circuit breakers on token mints (including HNT) and treasury accounts, mostly over 24 hours, using Helium\'s open-source circuit breaker program.',
    controllers: [
      { role: 'Config of 5 breakers', holder: 'Helium Squads V4 multisig, 3 of 5 voting members (6 in total), no timelock', address: 'FXyzyVsmPRuZjbe97tsCpDqPAPPhBny4dr2hemo8XmL1' },
      { role: 'Config of 2 breakers', holder: 'Single wallet key', address: 'DmVVsms6sWSwDkeCjeqSHfBSd1wVEwnwpeed4iDw1tf9' },
      { role: 'Config of 5 breakers', holder: 'Program-derived keys, holders not identified' },
    ],
    readAt: READ,
  },
  'LayerZero': {
    kind: 'not-found',
    summary: 'No pause or outflow limit in the published Endpoint and message library code. A token that uses LayerZero can have its own limits, set by that token\'s team.',
    readAt: '2026-12-17',
  },
  'Marinade': {
    kind: 'pause-only',
    summary: 'A pause switch for the liquid staking program, currently off. No outflow limit found.',
    controllers: [
      { role: 'Pause authority', holder: 'Program-derived key, holder not identified', address: 'AjGjLWx7vbzgPNxPSQUPjLNjeavQCHVS9VoJNWpnyP6n' },
      { role: 'Admin', holder: 'Marinade DAO governance treasury' },
    ],
    readAt: READ,
  },
  'Wick': {
    kind: 'pause-only',
    summary: 'A pause switch, currently off, and a cap on harvests per window, where raising the cap is proposed and then accepted. No user positions on-chain when read.',
    controllers: [
      { role: 'Admin', holder: 'Squads V4 multisig, 3 of 5, no Squads timelock', address: 'H9vPCx2rsgAzBhk45sFazvfi7haBoNXTzcA9YawucyPJ' },
    ],
    readAt: READ,
  },
  'Stabble': {
    kind: 'pause-only',
    summary: 'Each pool can be paused by its owner. No outflow limit found. Pool owners not read.',
    readAt: READ,
  },
  'Meteora': {
    kind: 'pause-only',
    summary: 'Pools and pairs can be disabled by their operator or admin, and farms can be paused. No outflow limit found. Controllers not read.',
    readAt: READ,
  },
  'Voltr': {
    kind: 'pause-only',
    summary: 'Individual vault operations can be disabled, and vaults have a deposit cap. No outflow limit found. Controllers not read.',
    readAt: READ,
  },
  'GMSOL': {
    kind: 'pause-only',
    summary: 'Individual features and roles can be disabled. No outflow limit found. Controllers not read.',
    readAt: READ,
  },
  'Pumpfun + PumpSwap': {
    kind: 'pause-only',
    summary: 'A global paused or active switch, and PumpSwap can be disabled by its admin. No outflow limit found. Controllers not read.',
    readAt: READ,
  },
  'Orca': { kind: 'not-found', summary: 'No withdrawal limit or pause found in the Whirlpools program interface. Other Orca programs publish no interface and were not read.', readAt: READ },
  'Jupiter Agg': { kind: 'not-found', summary: 'No withdrawal limit or pause found in the aggregator, DCA or limit order program interfaces.', readAt: READ },
  'Magic Eden': { kind: 'not-found', summary: 'No withdrawal limit or protocol pause found in the published program interfaces.', readAt: READ },
  'Nosana': { kind: 'not-found', summary: 'No withdrawal limit or pause found in the published program interfaces.', readAt: READ },
  'SolvBTC': { kind: 'not-found', summary: 'No withdrawal limit or pause found in the Solv program interface.', readAt: READ },
  'Tensor': { kind: 'not-found', summary: 'No protocol-wide limit or pause found. Pool owners can freeze their own pools.', readAt: READ },
  'Pyth': { kind: 'not-found', summary: 'No limit on user funds found. The staking program has a freeze setting.', readAt: READ },
  'MetaDAO': { kind: 'not-found', summary: 'No limit on user funds found. DAOs have a treasury spending limit, which governs the DAO treasury rather than user deposits.', readAt: READ },
  'Perena': {
    kind: 'available-off',
    summary: 'The vault program supports rolling withdrawal limits and they were off on all 9 vaults when read. A single wallet can halt a vault and only the multisig can restart it.',
    controllers: [
      { role: 'Vault curators, who set the limits and can restart a halted vault', holder: 'Two vaults of the Perena Squads V4 multisig, 4 of 7 voting members (10 in total), no timelock', address: '5FWrgA6kEPcfJEYAXnw8EYTmQN1VUpDvmY61Jj6vs9sY' },
      { role: 'Halt trigger', holder: 'Single wallet key that can stop a vault and has no other power', address: '14Jyj4NeBmgibDQDLaKN37mSAqrh1b4tGAn4kUASmYj7' },
    ],
    readAt: '2026-12-22',
  },
  'Byreal': {
    kind: 'pause-only',
    summary: 'Each pool can be paused. No outflow limit found.',
    controllers: [
      { role: 'Pause key', holder: 'A vault of the Byreal Squads V4 multisig, 3 of 5 voting members (6 in total), no timelock', address: '5tCWNtcZzD2ZtS3SeAG1CtYN3aZhJuM2LbxpLm3rHpNL' },
    ],
    readAt: '2026-12-22',
  },
  'Manifest': { kind: 'not-found', summary: 'No withdrawal limit, pause or admin instruction found in its published source.', readAt: '2026-12-22' },
  'Streamflow': { kind: 'not-found', summary: 'No protocol-wide limit or pause found. Individual streams can be paused and airdrops have a limit on claims.', readAt: '2026-12-22' },
  'Neutral Trade': { kind: 'not-checked', summary: 'No published program interface, so not read on-chain. Its documentation describes an emergency function that halts deposits and withdrawals.' },
  'Hylo': { kind: 'not-checked', summary: 'Program interface not read. The protocol was reported paused after the December 2026 Earn Pool incident.' },
  'Jupiter Lend': { kind: 'not-checked', summary: 'No published program interface, so not read on-chain. Jupiter documentation describes automated borrow limits.' },
  'Drift': { kind: 'winding-down', summary: 'Velocity, the relaunched exchange, is winding down (offline from 31 December 2026). Not assessed.' },
  'DefiTuna': { kind: 'winding-down', summary: 'Winding down (withdrawals by 31 December 2026). Not assessed.' },
  'Carrot': { kind: 'winding-down', summary: 'Announced a permanent shutdown in April 2026. Not assessed.' },
  'Flash Trade': { kind: 'winding-down', summary: 'Winding down. Not assessed.' },
  'Switchboard': { kind: 'winding-down', summary: 'Announced a wind-down in September 2026. Not assessed.' },
  'Adrena': { kind: 'winding-down', summary: 'Announced in August 2026 that the platform would cease to function after two to three weeks. Not assessed.' },
};

const isStr = (v: unknown): v is string => typeof v === 'string';

// The weekly scan's entry for a protocol when it is present and well formed, otherwise the dated entry above.
// `entries` lets the solgov MCP server pass the published copy of this file's entries; the dashboard
// uses the bundled CIRCUIT_BREAKERS.
export function breakerFor(name: string, live?: Record<string, CircuitBreaker> | null, entries: Record<string, CircuitBreaker> = CIRCUIT_BREAKERS): CircuitBreaker {
  const l = live?.[name];
  if (l && isStr(l.kind) && l.kind in BREAKER_LABEL && isStr(l.summary) && isStr(l.readAt)
    && (l.limits === undefined || (Array.isArray(l.limits) && l.limits.every(isStr)))
    && (l.controllers === undefined || (Array.isArray(l.controllers) && l.controllers.every(c => c && isStr(c.role) && isStr(c.holder))))) {
    return { ...l, live: true };
  }
  return entries[name] ?? { kind: 'not-checked', summary: 'No published program interface, so not read on-chain.' };
}
