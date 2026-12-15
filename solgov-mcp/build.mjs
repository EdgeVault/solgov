// Bundles each entry into one self-contained file (dependencies and the shared dashboard modules
// included), so the VPS needs only `node` to run it.
import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  jsx: 'automatic',
  legalComments: 'none',
  logLevel: 'info',
};

await build({ ...common, entryPoints: ['src/index.ts'], outfile: 'dist/index.cjs', banner: { js: '#!/usr/bin/env node' } });
await build({ ...common, entryPoints: ['src/http.ts'], outfile: 'dist/solgov-mcp-http.cjs' });
