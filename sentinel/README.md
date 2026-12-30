# sentinel

The backend for [solgov.xyz](https://solgov.xyz). It reads multisig settings, upgrade keys and admin keys from Solana, keeps them in JSON files under `data/`, serves them over HTTP and sends alerts to Telegram.

## Setup

```bash
npm install
cp .env.example .env   # HELIUS_API_KEY and HELIUS_RPC_URL are required, the rest are optional
```

## Processes

| Command | What it does |
|---|---|
| `npm run listener` | Watches every tracked account over WebSocket and reports a change as it happens |
| `npm run monitor -- config` | Reads every protocol's settings once, meant for a schedule (`tier1` and `full` read more) |
| `npm run api` | Serves the public API |
| `npm run bot` | Runs the Telegram bot |

## Scheduled scripts

| Script | What it writes |
|---|---|
| `src/gov-activity.ts` | Proposals, signers and settings changes for each multisig |
| `src/program-deploys.ts` | The last upgrade of each program |
| `src/scan-upgrade-holdings.ts` | What each upgrade multisig holds |
| `src/oracle-scan.ts`, `src/composability-scan.ts` | Price sources and program links, run by the monitor |

The API also serves a few optional files made by jobs that aren't in this repo, such as pending upgrades and verified builds, and those fields are empty when the files are missing.

## Checks

```bash
npm run typecheck
npm test
npm run audit:static   # compares protocols.ts with the chain and only reads
```

## Layout

```
src/solgov-*.ts    the four processes above
src/detectors/     decide whether an account change is worth reporting
src/realms.ts      DAOs that use SPL Governance
src/closer-look.ts extra checks on critical alerts, by fixed rules
src/utils/         shared helpers
data/              tracked programs and admin accounts, plus the files the scanners write
```
