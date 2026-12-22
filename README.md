# solgov

[solgov.xyz](https://solgov.xyz) shows how Solana DeFi protocols manage their security, meaning who can change the code, how many people must approve and how long a change waits before it takes effect. The settings are read from the chain, and anything that isn't comes with a link to its source.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/home-light.png">
  <img alt="The solgov home page with the latest activity and a drawing of how a change reaches Kamino" src="docs/home-dark.png">
</picture>

The map shows who relies on who and adds up the TVL in range if a problem at one protocol reached everything that uses it. That total is the worst case, so what is really exposed would usually be lower. Where the money can be read on-chain it shows the amount too, and a play button runs through what an exploit at one protocol would reach. The [money page](https://solgov.xyz/charts/money) shows how much of each protocol sits inside another and what the team multisigs hold.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/map-light.png">
  <img alt="The map centred on Kamino with every protocol that relies on it and the worst case by TVL" src="docs/map-dark.png">
</picture>

## Use it

| | |
|---|---|
| Website | [solgov.xyz](https://solgov.xyz) |
| API | [solgov.xyz/api-docs.html](https://solgov.xyz/api-docs.html), free with no key |
| AI assistants | In the Claude connector directory, or add `https://solgov.xyz/api/mcp` to any app that takes MCP servers ([setup](solgov-mcp/README.md)) |
| Telegram alerts | [t.me/SolGovActivity](https://t.me/SolGovActivity) |
| Telegram bot | [@SolGov_bot](https://t.me/SolGov_bot) |
| GitHub Action | [solgov-check](solgov-check/README.md) fails your build when your live setup stops matching the one you committed |

## What's in this repo

```
public-dashboard/   the website (React and Vite)
sentinel/           the backend that reads the chain, serves the API and sends alerts (Node)
solgov-mcp/         the MCP server
solgov-check/       the GitHub Action
```

```mermaid
flowchart LR
    A[Solana RPC] --> B[listener<br/>live changes]
    A --> C[monitor<br/>scheduled scans]
    B --> D[(state files)]
    C --> D
    D --> E[API]
    B --> F[Telegram]
    C --> F
    E --> G[website]
    E --> H[MCP server]
```

## Run it

Everything needs Node 20.19 or newer. The website reads the public API, so it runs without any keys.

```bash
cd public-dashboard
npm install
npm run dev
```

The backend needs an RPC key, and its [README](sentinel/README.md) covers the rest.

```bash
cd sentinel
npm install
cp .env.example .env
npm run listener
```

## Where the data comes from

- Multisig settings, timelocks, upgrade keys, admin keys and proposals are read from the chain.
- TVL comes from DefiLlama and vault health comes from Yieldbay.
- Notes, audits and links to team docs are written by hand in [`protocols.ts`](public-dashboard/src/data/protocols.ts).

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to suggest a protocol or correct a fact. Security issues in solgov itself go through [SECURITY.md](SECURITY.md), and [disclosures.md](disclosures.md) explains how observations about protocols are handled.

Built by [@Trader_CSK](https://x.com/Trader_CSK) and released under the [MIT licence](LICENSE).
