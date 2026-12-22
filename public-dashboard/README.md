# public-dashboard

The website at [solgov.xyz](https://solgov.xyz), built with React and Vite.

```bash
npm install
npm run dev     # fetches a fresh snapshot from the public API, then starts the site
npm run build
npm test
```

## Layout

```
src/next/          pages and components
src/hooks/         live data from the solgov API, DefiLlama and Yieldbay
src/data/          hand-written protocol entries, exploit lists and bundled snapshots
src/lib/           small shared helpers
scripts/           snapshot, logo and static data scripts
```

`src/data/protocols.ts` holds one entry for each protocol. The site starts from a snapshot taken when it was built and then replaces it with the live settings.
