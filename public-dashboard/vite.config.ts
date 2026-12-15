import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { PROTOCOLS } from './src/data/protocols'
import { CIRCUIT_BREAKERS } from './src/data/circuit-breakers'
import { DISPLAY_NAMES } from './src/data/displayNames'

// Publishes the curated data the dashboard is built from at /data/solgov-static.json, so the solgov MCP
// server (solgov-mcp) reads the same protocol entries, circuit breakers and exploit lists as the site and
// picks up every change on the next deploy.
function solgovStaticData(): Plugin {
  const hacks = (file: string) => JSON.parse(readFileSync(new URL(`./src/data/${file}`, import.meta.url), 'utf-8'))
  return {
    name: 'solgov-static-data',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'data/solgov-static.json',
        source: JSON.stringify({
          generatedAt: new Date().toISOString(),
          protocols: PROTOCOLS,
          displayNames: DISPLAY_NAMES,
          circuitBreakers: CIRCUIT_BREAKERS,
          hacks: {
            solana: hacks('solana-hacks.json'),
            evm: hacks('evm-hacks.json'),
            other: hacks('other-chain-hacks.json'),
          },
        }),
      })
    },
  }
}

// Mirrors the Vercel rewrite in vercel.json so local dev hits the same
// /api/* paths the production frontend uses.
export default defineConfig({
  plugins: [react(), tailwindcss(), solgovStaticData()],
  server: {
    proxy: {
      '/api': {
        target: 'https://api.solgov.xyz',
        changeOrigin: true,
      },
    },
  },
})
