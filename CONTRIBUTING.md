# Contributing

## Suggest a protocol

DM [@Trader_CSK](https://x.com/Trader_CSK) on X with the protocol's name and its docs or a program ID. Its setup is checked on-chain before it is added to [`protocols.ts`](public-dashboard/src/data/protocols.ts).

## Correct a fact

Open an issue, or send a DM if you are from the team, with the multisig address or program ID that shows it. Corrections are made within 24 hours once they are verified.

## Change the code

Small fixes are welcome as a pull request, and for anything bigger please open an issue first. Before you send it, run the checks in the folder you changed:

```bash
npm test             # sentinel and public-dashboard
npm run typecheck    # sentinel and solgov-mcp
npm run build        # public-dashboard and solgov-mcp
```

## Report a security issue

Please don't open a public issue and follow [SECURITY.md](SECURITY.md) instead.
