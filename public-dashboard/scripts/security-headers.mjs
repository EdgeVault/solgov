// Adds the security headers to the deployed vercel.json. The content policy lists the hash of each inline
// script in the built pages, so it always matches the build it ships with.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const DIST = new URL('../dist/', import.meta.url);
const read = (file) => readFileSync(new URL(file, DIST), 'utf-8');

// Browsers hash a script after turning its line endings into \n.
export function inlineHashes(html) {
  return [...html.replace(/\r\n?/g, '\n').matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);
}

export function contentPolicy(hashes) {
  return [
    "default-src 'self'",
    ["script-src 'self'", ...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self' https://api.llama.fi",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

if (process.argv[1]?.endsWith('security-headers.mjs')) {
  const config = JSON.parse(read('vercel.json'));
  const hashes = [...new Set(['index.html', 'connector.html', 'connector-privacy.html'].flatMap((f) => inlineHashes(read(f))))];
  config.headers.unshift(
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
      ],
    },
    // The API reference loads its viewer from a CDN with a pinned hash, so it has no content policy.
    { source: '/((?!api-docs).*)', headers: [{ key: 'Content-Security-Policy', value: contentPolicy(hashes) }] },
  );
  writeFileSync(new URL('vercel.json', DIST), JSON.stringify(config, null, 2) + '\n');
  console.log(`security headers added, ${hashes.length} inline scripts allowed`);
}
