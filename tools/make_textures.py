import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.spatial import cKDTree

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else 'client/public/tex')
SCANS = Path(sys.argv[2] if len(sys.argv) > 2 else 'assets/scans')
OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(1998)


def noise(h, w, beta, stretch=(1.0, 1.0)):
    f = np.fft.rfft2(rng.standard_normal((h, w)).astype(np.float32))
    fy = np.fft.fftfreq(h)[:, None] * h * stretch[0]
    fx = np.fft.rfftfreq(w)[None, :] * w * stretch[1]
    r = np.sqrt(fy ** 2 + fx ** 2)
    r[0, 0] = 1
    f = f / r ** beta
    f[0, 0] = 0
    n = np.fft.irfft2(f, (h, w))
    n -= n.min()
    return (n / n.max()).astype(np.float32)


def level(a, lo, hi):
    return np.clip((a - lo) / (hi - lo), 0, 1)


def spread(a):
    return level(a, *np.quantile(a, [0.02, 0.98]))


def cracks(h, w, count, width):
    p = rng.random((count, 2)) * [h, w]
    tiled = np.concatenate([p + [i * h, j * w] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    yy += (noise(h, w, 1.6) - 0.5) * 90
    xx += (noise(h, w, 1.6) - 0.5) * 90
    d, _ = cKDTree(tiled).query(np.stack([yy, xx], -1).reshape(-1, 2), k=2, workers=-1)
    return np.clip(1 - (d[:, 1] - d[:, 0]).reshape(h, w) / width, 0, 1).astype(np.float32)


def blur(a, s):
    k = int(s * 3) * 2 + 1
    p = k // 2
    return cv2.GaussianBlur(np.pad(a, ((p, p), (p, p)), mode='wrap'), (k, k), s)[p:-p, p:-p]


def tone(c):
    return np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def mix(a, b, t):
    return a + (b - a) * (t[..., None] if np.ndim(t) == 2 and np.ndim(a) != 2 else t)


class Scan:
    def __init__(self, name, size=512, turn=0, mirror=False, roll=(0, 0)):
        def read(kind, gray=True):
            f = SCANS / f'{name}-{kind}.png'
            if not f.exists():
                return None
            im = Image.open(f).convert('L' if gray else 'RGB')
            a = np.asarray(im, np.float32) / 255
            a = np.roll(np.rot90(a[:, ::-1] if mirror else a, turn), roll, (0, 1))
            if a.shape[0] != size:
                p = 16
                a = np.pad(a, ((p, p), (p, p)) + (() if gray else ((0, 0),)), mode='wrap')
                k = size / 512
                a = cv2.warpAffine(a, np.float32([[k, 0, (0.5 - p) * k - 0.5 + 0 * k], [0, k, (0.5 - p) * k - 0.5]]), (size, size), flags=cv2.INTER_CUBIC)
            return np.clip(a, 0, 1)
        self.color = read('Color', False)
        n = read('NormalGL', False)
        self.slope = np.zeros((size, size, 2), np.float32)
        if n is not None:
            n = n * 2 - 1
            xy = n[..., :2] / np.maximum(n[..., 2:], 0.25)
            if mirror:
                xy = xy * [-1, 1]
            for _ in range(turn % 4):
                xy = np.stack([-xy[..., 1], xy[..., 0]], -1)
            self.slope = xy.astype(np.float32)
        full = np.ones((size, size), np.float32)
        pick = lambda v, d: full * d if v is None else v
        self.rough = pick(read('Roughness'), 0.7)
        self.height = pick(read('Displacement'), 0.5)
        self.metal = pick(read('Metalness'), 0.0)
        self.ao = pick(read('AmbientOcclusion'), 1.0)

    def fill(self, h, w):
        n = self.rough.shape[0]
        reps = (-(-h // n), -(-w // n))
        for k in ('color', 'slope', 'rough', 'height', 'metal', 'ao'):
            a = getattr(self, k)
            setattr(self, k, np.tile(a, reps + (1,) * (a.ndim - 2))[:h, :w])
        return self

    def blend(self, other, t):
        for k in ('color', 'slope', 'rough', 'height', 'metal', 'ao'):
            setattr(self, k, mix(getattr(self, k), getattr(other, k), t))
        return self


def gray(a, amount):
    return mix(a, np.repeat(a.mean(-1, keepdims=True), 3, -1), np.float32(amount))


def settle(color, mean, contrast=1.0):
    m = color.reshape(-1, 3).mean(0)
    return np.clip((color - m) * contrast * (np.mean(mean) / np.mean(m)) ** 0.5 + mean, 0, 1)


def store(name, color, height, rough, metal, strength, size=None, occlude=6, slope=None, ao=None):
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    if slope is not None:
        dx, dy = dx - slope[..., 0], dy + slope[..., 1]
    n = np.stack([-dx, dy, np.ones_like(dx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    ao = np.clip(1 - (blur(height, occlude) - height) * 2.4, 0.25, 1) * (1 if ao is None else ao)
    orm = np.stack([ao, np.clip(rough, 0.04, 1), np.broadcast_to(metal, rough.shape)], -1)
    for kind, data in (('color', np.clip(color, 0, 1) * (0.55 + 0.45 * ao[..., None])), ('normal', n * 0.5 + 0.5), ('orm', orm)):
        im = Image.fromarray((np.clip(data, 0, 1) * 255).astype(np.uint8))
        if size and kind != 'color':
            im = im.resize(size, Image.LANCZOS)
        im.save(OUT / f'{name}-{kind}.webp', quality=82 if kind == 'color' else 88, method=5)


def wall():
    h, w = 1024, 2048
    n = 683
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    big, mid, fine = spread(noise(h, w, 1.7)), spread(noise(h, w, 1.15)), spread(noise(h, w, 0.6))
    s = w / 36
    split = int(h - 7 * s - 10)
    a = Scan('PaintedPlaster011', n).fill(h, w)
    b = Scan('PaintedPlaster011', n, mirror=True, roll=(190, 260)).fill(h, w)
    a.blend(b, level(spread(noise(h, w, 1.8)), 0.42, 0.58))
    calm = Scan('PaintedPlaster015', n, roll=(90, 40)).fill(h, w)
    calm.color = calm.color * tone('#a9b08e') * 1.35
    a.blend(calm, level(spread(noise(h, w, 1.9)), 0.52, 0.68) * 0.85)
    worn = Scan('PaintedPlaster014', n, roll=(20, 300)).fill(h, w)
    plaster = level(worn.color[..., 0] - worn.color[..., 2], 0.06, 0.13)
    where = level(spread(noise(h, w, 1.75)) + (mid - 0.5) * 0.15, 0.66, 0.72)
    hole = where * np.maximum(plaster, level(where, 0.98, 1) * 0.0)
    a.blend(worn, hole)
    color, slope, rough, height, ao = settle(gray(a.color, 0.38), tone('#8f917c'), 1.15), a.slope * 1.0, a.rough, 0.6 + (a.height - 0.5) * 0.1 - hole * 0.05, a.ao

    y0 = h - 7 * s
    rows = np.zeros((h, w), np.float32)
    parts = [Scan('Tiles133C', n), Scan('Tiles133D', n), Scan('Tiles133C', n, turn=2)]
    tiles = Scan('Tiles133C', n).fill(h, w)
    for k in ('color', 'slope', 'rough', 'height', 'ao'):
        strip = np.concatenate([getattr(p, k) for p in parts], 1)[:, :w]
        pad = np.zeros((h,) + strip.shape[1:], np.float32)
        top = int(round(y0))
        pad[top:] = strip[:h - top]
        setattr(tiles, k, pad)
    glazed = level(tiles.color[..., 2], 0.5, 0.62)
    ty = np.floor((yy - y0) / s)
    ix, iy = np.floor(xx / s).astype(int), np.clip(ty, 0, 9).astype(int)
    vary = rng.random((10, 37)).astype(np.float32)[iy, np.clip(ix, 0, 36)]
    glaze = mix(tone('#75826f'), tone('#8d9780'), vary)
    glaze = np.where((ty == 0)[..., None], tone('#454f45'), glaze)
    tc = mix(gray(tiles.color, 0.3) * tone('#d8cfb8'), tiles.color * glaze * 1.12, glazed)
    low = yy >= y0
    color, slope = np.where(low[..., None], tc, color), np.where(low[..., None], tiles.slope, slope)
    rough = np.where(low, np.clip(tiles.rough + 0.06, 0.12, 1), rough)
    height = np.where(low, 0.5 + (tiles.height - 0.5) * 0.12, height)
    ao = np.where(low, tiles.ao, ao)
    rail = (yy > split - 12) & (yy < y0)
    color[rail] = (tone('#39443c') * (0.8 + 0.4 * fine[..., None]))[rail]
    slope[rail] = 0
    height = np.where(rail, 0.78, height)
    streaks = np.zeros((h, w), np.float32)
    for _ in range(34):
        x, y, l, t = rng.integers(0, w), rng.integers(0, int(h * 0.55)), rng.integers(120, 620), rng.uniform(2, 9)
        path = (x + np.cumsum(rng.normal(0, 0.25, l))) % w
        for i in range(l):
            if y + i < h:
                e = int(path[i] - t), int(path[i] + t)
                streaks[y + i, max(0, e[0]):e[1]] += (1 - i / l) * 0.5
    streaks = np.clip(blur(streaks, 1.6), 0, 1) * (0.3 + 0.7 * mid)
    color = mix(color, color * tone('#6b5236'), streaks * 0.8)
    grime = Scan('SurfaceImperfections008', n).fill(h, w).color.mean(-1)
    damp = level(big + yy / h * 0.2 + grime * 0.25, 0.86, 1.35)
    color = mix(color, color * tone('#5c5238'), damp * 0.8)
    foot = level(yy, h * 0.86, h) ** 2 * (0.6 + grime * 0.6)
    color = mix(color, color * tone('#4a3f2c'), np.clip(foot, 0, 1) * 0.9)
    roof = level(-yy, -h * 0.08, 0)
    color = mix(color, color * tone('#6a6350'), roof * 0.7)
    rough = np.clip(rough + foot * 0.35 + streaks * 0.1 - damp * 0.1, 0.1, 1)
    store('wall', color, height, rough, 0.0, 22, slope=slope, ao=0.35 + 0.65 * ao)


def floor():
    n = 2048
    s = 128
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    big, mid, fine = spread(noise(n, n, 1.7)), spread(noise(n, n, 1.1)), spread(noise(n, n, 0.55))
    src = Scan('floor_tiles_06')
    tone_ = src.color.mean(-1)
    fall = [np.abs(np.diff(tone_, axis=k, append=np.take(tone_, [0], k))).mean(1 - k) for k in (0, 1)]
    oy, ox = [int(np.argmax([f[(np.arange(4) * 128 + o) % 512].sum() for o in range(128)])) + 1 for f in fall]
    cells = {0: [], 1: []}
    shifted = {k: np.roll(getattr(src, k), (-oy, -ox), (0, 1)) for k in ('color', 'slope', 'rough', 'height', 'ao')}
    for i in range(4):
        for j in range(4):
            box = (slice(i * s, i * s + s), slice(j * s, j * s + s))
            cells[(i + j) % 2].append({k: v[box] for k, v in shifted.items()})
    if np.mean([c['color'].mean() for c in cells[0]]) < np.mean([c['color'].mean() for c in cells[1]]):
        cells = {0: cells[1], 1: cells[0]}
    out = {k: np.zeros((n, n) + v.shape[2:], np.float32) for k, v in shifted.items()}
    vary = np.zeros((n, n), np.float32)
    for i in range(16):
        for j in range(16):
            c, q = cells[(i + j) % 2][rng.integers(8)], int(rng.integers(4))
            box = (slice(i * s, i * s + s), slice(j * s, j * s + s))
            for k, v in c.items():
                v = np.rot90(v, q)
                if k == 'slope':
                    for _ in range(q):
                        v = np.stack([-v[..., 1], v[..., 0]], -1)
                    v = v + rng.normal(0, 0.012, 2)
                out[k][box] = v
            vary[box] = rng.random()
    parity = (np.floor(xx / s) + np.floor(yy / s)) % 2
    lx, ly = (xx % s) / s, (yy % s) / s
    edge = np.minimum(np.minimum(lx, 1 - lx), np.minimum(ly, 1 - ly))
    seam = 1 - level(edge, 0.004, 0.014)
    color = gray(out['color'], 0.55) * np.where(parity[..., None], tone('#a7a890') * 0.92, tone('#e6dcbe')) * (0.88 + vary[..., None] * 0.24)
    color = mix(color, color * tone('#3a3427'), seam * 0.9)
    under = Scan('damaged_concrete_floor', 1024).fill(n, n)
    gone = level(np.where(vary > 0.965, 1.0, 0.0) + level(edge, 0.13, 0) * level(mid, 0.74, 0.78), 0.4, 0.6)
    color = mix(color, gray(under.color, 0.3) * 1.25, gone)
    slope = mix(out['slope'], under.slope, gone)
    rough = mix(out['rough'], under.rough, gone)
    grime = Scan('SurfaceImperfections014', 1024).fill(n, n).color.mean(-1)
    dirt = level(mid * 0.4 + big * 0.4 + spread(grime) * 0.35, 0.5, 0.95)
    color = mix(color, color * tone('#5a4c36'), dirt * 0.9)
    height = 0.55 - gone * 0.07 - seam * 0.03 + fine * 0.004
    rough = np.clip(rough * 0.75 + 0.08 + dirt * 0.25, 0.2, 1)
    wet = level(spread(noise(n, n, 1.9)), 0.78, 0.85) * (1 - gone * 0.5)
    rough = rough * (1 - wet) + 0.13 * wet
    color = color * (1 - wet[..., None] * 0.4)
    slope = slope * (1 - wet[..., None] * 0.85)
    height = height * (1 - wet * 0.85) + 0.55 * wet * 0.85
    store('floor', color, height, rough, 0.0, 26, (1024, 1024), slope=slope, ao=0.3 + 0.7 * out['ao'])


def ceiling():
    n = 1024
    s = n / 5
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    big, mid, fine = spread(noise(n, n, 1.7)), spread(noise(n, n, 1.1)), spread(noise(n, n, 0.5))
    src = Scan('OfficeCeiling001', int(round(n * 6 / 5)))
    m = src.rough.shape[0]
    a = {k: getattr(src, k)[:n, :n] for k in ('color', 'slope', 'rough', 'height', 'ao')}
    ix, iy = np.floor(xx / s).astype(int), np.floor(yy / s).astype(int)
    lx, ly = (xx % s) / s, (yy % s) / s
    v = rng.random((5, 5)).astype(np.float32)[iy, ix]
    pits = level(noise(n, n, 0.25), 0.7, 0.75)
    old = Scan('grey_plaster_02', n)
    color = gray(a['color'], 0.4) * mix(tone('#8f8a75'), tone('#aaa48e'), v) * (1 - pits[..., None] * 0.3)
    color *= 0.82 + 0.36 * spread(old.color.mean(-1))[..., None]
    ring = level(big, 0.62, 0.66) * (1 - level(big, 0.66, 0.8) * 0.5)
    color = mix(color, color * tone('#8a5f2c') * 1.1, ring * 0.85)
    hole = (v >= v.max()).astype(np.float32)
    edge = np.minimum(np.minimum(lx, 1 - lx), np.minimum(ly, 1 - ly))
    bar, gap = 1 - level(edge, 0.017, 0.022), (1 - level(edge, 0.022, 0.05)) * 0.5
    color = mix(color, tone('#070706')[None, None], hole)
    color = mix(color * (1 - gap[..., None]), tone('#7d7c6e') * (0.8 + 0.4 * fine[..., None]), bar)
    height = 0.5 - pits * 0.05 - hole * 0.3 + bar * 0.12 + ((lx - 0.5) ** 2 + (ly - 0.5) ** 2) * 0.2 * (v > 0.6)
    store('ceiling', color, height, np.clip(a['rough'], 0.6, 1), 0.0, 16, slope=a['slope'] * (1 - hole[..., None]), ao=a['ao'])


def metal():
    n = 1024
    big, mid = spread(noise(n, n, 1.6)), spread(noise(n, n, 1.0))
    a = Scan('green_metal_rust').fill(n, n)
    a.blend(Scan('green_metal_rust', turn=1, roll=(140, 60)).fill(n, n), level(spread(noise(n, n, 1.7)), 0.45, 0.55))
    marks = level(a.color[..., 0] - a.color[..., 1] * 0.9, 0.0, 0.12)
    a.color = mix(settle(gray(a.color, 1), np.full(3, 0.74, np.float32), 1.9), np.broadcast_to(tone('#7a4a2a'), (n, n, 3)) * (0.7 + 0.6 * mid[..., None]), marks * 0.85)
    a.metal = a.metal * 0
    worn = Scan('PaintedMetal012').fill(n, n)
    worn.color = worn.color * 0.84
    a.blend(worn, level(spread(noise(n, n, 1.75)) + (mid - 0.5) * 0.1, 0.7, 0.76))
    paint = level(a.color.min(-1), 0.4, 0.6)
    color = mix(a.color, gray(a.color, 0.5), paint)
    color = mix(color, color * tone('#8d7a5e'), level(big * 0.7 + mid * 0.3, 0.5, 1) * 0.6)
    store('metal', color, np.full((n, n), 0.5, np.float32), np.clip(a.rough * 0.85 + 0.05, 0.3, 1), a.metal * 0.35, 0, slope=a.slope * 1.1, ao=0.4 + 0.6 * a.ao)


def wood():
    n = 1024
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    mid = spread(noise(n, n, 1.2))
    a = Scan('wood_table_worn', n)
    grain = Scan('kitchen_wood', 512, turn=1).fill(n, n)
    color = settle(gray(a.color, 0.35), tone('#8f6d48'), 1.0) * (0.72 + 0.5 * spread(grain.color.mean(-1))[..., None])
    seam = level(np.minimum(yy % 256, 256 - yy % 256), 3, 0)
    color = mix(color, tone('#191008')[None, None], seam * 0.9)
    color = mix(color, color * tone('#a0907a'), level(mid, 0.45, 1.0) * 0.7)
    store('wood', color, 0.5 - seam * 0.2, np.clip(a.rough * 0.8 + level(mid, 0.55, 0.9) * 0.2, 0.3, 1), 0.0, 18, slope=(a.slope + grain.slope * 0.7) * (1 - seam[..., None]), ao=0.4 + 0.6 * a.ao)


def cloth():
    n = 1024
    a = Scan('Fabric045').fill(n, n)
    fold, mid = spread(noise(n, n, 1.8, (1.0, 0.4))), spread(noise(n, n, 1.3))
    color = settle(gray(a.color, 0.6), np.full(3, 0.74, np.float32), 1.7)
    stain = level(mid, 0.62, 0.66) * (1 - level(mid, 0.66, 0.95) * 0.6)
    color = mix(color, color * tone('#93754a'), stain * 0.7)
    store('cloth', color * (0.78 + fold[..., None] * 0.28), 0.4 + fold * 0.5, np.clip(a.rough, 0.8, 1), 0.0, 22, slope=a.slope, ao=0.4 + 0.6 * a.ao)


def skin():
    n = 1024
    mid, fine, big = spread(noise(n, n, 1.2)), spread(noise(n, n, 0.6)), spread(noise(n, n, 1.7))
    c = cracks(n, n, 170, 3.5)
    c2 = cracks(n, n, 900, 1.6)
    color = mix(tone('#a59c90'), tone('#c2b9aa'), mid)
    color = mix(color, tone('#7b6a72')[None, None], level(big, 0.55, 0.95) * 0.5)
    color = mix(color, tone('#2a1113')[None, None], np.clip(c * 1.1, 0, 1) * 0.92)
    color *= 1 - c2[..., None] * 0.18
    pores, veins = Scan('Leather021').fill(n, n).color.mean(-1), spread(Scan('Leather014', n).color.mean(-1))
    color *= (0.9 + 0.17 * blur(spread(pores), 0.8)[..., None]) * (0.82 + 0.32 * veins[..., None])
    store('skin', color, 0.6 + mid * 0.08 + fine * 0.03 - c * 0.3 - c2 * 0.05, 0.44 + fine * 0.2 + c * 0.2, 0.0, 22, (512, 512))


def decals():
    cell, cols, rows = 512, 4, 4
    sheet = Image.new('RGBA', (cell * cols, cell * rows))
    serif = next((p for p in Path('/usr/share/fonts').rglob('*.ttf') if 'Mono' in p.name and 'Bold' not in p.name and 'Oblique' not in p.name), None)
    font = lambda size: ImageFont.truetype(str(serif), size) if serif else ImageFont.load_default(size)

    def place(i, im):
        sheet.paste(im, ((i % cols) * cell, (i // cols) * cell))

    def blot(color, lo, hi, beta=1.6, squash=1.0, top=0.9):
        yy, xx = np.mgrid[-1:1:512j, -1:1:512j]
        r = np.sqrt((xx / squash) ** 2 + yy ** 2)
        a = level(1 - r + (spread(noise(512, 512, beta)) - 0.5) * 0.9, lo, hi)
        a *= level(1 - np.maximum(abs(xx), abs(yy)), 0, 0.1)
        d = 0.7 + 0.3 * spread(noise(512, 512, 1.1))
        rgb = np.broadcast_to(tone(color), (512, 512, 3)) * d[..., None]
        return Image.fromarray((np.dstack([rgb, a * top]) * 255).astype(np.uint8), 'RGBA')

    place(0, blot('#241a0d', 0.35, 0.75))
    place(1, blot('#3a0c08', 0.45, 0.52, 1.35))
    drag = blot('#380d09', 0.3, 0.5, 1.4, 0.35, 0.8)
    a = np.array(drag)
    a[..., 3] = (a[..., 3] * (0.35 + 0.65 * level(spread(noise(512, 512, 0.8, (0.04, 1.0)) if True else 0), 0.3, 0.7))).astype(np.uint8)
    place(2, Image.fromarray(a, 'RGBA'))

    claws = Image.new('RGBA', (cell, cell))
    g = ImageDraw.Draw(claws)
    for k in range(4):
        x = 130 + k * 72
        pts = [(x + np.sin(t * 2.2 + k) * 14 + t * 46, 50 + t * 410 - k * 18) for t in np.linspace(0, 1, 40)]
        for j, (p, q) in enumerate(zip(pts, pts[1:])):
            t = j / 39
            g.line([p, q], fill=(18, 14, 10, 230), width=max(2, int(13 * np.sin(np.pi * min(1, t * 1.1 + 0.08)))))
            g.line([(p[0] + 5, p[1]), (q[0] + 5, q[1])], fill=(196, 188, 164, 150), width=2)
    place(3, claws)

    def paper(lines, title=None, aged='#c9bd99', size=(360, 480)):
        im = Image.new('RGBA', (cell, cell))
        w, h = size
        t = spread(noise(h, w, 1.3))
        rgb = tone(aged) * (0.78 + 0.26 * t[..., None])
        sheet_ = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).convert('RGBA')
        d = ImageDraw.Draw(sheet_)
        y = 34
        if title:
            d.text((26, y), title, font=font(23), fill=(35, 26, 18, 255))
            y += 44
        for line in lines:
            d.text((26, y), line, font=font(15), fill=(48, 38, 28, 235))
            y += 23
        im.paste(sheet_, ((cell - w) // 2, (cell - h) // 2))
        return im

    place(4, paper(['SITE: BLACKWOOD', 'DATE: 14 NOV 1998', '', 'All personnel are to', 'leave by the lift before', '2200. Do not collect', 'belongings.', '', 'Do not answer the radio.', '', 'Anyone unaccounted for', 'at closure will be', 'recorded as absent.'], 'CLOSURE NOTICE'))
    place(5, paper(['0110  voices, six', '0112  voices, six', '0131  voices, five', '0140  one of them laughed', '0141  asked for me', '', 'Same words each night.', 'Not a loop. They answer', 'if you wait.', '', '                 R. Hale'], 'RADIO LOG'))
    im = paper(['', '', '', '', '', '', '', '', '', '', '', '', '', '', 'Night shift, Oct 1998'], None, '#b9b19a', (460, 380))
    d = ImageDraw.Draw(im)
    d.rectangle((46, 86, 466, 370), fill=(44, 42, 36, 255))
    for k in range(6):
        x = 92 + k * 66
        shade = 122 + k * 4
        d.ellipse((x - 15, 168, x + 15, 206), fill=(shade, shade - 6, shade - 16, 255))
        d.polygon([(x - 28, 340), (x - 24, 218), (x - 10, 206), (x + 10, 206), (x + 24, 218), (x + 28, 340)], fill=(86, 84, 72, 255))
        d.line([(x - 17 + 34 * t, 176 + 24 * abs(np.sin(t * 9 + k))) for t in np.linspace(0, 1, 14)], fill=(20, 16, 14, 255), width=7)
    place(6, im.filter(__import__('PIL.ImageFilter', fromlist=['x']).GaussianBlur(0.8)))
    im = paper([], None, '#b8ae8e', (330, 470))
    d = ImageDraw.Draw(im)
    d.rectangle((112, 40, 400, 200), fill=(58, 78, 74, 255))
    d.ellipse((216, 74, 296, 154), outline=(214, 204, 172, 255), width=9)
    d.line((176, 184, 336, 52), fill=(150, 44, 32, 255), width=13)
    for k, line in enumerate(['IF YOU HEAR', 'YOUR OWN VOICE', 'DO NOT REPLY']):
        d.text((112, 232 + k * 44), line, font=font(33), fill=(38, 30, 22, 255))
    d.text((112, 400), 'Blackwood Safety Office', font=font(18), fill=(38, 30, 22, 255))
    place(7, im)
    im = paper([], None, '#c2b792', (340, 440))
    d = ImageDraw.Draw(im)
    d.text((112, 58), 'NOVEMBER 1998', font=font(27), fill=(120, 34, 26, 255))
    for k in range(30):
        x, y = 110 + ((k + 6) % 7) * 42, 116 + ((k + 6) // 7) * 58
        d.text((x, y), str(k + 1), font=font(20), fill=(44, 34, 26, 255))
        if k < 13:
            d.line((x - 4, y + 24, x + 28, y - 2), fill=(120, 34, 26, 220), width=4)
        if k == 13:
            for r in range(3):
                d.ellipse((x - 9 - r, y - 9 + r, x + 33 + r, y + 31 - r), outline=(120, 34, 26, 255), width=3)
    place(8, im)
    hand = Image.new('L', (cell, cell))
    d = ImageDraw.Draw(hand)
    d.ellipse((170, 250, 330, 420), fill=255)
    for (x, y, tx, ty, wd) in [(190, 290, 130, 130, 40), (225, 270, 200, 70, 42), (265, 268, 275, 62, 42), (303, 285, 345, 105, 38), (185, 370, 85, 300, 42)]:
        d.line((x, y, tx, ty), fill=255, width=wd)
        d.ellipse((tx - wd // 2, ty - wd // 2, tx + wd // 2, ty + wd // 2), fill=255)
    m = np.array(hand, np.float32) / 255
    m = m * (0.35 + 0.65 * level(noise(512, 512, 0.9), 0.3, 0.6))
    for k in range(1, 70):
        m = np.maximum(m, np.roll(np.array(hand, np.float32) / 255, k, 0) * (1 - k / 70) * 0.35 * level(noise(512, 512, 0.7), 0.45, 0.7) if k % 14 == 0 else m)
    rgb = np.broadcast_to(tone('#3b0f0a'), (512, 512, 3))
    place(9, Image.fromarray((np.dstack([rgb, m * 0.85]) * 255).astype(np.uint8), 'RGBA'))
    yy, xx = np.mgrid[-1:1:512j, -1:1:512j]
    shade = np.clip(1 - np.maximum(abs(xx), abs(yy)) ** 3, 0, 1) * np.clip(1.25 - np.sqrt(xx ** 2 + yy ** 2), 0, 1)
    place(10, Image.fromarray((np.dstack([np.zeros((512, 512, 3)), np.clip(shade, 0, 1) * 0.92]) * 255).astype(np.uint8), 'RGBA'))
    place(11, paper(['Subject 1  ........  PRESENT', 'Subject 2  ........  PRESENT', 'Subject 3  ........  PRESENT', 'Subject 4  ........  PRESENT', 'Subject 5  ........  PRESENT', 'Subject 6  ........  PRESENT', '', 'Count again.', 'Count again.', 'Count again.', 'Count again.'], 'ROLL CALL'))
    for k in range(12, 16):
        im = Image.new('RGBA', (cell, cell))
        for _ in range(11):
            p = paper(['x' * int(rng.integers(8, 26)) for _ in range(15)], None, rng.choice(['#cfc4a2', '#bdb18c', '#d6cfb6']), (150, 205)).crop((181, 153, 331, 358))
            p = p.rotate(float(rng.uniform(0, 360)), expand=True, resample=Image.BICUBIC)
            im.alpha_composite(p, (int(rng.integers(0, cell - p.width)), int(rng.integers(0, cell - p.height))))
        place(k, im)
    sheet.save(OUT / 'decals.webp', quality=84, method=5)


def torch():
    yy, xx = np.mgrid[-1:1:512j, -1:1:512j]
    r = np.sqrt(xx ** 2 + yy ** 2)
    a = 0.5 * np.exp(-(r / 0.33) ** 2) + 0.5 * level(1 - r, 0.02, 0.5)
    a *= 1 - 0.16 * np.exp(-((r - 0.47) / 0.035) ** 2) + 0.1 * np.exp(-((r - 0.62) / 0.06) ** 2)
    a *= 0.93 + 0.1 * spread(noise(512, 512, 1.5))
    v = np.clip(a / a.max(), 0, 1)
    Image.fromarray((np.dstack([v, v * 0.97, v * (0.86 + 0.1 * (r < 0.4))]) * 255).astype(np.uint8)).save(OUT / 'torch.webp', quality=90)


for make in (wall, floor, ceiling, metal, wood, cloth, skin, decals, torch):
    make()
    print(make.__name__, flush=True)
fine = Scan('grey_plaster_02')
rough_ = Scan('damaged_concrete_floor')
tilt = np.clip(fine.slope * 0.9 + rough_.slope * 0.5, -1, 1) * 0.5 + 0.5
lum = np.clip((fine.color.mean(-1) - blur(fine.color.mean(-1), 24)) * 3 + (rough_.color.mean(-1) - blur(rough_.color.mean(-1), 24)) * 1.2 + 0.5, 0, 1)
Image.fromarray((np.dstack([tilt, lum]) * 255).astype(np.uint8)).save(OUT / 'detail.webp', quality=90, method=6)
for kind in ('normal', 'orm'):
    (OUT / f'skin-{kind}.webp').unlink()
