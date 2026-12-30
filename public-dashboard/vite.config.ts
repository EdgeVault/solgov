import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { PROTOCOLS } from './src/data/protocols'
import { CIRCUIT_BREAKERS } from './src/data/circuit-breakers'
import { DISPLAY_NAMES } from './src/data/displayNames'
import { FACTS, FACTS_READ } from './src/data/facts'
import { OUTSIDE } from './src/data/issuers'
import { SETTINGS_KEY_NOTES } from './src/data/settings-keys'
import { POOL_NAMES } from './src/data/stake-pools'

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
          facts: FACTS,
          factsRead: FACTS_READ,
          outside: OUTSIDE,
          stakePools: POOL_NAMES,
          settingsKeyNotes: SETTINGS_KEY_NOTES,
          hacks: {
            solana: hacks('solana-hacks.json'),
            evm: hacks('evm-hacks.json'),
            other: hacks('other-chain-hacks.json'),
            companies: hacks('company-hacks.json'),
          },
        }),
      })
    },
  }
}

// Changes when any round logo is redrawn, so a saved copy is never out of date.
function logoStamp(): string {
  const dir = new URL('./public/logos/r/', import.meta.url), h = createHash('sha256')
  for (const f of readdirSync(dir).sort()) h.update(f).update(readFileSync(new URL(f, dir)))
  return h.digest('hex').slice(0, 8)
}

// The main view's code, styles and first fonts are asked for with the page itself. Without this the browser
// only learns of them after the first script has arrived and run.
function earlyFiles(): Plugin {
  return {
    name: 'solgov-early-files',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const chunks = Object.values(ctx.bundle ?? {}).filter((c) => c.type === 'chunk')
        const main = chunks.find((c) => c.facadeModuleId?.replace(/\\/g, '/').endsWith('/src/next/NextEntry.tsx'))
        if (!main) throw new Error('the main view was not found in the build')
        const js = new Set<string>()
        const walk = (f: string) => {
          const c = chunks.find((x) => x.fileName === f)
          if (!c || js.has(f)) return
          js.add(f)
          c.imports.forEach(walk)
        }
        walk(main.fileName)
        const css = [...js].flatMap((f) => [...(chunks.find((c) => c.fileName === f)?.viteMetadata?.importedCss ?? [])])
        const fonts = Object.keys(ctx.bundle ?? {}).filter((f) => /(newsreader-latin-opsz-normal|ibm-plex-sans-latin-wght-normal)-[^/]*\.woff2$/.test(f))
        const list = [...[...js].map((f) => [f, 'modulepreload']), ...css.map((f) => [f, 'style']), ...fonts.map((f) => [f, 'font'])]
        return [{
          tag: 'script',
          injectTo: 'head',
          children: `${JSON.stringify(list)}.forEach(function(f){var l=document.createElement('link');l.href='/'+f[0];if(f[1]==='modulepreload')l.rel=f[1];else{l.rel='preload';l.as=f[1];if(f[1]==='font'){l.type='font/woff2'}}l.crossOrigin='';document.head.appendChild(l)})`,
        }]
      },
    },
  }
}

// Mirrors the Vercel rewrite in vercel.json so local dev hits the same
// /api/* paths the production frontend uses.
export default defineConfig({
  plugins: [react(), solgovStaticData(), earlyFiles()],
  define: { __LOGOS__: JSON.stringify(logoStamp()) },
  server: {
    proxy: {
      '/api': {
        target: 'https://api.solgov.xyz',
        changeOrigin: true,
      },
    },
  },
})
