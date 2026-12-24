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
//   not-checked    - no published program interface or source, so not read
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
  offChain?: boolean; // the limit is applied by the people running it and isn't in the program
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
    summary: 'Hourly and/or daily outflow caps on 36 of 166 main-group banks. The group-wide cap exists but is set to zero (off). A panic pause is available; it lifts itself after 30 minutes and can be used at most 3 times a day.',
    limits: [
      'USDC (main bank): about 1.7M per hour, 3.39M per day',
      'SOL (main bank): about 20.3K per hour, 40.6K per day',
    ],
    controllers: [
      { role: 'Limit admin (changes the caps)', holder: 'Squads V4 multisig, 2 of 5, no timelock', address: '7VVPGwvWh37LyhL1tVm6pGUzm3S1u6p17H6ttT9ZEFex' },
      { role: 'Group admin (can also change the caps, and holds the panic pause)', holder: 'Squads V4 multisig, 5 of 14 voting members (16 in total), no timelock', address: '74QKjjvoSrq2cGqFzzQNN8ox3gomYS1mBwcLsbiYaH8j' },
    ],
    readAt: '2026-12-23',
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
    summary: '1-hour and 24-hour withdraw caps are set on 32 of 101 markets, and a 24-hour cap only on 3 more. On 65 markets both caps are at the maximum value, so they do not limit withdrawals. One market has both caps set to zero. A protocol-wide freeze is available and currently off.',
    controllers: [
      { role: 'Protocol admin (signs cap changes, together with the market authority)', holder: 'Single wallet key, also a propose-only member of the Loopscale multisig', address: 'CyNKPfqsSLAejjZtEeNG3pR4SkPhSPHXdGhuNTyudrNs' },
      { role: 'Operations admin', holder: 'Squads V4 multisig, 3 of 8, no timelock', address: 'B8JCgBQFRkvdER8QDDcV6L2UpqJpUzaWUfBCCeQz4PVq' },
    ],
    readAt: '2026-12-23',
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
      { role: 'Config of 3 breakers', holder: 'Helium Squads V3 multisig, 3 of 6, no timelock', address: 'FftLLJWbQQhRDv72ihR4Q7259VdPa4AZ3zxJcsB3wjE9' },
      { role: 'Config of 2 breakers', holder: 'Single wallet key', address: 'DmVVsms6sWSwDkeCjeqSHfBSd1wVEwnwpeed4iDw1tf9' },
      { role: 'Config of 2 breakers', holder: 'Program-derived keys, holders not identified' },
    ],
    readAt: '2026-12-23',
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
      { role: 'Pause authority', holder: 'Marinade DAO Emergency Council', address: 'AjGjLWx7vbzgPNxPSQUPjLNjeavQCHVS9VoJNWpnyP6n' },
      { role: 'Admin that can replace the pause key', holder: 'Marinade Council, 3 of its 5 seats', address: '42VJbDihcS81YJPbuhHnHgvo1ehu42j8VK9sNwrnAarR' },
    ],
    readAt: '2026-12-23',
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
    summary: 'Pools can be disabled and farms can be paused. Meteora\'s docs say DLMM Pro also has one switch for the whole program that can stop withdrawals. No outflow limit found.',
    controllers: [
      { role: 'Operator keys for DLMM, DAMM v2 and DLMM Pro', holder: 'Four ordinary wallet keys, each with its own set of permissions' },
      { role: 'Admin, which adds and removes operators', holder: 'Squads V4 multisig, 3 of 8, no timelock', address: 'CEanjdLLHiYVjDiAUCiSwZtFwQciM3fK8qWbWDGHTVmm' },
    ],
    readAt: '2026-12-23',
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
    summary: 'A global paused or active switch, and PumpSwap can be disabled by its admin. No outflow limit found.',
    controllers: [
      { role: 'Settings key (can switch PumpSwap features off)', holder: 'Squads V4 multisig, 3 of 4, no timelock', address: '8EujzwPFNhZ5m4Kpa2XtrumNgwCbhgWwny9YWLCKA5at' },
    ],
    readAt: '2026-12-23',
  },
  'Orca': { kind: 'not-found', summary: 'No withdrawal limit or pause found in the interfaces of the Whirlpools, Wave and Stake programs. The older Token Swap program publishes no interface and was not read.', readAt: READ },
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
      { role: 'Pause key', holder: 'Another vault of the main Squads V4 multisig, 3 of 5 voting members (6 in total), no timelock', address: 'dPjB4DUfpMLnboHZpnTvgfToG1qjtvDK3CFndJXMeEK' },
    ],
    readAt: '2026-12-22',
  },
  'Manifest': { kind: 'not-found', summary: 'No withdrawal limit, pause or admin instruction found in its published source.', readAt: '2026-12-22' },
  'Streamflow': { kind: 'not-found', summary: 'No protocol-wide limit or pause found. Individual streams can be paused and airdrops have a limit on claims.', readAt: '2026-12-22' },
  'Neutral Trade': {
    kind: 'pause-only',
    summary: "Deposits and withdrawals can be paused vault by vault by the key that runs each vault, and its docs describe the same emergency function. No outflow limit found. The keys of each vault weren't read.",
    readAt: '2026-12-24',
  },
  'Phoenix Eternal': {
    kind: 'outflow-limit',
    summary: 'All withdrawals share one budget that takes about 30 minutes to refill once it has been used up. USDC withdrawals beyond it wait in a queue. Trading can also be paused.',
    limits: ['Up to $2M at once for everyone together (about $29M USDC held)'],
    controllers: [
      { role: 'Risk key', holder: 'Squads V4 multisig, 2 of 6 voting members (7 in total), no timelock', address: 'CfU6KJnoZMwC8NWsBir1J1uJR6HnnQaSCnWq8LNu29bg' },
      { role: 'Top key (chooses who holds the others)', holder: 'Squads V4 multisig, 3 of 7 voting members (9 in total), no timelock', address: 'Eq2cke33VYoMpunvbMdeCi44PLX7RLzttgFibvvUjvpc' },
    ],
    readAt: '2026-12-24',
  },
  'Jupiter Offerbook': {
    kind: 'pause-only',
    summary: 'The whole program can be paused and it is currently not paused. No outflow limit found.',
    controllers: [{ role: 'Admin (can pause it)', holder: 'Squads V4 multisig, 2 of 3, 8h timelock', address: 'HWM3LRYyVrBwvpdDQBPsTckDLPZDgtLL5AUTvhrFa4g5' }],
    readAt: '2026-12-24',
  },
  'PancakeSwap': {
    kind: 'pause-only',
    summary: "Each pool's functions can be switched off one pool at a time. No outflow limit found. solgov couldn't confirm which key can do it.",
    readAt: '2026-12-24',
  },
  // The figures of both bridges are replaced by the three-hourly read in sentinel/src/signer-groups.ts.
  'Chainlink CCIP': {
    kind: 'outflow-limit',
    summary: 'The largest tokens have a limit on how much can cross in a set time, and any one of 7 keys can pause a chain straight away. Transfers with TON were paused when this was read.',
    limits: [
      'PST: up to 7.7M at once from each of 6 other chains, which refills over an hour',
      'USD1: up to 55M at once from each of 2 other chains, which refills over 24 hours',
      'syrupUSDC: up to 9.5M at once from one other chain, which refills over an hour',
    ],
    controllers: [
      { role: 'Pause a chain', holder: '1 of 7 signers, no wait', address: '6NdJdwvKh57PwRMKVNYzqaZLp13S3J19x8rWu8DwgM4Z' },
      { role: 'Lift a pause', holder: '2 of 3 signer groups, 3h wait', address: 'GoBVxeprHWtNjqRopZ4Z3CKsPji7NVsWgVZoQUK7muwg' },
    ],
    readAt: '2026-12-23',
  },
  'Wormhole': {
    kind: 'outflow-limit',
    offChain: true,
    summary: 'The guardians let through $20M a day out of Solana and hold any single transfer above $1M for 24 hours. They apply this themselves and the Solana program has no limit or pause of its own.',
    limits: ['All tokens: $20M a day out of Solana', 'One transfer: held for 24 hours above $1M'],
    controllers: [{ role: 'Set and apply the limits', holder: 'The Wormhole guardians' }],
    readAt: '2026-12-23',
  },
  'Hylo': {
    kind: 'outflow-limit',
    summary: 'The Earn Pool lets at most 1M hyUSD be withdrawn in each Solana epoch, which is about two days. The pool also has its own pause which is currently on, and the exchange has a separate one which is currently off.',
    controllers: [
      { role: 'Admin (changes the limit and lifts a pause)', holder: 'Squads V4 multisig, 3 of 5 voting members (8 in total), 2h timelock', address: '8CRxGZ3vJLsogg61tF7VHfpyMMaz4YVXX7qwxNDKciRt' },
      { role: 'Pause key (can only switch a pause on)', holder: 'Squads V4 multisig, 2 of 4 voting members (8 in total), no timelock', address: 'FxEXLYqiGMm9NTVRWVJJNo5fGx6BtrRHSkG7vnisoKaJ' },
    ],
    readAt: '2026-12-23',
  },
  'Jupiter Lend': {
    kind: 'outflow-limit',
    summary: 'Jupiter Lend keeps deposits in a shared pool and can limit how much each vault or lending market takes out of it. A limit is set on all 126 that hold funds in the main market and on all 9 that hold funds in the Ethena and Sentora markets. The pool itself can also be paused and is not paused now.',
    limits: ['Most common setting: 25% of the balance at once and it refills over 6 hours (105 of 135)'],
    controllers: [
      { role: 'Settings key for the main market (changes the limits and can pause it)', holder: 'Squads V4 multisig, 4 of 7 voting members (9 in total), 6h timelock', address: '5Y93cxqp8rGtjDhxGkehewfhFdxLkrCfPDWookCGeASF' },
      { role: 'Settings key for the Ethena and Sentora markets (changes the limits and can pause it)', holder: 'Squads V4 multisig, 3 of 4, 6h timelock', address: '49BCRd3WW3zuZFLQcY97modaaKytM8e7rxjLisHqKU6g' },
    ],
    readAt: '2026-12-23',
  },
  'Save (Solend)': {
    kind: 'outflow-limit',
    summary: 'The main pool lets about $10M leave in total within 28,800 Solana slots, which is roughly 3.2 hours. Its reserves can each have a limit of their own too and none is set.',
    controllers: [
      { role: 'Main pool owner (changes the withdrawal limit)', holder: 'Single wallet key', address: '5pHk2TmnqQzRF9L6egy5FfiyBgS7G9cMZ5RFaJAvghzw' },
    ],
    readAt: '2026-12-23',
  },
  'Exponent': {
    kind: 'available-off',
    summary: 'Vaults in the core program support a limit on claims within a set time and it is at the maximum on all 26 open vaults so it does not limit them. Each vault and market can also be switched off one function at a time. 4 keys can do that and only the cold key can switch them back on.',
    controllers: [
      { role: 'Hot key (changes the limits)', holder: 'Squads V4 multisig, 2 of 3, 1h timelock', address: 'Em11pP3S1ryeXP4vdwXH62vRAfEk4p7eNw3dVgFNoDa3' },
      { role: 'Cold key (changes fees and lifts a pause)', holder: 'Squads V4 multisig, 3 of 6, 4h timelock', address: 'J5t7WyeCoZ4m7FwtnTUkZjKr8Yi67dhKPSQ8S4St9dZk' },
      { role: 'Pause key (can only switch things off)', holder: 'Single wallet key', address: '46S89zKWC9C7MYdmsKJv9v4NktztmPpU1XhnmDwBby5p' },
      { role: 'Pause key (can only switch things off)', holder: 'Single wallet key', address: '3mXV4SbyErFkyH7Zh38bFPCWyPzsqVAbjLdfK4npvU9H' },
      { role: 'Pause key (can only switch things off)', holder: 'Single wallet key', address: '3RxxowGp9u2EqKFtWE8TduWhq1nr2V3HLJ5vHf3xTWAr' },
    ],
    readAt: '2026-12-23',
  },
  'Onre Finance': {
    kind: 'pause-only',
    summary: 'A kill switch stops deposits, redemptions and swaps and is currently off. 2 other keys can switch it on but only the main key can switch it off. No outflow limit found.',
    controllers: [
      { role: 'Main settings key (switches it on and off)', holder: 'Squads V4 multisig, 3 of 6 voting members (10 in total), no timelock', address: '922xY8imV8NC1FXbaR9VFtNZV7RxQiq19gC42fQG5AfR' },
      { role: 'First extra key (can only switch it on)', holder: 'Single wallet key', address: '69YoSiSLEAJrTbZGy7Ry3p4jvJBjJpwn8g8HKcXcCguJ' },
      { role: 'Second extra key (can only switch it on)', holder: 'Single wallet key', address: 'DHcViDjSYyPaeSE8QzoasqbDeZHDVXGoC1ReM9FtRFCq' },
    ],
    readAt: '2026-12-23',
  },
  'Solstice': {
    kind: 'pause-only',
    summary: 'The YieldVault program behind eUSX can be frozen and it is currently not frozen. Unlocking eUSX also has a waiting period of 7 days. No outflow limit found there, and the USX program publishes no interface so it was not read.',
    controllers: [
      { role: 'Freeze key', holder: 'Squads V4 multisig, 3 of 7, 24h timelock', address: 'AEb1u8FK8EuXLcPtprCy8s4NkqBNoP5mfbuEEop2dJGf' },
    ],
    readAt: '2026-12-23',
  },
  'Sanctum': {
    kind: 'pause-only',
    summary: 'The Infinity pool can be switched off by its admin and is currently on. No outflow limit found.',
    controllers: [
      { role: 'Infinity pool admin', holder: 'Squads V4 multisig, 4 of 8, no timelock', address: '8EamQU8L2ubwC4FHMxf5BfinEkUFknboK7gpPzvshWyo' },
    ],
    readAt: '2026-12-23',
  },
  'Raydium': {
    kind: 'pause-only',
    summary: 'Deposits, withdrawals and swaps can each be switched off pool by pool in its AMM, CLMM and CPMM programs. No outflow limit found in their published source.',
    controllers: [
      { role: 'Pool admin (switches a pool\'s functions on and off)', holder: 'Squads V3 multisig, 2 of 3, no timelock', address: 'EXZY7FPccNuEvgHZMCMpww2Fen8oLWBSJzdgCsX3Djwm' },
    ],
    readAt: '2026-12-23',
  },
  'Jito': {
    kind: 'pause-only',
    summary: 'Each restaking vault can be paused by its own admin, and the Steward program that shares JitoSOL stake between validators can be paused too. No outflow limit found. Vault admins not read.',
    readAt: '2026-12-23',
  },
  'Phoenix DEX': { kind: 'pause-only', summary: 'Each market can be paused and withdrawals stay open while it is, going by its published source. No outflow limit found. Market authorities not read.', readAt: '2026-12-23' },
  'SPL Stake Pool': { kind: 'not-found', summary: 'No withdrawal limit or pause found in its published source.', readAt: '2026-12-23' },
  'JupUSD': {
    kind: 'outflow-limit',
    summary: 'At most 20M JupUSD can be redeemed a day through the program, and at most 60M can be made. The same limits apply again to USDC and USDtb on their own. Making and redeeming can also be paused.',
    limits: ['Redeemed: 20M a day', 'Made: 60M a day'],
    controllers: [
      { role: 'Operator (changes the limits and can pause)', holder: 'JupUSD Squads V4 multisig, 4 of 10, no timelock', address: 'H4siPbdsgRDoNHyWb1UsTzNhDRAVNoV5MNKjxtL4chzX' },
    ],
    readAt: '2026-12-24',
  },
  'Archer': { kind: 'pause-only', summary: 'Its docs say a market can be paused, which leaves withdrawals open, or frozen, which stops them. They describe no withdrawal limit and the market settings were not read on-chain.', readAt: '2026-12-24' },
  'Ore': { kind: 'not-found', summary: 'No withdrawal limit or pause found in its published source.', readAt: '2026-12-23' },
  'Titan': { kind: 'not-found', summary: 'No withdrawal limit or pause found in the swap program interface. Its other programs publish no interface and were not read.', readAt: '2026-12-23' },
  'Solayer': { kind: 'not-found', summary: 'No withdrawal limit or pause found in the sUSD program interface. Its other programs publish no interface and were not read.', readAt: '2026-12-23' },
  'Zebec': { kind: 'not-found', summary: 'No withdrawal limit or pause found in the Instant Card program interface. Its other programs publish no interface and were not read.', readAt: '2026-12-23' },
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
  return entries[name] ?? { kind: 'not-checked', summary: 'No published program interface found on-chain, so not read.' };
}
