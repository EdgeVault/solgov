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
];

// Families of tokenised shares. One token was read for each family.
export const SHARES: { symbol: string; by: string; source: [string, string] }[] = [
  { symbol: 'xStocks', by: 'Backed Assets', source: ['xStocks', 'https://docs.xstocks.fi/'] },
  { symbol: 'Ondo stocks', by: 'Ondo Global Markets', source: ['Ondo', 'https://docs.ondo.finance/'] },
  { symbol: 'Backpack Securities', by: 'Backpack', source: ['Backpack', 'https://backpack.exchange/'] },
];
