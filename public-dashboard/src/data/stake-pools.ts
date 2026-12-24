// Names for the stake pools read live by sentinel/src/stake-pools-scan.ts. A pool's account holds no name, so
// these come from Jupiter's token list, matched by the address of the token.

export interface PoolName {
  mint: string;
  symbol: string;
  name: string;
  protocol?: string;                // the entry on solgov that covers it
  note?: string;                    // anything the chain and the team's documents say that belongs beside the figures
  source?: [string, string];
}

export const POOL_NAMES: PoolName[] = [
  { mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', symbol: 'JitoSOL', name: 'Jito', protocol: 'Jito' },
  { mint: 'BNso1VUJnh4zcfpZa6986Ea66P6TCp59hvtNJ8b1X85', symbol: 'BNSOL', name: 'Binance' },
  { mint: 'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v', symbol: 'JupSOL', name: 'Jupiter' },
  { mint: 'sctmB7GPi5L2Q5G9tUSzXvhZ4YiDMEGcRov9KfArQpx', symbol: 'dfdvSOL', name: 'DeFi Development Corp' },
  { mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', symbol: 'mSOL', name: 'Marinade', protocol: 'Marinade', note: "Marinade's docs say it takes nothing from staking rewards and charges 0.2% to unstake with a wait. Taking SOL out straight away costs 0.03% to 1.5% in its own pool.", source: ["Marinade's fees page", 'https://docs.marinade.finance/marinade-protocol/protocol-overview/fees-and-pricing/'] },
  { mint: 'DYNoyS3x5qgbccZg7RPXagm4xQzfnm5iwd9o8pMyJtdE', symbol: 'dynoSOL', name: 'dynoSOL' },
  { mint: 'sctmAy9zFfZznZUWxEMgGtF6PHZ3gwoiCGcfwRua1AZ', symbol: 'sctmSOL', name: 'Sanctum', protocol: 'Sanctum' },
  { mint: 'pSo1f9nQXWgXibFtKf7NWYxb5enAM4qfP6UJSiXRQfL', symbol: 'PSOL', name: 'Phantom' },
  { mint: 'Dso1bDeDjCQxTrWHqUUi63oBvV7Mdm6WaobLbQ7gnPQ', symbol: 'dSOL', name: 'Drift' },
  { mint: 'vSoLxydx6akxyMD9XEcPvGYNGq6Nn66oqVb3UkGkei7', symbol: 'vSOL', name: 'The Vault', source: ["The Vault's addresses", 'https://docs.thevault.finance/about/stake-pool-addresses'] },
  { mint: '7Q2afV64in6N6SeZsAAB81TJzwDoD6zpqmHkzi9Dcavn', symbol: 'JSOL', name: 'JPool', note: "JPool's docs say a 2 of 3 Squads multisig protects both of the pool's keys. On-chain each one is a single ordinary key, and the manager key signed a fee change on 9 April 2025.", source: ["JPool's security page", 'https://docs.jpool.one/additional-information/security-and-transparency'] },
  { mint: 'xSoL18r4U1k2ALa4yF857VDZJqCKecLtty92nscre3o', symbol: 'xSHIN', name: 'Shinobi' },
  { mint: 'aeroXvCT6tjGVNyTvZy86tFDwE4sYsKCh7FbNDcrcxF', symbol: 'pdSOL', name: 'Phase Delegation' },
  { mint: 'Bybit2vBJGhPF52GBdNaQfUJ6ZpThSgHBobjWZpLPb4B', symbol: 'bbSOL', name: 'Bybit' },
  { mint: 'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1', symbol: 'bSOL', name: 'BlazeStake', source: ["BlazeStake's docs", 'https://stake-docs.solblaze.org/protocol/audits'] },
  { mint: 'jag58eRBC1c88LaAsRPspTMvoKJPbnzw9p9fREzHqyV', symbol: 'jagSOL', name: 'JagPool', source: ['JagPool', 'https://www.jagpool.xyz/'] },
  { mint: 'gateMurAxe4YFoUR6J63gXGKtkbTfdkMdLjZrCmThFP', symbol: 'gtSOL', name: 'Gate' },
  { mint: 'cPQPBN7WubB3zyQDpzTK2ormx1BMdAym9xkrYUJsctm', symbol: 'fwdSOL', name: 'Forward Industries' },
  { mint: '7cBuurYDdaqxnem7KyMTci6SWhjJKroZ6NUjqH2ewEPB', symbol: '7cBuur...', name: 'No public name', note: "Its token isn't on Jupiter's list and gives no name, so solgov doesn't know who runs it." },
  { mint: 'stke7uu3fXHsGqKVVjKnkmj65LRPVrqr4bLG2SJg7rh', symbol: 'STKESOL', name: 'SOL Strategies', source: ['SOL Strategies', 'https://solstrategies.io/'] },
  { mint: 'bgSoLfRx1wRPehwC9TyG568AGjnf1sQG1MYa8s3FbfY', symbol: 'BGSOL', name: 'Bitget' },
  { mint: 'he1iusmfkpAdwvxLNGV8Y1iSbj4rUy6yMhEA3fotn9A', symbol: 'hSOL', name: 'Helius' },
  { mint: 'JApan7h6JoKBXwSGzaNmTanfY3sBWDiirWp2gqZkMGtH', symbol: 'japanSOL', name: 'JapanSOL' },
  { mint: 'DEF1NXSZ8Th9n28hYBayrFtx9bj1EwwTiy3mhHEB9oyA', symbol: 'definSOL', name: 'Definity' },
  { mint: 'rkubjTrZYioRSeXwDnhwGQzvW3qkcin72JSxUt3WMVp', symbol: 'rkuSOL', name: 'Raiku' },
  { mint: 'hy1oXYgrBW6PVcJ4s6s2FKavRdwgWTXdfE69AxT7kPT', symbol: 'hyloSOL', name: 'Hylo', protocol: 'Hylo' },
  { mint: 'BPSoLzmLQn47EP5aa7jmFngRL8KC3TWAeAwXwZD8ip3P', symbol: 'bpSOL', name: 'Backpack' },
  { mint: 'LSTxxxnJzKDFSLr4dUkPcmCf5VyryEqzPLz5j4bpxFp', symbol: 'LST', name: 'marginfi' },
  { mint: 'sSo1wxKKr6zW2hqf5hZrp2CawLibcwi1pMBqk5bg2G4', symbol: 'LP-SOLAYER', name: 'Solayer', protocol: 'Solayer' },
  { mint: 'BonK1YhkXEGLZzwtcvRTip3gAL9nCeQD7ppZBLXhtTs', symbol: 'bonkSOL', name: 'Bonk' },
  { mint: 'SAVEDpx3nFNdzG3ymJfShYnrBuYy7LtQEABZQ3qtTFt', symbol: 'saveSOL', name: 'Save', protocol: 'Save (Solend)' },
  { mint: '11111ZSvet4hKEYUAETZWELHgkeYjyNZovzcypyAWs', symbol: 'prSOL', name: 'Prisma' },
  { mint: 'CDCSoLckzozyktpAp9FWT3w92KFJVEUxAU7cNu2Jn3aX', symbol: 'CDCSOL', name: 'Crypto.com' },
  { mint: 'haSo1Vz5aTsqEnz8nisfnEsipvbAAWpgzRDh2WhhMEh', symbol: 'haSOL', name: 'haSOL' },
  { mint: 'CorvuSSoLxPKLoXWXSfn8pFSMhCRHhe7Uwqe874cmwvg', symbol: 'corvusSOL', name: 'Corvus' },
];

// The solgov entry that covers each pool program, which says who can change its code.
export const POOL_PROGRAM: Record<string, string> = { spl: 'SPL Stake Pool', sanctum: 'Sanctum', sanctumMulti: 'Sanctum', marinade: 'Marinade' };
