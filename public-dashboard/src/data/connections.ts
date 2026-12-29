// Which protocol relies on which. Every link was checked on the date below against one of these:
//   chain  the protocol's own transactions or settings accounts
//   live   the protocol's own public data (lending markets, vaults, route lists)
//   docs   the team's documents, where the chain does not show it
//   news   a public statement or report
// Amounts are left out on purpose, because they go out of date within days. The live ones come from
// sentinel/src/exposure-scan.ts, which also found the links added on 22 December 2026.

export const CONNECTIONS_CHECKED = '2026-12-17';
// Protocols whose links were all checked after that.
export const CHECKED_LATER: Record<string, string> = { 'Chainlink CCIP': '2026-12-23', 'Wormhole': '2026-12-23', 'JupUSD': '2026-12-24', 'Jupiter Offerbook': '2026-12-24', 'Scorch': '2026-12-24', 'SolFi': '2026-12-24', 'GoonFi': '2026-12-24', 'ZeroFi': '2026-12-24', 'Deriverse': '2026-12-24', 'Archer': '2026-12-24', 'WhaleStreet': '2026-12-24' };

export type ConnectionKind = 'prices' | 'collateral' | 'deposits' | 'swaps' | 'built-on';
export type ConnectionBasis = 'chain' | 'live' | 'docs' | 'news';

export interface Connection {
  on: string;              // the one being relied on
  kind: ConnectionKind;
  what: string;
  basis: ConnectionBasis;
  note?: string;
}

const SAVE_END = 'Save said on 29 December 2026 that it was shutting down, with its website going offline on 1 March 2027.';
const SWITCHBOARD_END = 'Switchboard said on 18 September 2026 that it was closing, with support ending on 25 September.';

// Written from the side that relies on the other: CONNECTIONS.Kamino lists what Kamino relies on.
export const CONNECTIONS: Record<string, Connection[]> = {
  'Kamino': [
    { on: 'Chainlink', kind: 'prices', what: 'Prices reach Kamino through Scope, its own price program, which checks Chainlink reports', basis: 'chain' },
    { on: 'Pyth', kind: 'prices', what: 'Scope, its own price program, also reads Pyth', basis: 'chain' },
    { on: 'Switchboard', kind: 'prices', what: 'One of the lending accounts solgov reads still names a Switchboard feed', basis: 'chain', note: SWITCHBOARD_END },
    { on: 'Onre Finance', kind: 'collateral', what: 'People can borrow against ONyc, the Onre token', basis: 'live' },
    { on: 'Hastra PRIME', kind: 'collateral', what: 'People can borrow against PRIME, the Hastra token', basis: 'live' },
    { on: 'Jito', kind: 'collateral', what: 'People can borrow against JitoSOL', basis: 'live' },
    { on: 'Marinade', kind: 'collateral', what: 'People can borrow against mSOL', basis: 'live' },
    { on: 'Sanctum', kind: 'collateral', what: 'People can borrow against INF and staked SOL tokens that run on Sanctum, such as dSOL, dfdvSOL and JupSOL', basis: 'live' },
    { on: 'SPL Stake Pool', kind: 'collateral', what: 'JitoSOL, vSOL, bSOL and other staked SOL tokens it accepts run on this program', basis: 'live' },
    { on: 'Huma Finance', kind: 'collateral', what: 'People can borrow against PST, the Huma token', basis: 'live' },
    { on: 'Jupiter Perps', kind: 'collateral', what: 'People can borrow against JLP, the token for the pool behind Jupiter Perps', basis: 'live' },
    { on: 'Exponent', kind: 'collateral', what: 'People can borrow against Exponent tokens, such as PT-ONyc', basis: 'live' },
    { on: 'Solstice', kind: 'collateral', what: 'People can borrow against eUSX, the Solstice token', basis: 'live' },
    { on: 'USDC', kind: 'collateral', what: 'People can lend, borrow and borrow against USDC', basis: 'live' },
    { on: 'Orca', kind: 'deposits', what: 'Most of its liquidity vaults put money into Orca pools', basis: 'live' },
    { on: 'Raydium', kind: 'deposits', what: 'Some of its liquidity vaults put money into Raydium pools', basis: 'live' },
    { on: 'Meteora', kind: 'deposits', what: 'Some of its liquidity vaults put money into Meteora pools', basis: 'live' },
    { on: 'Wick', kind: 'collateral', what: 'Its lending accounts hold lanternSOL, the Wick staked SOL token', basis: 'chain' },
    { on: 'USDT', kind: 'collateral', what: 'Its lending accounts hold USDT', basis: 'chain' },
    { on: 'Chainlink CCIP', kind: 'collateral', what: 'Its lending accounts hold syrupUSDC and other tokens that CCIP can create on Solana', basis: 'chain' },
    { on: 'Wormhole', kind: 'collateral', what: 'Its lending accounts hold Bitcoin and Ether tokens created by Wormhole', basis: 'chain' },
  ],
  'Jupiter Lend': [
    { on: 'Chainlink', kind: 'prices', what: 'Prices for most of its vaults', basis: 'live' },
    { on: 'Pyth', kind: 'prices', what: 'Prices for one of its vaults', basis: 'live' },
    { on: 'Jupiter Perps', kind: 'collateral', what: 'People can borrow against JLP, the token for the pool behind Jupiter Perps', basis: 'live' },
    { on: 'Sanctum', kind: 'collateral', what: 'People can borrow against INF, and against JupSOL and dfdvSOL, which run on Sanctum', basis: 'live' },
    { on: 'Huma Finance', kind: 'collateral', what: 'People can borrow against PST, the Huma token', basis: 'live' },
    { on: 'Jito', kind: 'collateral', what: 'People can borrow against JitoSOL', basis: 'live' },
    { on: 'Marinade', kind: 'collateral', what: 'People can borrow against mSOL', basis: 'live' },
    { on: 'SPL Stake Pool', kind: 'collateral', what: 'JitoSOL, which it accepts, runs on this program', basis: 'live' },
    { on: 'JupUSD', kind: 'collateral', what: 'People can lend and borrow JupUSD, and borrow against the token they get for lending it', basis: 'docs' },
    { on: 'USDC', kind: 'collateral', what: 'Its main vault holds USDC that people have lent', basis: 'chain' },
    { on: 'USDT', kind: 'collateral', what: 'Its main vault holds USDT that people have lent', basis: 'chain' },
    { on: 'Chainlink CCIP', kind: 'collateral', what: 'Its main vault holds syrupUSDC and other tokens that CCIP can create on Solana', basis: 'chain' },
    { on: 'Wormhole', kind: 'collateral', what: 'Its main vault holds Bitcoin tokens created by Wormhole', basis: 'chain' },
  ],
  'Project 0': [
    { on: 'Pyth', kind: 'prices', what: 'Prices for most of what it lists', basis: 'live' },
    { on: 'Kamino', kind: 'deposits', what: 'People can deposit into Kamino through it. Some of its prices also come from Scope, the Kamino price program', basis: 'live' },
    { on: 'Jupiter Lend', kind: 'deposits', what: 'People can deposit into Jupiter Lend through it', basis: 'live' },
    { on: 'Jito', kind: 'collateral', what: 'People can borrow against JitoSOL', basis: 'live' },
    { on: 'Marinade', kind: 'collateral', what: 'People can borrow against mSOL, priced from the Marinade pool', basis: 'live' },
    { on: 'Sanctum', kind: 'collateral', what: 'People can borrow against INF and staked SOL tokens that run on Sanctum, such as JupSOL and dfdvSOL', basis: 'live' },
    { on: 'SPL Stake Pool', kind: 'collateral', what: 'JitoSOL, bSOL and other staked SOL tokens it accepts run on this program', basis: 'live' },
    { on: 'Jupiter Perps', kind: 'collateral', what: 'People can borrow against JLP, the token for the pool behind Jupiter Perps', basis: 'live' },
    { on: 'Hylo', kind: 'collateral', what: 'People can borrow against hyloSOL, the Hylo staked SOL token', basis: 'live' },
    { on: 'Bulk', kind: 'collateral', what: 'People can borrow against BulkSOL, the Bulk staked SOL token', basis: 'live' },
    { on: 'USDC', kind: 'collateral', what: 'People can lend, borrow and borrow against USDC', basis: 'live' },
    { on: 'USDT', kind: 'collateral', what: 'Its lending accounts hold USDT', basis: 'chain' },
    { on: 'Perena', kind: 'collateral', what: 'Its lending accounts hold USD*, the Perena token', basis: 'chain' },
    { on: 'Wormhole', kind: 'collateral', what: 'Its lending accounts hold Bitcoin and Ether tokens created by Wormhole', basis: 'chain' },
  ],
  'Save (Solend)': [
    { on: 'Pyth', kind: 'prices', what: 'Main source of prices', basis: 'chain' },
    { on: 'Switchboard', kind: 'prices', what: 'Second source of prices. Many of its markets still name a Switchboard feed', basis: 'chain', note: SWITCHBOARD_END },
    { on: 'Marinade', kind: 'collateral', what: 'People can borrow against mSOL', basis: 'live' },
    { on: 'Jito', kind: 'collateral', what: 'People can borrow against JitoSOL', basis: 'live' },
    { on: 'SPL Stake Pool', kind: 'collateral', what: 'bSOL, JitoSOL and JSOL, which it accepts, run on this program', basis: 'live' },
    { on: 'Sanctum', kind: 'collateral', what: 'People can borrow against JupSOL and other staked SOL tokens that run on Sanctum', basis: 'live' },
    { on: 'USDC', kind: 'collateral', what: 'People can lend, borrow and borrow against USDC', basis: 'live' },
    { on: 'USDT', kind: 'collateral', what: 'Its lending accounts hold USDT', basis: 'chain' },
    { on: 'Solayer', kind: 'collateral', what: 'Its lending accounts hold sSOL, the Solayer staked SOL token', basis: 'chain' },
    { on: 'Jupiter Perps', kind: 'collateral', what: 'Its lending accounts hold JLP, the token for the pool behind Jupiter Perps', basis: 'chain' },
    { on: 'Wormhole', kind: 'collateral', what: 'Its lending accounts hold tokens created by Wormhole, such as Ether', basis: 'chain' },
  ],
  'Loopscale': [
    { on: 'Pyth', kind: 'prices', what: 'Main source of prices', basis: 'chain' },
    { on: 'RedStone', kind: 'prices', what: 'Named in its documents as a source of prices', basis: 'docs' },
    { on: 'Chainlink', kind: 'prices', what: 'Named in its documents as a source of prices', basis: 'docs' },
    { on: 'Switchboard', kind: 'prices', what: 'Named in its documents as a source of prices', basis: 'docs', note: `Not seen in a sample of 64 transactions. ${SWITCHBOARD_END}` },
    { on: 'Project 0', kind: 'deposits', what: 'Puts some money into Project 0 and takes it out as loans change', basis: 'chain' },
    { on: 'Onre Finance', kind: 'collateral', what: 'People can borrow against ONyc, the Onre token', basis: 'chain' },
    { on: 'Hastra PRIME', kind: 'collateral', what: 'People can borrow against PRIME, the Hastra token', basis: 'chain' },
    { on: 'Huma Finance', kind: 'collateral', what: 'People can borrow against PST, the Huma token', basis: 'chain' },
    { on: 'Solstice', kind: 'collateral', what: 'People can borrow against USX and eUSX, the Solstice tokens', basis: 'chain' },
    { on: 'Exponent', kind: 'collateral', what: 'People can borrow against Exponent tokens', basis: 'chain' },
    { on: 'Sanctum', kind: 'collateral', what: 'People can borrow against staked SOL tokens that run on Sanctum, priced from their pools', basis: 'chain' },
    { on: 'Jito', kind: 'collateral', what: 'People can borrow against JitoSOL', basis: 'chain' },
    { on: 'SPL Stake Pool', kind: 'collateral', what: 'stkeSOL, JitoSOL and other staked SOL tokens held for its loans run on this program', basis: 'chain' },
    { on: 'Marinade', kind: 'collateral', what: 'People can borrow against mSOL', basis: 'chain' },
    { on: 'Bulk', kind: 'collateral', what: 'People can borrow against BulkSOL, the Bulk staked SOL token', basis: 'chain' },
    { on: 'Jupiter Perps', kind: 'collateral', what: 'People can borrow against JLP, the token for the pool behind Jupiter Perps', basis: 'chain' },
    { on: 'Perena', kind: 'collateral', what: 'People can borrow against USD*, the Perena token', basis: 'docs' },
    { on: 'Hylo', kind: 'collateral', what: 'Some loans hold hyloSOL, hyUSD and xSOL, the Hylo tokens', basis: 'chain', note: 'Its Hylo vaults were halted after the Hylo exploit of 11 December 2026.' },
    { on: 'Orca', kind: 'collateral', what: 'People can borrow against a share of an Orca pool', basis: 'chain' },
    { on: 'Raydium', kind: 'collateral', what: 'People can borrow against a share of a Raydium pool', basis: 'docs' },
    { on: 'Meteora', kind: 'collateral', what: 'People can borrow against a share of a Meteora pool', basis: 'docs' },
    { on: 'USDC', kind: 'collateral', what: 'People can lend and borrow USDC', basis: 'docs' },
    { on: 'Chainlink CCIP', kind: 'collateral', what: 'Its loans hold syrupUSDC, which CCIP can create on Solana', basis: 'chain' },
    { on: 'Wormhole', kind: 'collateral', what: 'Its loans hold Ether tokens created by Wormhole', basis: 'chain' },
  ],
  'Jupiter Perps': [
    { on: 'Chaos Labs (Edge)', kind: 'prices', what: 'Main source of prices', basis: 'chain' },
    { on: 'Chainlink', kind: 'prices', what: 'Checks the main price, and stands in if it is late or too far out', basis: 'docs' },
    { on: 'Pyth', kind: 'prices', what: 'Checks the main price, and stands in if it is late or too far out', basis: 'docs' },
    { on: 'USDC', kind: 'collateral', what: 'Part of the pool that traders trade against', basis: 'live' },
    { on: 'USDT', kind: 'collateral', what: 'A small part of the pool that traders trade against', basis: 'chain' },
    { on: 'JupUSD', kind: 'collateral', what: 'A small part of the pool that traders trade against', basis: 'chain' },
    { on: 'Wormhole', kind: 'collateral', what: 'All the Bitcoin and Ether in its pool are tokens created by Wormhole', basis: 'chain' },
  ],
  'Drift': [
    { on: 'Pyth', kind: 'prices', what: 'Prices for some of its markets', basis: 'chain' },
    { on: 'Switchboard', kind: 'prices', what: 'Some markets still name a Switchboard feed', basis: 'chain', note: SWITCHBOARD_END },
  ],
  'Hylo': [
    { on: 'Pyth', kind: 'prices', what: 'Prices for SOL, BTC and the other assets behind its tokens', basis: 'chain' },
    { on: 'Jito', kind: 'collateral', what: 'JitoSOL is one of the two staked SOL tokens behind hyUSD', basis: 'chain' },
    { on: 'SPL Stake Pool', kind: 'collateral', what: 'JitoSOL, which it holds, runs on this program', basis: 'chain' },
    { on: 'Onre Finance', kind: 'collateral', what: 'ONyc, the Onre token, is one of the assets it holds behind its own tokens', basis: 'chain' },
    { on: 'Sanctum', kind: 'built-on', what: 'hyloSOL, its own staked SOL token, runs on Sanctum', basis: 'live' },
  ],
  'Solstice': [
    { on: 'Pyth', kind: 'prices', what: 'Its own prices must agree with Pyth before a change goes through', basis: 'chain' },
    { on: 'USDC', kind: 'collateral', what: 'One of the stablecoins that USX is made from', basis: 'docs' },
    { on: 'USDT', kind: 'collateral', what: 'One of the stablecoins that USX is made from', basis: 'docs' },
  ],
  'Exponent': [
    { on: 'Kamino', kind: 'deposits', what: 'Its strategy vaults can put money into Kamino. Its markets also read prices from Scope, the Kamino price program', basis: 'live' },
    { on: 'Loopscale', kind: 'deposits', what: 'One of its strategy vaults uses Loopscale', basis: 'live' },
    { on: 'Titan', kind: 'swaps', what: 'Its strategy vaults swap tokens through Titan', basis: 'live' },
    { on: 'Orca', kind: 'deposits', what: 'Strategy vaults can be set up to use Orca pools', basis: 'docs' },
    { on: 'Onre Finance', kind: 'collateral', what: 'Its largest market is for ONyc, the Onre token', basis: 'live' },
    { on: 'Hylo', kind: 'collateral', what: 'It has markets for Hylo tokens, such as xSOL and hyUSD', basis: 'live' },
    { on: 'Solstice', kind: 'collateral', what: 'It holds USX and eUSX, the Solstice tokens, for its markets', basis: 'chain' },
    { on: 'Bulk', kind: 'collateral', what: 'It holds BulkSOL, the Bulk staked SOL token, for its markets', basis: 'chain' },
    { on: 'Sanctum', kind: 'collateral', what: 'hyloSOL and BulkSOL, which it holds for its markets, run on Sanctum', basis: 'chain' },
  ],
  'Hastra PRIME': [
    { on: 'Wormhole', kind: 'deposits', what: 'PRIME is locked in a Wormhole bridge on Solana while copies of it are used on other chains', basis: 'chain' },
    { on: 'Chainlink CCIP', kind: 'deposits', what: 'PRIME is locked in the CCIP bridge on Solana while copies of it are used on other chains', basis: 'chain' },
  ],
  'Wormhole': [
    { on: 'USDC', kind: 'collateral', what: 'It locks USDC on Solana while copies of it are used on other chains', basis: 'chain' },
    { on: 'USDT', kind: 'collateral', what: 'It locks USDT on Solana while copies of it are used on other chains', basis: 'chain' },
    { on: 'Jito', kind: 'collateral', what: 'It locks a small amount of JitoSOL on Solana while copies of it are used on other chains', basis: 'chain' },
  ],
  'Huma Finance': [
    { on: 'USDC', kind: 'collateral', what: 'People deposit USDC, which is lent to payment companies', basis: 'docs' },
    { on: 'Chainlink CCIP', kind: 'deposits', what: 'PST is locked in the CCIP bridge on Solana while copies of it are used on other chains', basis: 'chain' },
  ],
  'Onre Finance': [
    { on: 'USDC', kind: 'collateral', what: 'One of the assets behind ONyc', basis: 'docs' },
  ],
  'GMSOL': [
    { on: 'Chainlink', kind: 'prices', what: 'Every price seen in its recent transactions came from Chainlink', basis: 'chain' },
  ],
  'DefiTuna': [
    { on: 'Pyth', kind: 'prices', what: 'Prices for its loans', basis: 'chain' },
    { on: 'Orca', kind: 'deposits', what: 'People can open leveraged positions in Orca pools through it', basis: 'chain' },
    { on: 'Jupiter Agg', kind: 'swaps', what: 'When a loan is closed by force, the tokens are sold through Jupiter', basis: 'docs' },
  ],
  'Parcl': [
    { on: 'Pyth', kind: 'prices', what: 'House price indexes from Parcl Labs are put on-chain through Pyth', basis: 'docs' },
  ],
  'Helium': [
    { on: 'Pyth', kind: 'prices', what: 'Prices used by its programs', basis: 'chain' },
  ],
  'Carrot': [
    { on: 'Pyth', kind: 'prices', what: 'Prices used when people take their money out', basis: 'chain' },
    { on: 'Project 0', kind: 'deposits', what: 'Money is still being taken out of Project 0 as it closes', basis: 'chain' },
  ],
  'Lulo': [
    { on: 'Kamino', kind: 'deposits', what: 'Puts deposits into Kamino', basis: 'chain' },
    { on: 'Jupiter Lend', kind: 'deposits', what: 'Puts deposits into Jupiter Lend', basis: 'chain' },
    { on: 'Loopscale', kind: 'deposits', what: 'Puts deposits into Loopscale', basis: 'chain' },
  ],
  'Voltr': [
    { on: 'Kamino', kind: 'deposits', what: 'Its vaults put money into Kamino', basis: 'chain' },
    { on: 'Save (Solend)', kind: 'deposits', what: 'Its vaults put money into Save', basis: 'chain', note: SAVE_END },
    { on: 'Project 0', kind: 'deposits', what: 'Its vaults put money into Project 0', basis: 'chain' },
    { on: 'Pyth', kind: 'prices', what: 'Read when its vaults move money', basis: 'chain' },
  ],
  'Neutral Trade': [
    { on: 'Kamino', kind: 'deposits', what: 'Runs its own USDC and USDT vaults on Kamino', basis: 'live' },
    { on: 'Jupiter Lend', kind: 'deposits', what: 'One of the places its USDC product lends', basis: 'docs' },
    { on: 'Jupiter Perps', kind: 'collateral', what: 'One of its strategies holds JLP, the token for the pool behind Jupiter Perps', basis: 'docs' },
    { on: 'Voltr', kind: 'built-on', what: 'Voltr, a vault platform, became part of Neutral Trade in September 2026', basis: 'news' },
  ],
  'Vectis Finance': [
    { on: 'Voltr', kind: 'built-on', what: 'Its lending vault is built on Voltr', basis: 'docs' },
    { on: 'Jupiter Perps', kind: 'collateral', what: 'One of its vaults holds JLP, the token for the pool behind Jupiter Perps', basis: 'docs' },
    { on: 'Jupiter Lend', kind: 'deposits', what: 'The same vault borrows against JLP on Jupiter', basis: 'docs' },
  ],
  'HawkFi': [
    { on: 'Meteora', kind: 'deposits', what: 'Runs positions in Meteora pools for its users', basis: 'live' },
    { on: 'Orca', kind: 'deposits', what: 'Runs positions in Orca pools for its users', basis: 'docs' },
  ],
  'Perena': [
    { on: 'Pyth', kind: 'prices', what: 'Its documents say its vaults use Pyth prices', basis: 'docs' },
    { on: 'Kamino', kind: 'deposits', what: 'Named in its documents as a place it lends', basis: 'docs' },
    { on: 'Project 0', kind: 'deposits', what: 'Named in its documents, under its old name marginfi, as a place it lends', basis: 'docs' },
  ],
  'Jito': [
    { on: 'SPL Stake Pool', kind: 'built-on', what: 'JitoSOL runs on this program', basis: 'chain' },
  ],
  'Sanctum': [
    { on: 'SPL Stake Pool', kind: 'built-on', what: 'Its swaps between staked SOL tokens go through this program', basis: 'chain' },
    { on: 'Marinade', kind: 'collateral', what: 'Its shared pool reads Marinade to value mSOL', basis: 'chain' },
  ],
  'Solayer': [
    { on: 'SPL Stake Pool', kind: 'built-on', what: 'Its staked SOL pool runs on this program', basis: 'live' },
  ],
  'Wick': [
    { on: 'Sanctum', kind: 'built-on', what: 'lanternSOL, which holds its deposits, runs on Sanctum', basis: 'chain' },
  ],
  'Bulk': [
    { on: 'Sanctum', kind: 'built-on', what: 'BulkSOL, its staked SOL token, runs on Sanctum', basis: 'live' },
  ],
  'Jupiter Agg': [
    { on: 'Orca', kind: 'swaps', what: 'Sends swaps through Orca pools', basis: 'chain' },
    { on: 'Raydium', kind: 'swaps', what: 'Sends swaps through Raydium pools', basis: 'chain' },
    { on: 'Meteora', kind: 'swaps', what: 'Sends swaps through Meteora pools', basis: 'chain' },
    { on: 'BisonFi', kind: 'swaps', what: 'Sends swaps through BisonFi', basis: 'chain' },
    { on: 'Pumpfun + PumpSwap', kind: 'swaps', what: 'Sends swaps through Pump.fun and PumpSwap', basis: 'chain' },
    { on: 'Phoenix DEX', kind: 'swaps', what: 'Sends swaps through Phoenix', basis: 'chain' },
    { on: 'Sanctum', kind: 'swaps', what: 'Swaps staked SOL tokens through Sanctum', basis: 'chain' },
    { on: 'MetaDAO', kind: 'swaps', what: 'Sends swaps through MetaDAO markets', basis: 'chain' },
    { on: 'Hylo', kind: 'swaps', what: 'Swaps Hylo tokens through the Hylo exchange', basis: 'chain' },
    { on: 'Helium', kind: 'swaps', what: 'Swaps Helium tokens through the Helium programs', basis: 'chain' },
    { on: 'Solayer', kind: 'swaps', what: 'Swaps Solayer tokens through Solayer', basis: 'chain' },
    { on: 'Jupiter Lend', kind: 'swaps', what: 'Sends swaps through Jupiter Lend, which also runs an exchange', basis: 'chain' },
    { on: 'HumidiFi', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Tessera V', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'PancakeSwap', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Stabble', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Perena', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Huma Finance', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Voltr', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Jupiter Perps', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Manifest', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Byreal', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Scorch', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'SolFi', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'GoonFi', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'ZeroFi', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Deriverse', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'Archer', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
    { on: 'WhaleStreet', kind: 'swaps', what: 'On the list of places it can send a swap', basis: 'live' },
  ],
  'JupUSD': [
    { on: 'Pyth', kind: 'prices', what: 'Checks the price of the coins behind it before any JupUSD is made or redeemed', basis: 'chain' },
    { on: 'USDC', kind: 'collateral', what: 'Part of what stands behind it is USDC', basis: 'chain' },
  ],
  'Jupiter Offerbook': [
    { on: 'Jupiter Lend', kind: 'deposits', what: 'Money that lenders have waiting can earn interest in Jupiter Lend', basis: 'chain' },
    { on: 'USDC', kind: 'collateral', what: 'Loans can be made in USDC', basis: 'chain' },
    { on: 'USDT', kind: 'collateral', what: 'Loans can be made in USDT', basis: 'chain' },
  ],
  'Titan': [
    { on: 'Meteora', kind: 'swaps', what: 'Sends swaps through Meteora pools', basis: 'chain' },
    { on: 'Raydium', kind: 'swaps', what: 'Sends swaps through Raydium pools', basis: 'chain' },
    { on: 'PancakeSwap', kind: 'swaps', what: 'Sends swaps through PancakeSwap pools', basis: 'chain' },
    { on: 'Orca', kind: 'swaps', what: 'Sends swaps through Orca pools', basis: 'chain' },
    { on: 'Pumpfun + PumpSwap', kind: 'swaps', what: 'Sends swaps through PumpSwap', basis: 'chain' },
    { on: 'Stabble', kind: 'swaps', what: 'Sends swaps through Stabble pools', basis: 'chain' },
    { on: 'Sanctum', kind: 'swaps', what: 'Swaps staked SOL tokens through Sanctum', basis: 'chain' },
    { on: 'Onre Finance', kind: 'swaps', what: 'Swaps into ONyc through Onre', basis: 'chain' },
    { on: 'MetaDAO', kind: 'swaps', what: 'Sends swaps through MetaDAO markets', basis: 'chain' },
  ],
  'Meteora': [
    { on: 'Jupiter Agg', kind: 'swaps', what: 'Its program for adding money to a pool in one step swaps through Jupiter', basis: 'chain' },
  ],
  'Ore': [
    { on: 'Meteora', kind: 'swaps', what: 'Its program trades on Meteora', basis: 'chain' },
    { on: 'Jupiter Agg', kind: 'swaps', what: 'Its program swaps tokens through Jupiter', basis: 'chain' },
  ],
  'Photon': [
    { on: 'Pumpfun + PumpSwap', kind: 'swaps', what: 'Sends trades to Pump.fun', basis: 'chain' },
    { on: 'Raydium', kind: 'swaps', what: 'Sends trades to Raydium pools', basis: 'chain' },
  ],
};

// Links that were real and have ended. Kept for the record and left out of the map's counts.
export const PAST_CONNECTIONS: Record<string, { on: string; what: string }[]> = {
  'Carrot': [
    { on: 'Drift', what: 'Its vaults put money into Drift. It lost $8.4M in the Drift exploit of 1 April 2026' },
    { on: 'Kamino', what: 'Its vaults put money into Kamino before it began to close' },
  ],
  'Neutral Trade': [{ on: 'Drift', what: 'Ran its vaults on Drift. It lost $3.67M in the Drift exploit of 1 April 2026' }],
  'Vectis Finance': [{ on: 'Drift', what: 'Ran its vaults on Drift. It lost $1.69M in the Drift exploit of 1 April 2026' }],
  'Lulo': [{ on: 'Drift', what: 'Put some deposits into Drift before the exploit of 1 April 2026' }],
  'Voltr': [{ on: 'Drift', what: 'Some vaults put money into Drift. None did in a sample of 49 transactions since 19 November 2026' }],
  'Project 0': [{ on: 'Switchboard', what: 'Took some prices from Switchboard. None of the markets its app lists uses one now. A few older markets on-chain are still set to it' }],
  'Flash Trade': [{ on: 'Pyth', what: 'Took its prices from Pyth. It has been closing since August 2026' }],
};
