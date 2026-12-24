// Protocols whose settings key isn't a field solgov can follow in an account on-chain.
// Either the address is written into the program's code, or there's no such key, or the team
// hasn't published what it would take to read one. Everything here was read on 24 December 2026.

export interface SettingsKeyNote { short: string; text: string; source?: string }

const HIDDEN: SettingsKeyNote = {
  short: 'Not published',
  text: "The team hasn't published this program's interface on-chain so solgov can't read which key changes its settings.",
};
const HIDDEN_SEVERAL: SettingsKeyNote = {
  short: 'Not published',
  text: "The team hasn't published the interfaces of these programs on-chain so solgov can't read which keys change their settings.",
};

export const SETTINGS_KEY_NOTES: Record<string, SettingsKeyNote> = {
  Raydium: {
    short: '2/3 with no wait',
    text: "The code of Raydium's CLMM and CP-Swap programs names one fixed address for changing fees and pausing pools, and that address belongs to the 2 of 3 treasury multisig listed on this page.",
    source: 'https://github.com/raydium-io/raydium-clmm',
  },
  Meteora: {
    short: '3/8 with no wait',
    text: 'A 3 of 8 multisig chooses who can change pool settings. When solgov read it on 24 December 2026 it had given that power to one ordinary key on DLMM and DBC and to two ordinary keys on DAMM V2.',
  },
  MetaDAO: {
    short: '3/6 with no wait',
    text: "MetaDAO's public code names two keys. The 3 of 6 multisig that upgrades the programs can also change the terms of a live proposal and put a DAO's multisig transactions forward for approval, and one ordinary key can cancel a proposal.",
    source: 'https://github.com/metaDAOproject/programs',
  },
  Titan: {
    short: 'Not linked to a multisig',
    text: "The interface of Titan's swap program names one fixed address for its settings. A program controls that address rather than a person's wallet, and solgov hasn't been able to link it to a multisig.",
  },
  PancakeSwap: {
    short: 'Its own fee program',
    text: "Pool fees can only be changed through PancakeSwap's own fee program. The interface of that program isn't published on-chain so solgov can't read which key it answers to.",
  },
  'Jupiter Agg': {
    short: 'No settings key',
    text: "The published interface of Jupiter's main swap program has no instruction for changing settings.",
  },
  Manifest: {
    short: 'No settings key',
    text: "Manifest's public code has no instruction for changing fees or markets. One ordinary key can collect leftover balances and close empty markets.",
    source: 'https://github.com/Bonasa-Tech/manifest',
  },
  'Phoenix DEX': {
    short: 'Set by each market',
    text: 'Every market on Phoenix has a key of its own that can change its status and choose who gets a seat.',
    source: 'https://github.com/Ellipsis-Labs/phoenix-v1',
  },
  'SPL Stake Pool': {
    short: 'Set by each pool',
    text: 'Every stake pool has its own manager key that sets its fees. The staked SOL page shows who holds it for the larger pools.',
  },
  Bullet: { short: 'N/A', text: "solgov hasn't identified a Bullet program on Solana mainnet yet." },
  Lulo: HIDDEN,
  Parcl: HIDDEN_SEVERAL,
  'Tessera V': HIDDEN,
  deBridge: HIDDEN_SEVERAL,
  BisonFi: HIDDEN,
  HumidiFi: HIDDEN,
  Photon: HIDDEN,
  Bulk: HIDDEN,
  Scorch: HIDDEN_SEVERAL,
  SolFi: HIDDEN_SEVERAL,
  GoonFi: HIDDEN_SEVERAL,
  ZeroFi: HIDDEN,
  Deriverse: HIDDEN,
  Archer: HIDDEN,
  WhaleStreet: HIDDEN,
};
