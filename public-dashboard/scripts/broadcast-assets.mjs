// Names, page addresses and round logos for the picture cards the Telegram channel posts, taken from the
// site's own code so both always match. After adding a protocol run this in public-dashboard, followed by
// python scripts/broadcast-assets.py for the pictures and fonts.
import fs from 'node:fs'
import { createServer } from 'vite'

const OUT = '../sentinel/data/broadcast'
fs.mkdirSync(OUT, { recursive: true })
const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' })
const load = (f) => vite.ssrLoadModule(f)
const [{ PROTOCOLS }, { displayName }, { logoSrc }, model] = await Promise.all(['/src/data/protocols.ts', '/src/data/displayNames.ts', '/src/lib/logos.ts', '/src/next/model.ts'].map(load))
const realms = fs.readFileSync('../sentinel/src/realms.ts', 'utf8')
const REALMS_DAOS = [...realms.slice(realms.indexOf('REALMS_DAOS')).split('];')[0].matchAll(/name: '([^']+)'/g)].map((m) => m[1])
const out = {}
const logoOf = (name) => {
  const f = logoSrc(name)?.replace('/logos/', '').replace(/\.\w+$/, '') ?? null
  return f && fs.existsSync(`public/logos/r/${f}.webp`) ? f : null
}
for (const p of PROTOCOLS) out[p.name] = { name: displayName(p.name).replace(/\s*\(formerly [^)]*\)\s*$/, ''), slug: model.slugOf(p.name), logo: logoOf(p.name) }
for (const name of REALMS_DAOS) out[name] ??= { name, slug: null, logo: logoOf(name) }
fs.writeFileSync(`${OUT}/names.json`, JSON.stringify(out, null, 1) + '\n')
console.log(Object.keys(out).length, 'names, without a logo:', Object.keys(out).filter((k) => !out[k].logo).join(', ') || 'none')
await vite.close()
