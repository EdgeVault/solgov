// Short, comparable facts taken from each team's own documents: who audited it, what its bug bounty pays and
// where its prices come from. Read on the date below. An entry says 'unread' when the documents didn't open,
// and null only when they were searched and nothing was found. A missing 'prices' means it wasn't looked up.
// An empty 'by', or 'elsewhere' on a bounty, means there is one for its code on other chains but not on Solana.

export const FACTS_READ = '2026-12-23';

export interface Audits { by: string[]; latest?: string; say?: string; src?: string }
export interface Bounty { usd?: number; label?: string; elsewhere?: boolean; say?: string; src?: string }
export interface Prices { names: string[]; say: string; src: string }
export interface Facts { audits: Audits | null | 'unread'; bounty: Bounty | null | 'unread'; prices?: Prices | null }

const EMAIL = 'Reports by email';
const LISTED = 'No amount given';

export const FACTS: Record<string, Facts> = {
  'Orca': {
    audits: { by: ['Sec3', 'OtterSec', 'Neodyme', 'Kudelski'], latest: 'September 2026', src: 'https://docs.orca.so/reference/security-audits' },
    bounty: { usd: 500000, say: 'It runs on Immunefi.', src: 'https://immunefi.com/bug-bounty/orca' },
    prices: { names: ['Its own pools'], say: "Orca's docs say pool prices come from trading activity and not from an outside source.", src: 'https://docs.orca.so/trade/slippage' },
  },
  'Drift': {
    audits: { by: ['OtterSec', 'Trail of Bits', 'Neodyme'], latest: 'September 2026', say: "OtterSec reviewed Velocity's own code and the other two reviewed the Drift v2 code it came from.", src: 'https://docs.velocity.exchange/protocol/risk-and-safety/audits' },
    bounty: { label: 'Paused', say: 'The docs say no bounties will be paid until an audit in progress is complete.', src: 'https://docs.velocity.exchange/protocol/risk-and-safety/bug-bounty' },
  },
  'Project 0': {
    audits: { by: ['OtterSec', 'Sec3', 'Hashlock', 'Ackee', 'Accretion'] },
    bounty: { label: LISTED, say: "The docs say it has an active bug bounty and don't give an amount." },
  },
  'Kamino': {
    audits: { by: ['OtterSec', 'Sec3', 'Offside Labs', 'Certora', 'Ackee', 'RX'], say: 'Its audits page lists 20 reports.', src: 'https://docs.kamino.com/security/audits' },
    bounty: { usd: 1000000, say: 'It runs on Sherlock and pays in USDC.', src: 'https://docs.kamino.com/security/bug-bounty' },
  },
  'Jupiter Perps': {
    audits: { by: ['OtterSec', 'Offside Labs', 'Sec3'], latest: 'February 2024', say: "Jupiter's docs say the program has been upgraded since and that the Beta markets aren't covered by these reports.", src: 'https://developers.jup.ag/docs/resources/audits' },
    bounty: { label: EMAIL, say: 'The docs give an email address for reports.', src: 'https://developers.jup.ag/docs/resources/security' },
  },
  'Jupiter Lend': {
    audits: { by: ['Certora', 'Code4rena', 'OtterSec', 'Offside Labs', 'MixBytes', 'Zenith', 'Neodyme', 'Cantina', 'Guardian'], latest: 'June 2026', say: 'Six of them reviewed the lending programs and the rest reviewed its AMM or referral program.', src: 'https://developers.jup.ag/docs/resources/audits' },
    bounty: { label: EMAIL, say: 'The docs give an email address for reports.', src: 'https://developers.jup.ag/docs/resources/security' },
  },
  'Jupiter Agg': {
    audits: { by: ['Offside Labs'], latest: 'October 2025', src: 'https://developers.jup.ag/docs/resources/audits' },
    bounty: { label: EMAIL, say: 'The docs give an email address for reports.', src: 'https://developers.jup.ag/docs/resources/security' },
    prices: { names: ['Wherever it routes'], say: "Jupiter's docs say several routing engines compete to find the best price across on-chain venues and market makers.", src: 'https://developers.jup.ag/docs/swap' },
  },
  'Magic Eden': {
    audits: null,
    bounty: { label: LISTED, say: 'It runs on HackerOne.', src: 'https://hackerone.com/magic-eden' },
  },
  'Hylo': { audits: { by: ['OtterSec', 'Accretion'], latest: 'July 2026', src: 'https://docs.hylo.so/security/audits' }, bounty: null },
  'Loopscale': {
    audits: { by: ['Adevar Labs', 'Highland Security', 'Sec3', 'OShield'], latest: 'May 2026', say: 'The Sec3 and OShield reports are listed as private.', src: 'https://docs.loopscale.com/resources/audits' },
    bounty: { usd: 250000, src: 'https://docs.loopscale.com/resources/audits' },
  },
  'Exponent': {
    audits: { by: ['Sec3', 'Accretion', 'Adevar Labs', 'OtterSec', 'Offside Labs', 'Certora'], latest: 'June 2026', src: 'https://docs.exponent.finance/user-documentation/audits-bug-bounty' },
    bounty: { usd: 300000, src: 'https://docs.exponent.finance/user-documentation/audits-bug-bounty' },
    prices: null,
  },
  'Huma Finance': {
    audits: { by: ['Halborn', 'Sec3'], say: 'These two reviewed the Solana programs. Spearbit and Certora reviewed its contracts on other chains.' },
    bounty: { label: LISTED, say: "It runs with Cantina and the docs don't give an amount." },
    prices: { names: ['Its own price service'], say: "Huma's docs describe a dedicated service that tracks the price of PST.", src: 'https://docs.huma.finance' },
  },
  'Solstice': { audits: { by: ['Halborn', 'Sep2'], src: 'https://solstice.finance/security' }, bounty: null },
  'Pumpfun + PumpSwap': {
    audits: { by: ['Cantina'], latest: 'April 2025', say: 'This was an open audit competition with a prize pool of $2,010,000.', src: 'https://cantina.xyz/competitions/19c5a5a6-f68d-4da8-b185-3f28c7f97bc1' },
    bounty: null, prices: null,
  },
  'Lulo': { audits: { by: ['Certora', 'Halborn', 'OtterSec', 'Offside Labs', 'Sec3'], src: 'https://lulo.fi/docs/audits' }, bounty: null, prices: null },
  'Nosana': { audits: { by: ['Op Codes'], latest: 'August 2022', say: 'It covers the staking program.', src: 'https://learn.nosana.com/programs/start' }, bounty: null, prices: null },
  'Switchboard': { audits: 'unread', bounty: 'unread', prices: { names: ['It supplied them'], say: "Switchboard was a price source for other protocols and said its support would end on 25 September 2026.", src: 'https://x.com/SwitchboardFDN/status/2101088966640611478' } },
  'Stabble': { audits: { by: ['Sec3', 'Neodyme'], latest: 'September 2024', say: 'Both are older than the latest code change.' }, bounty: { label: 'Announced', say: 'The team posted on 20 May 2026 that a bug bounty was launching soon. solgov found no later post with an amount or a place to report.', src: 'https://x.com/stabbleorg/status/2057160142236352562' } },
  'Titan': {
    audits: null, bounty: null,
    prices: { names: ['Not named in its docs'], say: "The docs mention a price oracle for scheduled buys and stop-loss orders and don't name it.", src: 'https://titan-exchange.gitbook.io' },
  },
  'Solayer': { audits: { by: ['OtterSec', 'Halborn'], latest: 'October 2024', src: 'https://docs.solayer.org/resources/security/audits' }, bounty: { label: EMAIL, say: 'The docs give an email address for reports.', src: 'https://docs.solayer.org/resources/security/audits' },
    prices: { names: ['Switchboard'], say: "Solayer's docs say the price sUSD is redeemed at is published through a Switchboard feed. Switchboard said on 18 September 2026 that it was closing.", src: 'https://docs.solayer.org/susd/protocol-info/oracle&price_feeds' },
  },
  'Flash Trade': { audits: { by: ['Offside Labs', 'Halborn'], latest: '2025', say: 'GriGonTok also reviewed its economics.' }, bounty: null,
    prices: { names: ['Pyth'], say: "Flash Trade's docs name Pyth as the main source with a backup of its own.", src: 'https://docs.flash.trade' },
  },
  'Sanctum': { audits: { by: ['Halborn', 'Kudelski', 'OtterSec', 'Neodyme', 'Quantstamp', 'Sec3'], say: 'Five reviewed the stake pool program it builds on. Neodyme, OtterSec and Sec3 reviewed Infinity.' }, bounty: null,
    prices: { names: ['The stake pools'], say: "Sanctum's docs say Infinity works out what each token is worth by reading its stake pool on-chain.", src: 'https://learn.sanctum.so/docs' },
  },
  'Raydium': {
    audits: { by: ['Kudelski', 'OtterSec', 'MadShield', 'Halborn', 'Sec3'], latest: 'Q2 2026', say: 'MadShield is now called OShield.', src: 'https://docs.raydium.io/security/audits' },
    bounty: { usd: 505000, say: 'It runs on Immunefi and pays 10% of the money directly at risk with a minimum of $50,000 for critical bugs.', src: 'https://docs.raydium.io/security/disclosure' },
    prices: { names: ['Its own pools'], say: "Raydium's docs say its pools never read an outside price. Raydium Perps uses Orderly's prices.", src: 'https://docs.raydium.io/security/oracle-and-token-risks' },
  },
  'Tensor': { audits: { by: ['OtterSec', 'Neodyme'], say: 'The docs say the reports are available on request.', src: 'https://docs.tensor.foundation' }, bounty: null, prices: null },
  'Phoenix DEX': { prices: { names: ['Its own order book'], say: "It describes itself as an on-chain order book so prices are set by the orders traders place.", src: 'https://github.com/Ellipsis-Labs/phoenix-v1' }, audits: { by: ['OtterSec'] }, bounty: { usd: 200000, say: 'Ellipsis Labs and OtterSec run it.', src: 'https://github.com/Ellipsis-Labs/phoenix-v1/blob/master/SECURITY.md' } },
  'Meteora': {
    audits: { by: ['Offside Labs', 'OtterSec', 'Zenith', 'Sec3', 'Sherlock'], src: 'https://docs.meteora.ag/resources/audits/dlmm' },
    bounty: { label: EMAIL, say: 'The docs give an email address for reports.', src: 'https://docs.meteora.ag/resources/security/overview' },
    prices: null,
  },
  'Parcl': { audits: { by: ['OtterSec', 'Sec3'], latest: '2024', say: 'Sec3 reviewed the older v2 contract.' }, bounty: null },
  'Marinade': {
    audits: { by: ['Kudelski', 'Ackee', 'Neodyme', 'Sec3'], latest: 'May 2026', src: 'https://docs.marinade.finance/marinade-protocol/security/audits/' },
    bounty: { usd: 250000, say: 'It runs on Immunefi and covers the liquid staking program only.', src: 'https://docs.marinade.finance/developers/bug-bounty/' },
    prices: { names: ['Its own stake'], say: "Marinade's docs say the price of mSOL is the total SOL staked divided by the mSOL in circulation.", src: 'https://docs.marinade.finance/marinade-protocol/protocol-overview/marinade-liquid/what-is-msol/' },
  },
  'Pyth': {
    audits: { by: ['Zellic', 'OtterSec', 'CertiK', 'Trail of Bits'], src: 'https://docs.pyth.network/security' },
    bounty: { label: LISTED, say: 'The docs link to a bug bounty for issues with the deployed code.', src: 'https://docs.pyth.network/security' },
    prices: { names: ['It supplies them'], say: 'Pyth is a price source for other protocols.', src: 'https://docs.pyth.network' },
  },
  'Jito': { audits: { by: ['OtterSec', 'Offside Labs', 'Certora', 'Neodyme', 'Halborn'] }, bounty: { usd: 250000, say: 'It was announced on Immunefi in 2024.' }, prices: { names: ['Its own stake'], say: "Jito's docs say rewards build up in the price of JitoSOL which started at 1 SOL.", src: 'https://www.jito.network/docs/jitosol/faqs/general-faqs/' } },
  'Save (Solend)': {
    audits: { by: ['Kudelski', 'Neodyme', 'OtterSec'] },
    bounty: { usd: 1000000, say: 'It pays 10% of the money at risk in SLND tokens that unlock over time.' },
  },
  'Zebec': { audits: { by: ['Cantina', 'Sherlock', 'Zellic'], say: "These reviewed Blend's contracts, which its earn product uses. No audit of Zebec's own programs was found.", src: 'https://docs.zebec.io' }, bounty: null, prices: null },
  'Wick': {
    audits: { by: ['Frank Castle'], say: 'Frank Castle is an independent auditor.', src: 'https://docs.lantern.one/wick/security' }, bounty: null,
    prices: { names: ['The stake pool itself'], say: "Lantern's docs say the exchange rate is read straight from the stake pool on-chain.", src: 'https://docs.lantern.one/wick/security' },
  },
  'Onre Finance': {
    audits: { by: ['Quantstamp', 'Ackee', 'OtterSec'], latest: 'August 2026', src: 'https://docs.onre.finance' },
    bounty: { usd: 100000, say: 'It runs on Immunefi.', src: 'https://docs.onre.finance' },
    prices: { names: ['Its own daily price'], say: "OnRe's docs say the price used to create and redeem ONyc is worked out from settings stored in its contract and that Chainlink and Pyth support other apps but don't control it.", src: 'https://docs.onre.finance' },
  },
  'MetaDAO': { audits: { by: ['Ackee', 'Zenith', 'Accretion', 'OtterSec', 'Offside Labs', 'Neodyme'], latest: 'June 2026', say: "Zenith's report is in its own repository and the rest are in MetaDAO's.", src: 'https://github.com/metaDAOproject/programs/tree/develop/audits' }, bounty: null, prices: { names: ['Its own markets'], say: "MetaDAO's code averages the prices in its own markets over time and limits how far each reading can move.", src: 'https://github.com/metaDAOproject/programs/blob/develop/programs/futarchy/src/state/futarchy_amm.rs' } },
  'Helium': { audits: { by: ['Sec3'], latest: 'May 2024' }, bounty: null },
  'Voltr': { audits: { by: ['FYEO', 'Certora'], say: 'Sec3 also ran its automated scanner on it.', src: 'https://docs.ranger.finance/security/audits' }, bounty: null },
  'Tessera V': { audits: null, bounty: 'unread' },
  'BisonFi': { audits: null, bounty: 'unread' },
  'HumidiFi': { audits: null, bounty: 'unread' },
  'Scorch': { audits: null, bounty: 'unread' },
  'SolFi': { audits: null, bounty: 'unread' },
  'GoonFi': { audits: null, bounty: 'unread' },
  'ZeroFi': { audits: null, bounty: 'unread' },
  'WhaleStreet': { audits: null, bounty: 'unread' },
  'JupUSD': {
    audits: { by: ['Offside Labs', 'Guardian', 'Pashov'], latest: 'December 2025', src: 'https://developers.jup.ag/docs/resources/audits' },
    bounty: { label: EMAIL, say: 'The docs give an email address for reports.', src: 'https://developers.jup.ag/docs/resources/security' },
    prices: { names: ['Pyth'], say: "Jupiter's docs say Pyth is used to check the coins behind JupUSD and that there is no second source, so minting and redeeming can stop if it isn't available.", src: 'https://developers.jup.ag/docs/jupusd' },
  },
  'Jupiter Offerbook': {
    audits: { by: ['Cantina', 'Guardian'], latest: 'July 2026', src: 'https://developers.jup.ag/docs/resources/audits' },
    bounty: { label: EMAIL, say: 'The docs give an email address for reports.', src: 'https://developers.jup.ag/docs/resources/security' },
    prices: { names: ['None needed'], say: "Jupiter's docs say its loans don't rely on a price and can't be closed early when prices move.", src: 'https://docs.jup.ag/user-docs/earn/offerbook/security-and-risks' },
  },
  'Deriverse': {
    audits: { by: ['Cyfrin'], latest: 'December 2025', say: 'It took 25 days and the public summary says every finding from low to high was resolved.', src: 'https://github.com/Cyfrin/cyfrin-audit-reports/blob/main/reports/2025-12-15-cyfrin-deriverse-dex-v2.0.pdf' },
    bounty: null, prices: null,
  },
  'PancakeSwap': {
    audits: { by: [], say: "Its audits page lists reports for its EVM and Aptos code and doesn't mention the Solana program.", src: 'https://docs.pancake.xyz/welcome-to-pancake/audits.md' },
    bounty: { elsewhere: true, say: "It runs a bounty of up to $1M on Immunefi and the code it lists doesn't include the Solana program.", src: 'https://immunefi.com/bug-bounty/pancakeswap/scope' },
    prices: null,
  },
  'Archer': { audits: null, bounty: null, prices: { names: ['Its market makers'], say: "Archer's docs say each market maker has its own book and keeps updating the middle price its orders are set around.", src: 'https://docs.archer.exchange/architecture/maker-book' } },
  'Photon': { audits: null, bounty: null, prices: null },
  'deBridge': {
    audits: { by: ['Halborn', 'Neodyme', 'Zokyo', 'Ackee', 'Smart Security Consulting'], src: 'https://docs.debridge.com/home/security/security-overview' },
    bounty: { elsewhere: true, say: "It runs a bounty of up to $200K on Immunefi that doesn't cover the Solana programs.", src: 'https://immunefi.com/bounty/debridge/' },
    prices: null,
  },
  'SPL Stake Pool': { audits: { by: ['Quantstamp', 'Neodyme', 'Kudelski', 'OtterSec', 'Halborn', 'Certora'], latest: 'September 2025' }, bounty: { label: 'Up to 10,000 SOL', say: 'The Solana Foundation may pay this for a flaw that loses funds and the SOL stays locked for 12 months.', src: 'https://github.com/solana-program/stake-pool/blob/main/SECURITY.md' }, prices: { names: ['The stake in each pool'], say: "Its docs say pool tokens stand for a share of the pool and are worth more as staking rewards build up.", src: 'https://www.solana-program.com/docs/stake-pool/overview' } },
  'LayerZero': {
    audits: { by: ['Halborn', 'Pashov', 'OtterSec', 'Zellic'], latest: 'September 2026', say: 'These reviewed its Solana programs.' },
    bounty: { usd: 3500000, say: 'This is the maximum on Immunefi. The docs say up to $15M.', src: 'https://docs.layerzero.network/community/bug-bounty-support' },
    prices: null,
  },
  'SolvBTC': { audits: { by: ['Quantstamp', 'Salus', 'OpenZeppelin', 'Paladin', 'Offside Labs'] }, bounty: null, prices: null },
  'GMSOL': { audits: { by: ['Sherlock', 'Zenith'], latest: 'November 2026', src: 'https://github.com/gmsol-labs/gmx-solana-audits' }, bounty: { usd: 100000, say: 'It runs on Immunefi.' } },
  'Ore': {
    audits: { by: ['OtterSec', 'Fuzzland'], latest: 'July 2024', say: 'Both cover the 2024 version from before mining moved to the current grid.', src: 'https://github.com/regolith-labs/ore/tree/b280ebf743afb3440835ce0c24ce2cfb977b0ab7/security' },
    bounty: { label: 'Reports on GitHub', say: "Its security policy asks for reports through GitHub and doesn't mention a payout.", src: 'https://github.com/regolith-labs/ore/blob/master/SECURITY.md' },
  },
  'Carrot': { audits: { by: ['Sec3', 'MadShield', 'Adevar Labs'], latest: 'November 2025' }, bounty: 'unread' },
  'DefiTuna': { audits: { by: ['Torii Security', 'Sec3', 'OShield'], latest: 'July 2025', src: 'https://docs.defituna.com' }, bounty: null },
  'Phoenix Eternal': {
    audits: null,
    bounty: { label: LISTED, say: "It has its own bug bounty site and the front page doesn't show an amount.", src: 'https://docs.phoenix.trade/security/bounty-program' },
    prices: { names: ['Not named in its docs'], say: "The docs describe an outside spot price mixed with its own order book and prices from major exchanges, and don't name who supplies them.", src: 'https://docs.phoenix.trade/phoenix/margin-and-risk/mark-price' },
  },
  'Adrena': { audits: { by: ['OtterSec', 'Offside Labs', 'Fidesium'], latest: 'February 2026' }, bounty: 'unread' },
  'Bulk': {
    audits: { by: ['Zellic'], latest: 'July 2026', say: 'It covers the Solana program that holds deposits.', src: 'https://docs.bulk.trade/architecture/audits' }, bounty: null,
    prices: { names: ['Pyth', 'Approved publishers'], say: "Bulk's docs say a price can come from Pyth or from publishers approved for their own markets.", src: 'https://docs.bulk.trade/bulk-exchange/Price-Indices' },
  },
  'Bullet': {
    audits: { by: ['Sigma Prime'], latest: 'July 2025' }, bounty: null,
    prices: { names: ['Pyth'], say: "Bullet's docs say its prices come from Pyth.", src: 'https://docs.bullet.xyz/about-bullet/architecture/oracle' },
  },
  'Perena': {
    audits: { by: ['Ackee', 'Centora'], say: "The docs name Ackee for Smart Borrow and Centora for the older Numeraire exchange. They say the vault program was audited and don't name a firm." },
    bounty: { label: 'Case by case', say: 'The docs say there is no formal bug bounty, while Cantina listed one of up to $25,000 when it was read on 22 December 2026.' },
  },
  'Neutral Trade': {
    audits: { by: ['Halborn', 'Quantstamp', 'Offside Labs', 'Adevar Labs'], latest: 'October 2026' }, bounty: null,
    prices: { names: ['Its own daily price'], say: "The docs say the value of a vault is worked out and published on-chain each day.", src: 'https://docs.neutral.trade' },
  },
  'Manifest': { audits: { by: ['Certora', 'Harmonic'], say: 'Both checked the code with mathematical proofs. Its repository also lists a STRIDE review from August 2026.', src: 'https://github.com/Bonasa-Tech/manifest' }, bounty: null, prices: { names: ['Its own order book'], say: "Its docs describe a full on-chain order book so prices are set by the orders traders place.", src: 'https://github.com/Bonasa-Tech/manifest' } },
  'Streamflow': {
    audits: { by: ['OPCODES', 'FYEO'], say: "The help centre doesn't give dates.", src: 'https://docs.streamflow.finance/en/articles/9338573-has-streamflow-been-audited.md' }, bounty: null,
    prices: { names: ['Not named in its docs'], say: "Only vesting that depends on a price needs one. The docs mention trusted oracles and don't name them.", src: 'https://docs.streamflow.finance/en/articles/10751227-price-based-vesting.md' },
  },
  'Chainlink CCIP': {
    audits: { by: ['Firm not named'], say: "The docs say the token pool code was audited and don't name a firm for the Solana programs.", src: 'https://docs.chain.link/ccip/v1/svm/concepts/architecture/onchain/components' },
    bounty: { usd: 3000000, say: 'It runs on Immunefi and covers Solana.', src: 'https://immunefi.com/bug-bounty/chainlink/' },
    prices: { names: ['Chainlink'], say: 'Prices are only used to work out the fee for each transfer.', src: 'https://docs.chain.link/ccip/v1/svm/concepts/architecture/onchain/components' },
  },
  'Wormhole': {
    audits: { by: ['OtterSec', 'Neodyme', 'Trail of Bits', 'Kudelski', 'Zellic', 'Halborn', 'Certik', 'Hacken', 'Coinspect', 'Cantina'], latest: 'August 2026', say: 'The docs list 29 reports across all chains and the date is the latest one for a Solana program.', src: 'https://wormhole.com/docs/protocol/security/' },
    bounty: { usd: 500000, say: 'It runs on its own page and pays in USDC.', src: 'https://bounty.wormhole.com/' },
    prices: { names: ['CoinGecko', 'Its own lowest price'], say: 'The guardians use whichever is higher to work out how much of the daily limit a transfer uses.', src: 'https://github.com/wormhole-foundation/wormhole/blob/main/whitepapers/0007_governor.md' },
  },
  'Byreal': { audits: null, bounty: { label: LISTED, say: "Reports go through Bybit's page on HackerOne.", src: 'https://hackerone.com/bybit_fintech?type=team' }, prices: null },
};
