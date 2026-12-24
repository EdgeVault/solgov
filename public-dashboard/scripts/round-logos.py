"""Draws every logo in public/logos as a full square that is safe to cut into a circle, so no pale sliver
shows round the edge on either theme. Run it with the names of the new logos, or with none to draw them all.
A sharper copy in scripts/logo-sources wins."""
import math, os, sys
from PIL import Image, ImageFilter

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'logos')
OUT = os.path.join(HERE, 'r')
SHARP = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'logo-sources')
N = 512  # working size
SIZE = 96  # shown at 18 to 44, so this stays sharp on a phone

WHITE, DARK = (255, 255, 255), (18, 22, 28)
# Round pictures whose own edge is soft, see-through or has corners of another colour: the colour just inside
# the edge is carried outwards. The number is how far out the clean part of the picture reaches.
ROUND = {**dict.fromkeys(['apechain', 'cashio', 'cetus', 'compound', 'cream', 'dforce', 'euler', 'jito', 'mango', 'nirvana',
                          'orbit', 'orca', 'penpie', 'playdapp', 'qubit', 'rhea', 'saber', 'thala', 'truebit', 'verus', 'volo', 'avalanche', 'sonic', 'bsol', 'cbbtc',
                          'iot', 'jupsol', 'jupusd', 'mobile', 'pyusd', 'tbtc', 'usds', 'usdg', 'xbtc', 'zbtc', 'zenbtc',
                          'usdgo', 'usd1', 'usde', 'ousd', 'susdai', 'eurc', 'wbtc', 'syrupusdc', 'paxg', 'usdpt', 'fdusd', 'xaut0', 'usdy', 'ondo', 'sofiusd', 'squsd', 'usdinfra', 'zec', 'cfusd', 'nopal', 'usdk', 'acred'], .475),
         'acala': .46, 'elephant': .46, 'platypus': .455, 'agave': .48, 'driftamm': .475, 'nosana': .47, 'bonq': .40}
# Marks with nothing behind them: (how big, what they sit on).
MARK = {'asgard': (.74, DARK), 'crema': (.8, WHITE), 'elemental': (.86, (0, 0, 0)), 'pickle': (.92, WHITE),
        'polynetwork': (.72, WHITE), 'pots': (.74, WHITE), 'tulip': (.74, WHITE), 'vulcanforged': (.8, DARK),
        'abracadabra': (.8, WHITE), 'parity': (.76, WHITE), 'meter': (.84, WHITE), 'upcx': (.84, WHITE), 'curio': (.8, WHITE), 'wemix': (.8, WHITE), 'ethereum': (.86, WHITE), 'buidl': (.86, (0, 0, 0)), 'okx': (.84, (0, 0, 0)), 'cronos': (.7, WHITE), 'hype': (.74, DARK), 'usdb': (.78, WHITE), 'usdtb': (.86, DARK), 'xo': (.86, WHITE)}
# Opaque pictures drawn larger so that the mark can be read when small.
ZOOM = {'bybit': 1.42, 'huma': 1.42, 'pyth': 1.55, 'flash': 1.1, 'usdt': 1.06, 'raydium': 1.1, 'hedgey': 1.06, 'wasabi': 1.1}


def square(i):
    s = min(i.size)
    x, y = (i.width - s) // 2, (i.height - s) // 2
    return i.crop((x, y, x + s, y + s)).resize((N, N), Image.LANCZOS)


def carry(i, r):
    """Every point past r takes the colour found at r in the same direction."""
    src, out, c = i.load(), i.copy(), (N - 1) / 2
    px = out.load()
    for y in range(N):
        for x in range(N):
            d = math.hypot(x - c, y - c)
            if d > r * N:
                k = r * N / d
                px[x, y] = src[int(c + (x - c) * k), int(c + (y - c) * k)]
    return out


def draw(name, path):
    i = square(Image.open(path).convert('RGBA'))
    if name in ('polynetwork', 'tulip'):  # black bars down both sides
        a = i.load()
        for y in range(N):
            for x in list(range(int(N * .155))) + list(range(int(N * .845), N)):
                if sum(a[x, y][:3]) < 60 or a[x, y][3] < 250:
                    a[x, y] = (0, 0, 0, 0)
    if name == 'jito':  # only a small copy exists, so its steps are smoothed out
        i = i.convert('L').filter(ImageFilter.GaussianBlur(5)).point(lambda v: max(0, min(255, int((v - 128) * 5 + 128)))).convert('RGBA')
    if name in ('bnb', 'binance'):  # yellow on white can't be read when small
        g = i.convert('RGB').split()[2].point(lambda b: max(0, min(255, int((255 - b) * 255 / 200))))
        mark = Image.new('RGBA', (N, N), (240, 185, 11, 255))
        mark.putalpha(g)
        i, base = mark, (.72, (20, 21, 26))
    elif name == 'term':  # the letter is wider than the circle, so it's drawn smaller on its own blue
        blue = i.getpixel((N // 2, int(N * .055)))[:3]
        i, base = i.crop((int(N * .05), int(N * .05), int(N * .95), int(N * .95))).resize((N, N), Image.LANCZOS), (.7, blue)
    else:
        base = MARK.get(name)
    if base:
        k, ground = base
        m = int(N * k)
        o = Image.new('RGBA', (N, N), ground + (255,))
        o.alpha_composite(i.resize((m, m), Image.LANCZOS), ((N - m) // 2, (N - m) // 2))
        return o
    if name in ROUND:
        i = carry(i, ROUND[name])
    if name in ZOOM:
        m = int(N * ZOOM[name])
        o = (m - N) // 2
        i = i.resize((m, m), Image.LANCZOS).crop((o, o, o + N, o + N))
    o = Image.new('RGBA', (N, N), WHITE + (255,))
    o.alpha_composite(i)
    return o


os.makedirs(OUT, exist_ok=True)
n = 0
for f in sorted(os.listdir(HERE)):
    name, ext = os.path.splitext(f)
    if ext not in ('.png', '.webp', '.jpg') or (sys.argv[1:] and name not in sys.argv[1:]):
        continue
    sharp = os.path.join(SHARP, name + '.png')
    path = sharp if os.path.exists(sharp) else os.path.join(HERE, f)
    draw(name, path).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS).save(os.path.join(OUT, name + '.webp'), quality=86, method=6)
    n += 1
print(n, 'drawn')
