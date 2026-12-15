# solgov-mcp

An [MCP](https://modelcontextprotocol.io) server that gives Claude and other AI assistants read access to [solgov.xyz](https://solgov.xyz), the on-chain governance transparency tracker for Solana DeFi.

Ask a question such as "who can upgrade Kamino?", "does Orca have a timelock?" or "which protocols have a circuit breaker?" and the assistant answers from solgov's on-chain reads, with a plain-English explanation of what each setting means. Every result states facts and comparisons with published references such as the Squads 4-of-6 benchmark. Nothing here scores protocols as safe or unsafe or gives financial advice.

No sign-in. No API key. Read-only. Public data.

## Connect in Claude

Add a custom connector with this URL:

```
https://solgov.xyz/api/mcp
```

In Claude: Settings, Connectors, Add custom connector, paste the URL, then enable it in a chat.

Any MCP client that supports remote servers over Streamable HTTP can use the same URL.

## Run it locally

For desktop and IDE clients that start a local server:

```
git clone https://github.com/EdgeVault/solgov
cd solgov/solgov-mcp
npm install
npm run build
```

Then point the client at the built file. Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "solgov": {
      "command": "node",
      "args": ["/absolute/path/to/solgov/solgov-mcp/dist/index.cjs"]
    }
  }
}
```

`SOLGOV_API_BASE` and `SOLGOV_SITE_BASE` change where data is read from (both default to `https://solgov.xyz`).

## Tools

| Tool | What it returns |
|---|---|
| `solgov_protocol_summary` | Everything solgov shows for one protocol, with a plain-English line for each point: who controls upgrades, signers and the Squads benchmark comparison, timelock, role separation, last upgrade, pending changes, circuit breaker, admin keys, insurance, recorded exploits, documentation notes and when the on-chain data was read. Accepts former names such as "marginfi" or "Solend". |
| `solgov_list_protocols` | Every tracked protocol with its headline figures. |
| `solgov_circuit_breakers` | Outflow limits and pause switches for one or all protocols, with the keys that can change them. |
| `solgov_exploit_history` | Recorded exploits with amount, category, recovery and source link. Solana by default; other chains available. |
| `solgov_explain_terms` | Definitions of the terms solgov uses. |
| `solgov_get_governance` | The raw live governance record for one protocol: addresses and values. |
| `solgov_recent_events` | Recent governance events across all protocols. |
| `solgov_changelog` | Recorded change history for one protocol. |
| `solgov_pending_upgrades` | Approved or proposed Squads changes not yet executed, visible before they land. |
| `solgov_signer_independence` | How distinct a team's multisig signer sets are. |
| `solgov_verified_builds` | Verified-build status per program from the OtterSec verify registry. |
| `solgov_upgrade_cadence` | Upgrades observed per protocol. |
| `solgov_health` | Freshness of every data surface. |
| `solgov_stride_mapping` | How solgov fields map to the STRIDE Governance controls (G1 to G5). |

Every tool is read-only.

## Data provenance

Live on-chain state comes from the public API at `https://solgov.xyz/api/v1/` (OpenAPI at `/api/v1/openapi.json`). The curated entries the dashboard is built from (protocol notes, insurance, circuit breakers, exploit lists) are published with each dashboard build at `https://solgov.xyz/data/solgov-static.json`. The server merges the two with the same code the dashboard uses, so figures match the solgov.xyz table. Each result says when the on-chain data was read.

## Development

```
npm run typecheck   # type-check, including the shared dashboard modules
npm run build       # bundle dist/index.cjs (local) and dist/solgov-mcp-http.cjs (remote)
npm run selftest    # start the remote server on a spare port and call every tool
```

The remote server is stateless: one POST per request with a JSON response, no session.

## Licence

MIT.
