// Draws the picture card for a channel post as SVG and turns it into a PNG. The fonts, colours and logos
// are the site's own (data/broadcast, made by public-dashboard/scripts/broadcast-assets.mjs).

import * as fs from 'fs';
import * as path from 'path';
import { escapeHtml } from './telegram-html';
import type { Card, Tile } from './broadcast-text';

const DIR = path.join(__dirname, '..', '..', 'data', 'broadcast');
const C = { ground: '#12161c', box: '#1a1e26', rule: '#333c47', edge: '#6c7683', ink: '#e6e9ec', ink2: '#c3c8ce', muted: '#a3a9af', blue: '#8fbcf0' };
const W = 1200, H = 630, PAD = 64;

const text = (x: number, y: number, size: number, s: string, o: { font?: 'serif' | 'sans' | 'bold'; fill?: string; anchor?: string } = {}) =>
  `<text x="${x}" y="${y}" font-family="${{ serif: 'Card Serif', sans: 'Card Sans', bold: 'Card Sans Bold' }[o.font ?? 'sans']}" font-size="${size}" fill="${o.fill ?? C.ink}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}>${escapeHtml(s)}</text>`;

const logoData = new Map<string, string | null>();
function logo(name: string, x: number, y: number, size: number): string {
  if (!logoData.has(name)) {
    let d: string | null = null;
    try { d = fs.readFileSync(path.join(DIR, 'logos', `${path.basename(name)}.png`)).toString('base64'); } catch {}
    logoData.set(name, d);
  }
  const d = logoData.get(name);
  if (!d) return '';
  const r = size / 2, id = `c${x}-${y}`;
  return `<clipPath id="${id}"><circle cx="${x + r}" cy="${y + r}" r="${r}"/></clipPath><image x="${x}" y="${y}" width="${size}" height="${size}" clip-path="url(#${id})" href="data:image/png;base64,${d}"/><circle cx="${x + r}" cy="${y + r}" r="${r - 0.75}" fill="none" stroke="${C.rule}" stroke-width="1.5"/>`;
}

// The solgov key ring, as in the site header.
const mark = (x: number, y: number, size: number) => `<g transform="translate(${x},${y}) scale(${size / 48})"><g transform="translate(24,24) scale(1.16) translate(-24,-23.5)"><g stroke="${C.ink}" stroke-linecap="round" fill="none" stroke-width="3.4">${[-34, 34, 0].map(r => `<g transform="translate(24,16) rotate(${r})"><path d="M0 6V22"/><path d="M0 18.5h4.2"/></g>`).join('')}</g><path d="M24 8.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15zm0 4.6a2.9 2.9 0 1 1 0 5.8a2.9 2.9 0 1 1 0-5.8z" fill="${C.ink}" fill-rule="evenodd"/></g></g>`;

// Longer words get a smaller size so nothing runs past its box.
const fit = (s: string, width: number, size: number, per = 0.5) => Math.min(size, Math.floor(width / (Math.max(s.length, 1) * per)));

function tile(t: Tile, x: number, y: number, w: number, h: number): string {
  const size = fit(t.value, w - 56, h < 240 ? 72 : 92, 0.52), mid = (y + 68 + y + h - 58) / 2;
  return `<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" fill="${C.box}" stroke="${t.changed ? C.edge : C.rule}" stroke-width="2"/>`
    + (t.changed ? `<rect x="${x}" y="${y}" width="${w}" height="6" fill="${C.blue}"/>` : '')
    + text(x + 28, y + 56, 26, t.label, { fill: C.ink2 })
    + text(x + 28, Math.round(mid + size * 0.335), size, t.value, { font: 'serif' })
    + text(x + 28, y + h - 30, 26, t.note, { font: t.changed ? 'bold' : 'sans', fill: t.changed ? C.ink : C.muted });
}

function wrap(s: string, max: number): string[] {
  const out: string[] = [];
  for (const word of s.split(/\s+/)) {
    if (out.length && (out[out.length - 1] + ' ' + word).length <= max) out[out.length - 1] += ` ${word}`;
    else out.push(word.length > max ? `${word.slice(0, max - 3)}...` : word);
  }
  return out;
}

export function cardSvg(c: Card): string {
  const titleX = c.logo ? PAD + 112 : PAD;
  const titleSize = fit(c.title, W - PAD - titleX, 64);
  // Without a second line the name sits level with the middle of the logo.
  const top = c.sub
    ? text(titleX, 104, titleSize, c.title, { font: 'serif' }) + text(titleX, 144, fit(c.sub, W - PAD - titleX, 28), c.sub, { fill: C.muted })
    : text(titleX, 100 + Math.round(titleSize * 0.335), titleSize, c.title, { font: 'serif' });
  const row = c.logos?.slice(0, 12) ?? [];
  const boxY = 196, boxH = row.length ? 216 : 260;
  let body = '';
  if (c.tiles) {
    const gap = 20, w = (W - PAD * 2 - gap * (c.tiles.length - 1)) / c.tiles.length;
    body = c.tiles.map((t, i) => tile(t, PAD + i * (w + gap), boxY, w, boxH)).join('');
  } else if (c.say) {
    const size = c.say.length > 150 ? 36 : c.say.length > 80 ? 44 : 54, lead = Math.round(size * 1.24);
    const lines = wrap(c.say, Math.floor((W - PAD * 2 - 64) / (size * 0.46))).slice(0, 5);
    const first = boxY + boxH / 2 - ((lines.length - 1) * lead) / 2 + size * 0.335;
    body = `<rect x="${PAD + 1}" y="${boxY + 1}" width="${W - PAD * 2 - 2}" height="${boxH - 2}" fill="${C.box}" stroke="${C.edge}" stroke-width="2"/><rect x="${PAD}" y="${boxY}" width="${W - PAD * 2}" height="6" fill="${C.blue}"/>`
      + lines.map((l, i) => text(PAD + 32, Math.round(first + i * lead), size, l, { font: 'serif' })).join('');
  }
  const logos = row.map((n, i) => logo(n, PAD + i * 72, boxY + boxH + 28, 52)).join('');
  const footY = 572;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${C.ground}"/>`
    + (c.logo ? logo(c.logo, PAD, 56, 88) : '') + top + body + logos
    + `<rect x="${PAD}" y="516" width="${W - PAD * 2}" height="2" fill="${C.rule}"/>`
    + text(PAD, footY, 26, c.foot, { fill: C.muted })
    + text(W - PAD, footY + 2, 36, 'solgov', { font: 'serif', anchor: 'end' }) + mark(W - PAD - 152, footY - 35, 44) + '</svg>';
}

// null when the drawing library or a font is missing, and the post then goes out as text.
export function cardPng(c: Card): Buffer | null {
  try {
    // Installed beside the fonts: npm install --prefix data/broadcast @resvg/resvg-js
    const { Resvg } = require(require.resolve('@resvg/resvg-js', { paths: [DIR] }));
    const fontFiles = ['serif', 'sans-400', 'sans-600'].map(f => path.join(DIR, 'fonts', `${f}.ttf`));
    if (!fontFiles.every(f => fs.existsSync(f))) return null;
    return new Resvg(cardSvg(c), { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Card Sans' } }).render().asPng();
  } catch (e: any) {
    console.error('[CARD] not drawn:', e?.message?.slice(0, 120));
    return null;
  }
}
