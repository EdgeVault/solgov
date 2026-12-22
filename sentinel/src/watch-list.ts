// Accounts the real-time listener (solgov-listener.ts) subscribes to. Shared with the replay engine so a
// replay can say whether each account it replays is watched live today.

type WatchType = 'v4' | 'v3' | 'serum' | 'authority';

// stateRow: false marks a multisig that holds one role for a protocol. It is alerted on, but gets no row
// of its own in monitor-state.json, which the API and the site list as protocols.
export interface WatchItem { name: string; address: string; type: WatchType; stateRow?: false }

export const WATCH_LIST: WatchItem[] = [
  { name: 'Drift', address: '7qipzLR9j1JcvdxE1XJEFgvoyFmgBpgw5hMdHBMPcJtM', type: 'v4' },
  { name: 'Drift (interim recovery)', address: 'E44y4Gm693AFdGXk4zir5D3ivHn7jns9aWkm8c5q1NDQ', type: 'v4' },
  { name: 'Pumpfun + PumpSwap', address: '2yMoQqQrtbhq3nQ3wFoQQawWS65qcqUXcwHEYha4rshW', type: 'v4' },
  { name: 'Magic Eden', address: 'J2SasfUti5RffbeohWpBDMiGsYGCN11fgyQKTVeREKYE', type: 'v4' },
  { name: 'Exponent', address: '51smH7pBDKJDgmVnVks3gMWaPQFfmQ5s4Fc223yHcjuH', type: 'v4' },
  { name: 'Nosana', address: 'ktKWwDt5J8NFMi5jQNRRBDKAhimU5tnrGCcXuYJmxqE', type: 'v4' },
  { name: 'Lulo', address: '8Sr4rQJL2aQT3EL97mbrk1T9VMw4pCS2mxMPp2QBzHQq', type: 'v4' },
  { name: 'Stabble', address: 'AFRN2ECAY1YTbfkXD7yvoc1iaxYdt5BdyyqyPRsrHaK2', type: 'v4' },
  { name: 'Hylo', address: '14Ajz35nKp4KUkHaLxucKfwCEKUeXaRCCuDYXqzK5NJm', type: 'v4' },
  { name: 'Hylo (former 3/4)', address: '2z3t2eBz7VL39Q3vEvaemd5mhT9XLoFofEH2cXvwCJvb', type: 'v4' },
  { name: 'Loopscale', address: 'C4awuufiuL8DNT5wMDP27HneKKqbgynrsbCa4XYGSuPk', type: 'v4' },
  { name: 'Orca', address: 'BQsDWkL417U4tVE2sDnPks469pKdm6YzFgKH77doiEjF', type: 'v4' },
  { name: 'Project 0', address: '7FCPipJWVbPbdHymVt1gJYwKciakkJz5GahdQySemvHk', type: 'v4' },
  { name: 'Kamino', address: '6hhBGCtmg7tPWUSgp3LG6X2rsmYWAc4tNsA6G4CnfQbM', type: 'v4' },
  { name: 'Jupiter Perps', address: 'AxkJ8oH5aDu4ZRWfsujPtxdb6Vhq4gDehpoReBgrUUSm', type: 'v4' },
  { name: 'Jupiter Lend', address: 'J3mJ3wz6xkVUk3T8qHnuAYNxsRH3ixHsryYNZAU2vG8P', type: 'v4' },
  { name: 'Huma Finance', address: 'uGLhzjot32i9nNKZKUoCzr7sG8bFAXQRN3uZPTUr7gX', type: 'v4' },
  { name: 'Solstice', address: 'AEb1u8FK8EuXLcPtprCy8s4NkqBNoP5mfbuEEop2dJGf', type: 'v4' },
  { name: 'Switchboard', address: '93RQfY6VHRkqXBCEhMY5u92bCGp428DTzqZUEA2Hjr9h', type: 'v4' },
  { name: 'Titan', address: 'F1WZezmt2J1dSsXrQWrS2Umn9CYzPPR2eP3sunZrMX29', type: 'v4' },
  { name: 'Solayer', address: '5AQ3c2nC3Ua5Ms1QP4XpcfaU2Q31C8VhiUJGX3c8zFqp', type: 'v4' },
  { name: 'Flash Trade', address: 'Gb33UeQNnQ4XDuobtGq9M6PVKRVfoH77p8d6JXsgqyXF', type: 'v4' },
  { name: 'Wick', address: '8YmCRSNu7eCjLkhFB4LgDjjjGzfa37ztMoPhXZymWcCA', type: 'v4' },
  { name: 'Onre Finance (treasury)', address: '922xY8imV8NC1FXbaR9VFtNZV7RxQiq19gC42fQG5AfR', type: 'v4' },
  { name: 'Onre Finance', address: '2AD4x72wXvjZVxSQPCt77NYZGXNdMbFvtD5F3mcUAtcN', type: 'v4' },
  { name: 'MetaDAO', address: '8N3Tvc6B1wEVKVC6iD4s6eyaCNqX2ovj2xze2q3Q9DWH', type: 'v4' },
  { name: 'Helium', address: 'FXyzyVsmPRuZjbe97tsCpDqPAPPhBny4dr2hemo8XmL1', type: 'v4' },
  { name: 'Voltr', address: '7szuzpoZzah95BsAu2LQm3bpor5ofiAV4HuinyfFEdse', type: 'v4' },
  { name: 'Voltr (former 3/5)', address: '5QctVSVmX1wdA9emmQFLQGnVbbiR6zPcDkmX8xEScxGH', type: 'v4' },
  { name: 'Jito (program upgrade)', address: 'AJVQRHk9rg25HzE2TompdcjfvQGuZdytPXhU1SgxUxBa', type: 'v4' },
  { name: 'Tessera V', address: '3JW5VWy76TBT5NBbdyrWU6i3fz8XecDko7viGeFSKw7e', type: 'v4' },
  { name: 'LayerZero', address: 'DazbcrVYizBrecec7vHJnSrhinc6y3nMWtkPj76hudui', type: 'v3' },
  { name: 'SolvBTC', address: 'HRr5HqBE7XXMTYD7V6MwojkHxYGttwozEx6atAprp7XE', type: 'v4' },
  { name: 'GMSOL', address: 'CxnEVpQQcYa628TywzHGXeJ2jdVmbU51rnERat9xunP1', type: 'v4' },
  { name: 'Ore', address: 'Gd31x1kmVyXgtnSaDaeZcCyq7ynWWYTfdLoLej3yE5Wa', type: 'v4' },
  { name: 'Carrot', address: 'BVQn1waSbAD5fd6rJifaKY8yRrXSUCdd6cA9DZfwVDon', type: 'v4' },
  { name: 'DefiTuna', address: '7tmQEKTNAwmkepvfo2zKvZ1KDHD4nEtQ39eZGwxQ1fQv', type: 'v4' },

  { name: 'Sanctum', address: 'AApfiPZgV5MoPU691GwhdDhq5sKEMMH1Uh8S4Z9xvP6b', type: 'v3' },
  { name: 'Jupiter Agg', address: '7ZyDFzet6sKgZLN4D89JLfo7chu2n7nYdkFt5RCFk8Sf', type: 'v3' },
  { name: 'Raydium', address: 'tr8rgazUrZzgdkfc6Q622nVJHMMzh29trdBE2uBHb4u', type: 'v4' },
  { name: 'Raydium (treasury)', address: 'EXZY7FPccNuEvgHZMCMpww2Fen8oLWBSJzdgCsX3Djwm', type: 'v3' },
  { name: 'Tensor', address: '3djJ66VVaG7si2wsh9isspeZX13meHDvwBzuPGCowY4Z', type: 'v3' },
  { name: 'Phoenix DEX', address: '6x3BDkL2n7VjBWxRD95EsbQi2R2E4zxrvcz1VA6pihnK', type: 'v3' },
  { name: 'Meteora', address: 'CoEsykatDegLB7pcMJia79JSriDdi71nPnjgeSfw623k', type: 'v3' },
  { name: 'Parcl', address: '7qCHZqcbLm9VYUCLtFmFFSyDsvuZ5GHhypv7b4JRAEUE', type: 'v3' },
  { name: 'Marinade', address: 'magrsHFQxkkioAy45VWnZnFBBdKVdy2ZiRoRGYT9Wed', type: 'v3' },
  { name: 'Pyth', address: 'FVQyHcooAtThJ83XFrNnv74BcinbRH3bRmfFamAHBfuj', type: 'v3' },
  { name: 'SPL Stake Pool', address: '3yqoHFE4nBGchuVH5rJuZMFvsmnaDTuLLdvGPDUEJcbW', type: 'v3' },

  { name: 'Kamino (Liquidity)', address: 'E7994UpSGhSpbpnuSepPXHBuMy3eRvHJL36DjTs1kb2b', type: 'v4' },
  { name: 'Kamino (Farms)', address: '5HzXCm7omo3M7sX5nC4XcAxcTXEC22UHegB1hQiRvbfk', type: 'v4' },
  { name: 'Kamino (Scope)', address: 'DDJGaWjVREXffoMe9nyvb1c7wpajLdh7fTnAb2giD9RM', type: 'v4', stateRow: false },
  { name: 'Kamino (Limit Order)', address: 'Fkzn1purBunp2Q4jrtp1Bso8GPj9hFqUGLH3Np4k8sVs', type: 'v4', stateRow: false },
  { name: 'Kamino (lending market owner)', address: '7idEEVRidWrahZJhxXMqniDbV6ESj7ZjyLrigcMcEt6H', type: 'v4', stateRow: false },
  { name: 'Kamino (lending council)', address: '9thcmURbz3xgvv362Fy2uGVGoxMnD3ADRuwRp13nuXE5', type: 'v4', stateRow: false },
  { name: 'Save (treasury)', address: 'BRtRjAsgRgQ7vrw4riyrueiqotwH9VaKjQ1vYrNo7YLB', type: 'v3', stateRow: false },
  { name: 'Save (LM)', address: '5Jo7THDiPxLgyBPndheb5DmyaD3c1bjzncTUTGbDReGu', type: 'v3', stateRow: false },

  { name: 'USD1 mint authority', address: '7RiokaeTceeKT57YtZzWXXDuHwtQG7HvWa8hpC8riYTE', type: 'authority' },
  { name: 'PYUSD freeze authority', address: '2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk', type: 'authority' },

  { name: 'deBridge', address: 'FHebUVvpfPzfcaWdhwYMP5uHLpRG6zbN8LcExJYAt8Ap', type: 'v4' },
  { name: 'Phoenix Eternal', address: 'Eq2cke33VYoMpunvbMdeCi44PLX7RLzttgFibvvUjvpc', type: 'v4' },

  { name: 'Perena', address: '5FWrgA6kEPcfJEYAXnw8EYTmQN1VUpDvmY61Jj6vs9sY', type: 'v4' },
  { name: 'Perena (Numeraire)', address: 'ExUAEwuQ4pmUWc1DLft2suQpFf8f3ShNrSPGkDwjJ2ne', type: 'v4', stateRow: false },
  // The main Neutral Trade multisig is the Voltr one above, so only its second multisig is listed here.
  { name: 'Neutral Trade (second bundle program)', address: 'CnZSXK6gtWVBnLtzyF6Fem4zrfPGAwwfdf28nvw3Au2o', type: 'v4', stateRow: false },
  { name: 'Manifest', address: '6o29zFofTxn8nM5o83JTY12G3cGgFy7mrtM2Cp3GQJXg', type: 'v4' },
  { name: 'Streamflow', address: 'F8aHkn9zir2Yx2jQbm3QSvRKuibib1WDPKBmPuoXNP8D', type: 'v3' },
  { name: 'Byreal', address: 'dPjB4DUfpMLnboHZpnTvgfToG1qjtvDK3CFndJXMeEK', type: 'v4' },
  { name: 'Byreal (pool admin)', address: '4FGqsWdoDvjUAM5szUetsiVxgpUJehEqPpAaGRkWMq6E', type: 'v4', stateRow: false },
  { name: 'Exponent (vault and market upgrades)', address: 'HcidMCHfg7M8XQv2YGVQB2XUtXjor65DnK5gMg3eZDa1', type: 'v4', stateRow: false },
  { name: 'Bulk', address: 'FXeV6LSDEdfoGivsNfaRMLupt6WmkWH9YuZhxomVDvBu', type: 'v4' },
];
