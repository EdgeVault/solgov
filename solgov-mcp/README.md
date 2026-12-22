# solgov-mcp

An [MCP](https://modelcontextprotocol.io) server that lets Claude, ChatGPT, Cursor and other AI apps read [solgov.xyz](https://solgov.xyz). You can ask things like "who can upgrade Kamino?" or "does Orca have a timelock?" and get an answer from what solgov read on-chain.

It only reads public data and needs no sign-in or key. It states facts and doesn't rate protocols or give financial advice.

## Connect

solgov is in the Claude connector directory. For any other app that takes remote MCP servers, add this URL:

```
https://solgov.xyz/api/mcp
```

The [setup page](https://solgov.xyz/connector) has the steps for each app.

## Tools

| Tool | What it returns |
|---|---|
| `solgov_protocol_summary` | Everything solgov shows for one protocol in plain English |
| `solgov_get_governance` | The live record for one protocol with addresses and values |
| `solgov_list_protocols` | Every protocol with its main figures |
| `solgov_security_guides` | How a protocol compares with the Squads, STRIDE and SEAL guides |
| `solgov_stride_mapping` | How solgov's fields line up with the STRIDE governance controls |
| `solgov_circuit_breakers` | Outflow limits and pause switches, and who can change them |
| `solgov_pending_upgrades` | Proposed or approved changes that haven't run yet |
| `solgov_money_at_risk` | What an exploit at one protocol would reach and how much money is tied to it at each step |
| `solgov_recent_events` | Recent changes across every protocol |
| `solgov_changelog` | The change history of one protocol |
| `solgov_upgrade_cadence` | How often each protocol updates its code |
| `solgov_verified_builds` | Which programs have a verified build |
| `solgov_signer_independence` | How many different wallets sign across a team's multisigs |
| `solgov_exploit_history` | Recorded exploits with the amount, cause, recovery and source |
| `solgov_explain_terms` | What the terms mean |
| `solgov_health` | How fresh each part of the data is |

## Run it locally

```bash
npm install
npm run build
```

Then point your app at the built file, for example in `claude_desktop_config.json`:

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

## Checks

```bash
npm run typecheck
npm run selftest   # starts the remote server and calls every tool
```

Live settings come from the [public API](https://solgov.xyz/api-docs.html), and notes, insurance and exploit lists come from the file published with each website build. `SOLGOV_API_BASE` and `SOLGOV_SITE_BASE` change where they are read from.
