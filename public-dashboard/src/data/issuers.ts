// Tokens on Solana that are issued from outside it. Amounts and keys are read live by sentinel/src/issuers-scan.ts,
// so only what the issuers say about themselves is kept here, with the page it came from.

export interface OutsideFacts {
  symbol: string;
  by: string;                 // who issues it
  home: 'company' | 'chain';  // what stands behind it is held by a company, or sits on another chain
  behind: string;             // what stands behind it, in a few words
  how: string;                // how it gets to Solana, as a full sentence
  source: [string, string];
  bridge?: string;            // the tracked protocol that carries it here
}

const CIRCLE: [string, string] = ['Circle', 'https://www.circle.com/transparency'];
const PAXOS_DOCS = 'https://docs.paxos.com/guides/stablecoin/';

export const OUTSIDE: OutsideFacts[] = [
  { symbol: 'USDC', by: 'Circle', home: 'company', behind: 'A BlackRock-managed fund and cash at banks', how: 'Circle makes it directly on Solana. To move it to another chain it is destroyed here and made again there.', source: CIRCLE },
  { symbol: 'USDT', by: 'Tether', home: 'company', behind: "Tether's own reserves", how: 'Tether makes it directly on Solana.', source: ['Tether', 'https://tether.to/en/supported-protocols/'] },
  { symbol: 'USDGO', by: 'Anchorage Digital Bank', home: 'company', behind: 'Reserves held by the bank', how: 'Anchorage makes it directly on Solana for OSL Group.', source: ['USDGO', 'https://www.usdgo.com/'] },
  { symbol: 'PYUSD', by: 'Paxos for PayPal', home: 'company', behind: 'Dollar deposits, US Treasuries and cash equivalents', how: 'Paxos makes it on Solana and bridge programs can too when it arrives from another chain.', source: ['Paxos', 'https://www.paxos.com/assets/pyusd'] },
  { symbol: 'SoFiUSD', by: 'SoFi Bank', home: 'company', behind: 'Mostly cash held by the bank', how: 'SoFi Bank makes it directly on Solana.', source: ['SoFi', 'https://www.nasdaq.com/press-release/sofiusd-becomes-first-stablecoin-issued-us-national-bank-launch-banking-platform-2026'] },
  { symbol: 'USD1', by: 'World Liberty Financial', home: 'company', behind: 'US cash and government money market funds', how: 'It is made on Solana and can also arrive over Chainlink CCIP.', source: ['World Liberty Financial', 'https://worldlibertyfinancial.com/usd1'], bridge: 'Chainlink CCIP' },
  { symbol: 'USDG', by: 'Paxos', home: 'company', behind: 'Reserves held by Paxos', how: 'Paxos makes it on Solana and bridge programs can too when it arrives from another chain.', source: ['Paxos', `${PAXOS_DOCS}usdg/mainnet`] },
  { symbol: 'USDe', by: 'Ethena', home: 'chain', behind: 'Backing managed by Ethena from Ethereum', how: 'The original is on Ethereum and a bridge program makes the copy used on Solana.', source: ['Ethena', 'https://docs.ethena.fi/technical-design/key-addresses'] },
  { symbol: 'BUIDL', by: 'BlackRock through Securitize', home: 'company', behind: 'Cash and US Treasury bills in a BlackRock fund', how: 'Shares of the fund are made directly on Solana.', source: ['Securitize', 'https://www.prnewswire.com/news-releases/blackrock-and-securitize-debut-new-buidl-share-class-on-solana-network-302410160.html'] },
  { symbol: 'OUSD', by: 'Bridge, owned by Stripe', home: 'company', behind: 'Reserves at BlackRock, Lead Bank and BNY', how: 'Bridge makes it directly on Solana.', source: ['Solana', 'https://solana.com/news/open-usd-is-live-on-solana'] },
  { symbol: 'sUSDai', by: 'USD.AI', home: 'chain', behind: 'Loans for AI hardware and US Treasury bills', how: 'The original is on Arbitrum and a LayerZero bridge makes the copy used on Solana. USD.AI said in December 2026 that it is moving to Chainlink CCIP.', source: ['USD.AI', 'https://docs.usd.ai/usdai/how-it-works.md'], bridge: 'LayerZero' },
  { symbol: 'cbBTC', by: 'Coinbase', home: 'company', behind: 'Bitcoin held by Coinbase', how: 'Coinbase makes it on Solana when a customer withdraws bitcoin here and destroys it when it comes back.', source: ['Coinbase', 'https://www.coinbase.com/cbbtc'] },
  { symbol: 'CASH', by: 'Bridge for Phantom', home: 'company', behind: 'Reserves managed by Bridge', how: 'Bridge makes it directly on Solana.', source: ['Stripe', 'https://stripe.com/us/customers/phantom-spotlight'] },
  { symbol: 'EURC', by: 'Circle', home: 'company', behind: 'Euros held by Circle', how: 'Circle makes it directly on Solana.', source: CIRCLE },
  { symbol: 'WBTC', by: 'Wormhole', home: 'chain', behind: 'WBTC locked on Ethereum', how: 'The original is locked on Ethereum and Wormhole makes the copy used on Solana.', source: ['Wormhole', 'https://wormhole.com/docs/'], bridge: 'Wormhole' },
  { symbol: 'WETH', by: 'Wormhole', home: 'chain', behind: 'Ether locked on Ethereum', how: 'The original is locked on Ethereum and Wormhole makes the copy used on Solana.', source: ['Wormhole', 'https://wormhole.com/docs/'], bridge: 'Wormhole' },
  { symbol: 'syrupUSDC', by: 'Maple', home: 'chain', behind: 'Loans made by Maple on Ethereum', how: 'The original is on Ethereum and Chainlink CCIP makes the copy used on Solana.', source: ['Maple', 'https://docs.maple.finance/integrate/technical-resources.md'], bridge: 'Chainlink CCIP' },
  { symbol: 'PAXG', by: 'Paxos', home: 'company', behind: 'Gold held by Paxos', how: 'Paxos makes it on Solana and bridge programs can too when it arrives from another chain.', source: ['Paxos', 'https://docs.paxos.com/'] },
  { symbol: 'xBTC', by: 'OKX', home: 'company', behind: 'Bitcoin held by OKX', how: 'OKX makes it on Solana when a customer withdraws bitcoin here.', source: ['OKX', 'https://www.okx.com/en-us/learn/what-is-xbtc'] },
  { symbol: 'USDPT', by: 'Anchorage for Western Union', home: 'company', behind: 'Bank deposits and US Treasury bills', how: 'Anchorage Digital Bank makes it directly on Solana.', source: ['Western Union', 'https://www.westernunion.com/global/en/digital-assets-stablecoin.html'] },
  { symbol: 'FDUSD', by: 'First Digital', home: 'company', behind: 'US Treasury bills and cash', how: 'First Digital makes it directly on Solana.', source: ['First Digital', 'https://firstdigitallabs.com/fdusd'] },
  { symbol: 'XAUt0', by: 'Everdawn Labs', home: 'chain', behind: 'Tether Gold locked on Ethereum', how: 'The original is locked on Ethereum and a LayerZero bridge makes the copy used on Solana.', source: ['The Block', 'https://www.theblock.co/post/374786/tether-linked-usdt0-and-xaut0-launch-on-solana-via-layerzero-tech'], bridge: 'LayerZero' },
  { symbol: 'USDY', by: 'Ondo', home: 'company', behind: 'US Treasury bills and bank deposits', how: 'Three programs can make it on Solana.', source: ['Ondo', 'https://docs.ondo.finance/general-access-products/usdy/faq/trust-and-transparency'] },
  { symbol: 'USDS', by: 'Sky', home: 'chain', behind: 'USDS locked on Ethereum', how: 'The original is on Ethereum and a bridge makes the copy used on Solana.', source: ['Sky', 'https://developers.skyeco.com/guides/skylink/usds-ethereum-solana-bridge'] },
  { symbol: 'JAAA', by: 'Janus Henderson and Anemoy', home: 'company', behind: 'Highly rated pools of company loans in a fund', how: 'Shares of the fund are made directly on Solana through Centrifuge. One wallet held almost all of them on 24 December 2026.', source: ['Janus Henderson', 'https://www.janushenderson.com/corporate/press-releases/janus-henderson-to-partner-with-anemoy-and-centrifuge-on-its-first-tokenized-fund'] },
  { symbol: 'SQUSD', by: 'Bridge for Squads', home: 'company', behind: 'US Treasury bills and cash held by Bridge', how: 'Bridge makes it directly on Solana.', source: ['Bridge', 'https://reserves.bridge.xyz/squsd'] },
  { symbol: 'USD.infra', by: 'DAWN', home: 'company', behind: 'A dollar token from M0 that is backed by US Treasury bills', how: 'It is made on Solana by locking the same amount of M, which is a dollar token from M0.', source: ['DAWN', 'https://infrastructure.finance/USD.infra-terms-and-disclosures'] },
  { symbol: 'ZEC', by: 'Omni Bridge', home: 'chain', behind: 'Zcash held by the bridge on its own chain', how: 'The original stays on Zcash and Omni Bridge, which is run on NEAR, makes the copy used on Solana.', source: ['NEAR', 'https://docs.near.org/chain-abstraction/omnibridge/overview'] },
  { symbol: 'HYPE', by: 'Wormhole', home: 'chain', behind: "HYPE on Hyperliquid's own chain", how: "The original is on Hyperliquid and Wormhole's token program makes the copy used on Solana.", source: ['Wormhole', 'https://wormhole.com/blog/hype-goes-natively-multichain-with-wormhole-ntt'], bridge: 'Wormhole' },
  { symbol: 'CFUSD', by: 'Brale for Coinflow', home: 'company', behind: 'Cash and short-term US Treasuries', how: 'Brale makes it directly on Solana.', source: ['Brale', 'https://brale.xyz/stablecoins/cfUSD'] },
  { symbol: 'USDB', by: 'Bridge, owned by Stripe', home: 'company', behind: 'US Treasury bills and cash held by Bridge', how: 'Bridge makes it directly on Solana for moving money between its own customers.', source: ['Bridge', 'https://apidocs.bridge.xyz/platform/issuance/usdb'] },
  { symbol: 'USDtb', by: 'Anchorage for Ethena', home: 'company', behind: 'Tokenised US Treasury funds and stablecoins', how: 'Anchorage Digital Bank has issued it since October 2025 and makes it directly on Solana.', source: ['USDtb', 'https://docs.usdtb.money/'] },
  { symbol: 'nOPAL', by: 'Nest, built by Plume', home: 'chain', behind: 'Brazilian credit card payments that are due and a Superstate fund', how: 'Nest runs the vault from another chain and LayerZero is used to make the token on Solana.', source: ['Plume', 'https://app.plume.org/vaults/nest-opal-vault'], bridge: 'LayerZero' },
  { symbol: 'XO', by: 'MoonPay for Exodus', home: 'company', behind: 'Dollar reserves held by MoonPay', how: 'MoonPay makes it directly on Solana for the Exodus wallet.', source: ['MoonPay', 'https://dev.enterprise.moonpay.com/stablecoins-and-blockchains'] },
  { symbol: 'USDK', by: 'KAST', home: 'company', behind: 'A dollar token from M0 that is backed by US Treasury bills', how: 'It is made on Solana by locking the same amount of M, which is a dollar token from M0.', source: ['M0', 'https://www.m0.org/blog/how-kast-builds-stablecoin-products-with-m0'] },
  { symbol: 'TAKO', by: 'Bridge for Takenos', home: 'company', behind: 'US Treasury bills and cash held by Bridge', how: 'Bridge makes it directly on Solana.', source: ['Bridge', 'https://reserves.bridge.xyz/tako'] },
  { symbol: 'ACRED', by: 'Apollo through Securitize', home: 'company', behind: 'Loans to companies in an Apollo credit fund', how: 'Shares of the fund are made directly on Solana.', source: ['Securitize', 'https://www.prnewswire.com/news-releases/apollo-and-securitize-announce-partnership-and-launch-tokenized-access-to-credit-fund-on-aptos-avalanche-ethereum-ink-polygon-and-solana-networks-302364212.html'] },
];

// Families of tokenised shares. One token was read for each family.
export const SHARES: { symbol: string; by: string; source: [string, string] }[] = [
  { symbol: 'xStocks', by: 'Backed Assets', source: ['xStocks', 'https://docs.xstocks.fi/'] },
  { symbol: 'Ondo stocks', by: 'Ondo Global Markets', source: ['Ondo', 'https://docs.ondo.finance/'] },
  { symbol: 'Backpack Securities', by: 'Backpack', source: ['Backpack', 'https://backpack.exchange/'] },
];
