// Public HTTP API. Serves monitor state, historical aggregates, governance slices, alerts, and partner webhook registration.

import 'dotenv/config';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import { Connection, PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';
import { loadSignerWhitelists, detectNewFunders, persistNewFunder, findProtocolsForSigner } from './signer-funder-detection';
import { nameMatches, resolveExactName } from './llm-tools';
import { dedupeUpgradesByFamily, cadenceFromKeys } from './utils/upgrade-events';
import { createSubscription, getSubscription as getWebhookSub, deleteSubscription as deleteWebhookSub, publicView, type Severity as WebhookSeverity } from './webhook-registry';
import { startYieldbayPoller, getCachedIncidents, getCachedSummary } from './fetch-yieldbay-health';
import { listTracked, addTracked, verifySquadsMultisig, MAX_TRACKED } from './user-tracked-multisigs';
import { escapeHtml, splitTelegramHtml } from './utils/telegram-html';
import { alertName } from './utils/display-names';
import { readJsonStrict } from './utils/json-file';
import { checkWebhookUrl } from './utils/net-guard';
import { getTvl } from './tvl-cache';
import { currentRows, oldestRead } from './utils/live-rows';
import { executableFor } from './utils/pending-reads';
import { follows, sameProtocol } from './utils/protocol-names';
import { internalOnly, sayEvent, stepSay } from './utils/event-words';
import { keyNames } from './utils/key-names';
import { multisigSay, notePost } from './utils/broadcast-text';
import { sendToFollowers } from './utils/follower-alerts';
import * as crypto from 'crypto';

const HELIUS_RPC_URL = process.env.HELIUS_RPC_URL || '';
const conn = HELIUS_RPC_URL ? new Connection(HELIUS_RPC_URL, 'confirmed') : null;

const PORT = parseInt(process.env.SOLGOV_API_PORT || '3847');
const STATE_FILE = path.join(__dirname, '..', 'data', 'monitor-state.json');
const HISTORICAL_FILE = path.join(__dirname, '..', 'data', 'historical-state.json');
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || '';

const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
const TG_THREADS = { CRITICAL: 65, HIGH: 67, MONITOR: 69, PUBLIC: 21 };

const ADDRESS_TO_PROTOCOL: Record<string, string> = {
  '4htL3T1tBMRNczRXiQrZvNMhmZsxL7PPQtQSzMuSDpvX': 'Kamino (lend global admin)',
  'HvYoRSJdVcj6WRWV57yLu2Vmwh1ccqJRdkCwhNsSfRu4': 'Kamino (Liquidity admin)',
  '3kq6Ls6xAoY6vJmVXnVdeGTaTAyzTVJye39fAFFKRAMQ': 'Kamino (Liquidity unfreeze)',
  '2TgbGtBq7zkAAnVUUzQQtEN4bF5sQEiXzYyVGo2tBJyb': 'Kamino (Vaults settings)',
  'EFZxQRB58g7nTYw6bag8sJYXn7wUWHoKt3AcCNzHbe24': 'Kamino (price settings)',
  'DT8v8iRmzQdMM4ZvSWeCU9Z4E46tFowUH79P7SuUhWVn': 'Kamino (Farms admin)',
  'F3KmLPBVB2J42cBYJbN3rJW3mU94Actqt7MYqTRBUpw3': 'Kamino (proposed Farms admin)',
  '5Y93cxqp8rGtjDhxGkehewfhFdxLkrCfPDWookCGeASF': 'Jupiter Lend (main market settings)',
  '49BCRd3WW3zuZFLQcY97modaaKytM8e7rxjLisHqKU6g': 'Jupiter Lend (Ethena and Sentora market settings)',
  'DBwkwhWLFvjxzRFpZ4tj4mUQZVFbd8ctYbPqd8TpGDnQ': 'Huma Finance (permissionless pool owner)',
  '8EujzwPFNhZ5m4Kpa2XtrumNgwCbhgWwny9YWLCKA5at': 'Pumpfun + PumpSwap (protocol settings)',
  '87zx3xqcWzP9DpGgbrNGnVsU6Dzci3XvaQvuTkgfWF5c': 'Jito (Steward blocklist)',
  'H9vPCx2rsgAzBhk45sFazvfi7haBoNXTzcA9YawucyPJ': 'Wick (protocol settings)',
  'FftLLJWbQQhRDv72ihR4Q7259VdPa4AZ3zxJcsB3wjE9': 'Helium (price oracles and vote proxies)',
  '2RbUx8BaCx2ycGNePnrHZ3rrSxkFsjWDSDQ2YxnHXiM8': 'Streamflow (fee settings)',
  'FARHmdCAd88pdaN6nsdMNDC6ZU8VHpJZwVnWxCm4bkGP': 'Byreal (pool operations)',
  '8CRxGZ3vJLsogg61tF7VHfpyMMaz4YVXX7qwxNDKciRt': 'Hylo (exchange settings)',
  'FxEXLYqiGMm9NTVRWVJJNo5fGx6BtrRHSkG7vnisoKaJ': 'Hylo (exchange pause)',
  '7VVPGwvWh37LyhL1tVm6pGUzm3S1u6p17H6ttT9ZEFex': 'Project 0 (lending limits)',
  'B8JCgBQFRkvdER8QDDcV6L2UpqJpUzaWUfBCCeQz4PVq': 'Loopscale (operations)',
  'Em11pP3S1ryeXP4vdwXH62vRAfEk4p7eNw3dVgFNoDa3': 'Exponent (hot settings key)',
  'J5t7WyeCoZ4m7FwtnTUkZjKr8Yi67dhKPSQ8S4St9dZk': 'Exponent (cold settings key)',
  '74QKjjvoSrq2cGqFzzQNN8ox3gomYS1mBwcLsbiYaH8j': 'Project 0 (lending settings)',
  '8EamQU8L2ubwC4FHMxf5BfinEkUFknboK7gpPzvshWyo': 'Sanctum (Infinity pool admin)',
  '5JZFPx6Qkg9PAgYMn9wHWirsiEQBfeJuE667MWeRBLPN': 'Orca (pool rewards)',
  '7qipzLR9j1JcvdxE1XJEFgvoyFmgBpgw5hMdHBMPcJtM': 'Drift',
  'E44y4Gm693AFdGXk4zir5D3ivHn7jns9aWkm8c5q1NDQ': 'Drift (interim recovery)',
  '2yMoQqQrtbhq3nQ3wFoQQawWS65qcqUXcwHEYha4rshW': 'Pumpfun + PumpSwap',
  'J2SasfUti5RffbeohWpBDMiGsYGCN11fgyQKTVeREKYE': 'Magic Eden',
  '51smH7pBDKJDgmVnVks3gMWaPQFfmQ5s4Fc223yHcjuH': 'Exponent',
  'ktKWwDt5J8NFMi5jQNRRBDKAhimU5tnrGCcXuYJmxqE': 'Nosana',
  '8Sr4rQJL2aQT3EL97mbrk1T9VMw4pCS2mxMPp2QBzHQq': 'Lulo',
  'AFRN2ECAY1YTbfkXD7yvoc1iaxYdt5BdyyqyPRsrHaK2': 'Stabble',
  '14Ajz35nKp4KUkHaLxucKfwCEKUeXaRCCuDYXqzK5NJm': 'Hylo',
  '2z3t2eBz7VL39Q3vEvaemd5mhT9XLoFofEH2cXvwCJvb': 'Hylo (former 3/4)',
  'C4awuufiuL8DNT5wMDP27HneKKqbgynrsbCa4XYGSuPk': 'Loopscale',
  'BQsDWkL417U4tVE2sDnPks469pKdm6YzFgKH77doiEjF': 'Orca',
  '7FCPipJWVbPbdHymVt1gJYwKciakkJz5GahdQySemvHk': 'Project 0',
  '6hhBGCtmg7tPWUSgp3LG6X2rsmYWAc4tNsA6G4CnfQbM': 'Kamino',
  'AxkJ8oH5aDu4ZRWfsujPtxdb6Vhq4gDehpoReBgrUUSm': 'Jupiter Perps',
  'J3mJ3wz6xkVUk3T8qHnuAYNxsRH3ixHsryYNZAU2vG8P': 'Jupiter Lend',
  'uGLhzjot32i9nNKZKUoCzr7sG8bFAXQRN3uZPTUr7gX': 'Huma Finance',
  'AEb1u8FK8EuXLcPtprCy8s4NkqBNoP5mfbuEEop2dJGf': 'Solstice',
  '93RQfY6VHRkqXBCEhMY5u92bCGp428DTzqZUEA2Hjr9h': 'Switchboard',
  'F1WZezmt2J1dSsXrQWrS2Umn9CYzPPR2eP3sunZrMX29': 'Titan',
  '5AQ3c2nC3Ua5Ms1QP4XpcfaU2Q31C8VhiUJGX3c8zFqp': 'Solayer',
  'Gb33UeQNnQ4XDuobtGq9M6PVKRVfoH77p8d6JXsgqyXF': 'Flash Trade',
  '8YmCRSNu7eCjLkhFB4LgDjjjGzfa37ztMoPhXZymWcCA': 'Wick',
  '2AD4x72wXvjZVxSQPCt77NYZGXNdMbFvtD5F3mcUAtcN': 'Onre Finance',
  '922xY8imV8NC1FXbaR9VFtNZV7RxQiq19gC42fQG5AfR': 'Onre Finance (treasury)',
  '8N3Tvc6B1wEVKVC6iD4s6eyaCNqX2ovj2xze2q3Q9DWH': 'MetaDAO',
  'FXyzyVsmPRuZjbe97tsCpDqPAPPhBny4dr2hemo8XmL1': 'Helium',
  '7szuzpoZzah95BsAu2LQm3bpor5ofiAV4HuinyfFEdse': 'Voltr',
  '5QctVSVmX1wdA9emmQFLQGnVbbiR6zPcDkmX8xEScxGH': 'Voltr (former 3/5)',
  'AJVQRHk9rg25HzE2TompdcjfvQGuZdytPXhU1SgxUxBa': 'Jito (program upgrade)',
  '3JW5VWy76TBT5NBbdyrWU6i3fz8XecDko7viGeFSKw7e': 'Tessera V',
  'DazbcrVYizBrecec7vHJnSrhinc6y3nMWtkPj76hudui': 'LayerZero',
  'HRr5HqBE7XXMTYD7V6MwojkHxYGttwozEx6atAprp7XE': 'SolvBTC',
  'CxnEVpQQcYa628TywzHGXeJ2jdVmbU51rnERat9xunP1': 'GMSOL',
  'Gd31x1kmVyXgtnSaDaeZcCyq7ynWWYTfdLoLej3yE5Wa': 'Ore',
  'BVQn1waSbAD5fd6rJifaKY8yRrXSUCdd6cA9DZfwVDon': 'Carrot',
  '7tmQEKTNAwmkepvfo2zKvZ1KDHD4nEtQ39eZGwxQ1fQv': 'DefiTuna',
  'FHebUVvpfPzfcaWdhwYMP5uHLpRG6zbN8LcExJYAt8Ap': 'deBridge',
  'AApfiPZgV5MoPU691GwhdDhq5sKEMMH1Uh8S4Z9xvP6b': 'Sanctum',
  '7ZyDFzet6sKgZLN4D89JLfo7chu2n7nYdkFt5RCFk8Sf': 'Jupiter Agg',
  'tr8rgazUrZzgdkfc6Q622nVJHMMzh29trdBE2uBHb4u': 'Raydium',
  'EXZY7FPccNuEvgHZMCMpww2Fen8oLWBSJzdgCsX3Djwm': 'Raydium (treasury)',
  '3djJ66VVaG7si2wsh9isspeZX13meHDvwBzuPGCowY4Z': 'Tensor',
  '6x3BDkL2n7VjBWxRD95EsbQi2R2E4zxrvcz1VA6pihnK': 'Phoenix DEX',
  'CoEsykatDegLB7pcMJia79JSriDdi71nPnjgeSfw623k': 'Meteora',
  '7qCHZqcbLm9VYUCLtFmFFSyDsvuZ5GHhypv7b4JRAEUE': 'Parcl',
  'magrsHFQxkkioAy45VWnZnFBBdKVdy2ZiRoRGYT9Wed': 'Marinade',
  '3yqoHFE4nBGchuVH5rJuZMFvsmnaDTuLLdvGPDUEJcbW': 'SPL Stake Pool',
  '5FWrgA6kEPcfJEYAXnw8EYTmQN1VUpDvmY61Jj6vs9sY': 'Perena',
  '7Tn58JpSvBHeB5Mk1JEby3kCPMKTZaN9pUdhTFpKE5sh': 'Perena (vault)',
  'ExUAEwuQ4pmUWc1DLft2suQpFf8f3ShNrSPGkDwjJ2ne': 'Perena (Numeraire)',
  'sr8qjeLq7nrBat1Jr41PE4c5FD5ugA2V6BPQnsoBUdP': 'Perena (Smart Borrow)',
  'CEanjdLLHiYVjDiAUCiSwZtFwQciM3fK8qWbWDGHTVmm': 'Meteora (pool settings)',
  'CnZSXK6gtWVBnLtzyF6Fem4zrfPGAwwfdf28nvw3Au2o': 'Neutral Trade (second bundle program)',
  '6o29zFofTxn8nM5o83JTY12G3cGgFy7mrtM2Cp3GQJXg': 'Manifest',
  'CDFU8tEWsVU2ZMiek57Sgk3Huha2yBNcSHLAts3V3Cbf': 'Manifest (vault)',
  '4jPMPsMRcusQ8zh3TwywyrCPRhE8biKVYUkUdGvxUvoC': 'SolFi',
  'BQoUfnC2UGfzgv9joUhNZ9BoPaXbPifs3WDR7pV5DFXm': 'SolFi (vault)',
  '2D6zmpZbSFBWfV4auCcP4WvpxoJPXLhT5KZpN81srJ84': 'GoonFi',
  'BBvfpKqYovhzEjS4Ch1xZXFdxkaoUiXsujR9kgN1t8iR': 'GoonFi (vault)',
  'H4siPbdsgRDoNHyWb1UsTzNhDRAVNoV5MNKjxtL4chzX': 'JupUSD',
  '31wgH9Czzd3qgquTGxVxtxJuzBd8Fm4xEo8rPX7CNfhM': 'JupUSD (vault)',
  'HWM3LRYyVrBwvpdDQBPsTckDLPZDgtLL5AUTvhrFa4g5': 'Jupiter Offerbook',
  'GpYnS3dPdR4Abj6pf3XbtU2kC8kgN6Lz5y6CuyFt4N79': 'Jupiter Offerbook (vault)',
  '7wC3J1RREEZEcPmcBepj415D8miEZkJbk4NMCk69ED9Y': 'Deriverse',
  '6wdzUdicUXrBKhAJpZtmYVNq1tvopU3i8zVG383Rw24g': 'Deriverse (vault)',
  'DPCdAZRq6mmyTXdTsvk7GjqoEHLt4iosdnD3sTXjojUc': 'PancakeSwap',
  'Em3wKQYD83ph9LmSt6xBZeB9DpozT55AcGa61EYxHRVh': 'PancakeSwap (vault)',
  '2dmbEaXZCwNi3dVfVLpREqJZRLFdQw9LgFs9Nbt7D6uS': 'Archer',
  'Hfj4HDxLqdj4k9FB3eZeURf4sZtu3w9aJMRfctmXR66P': 'Archer (vault)',
  'F8aHkn9zir2Yx2jQbm3QSvRKuibib1WDPKBmPuoXNP8D': 'Streamflow',
  'GoFoFfEDgALWRTw5dSY3VZQSwbFpvBEhDv1sFAWzYpbf': 'Chainlink CCIP',
  'AC55QeQsieDErYdL2QwzksxA13XQTib2XNVV2iYLeHpv': 'Chainlink CCIP (PST limits)',
  'BGia6cEAXaSyT7yQvRWPTc1LmEF9bC7hh2Efo4JC1KN4': 'PancakeSwap (fee settings)',
  'B8QbApqemf987jBEusvtc9vFnpsnDFNm1mQRmZtjv4wV': 'PancakeSwap (fee settings vault)',
  '2rCAC1VKz5YP1jZTHcVfWDhHMs2iEruUaATdeZe5Fjk5': 'Wormhole',
  '5u7o2WGgHckh18opTfPsqKb8E3nhDKcReBrbzUeXg2n7': 'Streamflow (vault)',
  'dPjB4DUfpMLnboHZpnTvgfToG1qjtvDK3CFndJXMeEK': 'Byreal',
  'EmEa9b4yGffixdeFQ9zoyB3V5D9PZAbcE79mfwXb3bhs': 'Byreal (vault)',
  '4FGqsWdoDvjUAM5szUetsiVxgpUJehEqPpAaGRkWMq6E': 'Byreal (pool admin)',
  'HcidMCHfg7M8XQv2YGVQB2XUtXjor65DnK5gMg3eZDa1': 'Exponent (vault and market upgrades)',
  '62zLwJ1xBfsUkhLuBtxgdd8xvhrJ19suDBxviXG95baN': 'Exponent (vault and market upgrades vault)',
  '9RegB59cp5BRSJgzofWbEJWmr8aosnfrZpDeqq67Uq1i': 'Zebec',
  '5V5xqj4KkTawpaC1h1SQ6KYJecB5yb6bvXDggwzNhrbe': 'Zebec (vault)',
  'BBC5gSPh71YB2eUXdCqvkmL6kj6YDkUQJpX997qXUt2Q': 'Drift (vaults program upgrades)',
  'Ad21qwCb3C98M6UNqjGsZgR48549Spp7W1UWETV29cZ9': 'Drift (vaults program upgrades vault)',
  '3NLCQMD7fQ7BB76i64hjLECXLAE4zfxRvQ7eaTDTJ6zZ': 'Project 0 (LIP upgrades)',
  '3HGdGLrnK9DsnHi1mCrUMLGfQHcu6xUrXhMY14GYjqvM': 'Project 0 (LIP upgrades vault)',
  '9CiwEGczicmjioXiPsaJV92j4UXG1qMLYLQTxej4U7tr': 'Project 0 (legacy admin upgrades)',
  'Gy7pgCryzquDBHkpGkJGBRAyLpdmdqkifjLdKMoS1GEE': 'Project 0 (legacy admin upgrades vault)',
  '6fxK7rUdk7mSibRftp6tQmvB6PGqaNrrCh1XKvi2E8Mq': 'Switchboard (oracle v2 upgrades)',
  '2NvGRFswVx3GXxURNSfjbsWY4iP1ufj8LvAKJWGXSm4D': 'Switchboard (oracle v2 upgrades vault)',
  'DyJmzHXGLPFpEJMU9BG91jYQRksvzEqAtnrn65xbfTPj': 'Sanctum (router upgrades)',
  '8VE2uJkoheDbJd9rCyKzfXmiMqAS4o1B3XGshEh86BGk': 'Sanctum (router upgrades vault)',
  '74UAgCwHxTEim6zUf9dMbF339mq65BTxfLedqkEGtDZN': 'Sanctum (swSOL upgrades)',
  'Bj7mTwp1LYnDNfQ2jxDXhcWChBBNXgBF4trLk23wk8ua': 'Sanctum (swSOL upgrades vault)',
  '5zjCt42UnfurAwu2qZhv2z81uhHRVaimbeZsy8AZMq3h': 'Sanctum (swSOL pool admin)',
  '8tDYdype7TPGH7LAdN7w4tGck5WSAER8jwk7uZfxxWNw': 'Sanctum (swSOL pool admin vault)',
  '5rD6j4PWHJLdCuiR8Nc5eyRcuRNS5ZyCBXqTmWV36xHg': 'Jupiter Lend (Ethena and Sentora market upgrades)',
  'A4CcB3kdi3w4fJgAim4sdN8DvadZnN4R4PPbECQqz6j7': 'Jupiter Lend (Ethena and Sentora market upgrades vault)',
  'HYYnVvrgd77kWdu1Mwt9NzuUsfJqW8MxW2o8PLqP9rDV': 'Parcl (token program upgrades)',
  'GKKZmEPuhowYTQcAXBUZtRMn6tXN74t2c51RAvK3aYTL': 'Parcl (token program upgrades vault)',
  'Bwp3EMRE3KfmDnhFEwtZ8hty1EhneKLnMczZAu1MQzry': 'Solayer (sUSD upgrades)',
  '7671j7qpSf9X5KbQDraXReGK8Dxg5xGjr9n913BWhqru': 'Solayer (sUSD upgrades vault)',
  '9AqYCWfPNqtA6HSxgJWwYGdaTxaYQ1xx42wu7suxLYzV': 'Zebec (staking upgrades)',
  '7FrA5oGjX43iTqFRNjSFUhuLH9pK6fM6rDiUKyupUNfz': 'Zebec (staking upgrades vault)',
  'FXeV6LSDEdfoGivsNfaRMLupt6WmkWH9YuZhxomVDvBu': 'Bulk',
  'CUzXE1fSqYVFMh4TnmVBE7q2y3MijrEVsw7zbanyfuAM': 'Bulk (vault)',
  'GA5aPX7hFNaxoi8akdbcFVMCrkdfbYC42q7BERPguTNo': 'Drift (E44y4Gm vault)',
  '8jj7zJgdr5bDndc7evM74FMGwzLPmd4u4QxNzFi1BMai': 'Drift (vault)',
  'G2FCNGgQQ7MYyJvkXw1du86YGR6vXXejuQG9LsjX1kEs': 'Voltr (vault)',
  'GzyhwK4y7EKPEevAMc2TEpgi1Y3znwj14FUzkHmCMiNP': 'Hylo (vault)',
  '3eUEKYy7bPqtZ3KyUvCgpXV55v8TfN4xE85NickX6SUM': 'Carrot (vault)',
  'H92mY1R6CYDPpHjisrE3C7xqfgp7751f2R13aRoT4SbB': 'Titan (vault)',
  'GcYvLKKEWpxQMqFe9HUcDJYMGvXt7kwf8gfBvjnW4wnm': 'Solayer (vault)',
  'FvmhydbpHGQzMUp51GmhB1fwsrkyfmnRsTg7oPwDe25f': 'Onre Finance (vault)',
  '8EP3VommYzMRSdnSn88GnQpxjRwxg6nroTeUNJoqu9b8': 'Jito (AJVQ vault)',
  '4MsgBB5VPoTrUSp5XnfbViV386C1UnsTdifLBw33ZMSJ': 'Jupiter Lend (vault)',
  'GwH3Hiv5mACLX3ufTw1pFsrhSPon5tdw252DBs4Rx4PV': 'Orca (vault)',
  '6qp7veALWas5rxXJRQXUEbffRtDyhB8koxenBpS51SrA': 'GMSOL (main vault)',
  'G9jXsKZ2XXfNEks2dmouKiJJFBWcn8SQHmMkcy3TUVf5': 'Zama (vault)',
  'CivjSDKgTpmkRNL4zYcmv9D9QqPJg6yTxBVxMGcXvMuY': 'Kamino (KFarms vault)',
  'pULUgsYtKvT7qhsL8QJ2oJXYQUeCCdjtfawPnBqEr3U': 'Helium (vault 2)',
  'BsF2mR9brTd7u7wGWrejksQzsdrGFNcddRSYeNpHZixM': 'SolvBTC (vault)',
  'J5K5tWj3nKfxuSkAJ25WTMf4u5EsxJRfUoRKKxgrfFGV': 'Ore (vault)',
  '9ECeczLtFZDYE3NX6G7uNw5BUGjoJAu1kFyEihA5hMaM': 'Ondo Global Markets (vault A)',
  '5JKhn62nyvAE7aRb5zksXiovDEPX6mAcbdxFsJEdVmbw': 'Ondo Global Markets (vault B)',
  '3hiQADryzHeV6gQa8gojLV5EHNAKXdujtTX2u8evVh1Z': 'Berrie Dex / unknown (mixed-program vault)',
  '2ZgW3Y7o9Ws3CCWWUF2TBry5wSVuM4M98s7xD4XWDUda': 'Flash Trade (vault)',
  '87VfCnQ4d7XuZwriJAK7yADmqzrJQBx9FYMqCwdue5kv': 'DefiTuna (vault)',
  '4QMpxbFQpupw6QzteuYnjgnfaP6BGZx4fW3PZTfBzTuY': 'LayerZero (vault)',
  'CvQZZ23qYDWF2RUpxYJ8y9K4skmuvYEEjH7fK58jtipQ': 'Jupiter v6 (upgrade auth)',
  'Er82vnftZhA2YrRZyuGpw1an3Ho585eYCAxNv2U9F2uY': 'Drift (historical Er82vnft)',
  '2LW6PSEjp81xSEttWwXDB6Etb1eKdhYPbFEojYbyhx88': 'Drift (historical 2LW6PS exploited)',
  '61ApQqLoWVfTuzua9c22SWMj78RGv77x6Z2kzcJVGNjP': 'Drift (historical 61ApQqLoW)',
  'GMNVGNk8Kso1cjre4Wx7zx2knP4uKLNVtpfay2FEEaAi': 'Drift (historical GMNVGNk8)',
  '5HzXCm7omo3M7sX5nC4XcAxcTXEC22UHegB1hQiRvbfk': 'Kamino (Farms)',
  '9dUjjx2Vi7GbBtuxN8N71MEFuD6Yn3QTtwLTYYjvZnLr': 'Berrie Dex (program admin)',
  'EfMUASGwCsPBafiPi8rwdZfUJSUt7pxAoxayR39PVpMr': 'Ondo Global Markets (admin)',
  'DK37X6PNtzS4oiJAWgJ364NkUq6us3gf4u7GVRdezqvW': 'Ondo Global Markets (1/8 keeper)',
  '5Sjxeibf9PmN2WG23nhfJVEJ8paPKfpK7pQ9oyfQkrZy': 'DefiTuna (program admin)',
  '7PMRcwPChXuwKA5Z5znNf6avJgW454gGGboV1Yt1xGgq': 'Raydium (program admin V3)',
  '3Eun8CdkJsd5WZC7NdNLUPQCx86cXKtwAK6EFLuWsn5w': 'Meteora (program admin V3)',
  'BRwx9yUrdP9aZMxJGgarLCKcNr3iCn7yj1nDAy4jfUUk': 'Parcl (governance V3)',
};

const PROGRAM_ID_TO_NAME: Record<string, string> = {
  'dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH': 'Drift Protocol V2',
  'vAuLTsyrvSfZRuRB3XgvkPwNGgYSs9YRYymVebLKoxR': 'Drift Vaults',
  'dVoTE1AJqkZVoE1mPbWcqYPmEEvAUBksHY2NiM2UJQe': 'Drift Stake Voter',
  'DraWMeQX9LfzQQSYoeBwHAgM5JcqFkgrX7GbTfjzVMVL': 'Drift Competitions',
  'J1TnP8zvVxbtF5KFp5xRmWuvG9McnhzmBd9XGfCyuxFP': 'Drift JIT Proxy',
  'G6EoTTTgpkNBtVXo96EQp2m6uwwVh2Kt6YidjkmQqoha': 'Drift Oracle Receiver',
  'E7HtfkEMhmn9uwL7EFNydcXBWy5WCYN1vFmKKjipEH1x': 'Drift Merkle Distributor',
  'dammHkt7jmytvbS3nHTxQNEcP59aE57nxwV21YdqEDN': 'Drift V1 (DAMM)',
  'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD': 'Kamino kLend',
  'kvauTFR8qm1dhniz6pYuBZkuene3Hfrs1VQhVRgCNrr': 'Kamino Vaults',
  'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4': 'Jupiter v6',
  'PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu': 'Jupiter Perps Program',
  'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc': 'Orca Whirlpools',
  'MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA': 'Project 0',
  'PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY': 'Phoenix',
  'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo': 'Meteora DLMM',
  'SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf': 'Squads V4',
  'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK': 'Raydium CLMM',
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'Raydium AMM',
  'So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo': 'Save (Solend)',
  '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P': 'Pump AMM',
  'BiSoNHVpsVZW2F7rx2eQ59yQwKxzU5NvBcmKshCSUypi': 'BisonFi Program',
  'credMBJhYFzfn7NxBMdU4aUqFggAjgztaCcv2Fo6fPT': 'Helium Data Credits',
  'hdaoVTCqhfHHo75XdAMxBKdUqvq1i5bF23sisBqVgGR': 'Helium Sub DAOs',
  'hemjuPXBpNvggtaUnN1MwT3wrdhttKEfosTcc2P9Pg8': 'Helium Entity Manager',
  'hvsrNC3NKbcryqDs2DocYHZ9yPKEVzdSjQG6RVtK1s8': 'Helium Voter Stake Registry',
  'propFYxqmVcufMhk5esNMrexq2ogHbbC2kP9PU1qxKs': 'Helium Modular Governance (proposals)',
  'nprx42sXf5rpVnwBWEdRg1d8tuCWsTuVLys1pRWwE6p': 'Helium Modular Governance (proposals v2)',
  'treaf4wWBBty3fHdyBpo35Mz84M8k3heKXmjmi9vFt5': 'Helium Treasury Management',
  'memMa1HG4odAFmUbGWfPwS1WWfK95k99F2YTkGvyxZr': 'Helium Mobile Entity',
  'noEmmgLmQdk6DLiPV8CSwQv3qQDyGEhz9m5A4zhtByv': 'Helium No-Emit',
  '1atrmQs3eq1N2FEYWu6tyTXbCjP4uQwExpjtnhXtS8h': 'Helium IoT Distributor',
  'orgdXvHVLkWgBYerptASkAwkZAE563CJUu717dMNx5f': 'Helium Organisations',
  'porcSnvH9pvcYPmQ65Y8qcZSRxQBiBBQX7UV5nmBegy': 'Helium Price Oracle',
  'hexbnKYoA2GercNNhHUCCfrTRWrHjT6ujKPXTa5NPqJ': 'Helium Hex Boosting',
  'circAbx64bbsscPbQzZAUvuXpHqrCe6fLMzc2uKXz9g': 'Helium Circuit Breaker',
  'fanqeMu3fw8R4LwKNbahPtYXJsyLL6NXyfe2BqzhfB6': 'Helium Fanout',
  'rorcfdX4h9m9swCKgcypaHJ8NGYVANBpmV9EHn3cYrF': 'Helium Rewards Oracle',
  '1azyuavdMyvsivtNxPoz6SucD18eDHeXzFCUPq5XU7w': 'Helium Lazy Distributor',
  'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C': 'Raydium CPMM',
  '5ocnV1qiCgaQR8Jb8xWnVbApfaygJ8tNoZfgPwsgx9kx': 'Sanctum S Controller',
  'sp1V4h2gWorkGhVcazBc22Hfo2f5sd7jcjT4EDPrWFF': 'Sanctum SOL Value Calculator',
  'mare3SCyfZkAndpBRBeonETmkCCB3TJTTrz8ZN2dnhP': 'Sanctum Marinade SOL Calculator',
  'sspUE1vrh7xRoXxGsg7vR1zde2WdGtJRbyK9uRumBDy': 'Sanctum SPL Stake Pool Calculator',
  'f1tUoNEKrDp1oeGn4zxr7bh41eN6VcfHjfrL3ZqQday': 'Sanctum Flat Fee Pricing',
  '1idUSy4MGGKyKhvjSnGZ6Zc7Q4eKQcibym4BkEEw9KR': 'Sanctum LiDo SOL Calculator',
  'wsoGmxQLSvwWpuaidCApxN5kEowLe2HLQLJhCQnj4bE': 'Sanctum wSOL Calculator',
  'prfmVhiQTN5Spgoxa8uZJba35V1s7XXReqbBiqPDWeJ': 'Pyth Governance',
  'pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt': 'Pyth Crosschain',
  'mmm3XBJg5gk8XJxEKBvdgptZz6SgK4tXvn36sodowMc': 'Magic Eden MMM (AMM)',
};

function formatUKTime(date: Date): string {
  return date.toLocaleString('en-GB', { timeZone: 'Europe/London', hour12: false }).replace(',', '');
}

// solgov's mapping of the facts it publishes to the STRIDE Governance controls defined by Asymmetric
// Research for the Solana Foundation (https://stride.asymmetric.re/framework). Vocabulary alignment
// only: solgov states on-chain evidence and assigns no maturity level or score. Control IDs and pillar
// names verified against the framework page on 2026-09-16.
const STRIDE_MAP = {
  source: 'https://stride.asymmetric.re/framework',
  pillar: 'Governance',
  maturityScale: 'STRIDE rates 0 Not implemented, 1 Basic, 2 Mature, 3 Advanced. solgov does not assign these.',
  controls: {
    G1: { name: 'Privileged roles & separation of duties', evidence: ['memberPerms (Proposer / Voter / Executor roles per signer)', 'hasRoleSeparation', 'governanceRoles (purpose-specific multisigs, where disclosed)', '_independence (signer overlap across a team\'s multisigs)', 'configAuthority (who can change the multisig itself)'] },
    G2: { name: 'Upgrade authority', evidence: ['programAuthorities (upgrade authority per program; IMMUTABLE when revoked)', '_verifiedBuilds (otter-verify status where the signer is the upgrade authority)', '_pendingUpgrades (queued Squads proposals that upgrade a program or move its authority)', 'ProgramUpgrade activity events (confirmed by ProgramData deploy slot)'] },
    G3: { name: 'Timelock & delay mechanisms', evidence: ['timeLock (Squads multisig time lock, seconds)', 'SetTimeLock config events (change history)', '_pendingUpgrades.timelockSeconds (delay before a queued change can execute)'] },
    G4: { name: 'Multisig configuration', evidence: ['threshold', 'members / totalMembers', 'activeVoters', 'SignersAdded / SignersRemoved / ThresholdRaised / ThresholdLowered events'] },
    G5: { name: 'Risk parameter controls', evidence: ['ConfigChange activity events', '_oracleConfig (which oracle accounts each market is configured to read)'] },
  },
  otherPillars: {
    'Oracle / external dependencies': ['_oracles', '_oracleConfig', 'blast-radius relationships'],
    'Supply chain / release process': ['_verifiedBuilds', '_tokenTransparency.programs.securityMetadata'],
    'Operational': ['_tokenTransparency.programs.securityTxt', '_tokenTransparency.tokens (Token-2022 extension authorities)'],
  },
  note: 'STRIDE assessments are point-in-time narrative findings published by Asymmetric Research. solgov publishes the continuous on-chain evidence those controls reference. No STRIDE level is asserted for any protocol here.',
};

const CANONICAL_MAP: Record<string, { canonical: string; role: 'primary' | 'treasury' | 'governance' | 'secondary' | 'historical' }> = {
  'Raydium (treasury)':           { canonical: 'Raydium',     role: 'treasury' },
  'Onre Finance (treasury)':      { canonical: 'Onre Finance', role: 'treasury' },
  'Drift (interim recovery)':     { canonical: 'Drift',        role: 'secondary' },
  'Voltr (former 3/5)':           { canonical: 'Voltr',        role: 'secondary' },
  'Hylo (former 3/4)':            { canonical: 'Hylo',         role: 'secondary' },
  'Jito (program upgrade)':       { canonical: 'Jito',         role: 'governance' },
  'deBridge (governance multisig)': { canonical: 'deBridge',   role: 'governance' },
};
function resolveCanonical(name: string): { canonical: string; role: 'primary' | 'treasury' | 'governance' | 'secondary' | 'historical' } {
  if (CANONICAL_MAP[name]) return CANONICAL_MAP[name];
  const m = /^(.*?)\s*\(historical.*\)$/i.exec(name);
  if (m) return { canonical: m[1].trim(), role: 'historical' };
  return { canonical: name, role: 'primary' };
}

const HISTORICAL_NAME_MAP: Record<string, string> = {
  'Marginfi': 'Project 0',
  'Pumpfun': 'Pumpfun + PumpSwap',
  'Huma': 'Huma Finance',
};

type GovernanceModel = 'squads-v4' | 'squads-v3' | 'serum-multisig' | 'goki-smart-wallet' | 'realms-dao' | 'squads-mesh' | 'single-signer' | 'signer-groups' | 'guardian-network' | 'unknown';
const GOVERNANCE_MODEL_MAP: Record<string, GovernanceModel> = {
  'Sanctum': 'squads-v3',
  'Jupiter Agg': 'squads-v3',
  'Raydium': 'squads-v4',
  'Raydium (treasury)': 'squads-v3',
  'LayerZero': 'squads-v3',
  'Tensor': 'squads-v3',
  'Phoenix DEX': 'squads-v3',
  'Meteora': 'squads-v3',
  'Parcl': 'squads-v3',
  'SPL Stake Pool': 'squads-v3',
  'Streamflow': 'squads-v3',
  'Chainlink CCIP': 'signer-groups',
  'Wormhole': 'guardian-network',
  'Marinade': 'serum-multisig',
  'Pyth': 'squads-mesh',
  'Save (Solend)': 'single-signer',
  'BisonFi': 'single-signer',
  'HumidiFi': 'single-signer',
  'Scorch': 'single-signer',
  'ZeroFi': 'single-signer',
  'WhaleStreet': 'single-signer',
  'Photon': 'single-signer',
  'Jito': 'realms-dao',
  'Adrena': 'realms-dao',
};
// The monitor stores `address` only on rows it read as a Squads V4 multisig. A row with neither a map
// entry nor an address is reported as unknown rather than assumed to be V4.
function resolveGovernanceModel(name: string, row: any): GovernanceModel {
  if (GOVERNANCE_MODEL_MAP[name]) return GOVERNANCE_MODEL_MAP[name];
  return row?.address ? 'squads-v4' : 'unknown';
}

function normalizeConfigAuthority(value: unknown): string {
  if (typeof value !== 'string') return 'autonomous';
  const trimmed = value.trim();
  if (!trimmed || trimmed === '11111111111111111111111111111111') return 'autonomous';
  return trimmed;
}

// Timelock seconds as a label: None, N/A (no timelock concept), 10min, 1h, 1h 30min, 3d.
function timelockLabel(sec: number): string {
  if (sec === -1) return 'N/A';
  if (!Number.isFinite(sec) || sec <= 0) return 'None';
  if (sec < 3600) return `${Math.round(sec / 60)}min`;
  if (sec < 48 * 3600) {
    const m = Math.round(sec / 60);
    return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}min` : `${m / 60}h`;
  }
  return `${Math.round(sec / 86400)}d`;
}

// Monitor-state keys that predate the dashboard's protocol names.
const STATE_TO_PROTOCOL_NAME: Record<string, string> = { 'Pumpfun': 'Pumpfun + PumpSwap', 'Huma': 'Huma Finance' };

// Scanner outputs attached to the per-protocol governance responses. Each is optional: when a file is
// missing or unreadable the related fields are null rather than guessed.
function readScannerJson(file: string): any | null {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', file), 'utf-8')); } catch { return null; }
}

// The page needs who holds the key, the name and the two dates.
function publicKeyPrograms(found: any): any | undefined {
  if (!found?.programs) return undefined;
  return {
    readAt: found.readAt, protocols: found.protocols,
    programs: Object.fromEntries(Object.entries<any>(found.programs).map(([id, p]) => [id, { key: p.key, name: p.name, deployedAt: p.deployedAt, lastUsedAt: p.lastUsedAt }])),
  };
}

interface ScannerExtras { deploys: any | null; pending: any | null; activity: any | null }

function loadScannerExtras(): ScannerExtras {
  return { deploys: readScannerJson('program-deploys.json'), pending: readScannerJson('pending-upgrades.json'), activity: readScannerJson('gov-activity.json') };
}

// Squads proposals for this multisig that are open or approved, not executed, and can still execute
// (the scanner checks Squads rules and every buffer, target account and authority the proposal needs).
// null means this multisig was not read, which is different from having nothing queued.
function queuedProposalsFor(stateKey: string, address: string | null | undefined, x: ScannerExtras): any[] | null {
  const rows = executableFor(stateKey, address, x.pending);
  return rows && rows.map((r: any) => ({
      proposalIndex: r.proposalIndex,
      proposal: r.proposalPda,
      status: r.status === 'Approved' ? 'approved' : 'proposed',
      approvals: r.approvals,
      threshold: r.threshold,
      kind: r.kind,
      programId: r.programId ?? null,
      detail: r.detail,
    }));
}

function programDeploysFor(stateKey: string, x: ScannerExtras): { lastUpgrade: any; programs: any[] } | null {
  if (!x.deploys || !x.deploys.programs) return null;
  const name = STATE_TO_PROTOCOL_NAME[stateKey] || stateKey;
  const programs = Object.entries(x.deploys.programs as Record<string, any>)
    .filter(([, p]) => p.protocol === name)
    .map(([id, p]) => ({ programId: id, name: p.name, lastDeployedAt: p.deployedAt ?? null, upgradeAuthority: p.authority ?? null, sizeKB: p.sizeKB ?? null }));
  const latest = x.deploys.protocols?.[name];
  return { lastUpgrade: latest ? { at: latest.lastDeployAt, programId: latest.programId } : null, programs };
}

function governanceActivityFor(stateKey: string, x: ScannerExtras): any | null {
  if (!x.activity || !x.activity.entries) return null;
  const name = STATE_TO_PROTOCOL_NAME[stateKey] || stateKey;
  const hit = Object.entries(x.activity.entries as Record<string, any>).find(([, e]) => e.name === name && e.complete);
  if (!hit) return null;
  const [address, e] = hit;
  return { multisig: address, generatedAt: x.activity.generatedAt, ...e, name: undefined, complete: undefined };
}

const processedSignatures = new Set<string>();
const MAX_DEDUP_SIZE = 10_000;

function addProcessedSig(sig: string) {
  processedSignatures.add(sig);
  if (processedSignatures.size > MAX_DEDUP_SIZE) {
    const first = processedSignatures.values().next().value;
    if (first) processedSignatures.delete(first);
  }
}

import { appendActivity as logActivity, readActivityLog, type ActivityEvent } from './activity-log';

// Earlier rows called one signer's vote an approved or rejected proposal.
const VOTE: Record<string, string> = { Approval: 'A signer approved a proposal', Rejection: 'A signer voted against a proposal', Cancellation: 'A signer voted to cancel a proposal' };
/** The log as anyone may read it, without what solgov keeps as an internal signal. */
const publicEvents = (): ActivityEvent[] => readActivityLog().filter(e => e && (e.type as string) !== 'Watching' && !internalOnly(e))
  .map(e => (VOTE[e.type] && /^Proposal \w+$/.test(e.detail ?? '') ? { ...e, detail: VOTE[e.type] } : e));
// Who holds each key, looked up again every ten minutes because a multisig's settings can change.
let named = { at: 0, find: ((): string | null => null) as ReturnType<typeof keyNames> };
const names = () => { if (Date.now() - named.at > 600_000) named = { at: Date.now(), find: keyNames() }; return named.find; };

type SubEventType = 'ConfigChange' | 'AuthorityChange' | 'ProgramUpgrade' | 'NONCE' | 'VaultTx' | '*';

async function sendTelegram(message: string, severity: keyof typeof TG_THREADS = 'MONITOR') {
  if (!TG_TOKEN) { console.log('[TG]', message); return; }
  try {
    const resp = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TG_CHAT_ID,
        text: splitTelegramHtml(message)[0],
        parse_mode: 'HTML',
        message_thread_id: TG_THREADS[severity],
      }),
    });
    if (!resp.ok) console.error('[TG] Send failed:', resp.status);
  } catch (e: any) {
    console.error('[TG] Error:', e.message);
  }
}

async function fetchMultisigState(address: string): Promise<{ threshold: number; memberCount: number; timeLock: number; configAuthority: string } | null> {
  if (!conn) return null;
  try {
    const ms = await multisig.accounts.Multisig.fromAccountAddress(conn, new PublicKey(address));
    const ca = (ms as any).configAuthority;
    const caStr = ca ? ca.toBase58() : null;
    const configAuthority = (!caStr || caStr === '11111111111111111111111111111111') ? 'autonomous' : caStr;
    return {
      threshold: ms.threshold,
      memberCount: ms.members.length,
      timeLock: ms.timeLock,
      configAuthority,
    };
  } catch (e: any) {
    console.error(`[fetchMultisigState] ${address.slice(0, 12)}...: ${e.message?.slice(0, 60)}`);
    return null;
  }
}

function classifyConfigDiff(
  prev: { threshold: number; memberCount: number; timeLock: number; configAuthority: string } | null,
  now: { threshold: number; memberCount: number; timeLock: number; configAuthority: string }
): { severity: 'CRITICAL' | 'HIGH' | 'MONITOR'; changes: string[] } {
  const changes: string[] = [];
  let severity: 'CRITICAL' | 'HIGH' | 'MONITOR' = 'MONITOR';

  if (!prev) {
    return { severity: 'MONITOR', changes: [`Initial state recorded: ${now.threshold}/${now.memberCount}, timelock=${now.timeLock}s`] };
  }

  const tlLabel = (s: number) => s === 0 ? 'none' : s < 3600 ? `${s}s` : `${Math.round(s / 3600)}h`;

  if (now.threshold < prev.threshold) {
    changes.push(`Threshold: ${prev.threshold} → ${now.threshold}`);
    severity = 'CRITICAL';
  } else if (now.threshold > prev.threshold) {
    changes.push(`Threshold: ${prev.threshold} → ${now.threshold}`);
  }

  if (now.memberCount < prev.memberCount) {
    const removed = prev.memberCount - now.memberCount;
    changes.push(`Signers: ${prev.memberCount} → ${now.memberCount}`);
    if (removed >= 3) severity = 'CRITICAL';
    else if (severity !== 'CRITICAL') severity = 'HIGH';
  } else if (now.memberCount > prev.memberCount) {
    changes.push(`Signers: ${prev.memberCount} → ${now.memberCount}`);
  }

  if (prev.timeLock > 0 && now.timeLock === 0) {
    changes.push(`Timelock: ${tlLabel(prev.timeLock)} → none`);
    severity = 'CRITICAL';
  } else if (now.timeLock > prev.timeLock) {
    changes.push(`Timelock: ${tlLabel(prev.timeLock)} → ${tlLabel(now.timeLock)}`);
  } else if (now.timeLock < prev.timeLock && prev.timeLock > 0) {
    changes.push(`Timelock: ${tlLabel(prev.timeLock)} → ${tlLabel(now.timeLock)}`);
    if (severity !== 'CRITICAL') severity = 'HIGH';
  } else if (prev.timeLock === 0 && now.timeLock > 0) {
    changes.push(`Timelock: none → ${tlLabel(now.timeLock)}`);
  }

  if (prev.configAuthority !== now.configAuthority) {
    if (now.configAuthority && now.configAuthority !== 'autonomous') {
      changes.push(`External admin key on multisig: none → ${now.configAuthority.slice(0, 12)}...`);
      severity = 'CRITICAL';
    } else if (now.configAuthority === 'autonomous') {
      changes.push(`External admin key on multisig: removed`);
    } else {
      console.warn(`[CONFIG_DIFF] configAuthority missing/null on state read, skipping diff alert`);
    }
  }

  if (changes.length === 0) {
    changes.push('Config executed; no diff on tracked fields');
  }

  return { severity, changes };
}

function classifyEvent(type: string, _protocol: string, description: string): { severity: 'CRITICAL' | 'HIGH' | 'MONITOR'; alertMonitor: boolean } {
  const desc = description.toLowerCase();
  const upper = (type || '').toUpperCase();
  const utcHour = new Date().getUTCHours();
  const isOffHours = utcHour < 6 || utcHour >= 22;

  if (upper === 'EXECUTE_CONFIG_TRANSACTION' || upper.includes('SET_AUTHORITY') ||
      desc.includes('threshold') || desc.includes('configauthority')) {
    return { severity: 'CRITICAL', alertMonitor: true };
  }

  if (upper.includes('UPGRADE_PROGRAM') || upper.includes('FINALIZE_PROGRAM')) {
    return { severity: 'HIGH', alertMonitor: true };
  }

  if (upper === 'CREATE_CONFIG_TRANSACTION') {
    return { severity: 'HIGH', alertMonitor: true };
  }

  if (isOffHours && (upper.includes('EXECUTE') || upper.includes('CREATE_VAULT'))) {
    return { severity: 'HIGH', alertMonitor: true };
  }

  if (upper === 'EXECUTE_VAULT_TRANSACTION' || upper === 'EXECUTE_TRANSACTION' ||
      upper.includes('REJECT') || upper.includes('CANCEL')) {
    return { severity: 'MONITOR', alertMonitor: true };
  }

  return { severity: 'MONITOR', alertMonitor: false };
}

async function checkSignerFunding(event: any) {
  const findings = detectNewFunders(event);
  if (findings.length === 0) return;

  for (const f of findings) {
    const protocols = findProtocolsForSigner(f.signer);
    const protocolLabel = protocols.length > 0 ? protocols.join(', ') : 'Unknown protocol';
    const ukTime = formatUKTime(new Date(f.timestamp * 1000));
    const solStr = f.amountSol < 0.01 ? f.amountSol.toFixed(6) : f.amountSol.toFixed(4);

    const repeatTag = f.isRepeatOffender ? ' [REPEAT ACTOR]' : '';
    const logLine = `[SIGNER_FUNDING] NEW FUNDER${repeatTag}: ${f.funder.slice(0, 12)} → ${f.signer.slice(0, 12)} (${protocolLabel}) ${solStr} SOL`;
    console.log(logLine);
    const activityDetail = f.isRepeatOffender
      ? `Repeat cross-protocol funder ${f.funder.slice(0, 12)} sent ${solStr} SOL to signer ${f.signer.slice(0, 8)} (prior hits: ${f.priorProtocolsHit.join(', ')})`
      : `Funder not in tracked history for signer ${f.signer.slice(0, 8)}: ${f.funder.slice(0, 12)} sent ${solStr} SOL`;
    // A funder missing from solgov's recorded history is a heuristic, not an on-chain governance fact,
    // so it goes to the internal risk thread only and is not written to the public activity feed.
    console.log(`[SIGNER_FUNDING] ${activityDetail}`);

    const repeatLine = f.isRepeatOffender
      ? `\nFunder previously seen on: ${f.priorProtocolsHit.join(', ')}`
      : '';
    const headline = f.isRepeatOffender
      ? '🔴 <b>Cross-protocol funder reappearing</b>'
      : '🔴 <b>Unrecognised funder for tracked signer</b>';

    const msg = `${headline}\n\n` +
      `<b>${escapeHtml(protocolLabel)}</b>\n` +
      `Signer: <code>${escapeHtml(f.signer)}</code>\n` +
      `Funder: <code>${escapeHtml(f.funder)}</code>\n` +
      `Amount: ${solStr} SOL (not in this signer's tracked funding history)\n` +
      `📅 ${ukTime}` +
      repeatLine + `\n\n` +
      `<code>${escapeHtml(String(f.signature).slice(0, 24))}...</code>`;
    await sendTelegram(msg, 'CRITICAL');

    persistNewFunder(f.signer, f.funder, f.amountSol, f.timestamp);
  }
}

async function processWebhookEvent(event: any) {
  const sig = typeof event?.signature === 'string' ? event.signature : '';
  if (!sig || processedSignatures.has(sig)) return;
  addProcessedSig(sig);

  try { await checkSignerFunding(event); } catch (e: any) { console.error('[SIGNER_FUNDING] check failed:', e.message); }

  const type = typeof event.type === 'string' ? event.type : 'UNKNOWN';
  const description = typeof event.description === 'string' ? event.description : '';
  const feePayer = event.feePayer || '';
  const timestamp = event.timestamp ? new Date(event.timestamp * 1000).toISOString() : new Date().toISOString();

  let protocol = 'Unknown';
  const involvedAddresses = [feePayer];
  if (event.accountData) {
    for (const ad of event.accountData) {
      if (ad.account) involvedAddresses.push(ad.account);
    }
  }
  if (event.instructions) {
    for (const ix of event.instructions) {
      if (ix.accounts) involvedAddresses.push(...ix.accounts);
    }
  }

  for (const addr of involvedAddresses) {
    if (ADDRESS_TO_PROTOCOL[addr]) {
      protocol = ADDRESS_TO_PROTOCOL[addr];
      break;
    }
  }

  let upgradedProgramId = '';
  let upgradedProgramName = '';
  if (type === 'UPGRADE_PROGRAM_INSTRUCTION' || type === 'FINALIZE_PROGRAM_INSTRUCTION') {
    const logs = Array.isArray(event.logMessages)
      ? event.logMessages
      : Array.isArray(event.meta?.logMessages)
        ? event.meta.logMessages
        : Array.isArray(event.transaction?.meta?.logMessages)
          ? event.transaction.meta.logMessages
          : [];
    for (const line of logs) {
      const m = String(line).match(/Upgraded program ([1-9A-HJ-NP-Za-km-z]{32,44})/);
      if (m) {
        upgradedProgramId = m[1];
        if (PROGRAM_ID_TO_NAME[upgradedProgramId]) {
          upgradedProgramName = PROGRAM_ID_TO_NAME[upgradedProgramId];
          if (protocol === 'Unknown') protocol = upgradedProgramName;
        }
        break;
      }
    }
    if (!upgradedProgramId) {
      for (const addr of involvedAddresses) {
        if (PROGRAM_ID_TO_NAME[addr]) {
          upgradedProgramName = PROGRAM_ID_TO_NAME[addr];
          upgradedProgramId = addr;
          if (protocol === 'Unknown') protocol = upgradedProgramName;
          break;
        }
      }
    }
  }

  const activityType =
    type === 'EXECUTE_TRANSACTION' ? 'VaultTx' :
    type === 'APPROVE_TRANSACTION' ? 'Approval' :
    type === 'CREATE_TRANSACTION' ? 'ProposalCreated' :
    type === 'REJECT_TRANSACTION' ? 'Rejection' :
    type === 'CANCEL_TRANSACTION' ? 'Cancellation' :
    type === 'UPGRADE_PROGRAM_INSTRUCTION' || type === 'FINALIZE_PROGRAM_INSTRUCTION' ? 'ProgramUpgrade' :
    'GovernanceActivity';

  const shortDesc = escapeHtml(description.length > 120 ? description.slice(0, 120) + '...' : description);

  const niceTypeLabel = type === 'UPGRADE_PROGRAM_INSTRUCTION' ? 'Program code updated' : type === 'FINALIZE_PROGRAM_INSTRUCTION' ? 'Program finalised' : stepSay(type) ?? type.replace(/_/g, ' ').toLowerCase();
  const programDetail = upgradedProgramId
    ? ` (program ${upgradedProgramId.slice(0, 12)}...)`
    : '';
  // Program upgrades are logged by the listener after the ProgramData deploy slot confirms them; a
  // second entry from here would double-count upgrade cadence.
  if (activityType !== 'ProgramUpgrade') logActivity(protocol, activityType, `${niceTypeLabel}${programDetail}`);

  let { severity, alertMonitor } = classifyEvent(type, protocol, description);
  let diffChanges: string[] = [];

  if (type === 'EXECUTE_CONFIG_TRANSACTION' && conn) {
    let multisigAddr: string | null = null;
    for (const addr of involvedAddresses) {
      if (ADDRESS_TO_PROTOCOL[addr]) { multisigAddr = addr; break; }
    }
    if (multisigAddr) {
      await new Promise(r => setTimeout(r, 1500));
      const newState = await fetchMultisigState(multisigAddr);
      if (newState) {
        let prevState = null;
        try {
          const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
          const protocolState = state[protocol];
          if (protocolState && protocolState.threshold !== undefined) {
            prevState = {
              threshold: protocolState.threshold,
              memberCount: protocolState.members?.length || 0,
              timeLock: protocolState.timeLock || 0,
              configAuthority: protocolState.configAuthority || 'autonomous',
            };
          }
        } catch (e: any) { console.error('[CONFIG_DIFF] prev state read failed:', e?.message || e); }

        const diff = classifyConfigDiff(prevState, newState);
        severity = diff.severity;
        alertMonitor = true;
        diffChanges = diff.changes;
        console.log(`[CONFIG_DIFF] ${protocol}: ${diff.severity} | ${diff.changes.join(' | ')}`);

      }
    }
  }

  const ukTime = formatUKTime(new Date(timestamp));
  const upgradeInfo = upgradedProgramId ? `\nProgram: <code>${escapeHtml(upgradedProgramId.slice(0, 16))}...</code>` : '';
  const safeProtocol = escapeHtml(alertName(protocol));
  // Config changes on tracked V4 multisigs are alerted publicly and to subscribers by the listener.
  const listenerCoversConfig = type === 'EXECUTE_CONFIG_TRANSACTION';

  console.log(`[WEBHOOK] ${severity} | ${protocol} | ${type} | ${ukTime} | ${sig}`);

  const diffText = diffChanges.length > 0 ? '\n' + diffChanges.join('\n') : '';

  const niceTitle = (
    type === 'UPGRADE_PROGRAM_INSTRUCTION' ? 'Program code updated' :
    type === 'FINALIZE_PROGRAM_INSTRUCTION' ? 'Program finalised' :
    stepSay(type) ?? escapeHtml(type.replace(/_/g, ' ').toLowerCase())
  );

  const isUpgradeEventCoveredByListener =
    type === 'UPGRADE_PROGRAM_INSTRUCTION' || type === 'FINALIZE_PROGRAM_INSTRUCTION';

  const subType: SubEventType | undefined =
    type === 'EXECUTE_CONFIG_TRANSACTION' ? 'ConfigChange' :
    type === 'UPGRADE_PROGRAM_INSTRUCTION' ? 'ProgramUpgrade' :
    type === 'FINALIZE_PROGRAM_INSTRUCTION' ? 'ProgramUpgrade' :
    type === 'EXECUTE_TRANSACTION' || type.includes('VAULT') ? 'VaultTx' :
    undefined;

  const post = notePost({ label: protocol, sub: 'Multisig activity', say: multisigSay(type, niceTitle), at: new Date(timestamp), link: { text: 'Transaction on Solscan', url: `https://solscan.io/tx/${sig}` } });

  if (severity === 'CRITICAL') {
    const msg = `🔴 <b>CRITICAL: ${niceTitle}</b>\n\n<b>${safeProtocol}</b>${upgradeInfo}${diffText || '\n' + shortDesc}\n📅 ${ukTime}\n\n<code>${escapeHtml(sig.slice(0, 20))}...</code>`;
    if (!isUpgradeEventCoveredByListener) {
      await sendTelegram(msg, 'CRITICAL');
    } else {
      console.log(`[WEBHOOK] suppressing duplicate ${type} for ${protocol}; listener handles upgrade events`);
    }
    if (!isUpgradeEventCoveredByListener && !listenerCoversConfig) {
      await sendToFollowers({ protocol, severity: 'CRITICAL', type: subType }, post);
    }
  } else if (severity === 'HIGH') {
    const msg = `🟡 <b>${niceTitle}</b>\n\n<b>${safeProtocol}</b>${upgradeInfo}${diffText || '\n' + shortDesc}\n📅 ${ukTime}`;
    if (!isUpgradeEventCoveredByListener) {
      await sendTelegram(msg, 'HIGH');
    } else {
      console.log(`[WEBHOOK] suppressing duplicate ${type} for ${protocol}; listener handles upgrade events`);
    }
    if (!isUpgradeEventCoveredByListener && !listenerCoversConfig) {
      await sendToFollowers({ protocol, severity: 'HIGH', type: subType }, post);
    }
  } else if (alertMonitor) {
    const msg = diffChanges.length > 0
      ? `📋 <b>${safeProtocol}</b> governance update${diffText}\n${ukTime}`
      : `📋 <b>${safeProtocol}</b> ${niceTitle.toLowerCase()}${upgradeInfo}\n${ukTime}`;
    if (!isUpgradeEventCoveredByListener) {
      await sendTelegram(msg, 'MONITOR');
      if (!listenerCoversConfig) await sendToFollowers({ protocol, severity: 'MONITOR', type: subType }, post);
    }
  }
}

// Helius delivers events to /webhook. Without a configured secret the receiver refuses everything:
// forged events would otherwise reach the risk-team threads, the activity log and the signer registry.
// The token is accepted from the Authorization header (Helius "authHeader") or the ?token= query.
function webhookAuthorised(req: http.IncomingMessage, url: URL): boolean {
  if (!WEBHOOK_SECRET) return false;
  const header = String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '');
  const given = header || url.searchParams.get('token') || '';
  const a = Buffer.from(given, 'utf-8');
  const b = Buffer.from(WEBHOOK_SECRET, 'utf-8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function handleWebhook(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  if (!webhookAuthorised(req, url)) {
    if (!WEBHOOK_SECRET) console.error('[WEBHOOK] rejected: WEBHOOK_SECRET is not set');
    res.writeHead(401);
    res.end(JSON.stringify({ error: 'Unauthorised' }));
    return;
  }

  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 5_000_000) {
      res.writeHead(413);
      res.end(JSON.stringify({ error: 'Payload too large' }));
      return;
    }
  }

  res.writeHead(200);
  res.end(JSON.stringify({ ok: true }));

  try {
    const events = JSON.parse(body);
    if (!Array.isArray(events)) {
      console.error('[WEBHOOK] Payload is not an array');
      return;
    }
    console.log(`[WEBHOOK] Received ${events.length} events`);
    for (const event of events) {
      try {
        await processWebhookEvent(event);
      } catch (e: any) {
        console.error('[WEBHOOK] Event processing error:', e.message);
      }
    }
  } catch (e: any) {
    console.error('[WEBHOOK] JSON parse error:', e.message);
  }
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = parseInt(process.env.SOLGOV_API_RATE_LIMIT_MAX || '60', 10);
const WRITE_RATE_LIMIT_MAX = parseInt(process.env.SOLGOV_API_WRITE_RATE_LIMIT_MAX || '10', 10);
const GLOBAL_RATE_LIMIT_MAX = parseInt(process.env.SOLGOV_API_GLOBAL_RATE_LIMIT_MAX || '6000', 10);
type RateBucket = { count: number; windowStart: number };
const rateBuckets = new Map<string, RateBucket>();
const writeRateBuckets = new Map<string, RateBucket>();
const globalBucket: RateBucket = { count: 0, windowStart: Date.now() };

// Public traffic reaches the API as client -> Vercel rewrite -> Cloudflare -> this process. Vercel sets
// X-Forwarded-For to the real client, so its first entry identifies the user for the per-client buckets.
// A caller that goes to api.solgov.xyz directly can put anything in that header, though, so writes are
// also counted against the address that actually connected to Cloudflare, which cannot be forged.
function clientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function peerIp(req: http.IncomingMessage): string {
  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf.length > 0) return cf.trim();
  return req.socket.remoteAddress || 'unknown';
}

// Enough to count one submitter's entries without keeping their address.
const submitterId = (ip: string) => 'web:' + crypto.createHmac('sha256', WEBHOOK_SECRET || TG_TOKEN).update(ip).digest('hex').slice(0, 16);

// A request from a process on this box: loopback peer and no forwarding headers, so it did not come
// through Vercel or Cloudflare.
function isLocalCall(req: http.IncomingMessage): boolean {
  const a = req.socket.remoteAddress || '';
  const loopback = a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
  return loopback && !req.headers['x-forwarded-for'] && !req.headers['cf-connecting-ip'];
}

const MCP_PORT = parseInt(process.env.SOLGOV_MCP_PORT || '3848', 10);
const MCP_FORWARD_HEADERS = ['content-type', 'accept', 'mcp-protocol-version', 'mcp-session-id', 'last-event-id', 'origin', 'user-agent', 'content-length', 'x-forwarded-for'];

// Streams the request to the MCP process and its answer back unchanged.
function proxyToMcp(req: http.IncomingMessage, res: http.ServerResponse): void {
  const headers: Record<string, string> = {};
  for (const h of MCP_FORWARD_HEADERS) {
    const v = req.headers[h];
    if (typeof v === 'string') headers[h] = v;
  }
  const upstream = http.request({ host: '127.0.0.1', port: MCP_PORT, path: '/api/mcp', method: req.method, headers, timeout: 30_000 }, (up) => {
    const out: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(up.headers)) if (v !== undefined && k !== 'connection' && k !== 'keep-alive') out[k] = v;
    res.writeHead(up.statusCode || 502, out);
    up.pipe(res);
  });
  const unavailable = () => {
    if (res.headersSent) { res.destroy(); return; }
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(502);
    res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'The solgov MCP service is unavailable right now. Try again shortly.' }, id: null }));
  };
  upstream.on('timeout', () => upstream.destroy(new Error('timeout')));
  upstream.on('error', unavailable);
  req.pipe(upstream);
}

// Higher than the per-client write cap because every dashboard user shares Vercel's egress addresses.
const WRITE_PEER_RATE_LIMIT_MAX = parseInt(process.env.SOLGOV_API_WRITE_PEER_RATE_LIMIT_MAX || '30', 10);

function bumpBucket(bucket: RateBucket | undefined, max: number, now: number): { allowed: boolean; remaining: number; resetSec: number; bucket: RateBucket } {
  if (!bucket || now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    const fresh: RateBucket = { count: 1, windowStart: now };
    return { allowed: true, remaining: max - 1, resetSec: Math.ceil(RATE_LIMIT_WINDOW_MS / 1000), bucket: fresh };
  }
  if (bucket.count >= max) {
    const resetSec = Math.ceil((RATE_LIMIT_WINDOW_MS - (now - bucket.windowStart)) / 1000);
    return { allowed: false, remaining: 0, resetSec, bucket };
  }
  bucket.count++;
  const resetSec = Math.ceil((RATE_LIMIT_WINDOW_MS - (now - bucket.windowStart)) / 1000);
  return { allowed: true, remaining: max - bucket.count, resetSec, bucket };
}

function checkRateLimit(ip: string): { allowed: boolean; remaining: number; resetSec: number } {
  const now = Date.now();
  const r = bumpBucket(rateBuckets.get(ip), RATE_LIMIT_MAX, now);
  rateBuckets.set(ip, r.bucket);
  return { allowed: r.allowed, remaining: r.remaining, resetSec: r.resetSec };
}

function checkWriteRateLimit(ip: string, peer: string): { allowed: boolean; remaining: number; resetSec: number } {
  const now = Date.now();
  const p = bumpBucket(writeRateBuckets.get(`peer:${peer}`), WRITE_PEER_RATE_LIMIT_MAX, now);
  writeRateBuckets.set(`peer:${peer}`, p.bucket);
  if (!p.allowed) return { allowed: false, remaining: 0, resetSec: p.resetSec };
  const r = bumpBucket(writeRateBuckets.get(ip), WRITE_RATE_LIMIT_MAX, now);
  writeRateBuckets.set(ip, r.bucket);
  return { allowed: r.allowed, remaining: r.remaining, resetSec: r.resetSec };
}

function checkGlobalRateLimit(): { allowed: boolean; resetSec: number } {
  const now = Date.now();
  if (now - globalBucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    globalBucket.count = 1;
    globalBucket.windowStart = now;
    return { allowed: true, resetSec: Math.ceil(RATE_LIMIT_WINDOW_MS / 1000) };
  }
  if (globalBucket.count >= GLOBAL_RATE_LIMIT_MAX) {
    const resetSec = Math.ceil((RATE_LIMIT_WINDOW_MS - (now - globalBucket.windowStart)) / 1000);
    return { allowed: false, resetSec };
  }
  globalBucket.count++;
  return { allowed: true, resetSec: Math.ceil((RATE_LIMIT_WINDOW_MS - (now - globalBucket.windowStart)) / 1000) };
}

setInterval(() => {
  const cutoff = Date.now() - RATE_LIMIT_WINDOW_MS * 2;
  for (const [ip, b] of rateBuckets) if (b.windowStart < cutoff) rateBuckets.delete(ip);
  for (const [ip, b] of writeRateBuckets) if (b.windowStart < cutoff) writeRateBuckets.delete(ip);
}, RATE_LIMIT_WINDOW_MS).unref();

async function readJsonBody(req: http.IncomingMessage, maxBytes = 8192): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > maxBytes) { req.destroy(); reject(new Error('body too large')); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
  });
}

const VALID_SEVERITIES: WebhookSeverity[] = ['CRITICAL', 'HIGH', 'MONITOR'];

function sanitiseWebhookUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  // Registration-time check; deliveries re-check after DNS resolution (utils/net-guard.ts).
  return checkWebhookUrl(raw);
}

async function handleWebhookSubscribe(req: http.IncomingMessage, res: http.ServerResponse) {
  let body: any;
  try {
    body = await readJsonBody(req);
  } catch (e: any) {
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(400);
    res.end(JSON.stringify({ error: e.message || 'invalid body' }));
    return;
  }
  const rawUrl = body?.url;
  const sanitised = sanitiseWebhookUrl(rawUrl);
  if (!sanitised.ok) {
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(400);
    res.end(JSON.stringify({ error: sanitised.error }));
    return;
  }
  const url = sanitised.url;
  const protocols = Array.isArray(body.protocols) ? body.protocols.filter((s: any) => typeof s === 'string') : undefined;
  const sevsRaw = Array.isArray(body.severities) ? body.severities.filter((s: any) => typeof s === 'string') : undefined;
  const severities = sevsRaw?.map((s: string) => s.toUpperCase() as WebhookSeverity).filter((s: WebhookSeverity) => VALID_SEVERITIES.includes(s));
  const types = Array.isArray(body.types) ? body.types.filter((s: any) => typeof s === 'string') : undefined;
  try {
    const sub = createSubscription({ url, protocols, severities, types });
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(201);
    res.end(JSON.stringify({
      id: sub.id,
      secret: sub.secret,
      url: sub.url,
      protocols: sub.protocols,
      severities: sub.severities,
      types: sub.types,
      createdAt: sub.createdAt,
      verifyHmacAlgorithm: 'sha256',
      verifyHmacHeader: 'X-SolGov-Signature',
      note: 'Store this secret. It is shown once and used to verify HMAC signatures on every delivery.',
    }));
  } catch (e: any) {
    res.setHeader('Content-Type', 'application/json');
    res.writeHead(400);
    res.end(JSON.stringify({ error: e.message || 'subscription failed' }));
  }
}

async function handleWebhookGet(id: string, url: URL, res: http.ServerResponse) {
  const secret = url.searchParams.get('secret') || '';
  const sub = getWebhookSub(id, secret);
  res.setHeader('Content-Type', 'application/json');
  if (!sub) {
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'not found or wrong secret' }));
    return;
  }
  res.writeHead(200);
  res.end(JSON.stringify(publicView(sub)));
}

async function handleWebhookDelete(id: string, url: URL, res: http.ServerResponse) {
  const secret = url.searchParams.get('secret') || '';
  const ok = deleteWebhookSub(id, secret);
  res.setHeader('Content-Type', 'application/json');
  res.writeHead(ok ? 200 : 404);
  res.end(JSON.stringify({ deleted: ok }));
}

function buildOpenApiSpec(host: string): any {
  const proto = host.includes('localhost') ? 'http' : 'https';
  const publicUrl = process.env.SOLGOV_PUBLIC_URL || `${proto}://${host}`;
  return {
    openapi: '3.1.0',
    info: {
      title: 'SolGov Public API',
      version: '1.0.0',
      description: 'Live Solana governance state across 50+ DeFi protocols.\n\n' +
        '**Data freshness**\n' +
        '- Live multisig state (threshold, members, timelock, configAuthority): changes are picked up by a live listener, and a full on-chain read runs every 30 minutes.\n' +
        '- Activity feed (`/alerts/recent`): real-time, append-only as events land on-chain.\n' +
        '- Historical aggregates (`/historical`): refreshed weekly; expect up to 7 days of lag.\n\n' +
        '**Scope**\n' +
        'Coverage is the protocols solgov actively tracks. Protocols outside that set are not represented; absence in the response does not imply absence on chain. The `governanceModel` field on each protocol indicates the underlying governance pattern: `squads-v4`, `squads-v3`, `serum-multisig`, `realms-dao`, `squads-mesh`, `single-signer`, etc. Protocols without a Squads multisig (e.g. single-signer, DAO-governed) return `threshold: 0, totalMembers: 0` because there is no multisig to count; consult `governanceModel` to interpret.\n\n' +
        '**Rate limits**\n' +
        'Reads: 60 requests / minute / IP. Writes (POST/DELETE): 10 requests / minute / IP. Limits surface as `X-RateLimit-*` headers and 429 / 503 responses with `Retry-After`.\n\n' +
        '**Corrections**\n' +
        'Found a discrepancy? DM @Trader_CSK on X.',
      contact: { name: 'SolGov', url: 'https://solgov.xyz' },
    },
    servers: [{ url: publicUrl }],
    paths: {
      '/api/v1/protocols': {
        get: {
          summary: 'List tracked protocols',
          description: 'Sorted list of every protocol solgov currently monitors. Includes derived `canonical` and `role` fields so secondary multisigs (treasury, governance) roll up to the parent protocol.',
          responses: { '200': { description: 'Sorted list of protocol names with canonical mapping' } },
        },
      },
      '/api/v1/governance': {
        get: {
          summary: 'Live governance slice for every tracked protocol',
          description: 'One row per tracked protocol with current threshold, signer count, timelock, configAuthority, pending proposals, threat alerts, last program upgrade and governance model. Refreshed within ~30 minutes. Each row also includes `lastChecked` and `stalenessHours` so freshness is self-reporting. `pendingProposals` counts Squads proposals that are open or approved, not executed, and can still execute (the scanner checks Squads rules and every deploy buffer, target account and authority a proposal needs); null when the scan is unavailable or did not read that multisig, because it covers Squads V4 only. `lastUpgradeAt` is the latest deploy across the protocol\'s programs, read from each program\'s ProgramData.',
          parameters: [{ name: 'protocols', in: 'query', schema: { type: 'string' }, description: 'Comma-separated names to filter (case-insensitive substring match)' }],
          responses: { '200': { description: 'Map of protocol to governance slice' } },
        },
      },
      '/api/v1/governance/{protocol}': {
        get: {
          summary: 'Single-protocol governance slice (with members)',
          description: 'Same shape as `/governance` but for one protocol. Adds the full member list, threat alert detail, program upgrade authorities and `governanceModel`, plus:\n' +
            '- `queuedProposals`: each proposal that can still execute (`status` approved or proposed, approvals/threshold, kind, programId, detail).\n' +
            '- `lastUpgrade` `{ at, programId }` and `programs[]` `{ programId, name, lastDeployedAt, upgradeAuthority, sizeKB }`, read from ProgramData every 30 minutes.\n' +
            '- `activity`: counts read from the headline multisig\'s full on-chain history (refreshed daily): `created`, `totalTxs`, `configChanges`, `configDates`, members added/removed, threshold and timelock changes, `approvedProposals` (proposals executed), `rejectedProposals` (rejected and never executed), `cancelledProposals`, `proposers`/`approvers`/`executors` (distinct signers), `activeVoters90d`, `neverSignedCount`, proposal-to-execution hours and `offHoursConfigChanges` (22:00-06:00 UTC). Keyed to the multisig address it was read from.\n' +
            'Name match is case-insensitive with substring fallback. Fields whose source scan is unavailable are null.',
          parameters: [{ name: 'protocol', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Governance slice' },
            '404': { description: 'Protocol not tracked' },
          },
        },
      },
      '/api/v1/alerts/recent': {
        get: {
          summary: 'Recent governance events feed (real-time)',
          description: 'Append-only event log of every governance change observed across all tracked protocols. Events are produced in real time as on-chain transactions land. Newest first. Capped at 500 entries; rolls over. Each event carries `say`, a plain sentence that says what happened, and `detail`, the recorded values. An `Approval` or `Rejection` is one signer\'s vote, not the outcome of a proposal. A `VaultTx` with the detail `Account data changed` is any step taken on an older multisig, not necessarily a transaction it sent.',
          parameters: [
            { name: 'since', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'ISO 8601. Filter to events with timestamp >= this value.' },
            { name: 'protocol', in: 'query', schema: { type: 'string' }, description: 'Case-insensitive substring match against protocol name.' },
            { name: 'type', in: 'query', schema: { type: 'string' }, description: 'Filter by event type, e.g. `ConfigChange`, `ProgramUpgrade`, `Approval`.' },
            { name: 'limit', in: 'query', schema: { type: 'integer', maximum: 500, default: 50 } },
          ],
          responses: { '200': { description: 'Filtered event list, newest first' } },
        },
      },
      '/api/v1/search': {
        get: {
          summary: 'Resolve a base58 address to protocols',
          description: 'Looks up which tracked protocol a Solana address appears in, as a multisig signer or program upgrade authority. Searches against current live state only; does not search historical signers who have since been removed.',
          parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' }, description: 'Solana base58 pubkey to resolve' }],
          responses: { '200': { description: 'List of protocol/role pairs the address appears in' } },
        },
      },
      '/api/v1/state': {
        get: {
          summary: 'Full monitor state (heavy)',
          description: 'Complete state object: every tracked protocol\'s live multisig data, plus the recent activity log and optional scanner outputs under underscore keys (_daos, _oracles, _oracleConfig, _composability, _independence, _pendingUpgrades, _verifiedBuilds, _tokenTransparency, _adminPath, _adminWatch, _circuitBreakers, _spendingLimits, _exposure, _issuers, _stakePools, _programMoney, _upgradeHoldings, _tokenHolders, _publicCommitsAhead, _govActivity, _programDeploys, _integrity) and `_meta` provenance (generatedAt, stateFileWrittenAt). `_adminWatch` lists the admin keys held inside protocol state accounts, their current holder and the last change seen (written by the listener at start-up and on every change); `_circuitBreakers` is the weekly on-chain read of withdrawal limits and pause switches built into protocol programs, and who can change them (`protocols` keyed by protocol name, with `scannedAt`, `complete` and `failed`); `_spendingLimits.limits` lists the Squads V4 spending limits on tracked multisigs, read every 6 hours; `_exposure.links[user][source]` is the dollar amount that ties one protocol to another, read every 6 hours from the accounts that hold it (`kind` is `held` for one protocol\'s tokens in another\'s vaults, `placed` for a deposit and `behind` for everything staked on another\'s program; `least` marks a minimum and a link that is absent was not measured unless its user is in `read`), and `_exposure.tokens` lists where each protocol\'s own token sits; `_issuers` lists tokens issued from outside Solana with who can create, freeze, take back or pause each one, and what the largest exchanges hold on Solana, read every 6 hours; `_programMoney.programs` is the money inside each program of protocols with more than one upgrade key, keyed by program address and read daily; `_upgradeHoldings.protocols` is what each upgrade multisig holds, `_upgradeHoldings.multisigs` is the same for every multisig solgov watches, separate treasuries included, keyed by address, and `_tokenHolders` the largest holders of each governance token, both read daily; `_govActivity.entries` is keyed by multisig address; `_programDeploys` holds per-program deploy dates and authorities, latest deploy per protocol, and role-multisig configurations. Each protocol\'s `pendingProposals` is the count of proposals that can still execute (see `/governance`). ~150 KB response. Prefer `/governance` or `/governance/{protocol}` for normal use; `/state` is intended for the dashboard and bulk integrations.',
          responses: { '200': { description: 'Complete state object' } },
        },
      },
      '/api/v1/historical': {
        get: {
          summary: 'Scan-derived aggregates (refreshed weekly)',
          deprecated: true,
          description: 'Deprecated: the scan behind this endpoint is no longer run, and some entries describe multisigs that protocols have since replaced. Use the `activity` field of `/governance/{protocol}` (or `_govActivity` in `/state`), which is read from each current multisig\'s full on-chain history and refreshed daily. Kept for existing clients; each entry has its own `lastUpdated` timestamp.',
          responses: { '200': { description: 'Historical aggregates per protocol, with per-entry lastUpdated' } },
        },
      },
      '/api/v1/health': {
        get: {
          summary: 'Freshness of every data surface',
          description: 'Reports each data surface the API serves (live multisig state, integrity scan, activity log, governance activity, program deploys, independence scores, pending upgrades, verified builds, token transparency, oracle reads, DAO risk, admin path, public commits) with its last stamp, age in hours and whether it is stale against the cadence its producer is expected to run on. `status` is `ok` when nothing is stale and `degraded` otherwise; `staleSurfaces` lists the names. Intended for client-side freshness assertions and for catching a stopped cron.',
          responses: { '200': { description: 'Per-surface freshness report' } },
        },
      },
      '/api/v1/stride': {
        get: {
          summary: 'Mapping of solgov fields to STRIDE governance controls',
          description: 'solgov\'s mapping of the on-chain facts it publishes to the STRIDE Governance controls (G1 to G5) in the STRIDE framework published by Asymmetric Research. Vocabulary alignment only: no maturity level or score is asserted for any protocol. Includes the source URL.',
          responses: { '200': { description: 'Control-to-evidence mapping' } },
        },
      },
      '/api/v1/changelog/{protocol}': {
        get: {
          summary: 'Permanent per-protocol change history',
          description: 'Every governance event recorded for one protocol (config changes, signer changes, timelock changes, program upgrades, proposals), newest first. Matches the base protocol name and any program-suffixed variant such as "Raydium (LaunchLab)". Use `?limit=` up to 500. Each event is citable by its timestamp, type and detail, and `say` puts it in a plain sentence. An `Approval` or `Rejection` is one signer\'s vote.',
          parameters: [{ name: 'protocol', in: 'path', required: true, schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 100, maximum: 500 } }],
          responses: { '200': { description: 'Events for the protocol' }, '400': { description: 'Missing protocol' } },
        },
      },
      '/api/v1/cadence': {
        get: {
          summary: 'Program upgrade cadence per protocol',
          description: 'For each protocol: upgrades observed, first and last observed, count in the last 30 days and the mean interval in days. Derived from confirmed ProgramUpgrade events (deploy-slot verified) in the activity log; the same upgrade reported by the real-time listener and the daily digest is counted once. Covers the activity log window (roughly a year), not lifetime totals.',
          responses: { '200': { description: 'Cadence per protocol' } },
        },
      },
      '/api/v1/badge/{protocol}.json': {
        get: {
          summary: 'shields.io endpoint badge',
          description: 'A shields.io endpoint-badge payload stating the protocol\'s current multisig threshold and timelock, e.g. "4/7 multisig, 24h timelock". Colour is always neutral; the badge implies no grade. Embed with https://img.shields.io/endpoint?url=https://solgov.xyz/api/v1/badge/Kamino.json',
          parameters: [{ name: 'protocol', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'shields.io endpoint schema' } },
        },
      },
      '/api/v1/feed.xml': {
        get: {
          summary: 'RSS 2.0 feed of governance events',
          description: 'The last 50 public activity events as RSS, for Telegram, Discord and Farcaster relays. Each item links to the protocol changelog.',
          responses: { '200': { description: 'RSS XML' } },
        },
      },
      '/api/v1/track': {
        get: {
          summary: 'How many Squads V4 multisigs people have asked solgov to track',
          responses: { '200': { description: 'The current count and the cap. Addresses and labels are private and are not listed.' } },
        },
        post: {
          summary: 'Submit any Squads v4 multisig address for live monitoring',
          description: 'Validates on-chain that the address is a Squads v4 multisig before adding. Watching starts within about a minute. Alerts go only to people who track the address in the Telegram bot and to webhooks whose `protocols` list holds the address.',
          requestBody: {
            required: true,
            content: { 'application/json': {
              schema: {
                type: 'object',
                required: ['address'],
                properties: {
                  address: { type: 'string', description: 'Solana base58 pubkey of the Squads v4 multisig account' },
                  label: { type: 'string', description: 'Optional private label, max 40 characters' },
                },
              },
            }},
          },
          responses: {
            '201': { description: 'Added; verification metadata returned' },
            '400': { description: 'Bad address, not on-chain, or not a Squads v4 multisig' },
            '409': { description: 'Tracking cap reached' },
            '503': { description: 'On-chain validation temporarily unavailable' },
          },
        },
      },
      '/api/webhooks': {
        post: {
          summary: 'Subscribe to push delivery',
          description: 'Each event is sent to your URL as a signed POST. If there is no answer within 5 seconds, or the answer is 429 or 5xx, it is sent again after 2 seconds and once more after 8. Repeats carry the same `X-SolGov-Event` header, so you can ignore one you already have.',
          requestBody: {
            required: true,
            content: { 'application/json': {
              schema: {
                type: 'object',
                required: ['url'],
                properties: {
                  url: { type: 'string', format: 'uri' },
                  protocols: { type: 'array', items: { type: 'string' }, description: 'Protocol names, or the address of a multisig submitted to /api/v1/track. Omit for every tracked protocol.' },
                  severities: { type: 'array', items: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MONITOR'] } },
                  types: { type: 'array', items: { type: 'string' } },
                },
              },
            }},
          },
          responses: { '201': { description: 'Subscription created. Response includes the secret used to verify deliveries.' } },
        },
      },
      '/api/webhooks/{id}': {
        get: {
          summary: 'View subscription config',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'secret', in: 'query', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Subscription record' }, '404': { description: 'Not found or wrong secret' } },
        },
        delete: {
          summary: 'Unsubscribe',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'secret', in: 'query', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Deleted' }, '404': { description: 'Not found or wrong secret' } },
        },
      },
    },
  };
}

// Decodes a URL path segment; a malformed escape returns null instead of throwing.
function safeDecode(seg: string): string | null {
  try { return decodeURIComponent(seg); } catch { return null; }
}

process.on('unhandledRejection', (reason: any) => {
  console.error(`[UNHANDLED-REJECTION] ${String(reason?.message || reason).slice(0, 200)}`);
});
process.on('uncaughtException', (err: any) => {
  console.error(`[UNCAUGHT-EXCEPTION] ${String(err?.message || err).slice(0, 200)}`);
});

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((e: any) => {
    console.error(`[API] ${req.method} ${req.url?.slice(0, 120)} failed: ${e?.message?.slice(0, 160)}`);
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(500);
    }
    try { res.end(JSON.stringify({ error: 'Internal error' })); } catch {}
  });
});

async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);

  if (url.pathname.startsWith('/api/v1/')) {
    url.pathname = '/api/' + url.pathname.slice('/api/v1/'.length);
  }

  const isApiPath = url.pathname.startsWith('/api/');
  const isApiGet = isApiPath && req.method === 'GET';
  const isApiWrite = isApiPath && (req.method === 'POST' || req.method === 'DELETE');

  if (isApiPath && req.method !== 'OPTIONS') {
    const global = checkGlobalRateLimit();
    if (!global.allowed) {
      res.setHeader('Retry-After', String(global.resetSec));
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(503);
      res.end(JSON.stringify({ error: 'Service temporarily overloaded', retryAfterSeconds: global.resetSec }));
      return;
    }
  }

  // The solgov MCP connector runs as its own process on this box (pm2 "solgov-mcp"). /api/mcp is passed
  // through before the API's per-client limits: Claude's requests arrive from Anthropic's servers, so many
  // users share one address, and the connector applies limits suited to that itself.
  if (url.pathname === '/api/mcp') {
    proxyToMcp(req, res);
    return;
  }

  // The connector's own reads of this API come from the same box and carry no forwarding headers. They are
  // cached for a minute there, so they skip the per-client limit rather than spending one shared bucket.
  if (isApiGet && !isLocalCall(req)) {
    const ip = clientIp(req);
    const rl = checkRateLimit(ip);
    res.setHeader('X-RateLimit-Limit', String(RATE_LIMIT_MAX));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
    res.setHeader('X-RateLimit-Reset', String(rl.resetSec));
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.resetSec));
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(429);
      res.end(JSON.stringify({ error: 'Too many requests', retryAfterSeconds: rl.resetSec }));
      return;
    }
  } else if (isApiWrite) {
    const ip = clientIp(req);
    const rl = checkWriteRateLimit(ip, peerIp(req));
    res.setHeader('X-RateLimit-Limit', String(WRITE_RATE_LIMIT_MAX));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
    res.setHeader('X-RateLimit-Reset', String(rl.resetSec));
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.resetSec));
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(429);
      res.end(JSON.stringify({ error: 'Too many write requests', retryAfterSeconds: rl.resetSec }));
      return;
    }
  }

  if (url.pathname === '/api/state' && req.method === 'GET') {
    try {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
      raw._activityLog = publicEvents().slice(-500);
      try { const daoPath = path.join(__dirname, '..', 'data', 'dao-risk.json'); if (fs.existsSync(daoPath)) raw._daos = JSON.parse(fs.readFileSync(daoPath, 'utf-8')).daos || []; } catch { /* optional */ }
      try { const oraclePath = path.join(__dirname, '..', 'data', 'oracle-sources.json'); if (fs.existsSync(oraclePath)) raw._oracles = JSON.parse(fs.readFileSync(oraclePath, 'utf-8')).results || []; } catch { /* optional */ }
      try { const compPath = path.join(__dirname, '..', 'data', 'composability.json'); if (fs.existsSync(compPath)) raw._composability = JSON.parse(fs.readFileSync(compPath, 'utf-8')).results || []; } catch { /* optional */ }
      // Optional scanner outputs. Each is produced by its own cron on the VPS and attached when present,
      // so a missing or failed scan degrades to an absent key rather than a broken response.
      const attach = (key: string, file: string) => {
        try { const fp = path.join(__dirname, '..', 'data', file); if (fs.existsSync(fp)) raw[key] = JSON.parse(fs.readFileSync(fp, 'utf-8')); } catch { /* optional */ }
      };
      attach('_independence', 'independence-scores.json');
      attach('_pendingUpgrades', 'pending-upgrades.json');
      attach('_verifiedBuilds', 'verified-builds.json');
      attach('_tokenTransparency', 'token-transparency.json');
      attach('_oracleConfig', 'oracle-config.json');
      attach('_adminPath', 'admin-path.json');
      attach('_adminWatch', 'admin-watch.json');
      attach('_circuitBreakers', 'circuit-breakers.json');
      if (raw._circuitBreakers) delete raw._circuitBreakers.changes; // change log is internal
      attach('_spendingLimits', 'spending-limits.json');
      attach('_govActivity', 'gov-activity.json');
      attach('_exposure', 'exposure.json');
      attach('_signerGroups', 'signer-groups.json');
      attach('_issuers', 'issuers.json');
      attach('_stakePools', 'stake-pools.json');
      attach('_programMoney', 'program-money.json');
      attach('_upgradeHoldings', 'upgrade-holdings.json');
      attach('_tokenHolders', 'token-custody.json');
      if (raw._tokenHolders) delete raw._tokenHolders.known; // names kept for later reads
      // pendingProposals in monitor-state is a recent-activity heuristic; serve the count of proposals
      // that can actually still execute, from the pending-upgrades scan, or null when it is unavailable.
      {
        const extras = { deploys: null, pending: raw._pendingUpgrades ?? null, activity: null };
        for (const k of Object.keys(raw)) {
          if (k.startsWith('_') || !raw[k] || typeof raw[k] !== 'object') continue;
          const q = queuedProposalsFor(k, raw[k].address, extras);
          raw[k].pendingProposals = q ? q.length : null;
        }
      }
      try {
        const pd = path.join(__dirname, '..', 'data', 'program-deploys.json');
        if (fs.existsSync(pd)) { const j = JSON.parse(fs.readFileSync(pd, 'utf-8')); raw._programDeploys = { scannedAt: j.scannedAt, complete: j.complete, programs: j.programs, protocols: j.protocols, multisigs: j.multisigs, keyPrograms: publicKeyPrograms(j.keyPrograms) }; }
      } catch { /* optional */ }
      // Public commits ahead of each verified build. The git facts are attached; the keyword-ranked
      // candidate list is stripped here because a keyword match is not evidence and must not name a
      // team on the public API. Full detail stays in the data file for the risk team.
      try {
        const pf = path.join(__dirname, '..', 'data', 'public-fix-watch.json');
        if (fs.existsSync(pf)) {
          const j = JSON.parse(fs.readFileSync(pf, 'utf-8'));
          raw._publicCommitsAhead = { scannedAt: j.scannedAt, results: (j.results || []).map((r: any) => ({ protocol: r.protocol, program: r.program, programName: r.programName, repo: r.repo, deployedCommit: r.deployedCommit, defaultBranch: r.defaultBranch, aheadCount: r.aheadCount, latestCommitAt: r.commits && r.commits.length ? r.commits[r.commits.length - 1].date : null, ...(r.error ? { error: r.error } : {}) })) };
        }
      } catch { /* optional */ }
      // Provenance for integrators: when this response was assembled and when the state file it is
      // built from was last written. Per-protocol `lastChecked` gives the read time of each entry.
      try { raw._meta = { generatedAt: new Date().toISOString(), stateFileWrittenAt: new Date(fs.statSync(STATE_FILE).mtimeMs).toISOString() }; } catch { /* optional */ }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
      res.writeHead(200);
      res.end(JSON.stringify(currentRows(raw)));
    } catch {
      res.writeHead(500);
      res.end(JSON.stringify({ error: 'State file not found' }));
    }
  } else if (url.pathname === '/api/tvl' && req.method === 'GET') {
    getTvl().then((list) => {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
      res.writeHead(200);
      res.end(JSON.stringify(list));
    }).catch(() => {
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(503);
      res.end(JSON.stringify({ error: 'TVL could not be read from DefiLlama' }));
    });
  } else if (url.pathname === '/api/chain-risk' && req.method === 'GET') {
    // Solana beside EVM chains over twelve months, written once a day.
    const file = path.join(path.dirname(STATE_FILE), 'chain-risk.json');
    res.setHeader('Content-Type', 'application/json');
    if (!fs.existsSync(file)) {
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'The yearly comparison has not been read yet' }));
      return;
    }
    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
    res.writeHead(200);
    res.end(fs.readFileSync(file, 'utf-8'));
  } else if (url.pathname === '/api/historical' && req.method === 'GET') {
    try {
      const raw = fs.existsSync(HISTORICAL_FILE)
        ? JSON.parse(fs.readFileSync(HISTORICAL_FILE, 'utf-8'))
        : {};
      const normalised: Record<string, any> = {};
      for (const [k, v] of Object.entries(raw)) {
        const canon = HISTORICAL_NAME_MAP[k] || k;
        normalised[canon] = v;
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
      res.writeHead(200);
      res.end(JSON.stringify(normalised));
    } catch {
      res.writeHead(500);
      res.end(JSON.stringify({ error: 'Historical state read failed' }));
    }
  } else if (url.pathname === '/api/protocols' && req.method === 'GET') {
    try {
      const state = currentRows(JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')));
      const names = Object.keys(state).filter(k => !k.startsWith('_')).sort();
      const entries = names.map(name => ({ name, ...resolveCanonical(name) }));
      const canonicalCount = entries.filter(e => e.role === 'primary').length;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.writeHead(200);
      res.end(JSON.stringify({
        asOf: new Date().toISOString(),
        count: names.length,
        canonicalCount,
        protocols: names,
        entries,
      }));
    } catch {
      res.writeHead(500);
      res.end(JSON.stringify({ error: 'State file not found' }));
    }
  } else if ((url.pathname === '/api/governance' || url.pathname === '/api/governance/') && req.method === 'GET') {
    try {
      const state = currentRows(JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')));
      const wanted = url.searchParams.get('protocols')?.split(',').map(s => s.trim()).filter(Boolean) || null;
      const all = Object.keys(state)
        .filter(k => !k.startsWith('_'))
        .filter(k => !wanted || wanted.some(w => nameMatches(k, w)))
        .sort();
      const out: Record<string, any> = {};
      const now = Date.now();
      const extras = loadScannerExtras();
      for (const name of all) {
        const p = state[name];
        const lastCheckedIso: string | null = p.lastChecked || null;
        const stalenessHours = lastCheckedIso
          ? Math.round((now - new Date(lastCheckedIso).getTime()) / 3600_000)
          : null;
        const tlSec = p.timeLock ?? 0;
        const tlLabel = timelockLabel(tlSec);
        const queued = queuedProposalsFor(name, p.address, extras);
        const deploys = programDeploysFor(name, extras);
        const memberKeysRaw: string[] = (p.members || []).map((m: any) =>
          typeof m === 'string' ? m : (m.key || m.publicKey || '')
        );
        const memberKeys = Array.from(new Set(memberKeysRaw.filter(Boolean)));
        const { canonical, role } = resolveCanonical(name);
        out[name] = {
          canonical,
          role,
          governanceModel: resolveGovernanceModel(name, p),
          lastChecked: lastCheckedIso,
          stalenessHours,
          multisig: { threshold: p.threshold ?? null, totalMembers: memberKeys.length },
          timelock: { seconds: tlSec, label: tlLabel },
          configAuthority: normalizeConfigAuthority(p.configAuthority),
          openThreatAlerts: (p.threatAlerts || []).length,
          pendingProposals: queued ? queued.length : null,
          lastUpgradeAt: deploys?.lastUpgrade?.at ?? null,
        };
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
      res.writeHead(200);
      res.end(JSON.stringify({ asOf: new Date().toISOString(), count: all.length, protocols: out }));
    } catch (e: any) {
      res.writeHead(500);
      res.end(JSON.stringify({ error: 'Failed to read state', detail: e.message?.slice(0, 100) }));
    }
  } else if (url.pathname === '/api/search' && req.method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) {
      res.writeHead(400);
      res.end(JSON.stringify({ error: 'q parameter required (Solana base58 address)' }));
      return;
    }
    try {
      const state = currentRows(JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')));
      const matches: Array<{ protocol: string; role: string; detail?: string }> = [];
      for (const [name, p] of Object.entries(state as Record<string, any>)) {
        if (name.startsWith('_')) continue;
        if (Array.isArray(p.members)) {
          for (const m of p.members) {
            const key = typeof m === 'string' ? m : (m.key || m.publicKey || '');
            if (key === q) matches.push({ protocol: name, role: 'multisig signer' });
          }
        }
        if (p.programAuthorities) {
          for (const [prog, auth] of Object.entries(p.programAuthorities as Record<string, string>)) {
            if (auth === q) matches.push({ protocol: name, role: 'program upgrade authority', detail: prog });
          }
        }
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
      res.writeHead(200);
      res.end(JSON.stringify({
        asOf: new Date().toISOString(),
        query: q,
        matchCount: matches.length,
        matches,
      }));
    } catch (e: any) {
      res.writeHead(500);
      res.end(JSON.stringify({ error: 'Failed to read state', detail: e.message?.slice(0, 100) }));
    }
  } else if (url.pathname === '/api/track' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, s-maxage=30');
    res.writeHead(200);
    res.end(JSON.stringify({
      asOf: new Date().toISOString(),
      cap: MAX_TRACKED,
      count: listTracked().length,
    }));
  } else if (url.pathname === '/api/track' && req.method === 'POST') {
    let body: any;
    try {
      body = await readJsonBody(req);
    } catch (e: any) {
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(400);
      res.end(JSON.stringify({ error: e.message || 'invalid body' }));
      return;
    }
    const address = typeof body?.address === 'string' ? body.address.trim() : '';
    const label = typeof body?.label === 'string' ? body.label.trim() : undefined;
    if (!address) {
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(400);
      res.end(JSON.stringify({ error: 'address (Solana base58) required' }));
      return;
    }
    if (!conn) {
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(503);
      res.end(JSON.stringify({ error: 'on-chain validation temporarily unavailable' }));
      return;
    }
    if (listTracked().length >= MAX_TRACKED) {
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(409);
      res.end(JSON.stringify({ error: `Tracking cap reached (${MAX_TRACKED}). No new submissions accepted.` }));
      return;
    }
    const verified = await verifySquadsMultisig(conn, address);
    if (!verified.ok) {
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(400);
      res.end(JSON.stringify({ error: verified.error }));
      return;
    }
    const result = addTracked({ address, label, addedBy: submitterId(clientIp(req)), baseline: verified.baseline });
    res.setHeader('Content-Type', 'application/json');
    if (!result.ok) {
      res.writeHead(409);
      res.end(JSON.stringify({ error: result.error }));
      return;
    }
    res.writeHead(201);
    res.end(JSON.stringify({
      ok: true,
      address: result.entry!.address,
      verified: { threshold: verified.threshold, memberCount: verified.memberCount },
      note: 'Watching starts within about a minute. To get its alerts, send /track with this address to the Telegram bot in a private chat, or POST /api/v1/webhooks with this address in "protocols".',
    }));
  } else if (url.pathname === '/api/yieldbay/incidents' && req.method === 'GET') {
    const cached = getCachedIncidents();
    const protoFilter = url.searchParams.get('protocol');
    const statusFilter = url.searchParams.get('status');
    const limitParam = parseInt(url.searchParams.get('limit') || '50', 10);
    const limit = Math.max(1, Math.min(isNaN(limitParam) ? 50 : limitParam, 500));
    let events = cached.events;
    if (protoFilter) {
      events = events.filter(e =>
        nameMatches(e.protocol_name, protoFilter) || nameMatches(e.protocol, protoFilter)
      );
    }
    if (statusFilter) {
      const allowed = statusFilter.split(',').map(s => s.trim().toLowerCase());
      events = events.filter(e => allowed.includes(e.status));
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    res.writeHead(200);
    res.end(JSON.stringify({
      asOf: new Date().toISOString(),
      sourceFetchedAt: cached.fetchedAt || null,
      sourceLastError: cached.lastError || null,
      source: 'https://api.yieldbay.fi',
      sourceLicense: 'classification preserved verbatim, no aggregation, no scoring',
      protocol: protoFilter || null,
      status: statusFilter || null,
      count: Math.min(events.length, limit),
      total: events.length,
      events: events.slice(0, limit),
    }));
  } else if (url.pathname === '/api/yieldbay/summary' && req.method === 'GET') {
    const cached = getCachedSummary();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    res.writeHead(200);
    res.end(JSON.stringify({
      asOf: new Date().toISOString(),
      sourceFetchedAt: cached.fetchedAt || null,
      sourceLastError: cached.lastError || null,
      source: 'https://api.yieldbay.fi',
      summary: cached.summary,
    }));
  } else if (url.pathname === '/api/openapi.json' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, s-maxage=300');
    res.writeHead(200);
    res.end(JSON.stringify(buildOpenApiSpec(req.headers.host || `localhost:${PORT}`)));
  } else if (url.pathname.startsWith('/api/governance/') && req.method === 'GET') {
    const rawName = safeDecode(url.pathname.slice('/api/governance/'.length)) ?? '';
    if (!rawName) {
      res.writeHead(400);
      res.end(JSON.stringify({ error: 'Protocol name required: /api/governance/<name>' }));
      return;
    }
    try {
      const state = currentRows(JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')));
      const candidates = Object.keys(state).filter(k => !k.startsWith('_'));
      const exactKey = candidates.find(k => k.toLowerCase() === rawName.toLowerCase());
      const matchKey = exactKey || candidates.find(k => nameMatches(k, rawName));
      if (!matchKey) {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.writeHead(404);
        res.end(JSON.stringify({
          error: 'Protocol not tracked',
          query: rawName,
          hint: 'GET /api/protocols for the canonical list',
        }));
        return;
      }
      const p = state[matchKey];
      const lastCheckedIso: string | null = p.lastChecked || null;
      const stalenessHours = lastCheckedIso
        ? Math.round((Date.now() - new Date(lastCheckedIso).getTime()) / 3600_000)
        : null;
      const tlSec = p.timeLock ?? 0;
      const tlLabel = timelockLabel(tlSec);
      const memberKeysRaw: string[] = (p.members || []).map((m: any) =>
        typeof m === 'string' ? m : (m.key || m.publicKey || '')
      );
      const memberKeys = Array.from(new Set(memberKeysRaw.filter(Boolean)));
      const extras = loadScannerExtras();
      const queued = queuedProposalsFor(matchKey, p.address, extras);
      const deploys = programDeploysFor(matchKey, extras);
      const threats = (p.threatAlerts || []).map((t: any) => ({
        severity: t.severity,
        category: t.category,
        detail: t.detail,
        signer: t.signer,
        detectedAt: t.detectedAt,
      }));
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.writeHead(200);
      res.end(JSON.stringify({
        asOf: new Date().toISOString(),
        protocol: matchKey,
        governanceModel: resolveGovernanceModel(matchKey, p),
        lastChecked: lastCheckedIso,
        stalenessHours,
        multisig: {
          threshold: p.threshold ?? null,
          totalMembers: memberKeys.length,
          members: memberKeys,
        },
        timelock: { seconds: tlSec, label: tlLabel },
        configAuthority: normalizeConfigAuthority(p.configAuthority),
        openThreatAlerts: threats.length,
        threatAlerts: threats,
        pendingProposals: queued ? queued.length : null,
        queuedProposals: queued,
        programAuthorities: p.programAuthorities || {},
        lastUpgrade: deploys?.lastUpgrade ?? null,
        programs: deploys?.programs ?? null,
        activity: governanceActivityFor(matchKey, extras),
        source: `https://solgov.xyz`,
      }));
    } catch (e: any) {
      res.writeHead(500);
      res.end(JSON.stringify({ error: 'Failed to read state', detail: e.message?.slice(0, 100) }));
    }
  } else if (url.pathname === '/api/alerts/recent' && req.method === 'GET') {
    try {
      let mergedLog: any[] = publicEvents();
      const seen = new Set<string>();
      mergedLog = mergedLog.filter(e => {
        const key = `${e.timestamp || e.date}|${e.protocol}|${e.type}|${e.detail || ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const sinceParam = url.searchParams.get('since');
      const protoParam = url.searchParams.get('protocol');
      const typeParam = url.searchParams.get('type');
      const limitParam = parseInt(url.searchParams.get('limit') || '50', 10);
      const limit = Math.max(1, Math.min(isNaN(limitParam) ? 50 : limitParam, 500));
      let filtered = mergedLog;
      if (sinceParam) {
        const since = sinceParam;
        filtered = filtered.filter(e => (e.timestamp || e.date || '') >= since);
      }
      if (protoParam) {
        filtered = filtered.filter(e => e.protocol && follows(e.protocol, protoParam));
      }
      if (typeParam) {
        const t = typeParam.toLowerCase();
        filtered = filtered.filter(e => (e.type || '').toLowerCase().includes(t));
      }
      filtered.sort((a, b) =>
        (b.timestamp || b.date || '').localeCompare(a.timestamp || a.date || '')
      );
      const events = filtered.slice(0, limit).map(e => ({
        timestamp: e.timestamp || e.date,
        date: e.date,
        protocol: e.protocol,
        type: e.type,
        say: sayEvent(e, names()),
        detail: e.detail,
      }));
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=30');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.writeHead(200);
      res.end(JSON.stringify({
        asOf: new Date().toISOString(),
        since: sinceParam || null,
        protocol: protoParam || null,
        type: typeParam || null,
        limit,
        count: events.length,
        events,
      }));
    } catch (e: any) {
      res.writeHead(500);
      res.end(JSON.stringify({ error: 'Failed to read activity', detail: e.message?.slice(0, 100) }));
    }
  } else if (url.pathname === '/api/stride' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, s-maxage=3600');
    res.writeHead(200);
    res.end(JSON.stringify(STRIDE_MAP));
  } else if (url.pathname.startsWith('/api/changelog/') && req.method === 'GET') {
    // Permanent, linkable per-protocol change history drawn from the activity log, so a partner can
    // cite one URL per change. Matches the base protocol name and any program-suffixed variant.
    const rawName = (safeDecode(url.pathname.slice('/api/changelog/'.length)) ?? '').slice(0, 100);
    const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10) || 100));
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, s-maxage=60');
    if (!rawName) { res.writeHead(400); res.end(JSON.stringify({ error: 'Protocol name required: /api/changelog/<name>' })); return; }
    const events = publicEvents()
      .filter(e => e.protocol && sameProtocol(e.protocol, rawName))
      .sort((a, b) => String(b.timestamp || b.date || '').localeCompare(String(a.timestamp || a.date || '')))
      .slice(0, limit)
      .map(e => ({ date: e.date, timestamp: e.timestamp, protocol: e.protocol, type: e.type, say: sayEvent(e, names()), detail: e.detail, ...(e.multisig ? { multisig: e.multisig } : {}) }));
    res.writeHead(200);
    res.end(JSON.stringify({ protocol: rawName, count: events.length, events }));
  } else if (url.pathname === '/api/cadence' && req.method === 'GET') {
    // Upgrade cadence per protocol from confirmed ProgramUpgrade events. The same upgrade is reported
    // by the listener and by the monitor digest; utils/upgrade-events collapses both onto the hour it
    // happened before counting.
    const byFamily = dedupeUpgradesByFamily(readActivityLog() as any[]);
    const out: Record<string, any> = {};
    for (const [name, keys] of byFamily) out[name] = cadenceFromKeys(keys);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, s-maxage=300');
    res.writeHead(200);
    const log = readActivityLog();
    const coversFrom = log.reduce<string | null>((m, e) => { const t = e?.timestamp || e?.date; return t && (!m || t < m) ? t : m; }, null);
    res.end(JSON.stringify({ generatedAt: new Date().toISOString(), coversFrom, note: 'Counts are upgrades solgov observed in its activity log since coversFrom; not lifetime totals.', protocols: out }));
  } else if (url.pathname.startsWith('/api/badge/') && url.pathname.endsWith('.json') && req.method === 'GET') {
    // shields.io endpoint badge. Neutral colour on purpose: the badge states the configuration and
    // implies no grade. https://shields.io/badges/endpoint-badge
    const rawName = (safeDecode(url.pathname.slice('/api/badge/'.length, -'.json'.length)) ?? '').slice(0, 100);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    let message = 'not tracked';
    let state: any;
    try {
      state = currentRows(readJsonStrict<any>(STATE_FILE, {}));
    } catch {
      // A failed read must not be cached at the edge as "not tracked".
      res.setHeader('Cache-Control', 'no-store');
      res.writeHead(503);
      res.end(JSON.stringify({ schemaVersion: 1, label: 'solgov', message: 'unavailable', color: 'lightgrey', isError: true }));
      return;
    }
    res.setHeader('Cache-Control', 'public, s-maxage=1800');
    // Exact name, case-insensitive. No fuzzy fallback: "jupiter" matching an arbitrary Jupiter product
    // would put the wrong configuration on someone's README.
    const keys = Object.keys(state).filter(k => !k.startsWith('_'));
    const key = keys.find(k => k.toLowerCase() === rawName.toLowerCase()) || resolveExactName(keys, rawName);
    if (key) {
      const p = state[key];
      const tl = typeof p.timeLock === 'number' ? p.timeLock : 0;
      const tlLabel = tl <= 0 ? 'no timelock' : tl < 3600 ? `${Math.round(tl / 60)}min timelock` : tl < 172800 ? `${Math.round(tl / 360) / 10}h timelock` : `${Math.round(tl / 8640) / 10}d timelock`;
      const members = Array.isArray(p.members) ? new Set(p.members).size : 0;
      message = p.threshold && members ? `${p.threshold}/${members} multisig, ${tlLabel}` : 'tracked';
    }
    res.writeHead(200);
    res.end(JSON.stringify({ schemaVersion: 1, label: 'solgov', message, color: 'lightgrey', cacheSeconds: 1800 }));
  } else if (url.pathname === '/api/feed.xml' && req.method === 'GET') {
    // RSS 2.0 of the public activity feed, so Telegram, Discord and Farcaster relays can follow it.
    const esc = (v: any) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const items = publicEvents()
      .sort((a, b) => String(b.timestamp || b.date || '').localeCompare(String(a.timestamp || a.date || '')))
      .slice(0, 50)
      .map(e => {
        const when = e.timestamp || e.date || new Date().toISOString();
        const link = `https://solgov.xyz/api/v1/changelog/${encodeURIComponent((e.protocol || '').replace(/\s*\(.*\)\s*$/, ''))}`;
        return `    <item>\n      <title>${esc(e.protocol)}: ${esc(sayEvent(e, names()))}</title>\n      <description>${esc(sayEvent(e, names()))}</description>\n      <pubDate>${new Date(when).toUTCString()}</pubDate>\n      <guid isPermaLink="false">${esc(`${when}|${e.protocol}|${e.type}`)}</guid>\n      <link>${esc(link)}</link>\n    </item>`;
      }).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n    <title>solgov governance events</title>\n    <link>https://solgov.xyz</link>\n    <description>On-chain governance changes across tracked Solana protocols. Facts only.</description>\n    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>\n${items}\n  </channel>\n</rss>\n`;
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, s-maxage=300');
    res.writeHead(200);
    res.end(xml);
  } else if (url.pathname === '/api/health' && req.method === 'GET') {
    // Age of every data file the API serves, against how often it should be refreshed.
    const dataDir = path.join(__dirname, '..', 'data');
    const now = Date.now();
    const readJson = (f: string): any => { try { return JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf-8')); } catch { return null; } };
    const stampOf = (j: any, keys: string[]): string | null => { for (const k of keys) if (j && typeof j[k] === 'string') return j[k]; return null; };
    const state = readJson('monitor-state.json');
    // The row read longest ago stands for the whole file, so one that stops updating shows as stale.
    const oldest = oldestRead(state ?? {});
    const surfaces: { name: string; file: string; expectedHours: number; stampAt: string | null; oldestEntry?: string }[] = [
      { name: 'monitorState', file: 'monitor-state.json', expectedHours: 3, stampAt: oldest?.at ?? null, ...(oldest ? { oldestEntry: oldest.name } : {}) },
      { name: 'listener', file: 'listener-status.json', expectedHours: 0.5, stampAt: stampOf(readJson('listener-status.json'), ['connectedAt']) },
      { name: 'adminWatch', file: 'admin-watch.json', expectedHours: 14, stampAt: stampOf(readJson('admin-watch.json'), ['generatedAt']) },
      { name: 'integrity', file: 'monitor-state.json#_integrity', expectedHours: 36, stampAt: state?._integrity?.scannedAt || null },
      { name: 'activityLog', file: 'activity-log.jsonl', expectedHours: 48, stampAt: (() => { try { return new Date(fs.statSync(path.join(dataDir, 'activity-log.jsonl')).mtimeMs).toISOString(); } catch { return null; } })() },
      { name: 'govActivity', file: 'gov-activity.json', expectedHours: 36, stampAt: stampOf(readJson('gov-activity.json'), ['generatedAt']) },
      { name: 'programDeploys', file: 'program-deploys.json', expectedHours: 6, stampAt: stampOf(readJson('program-deploys.json'), ['scannedAt']) },
      { name: 'independence', file: 'independence-scores.json', expectedHours: 36, stampAt: stampOf(readJson('independence-scores.json'), ['computedAt']) },
      { name: 'pendingUpgrades', file: 'pending-upgrades.json', expectedHours: 36, stampAt: stampOf(readJson('pending-upgrades.json'), ['scannedAt']) },
      { name: 'verifiedBuilds', file: 'verified-builds.json', expectedHours: 24 * 9, stampAt: stampOf(readJson('verified-builds.json'), ['scannedAt']) },
      { name: 'tokenTransparency', file: 'token-transparency.json', expectedHours: 24 * 9, stampAt: stampOf(readJson('token-transparency.json'), ['scannedAt']) },
      { name: 'oracleSources', file: 'oracle-sources.json', expectedHours: 36, stampAt: stampOf(readJson('oracle-sources.json'), ['scannedAt']) },
      { name: 'oracleConfig', file: 'oracle-config.json', expectedHours: 24 * 9, stampAt: stampOf(readJson('oracle-config.json'), ['scannedAt']) },
      { name: 'daoRisk', file: 'dao-risk.json', expectedHours: 36, stampAt: stampOf(readJson('dao-risk.json'), ['scannedAt', 'computedAt', 'updatedAt']) },
      { name: 'composability', file: 'composability.json', expectedHours: 36, stampAt: stampOf(readJson('composability.json'), ['scannedAt']) },
      { name: 'spendingLimits', file: 'spending-limits.json', expectedHours: 14, stampAt: stampOf(readJson('spending-limits.json'), ['scannedAt']) },
      { name: 'exposure', file: 'exposure.json', expectedHours: 14, stampAt: stampOf(readJson('exposure.json'), ['scannedAt']) },
      { name: 'issuers', file: 'issuers.json', expectedHours: 14, stampAt: stampOf(readJson('issuers.json'), ['scannedAt']) },
      { name: 'stakePools', file: 'stake-pools.json', expectedHours: 14, stampAt: stampOf(readJson('stake-pools.json'), ['scannedAt']) },
      { name: 'programMoney', file: 'program-money.json', expectedHours: 48, stampAt: stampOf(readJson('program-money.json'), ['scannedAt']) },
      { name: 'multisigBalances', file: 'upgrade-holdings.json', expectedHours: 50, stampAt: stampOf(readJson('upgrade-holdings.json'), ['readAt']) },
      { name: 'chainRisk', file: 'chain-risk.json', expectedHours: 50, stampAt: stampOf(readJson('chain-risk.json'), ['scannedAt']) },
      { name: 'tokenHolders', file: 'token-custody.json', expectedHours: 50, stampAt: stampOf(readJson('token-custody.json'), ['asOf']) },
      { name: 'adminPath', file: 'admin-path.json', expectedHours: 24 * 9, stampAt: stampOf(readJson('admin-path.json'), ['scannedAt']) },
      { name: 'circuitBreakers', file: 'circuit-breakers.json', expectedHours: 24 * 9, stampAt: stampOf(readJson('circuit-breakers.json'), ['scannedAt']) },
      { name: 'earlyWatch', file: 'early-watch.json', expectedHours: 1, stampAt: stampOf(readJson('early-watch.json'), ['checkedAt']) },
      { name: 'staleWatch', file: 'stale-watch.json', expectedHours: 1, stampAt: stampOf(readJson('stale-watch.json'), ['checkedAt']) },
      { name: 'publicFixWatch', file: 'public-fix-watch.json', expectedHours: 48, stampAt: stampOf(readJson('public-fix-watch.json'), ['scannedAt']) },
    ];
    const report = surfaces.map(sf => {
      const ageHours = sf.stampAt ? Math.round((now - new Date(sf.stampAt).getTime()) / 3600000) : null;
      // The activity log only grows when something changes, so its age says nothing about whether solgov is working.
      const late = sf.name !== 'activityLog' && ageHours !== null && ageHours > sf.expectedHours;
      return { ...sf, ageHours, present: sf.stampAt !== null, stale: sf.stampAt === null || late };
    });
    const staleSurfaces = report.filter(r => r.stale).map(r => r.name);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    res.writeHead(200);
    res.end(JSON.stringify({
      status: staleSurfaces.length === 0 ? 'ok' : 'degraded',
      generatedAt: new Date().toISOString(),
      staleSurfaces,
      surfaces: report,
    }));
  } else if (url.pathname === '/webhook' && req.method === 'POST') {
    await handleWebhook(req, res);
  } else if (url.pathname === '/api/webhooks' && req.method === 'POST') {
    await handleWebhookSubscribe(req, res);
  } else if (url.pathname.startsWith('/api/webhooks/') && req.method === 'GET') {
    const id = url.pathname.slice('/api/webhooks/'.length);
    await handleWebhookGet(id, url, res);
  } else if (url.pathname.startsWith('/api/webhooks/') && req.method === 'DELETE') {
    const id = url.pathname.slice('/api/webhooks/'.length);
    await handleWebhookDelete(id, url, res);
  } else {
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not found' }));
  }
}

server.listen(PORT, () => {
  console.log(`SolGov API running on port ${PORT}`);
  console.log(`  GET    /api/v1/state                    - current monitor state`);
  console.log(`  GET    /api/v1/historical               - scan-derived aggregates`);
  console.log(`  GET    /api/v1/protocols                - list of tracked protocols`);
  console.log(`  GET    /api/v1/governance               - bulk governance slice (all)`);
  console.log(`  GET    /api/v1/governance/<protocol>    - single-protocol slice`);
  console.log(`  GET    /api/v1/alerts/recent            - recent events feed`);
  console.log(`  GET    /api/v1/search?q=<address>       - resolve address to protocols`);
  console.log(`  GET    /api/v1/openapi.json             - OpenAPI 3.1 spec`);
  console.log(`  GET    /api/v1/health                   - health check`);
  console.log(`  POST   /api/webhooks                    - subscribe to push deliveries`);
  console.log(`  GET    /api/webhooks/<id>?secret=...    - view subscription`);
  console.log(`  DELETE /api/webhooks/<id>?secret=...    - unsubscribe`);
  console.log(`  GET    /api/v1/yieldbay/incidents       - Yieldbay crit+warn feed (cached, attributed)`);
  console.log(`  GET    /api/v1/yieldbay/summary         - Yieldbay per-protocol status (cached)`);
  console.log(`  GET    /api/v1/track                    - list user-tracked multisigs`);
  console.log(`  POST   /api/v1/track                    - submit any Squads v4 multisig for monitoring`);
  console.log(`  POST   /webhook                         - Helius webhook receiver`);
  if (WEBHOOK_SECRET) console.log(`  Webhook auth: token query param required`);
  if (conn) console.log(`  Connection: live multisig state diff enabled`);
  loadSignerWhitelists();
  startYieldbayPoller();
});
