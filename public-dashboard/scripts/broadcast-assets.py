"""Logos as PNG and the site's fonts as TTF for the Telegram picture cards, since the library that draws them reads
neither WebP nor WOFF2. Run in public-dashboard after scripts/broadcast-assets.mjs."""
import json
import os

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image

OUT = '../sentinel/data/broadcast'
FONTS = [
    ('serif', 'Card Serif', 'src/next/fonts/newsreader-latin-opsz-normal.woff2', {'opsz': 48, 'wght': 600}),
    ('sans-400', 'Card Sans', 'node_modules/@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2', {'wght': 400}),
    ('sans-600', 'Card Sans Bold', 'node_modules/@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2', {'wght': 600}),
]

os.makedirs(f'{OUT}/logos', exist_ok=True)
os.makedirs(f'{OUT}/fonts', exist_ok=True)
names = json.load(open(f'{OUT}/names.json', encoding='utf8'))
for logo in sorted({x['logo'] for x in names.values() if x['logo']}):
    Image.open(f'public/logos/r/{logo}.webp').convert('RGBA').resize((160, 160), Image.LANCZOS).save(f'{OUT}/logos/{logo}.png', optimize=True)

# Each weight becomes its own family, so the card asks for it by name.
for file, family, src, axes in FONTS:
    font = instancer.instantiateVariableFont(TTFont(src), axes)
    font.flavor = None
    for n in font['name'].names:
        if n.nameID in (1, 16):
            n.string = family
        elif n.nameID in (2, 17):
            n.string = 'Regular'
    font['OS/2'].usWeightClass, font['OS/2'].fsSelection, font['head'].macStyle = 400, 64, 0
    font.save(f'{OUT}/fonts/{file}.ttf')
print('done')
