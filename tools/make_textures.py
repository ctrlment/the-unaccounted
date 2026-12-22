import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.spatial import cKDTree

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else 'client/public/tex')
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
    return a + (b - a) * (t[..., None] if t.ndim == 2 else t)


def store(name, color, height, rough, metal, strength, size=None, occlude=6):
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    n = np.stack([-dx, dy, np.ones_like(dx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    ao = np.clip(1 - (blur(height, occlude) - height) * 2.4, 0.25, 1)
    orm = np.stack([ao, np.clip(rough, 0.04, 1), np.broadcast_to(metal, rough.shape)], -1)
    for kind, data in (('color', np.clip(color, 0, 1) * (0.55 + 0.45 * ao[..., None])), ('normal', n * 0.5 + 0.5), ('orm', orm)):
        im = Image.fromarray((np.clip(data, 0, 1) * 255).astype(np.uint8))
        if size and kind != 'color':
            im = im.resize(size, Image.LANCZOS)
        im.save(OUT / f'{name}-{kind}.webp', quality=82 if kind == 'color' else 88, method=5)


def wall():
    h, w = 1024, 2048
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    big, mid, fine = spread(noise(h, w, 1.7)), spread(noise(h, w, 1.15)), spread(noise(h, w, 0.6))
    split = h - 8 * 51.2 - 10
    peel = level(spread(noise(h, w, 1.45)) * 0.75 + mid * 0.25 + (1 - np.abs(yy / split - 0.15)) * 0.05, 0.7, 0.715)
    crack = cracks(h, w, 60, 2.2) * (big > 0.45)
    paint = mix(tone('#a3a48c'), tone('#8c9079'), mid) * (0.86 + 0.2 * fine[..., None])
    under = mix(tone('#7f786a'), tone('#a19784'), fine)
    lip = np.clip(blur(peel, 3) - peel * 0.9, 0, 1) * (peel < 0.5)
    color = mix(paint, under, peel) * (1 - lip[..., None] * 0.35)
    height = 0.6 + mid * 0.05 + fine * 0.03 - peel * 0.11 + lip * 0.1 - crack * 0.22
    color *= 1 - crack[..., None] * 0.6
    rough = 0.62 + fine * 0.15 + peel * 0.2
    s = 51.2
    ty, tx = np.floor((yy - split) / s), np.floor(xx / s)
    ly, lx = ((yy - split) % s) / s, (xx % s) / s
    edge = np.minimum(np.minimum(lx, 1 - lx), np.minimum(ly, 1 - ly))
    face = level(edge, 0.025, 0.07)
    vary = rng.random((10, 41))
    pick = vary[np.clip(ty, 0, 9).astype(int), np.clip(tx, 0, 40).astype(int)]
    tilt = rng.normal(0, 0.03, (10, 41, 2)).astype(np.float32)[np.clip(ty, 0, 9).astype(int), np.clip(tx, 0, 40).astype(int)]
    gone = pick > 0.972
    chip = level(noise(h, w, 0.9), 0.66, 0.68) * (edge < 0.16)
    tile = mix(tone('#5f7464'), tone('#758777'), (pick * 0.7 + mid * 0.3).astype(np.float32))
    tile = mix(tile, tone('#2f3f38')[None, None], (ty == 0).astype(np.float32) * 0.8)
    craze = cracks(h, w, 900, 1.3) * (pick < 0.3)
    tile *= 1 - craze[..., None] * 0.25
    grout = mix(tone('#4a463b'), tone('#2e2b24'), mid)
    tc = mix(grout, tile, face * (1 - chip))
    tc = np.where(gone[..., None], mix(tone('#57503f'), tone('#6f6754'), fine), tc)
    th = np.where(gone, 0.34 + fine * 0.12, 0.42 + face * 0.2 * (1 - chip) + (lx - 0.5) * tilt[..., 0] + (ly - 0.5) * tilt[..., 1])
    tr = np.where(gone, 0.92, np.where((face > 0.5) & (chip < 0.5), 0.2 + mid * 0.22, 0.9))
    low = yy > split
    color, height, rough = np.where(low[..., None], tc, color), np.where(low, th, height), np.where(low, tr, rough)
    rail = (yy > split - 12) & (yy < split)
    color[rail] = tone('#39443c')
    height = np.where(rail, 0.78, height)
    streaks = np.zeros((h, w), np.float32)
    for _ in range(46):
        x, y, l, t = rng.integers(0, w), rng.integers(0, int(h * 0.55)), rng.integers(120, 620), rng.uniform(2, 11)
        path = (x + np.cumsum(rng.normal(0, 0.25, l))) % w
        for i in range(l):
            if y + i < h:
                a = int(path[i] - t), int(path[i] + t)
                streaks[y + i, max(0, a[0]):a[1]] += (1 - i / l) * 0.55
    streaks = np.clip(blur(streaks, 1.6), 0, 1) * (0.4 + 0.6 * mid)
    color = mix(color, tone('#3a2c19')[None, None], streaks * 0.7)
    damp = level(big + yy / h * 0.25, 0.72, 1.1)
    color = mix(color, tone('#2f2c1e')[None, None], damp * 0.65)
    foot = level(yy, h * 0.88, h) ** 2
    color = mix(color, tone('#1b1812')[None, None], foot * 0.7)
    roof = level(-yy, -h * 0.07, 0)
    color = mix(color, tone('#24221b')[None, None], roof * 0.55)
    rough = np.clip(rough + foot * 0.4 + streaks * 0.15 - damp * 0.12, 0.1, 1)
    store('wall', color, height, rough, 0.0, 26, (1024, 512))


def floor():
    n = 2048
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    big, mid, fine = spread(noise(n, n, 1.7)), spread(noise(n, n, 1.1)), spread(noise(n, n, 0.55))
    s = n / 14
    ix, iy = np.floor(xx / s).astype(int), np.floor(yy / s).astype(int)
    lx, ly = (xx % s) / s, (yy % s) / s
    edge = np.minimum(np.minimum(lx, 1 - lx), np.minimum(ly, 1 - ly))
    v = rng.random((14, 14)).astype(np.float32)[iy, ix]
    tilt = rng.normal(0, 0.025, (14, 14, 2)).astype(np.float32)[iy, ix]
    face = level(edge, 0.006, 0.018)
    base = np.where(((ix + iy) % 2)[..., None], tone('#6b6656'), tone('#373a33'))
    base = base * (0.82 + v[..., None] * 0.3)
    fleck = level(noise(n, n, 0.35), 0.62, 0.66)
    base = mix(base, base * 1.35, fleck * 0.5)
    wear = level(big * 0.7 + fine * 0.3, 0.52, 0.8)
    base = mix(base, tone('#807867')[None, None], wear * 0.32)
    gone = level(np.where(v > 0.975, 1.0, 0.0) + level(edge, 0.12, 0) * level(mid, 0.72, 0.76), 0.4, 0.6)
    cement = mix(tone('#4c463a'), tone('#6a6353'), mid) * (0.8 + fine[..., None] * 0.35)
    color = mix(mix(tone('#17150f')[None, None], base, face), cement, gone)
    scratch = np.zeros((n, n), np.float32)
    for _ in range(420):
        x, y, a, l = rng.integers(0, n), rng.integers(0, n), rng.normal(0.4, 0.8), rng.integers(30, 330)
        cv2.line(scratch, (int(x), int(y)), (int(x + np.cos(a) * l), int(y + np.sin(a) * l)), float(rng.uniform(0.2, 0.8)), 1, cv2.LINE_AA)
    color = mix(color, tone('#a29a84')[None, None], scratch * 0.28)
    dirt = level(mid * 0.55 + big * 0.45, 0.45, 0.85)
    color = mix(color, tone('#1f1b12')[None, None], dirt * 0.55)
    height = 0.55 + face * 0.05 + (lx - 0.5) * tilt[..., 0] + (ly - 0.5) * tilt[..., 1] - gone * 0.09 + fine * 0.014 - scratch * 0.012
    rough = 0.38 + fine * 0.14 + dirt * 0.32 + gone * 0.25 + scratch * 0.15
    wet = level(spread(noise(n, n, 1.9)), 0.76, 0.84) * (1 - gone * 0.5)
    rough = rough * (1 - wet) + 0.17 * wet
    color *= 1 - wet[..., None] * 0.42
    height = height * (1 - wet * 0.85) + 0.55 * wet * 0.85
    store('floor', color, height, rough, 0.0, 30, (1024, 1024))


def ceiling():
    n = 1024
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    big, mid, fine = spread(noise(n, n, 1.7)), spread(noise(n, n, 1.1)), spread(noise(n, n, 0.5))
    s = n / 5
    ix, iy = np.floor(xx / s).astype(int), np.floor(yy / s).astype(int)
    lx, ly = (xx % s) / s, (yy % s) / s
    edge = np.minimum(np.minimum(lx, 1 - lx), np.minimum(ly, 1 - ly))
    v = rng.random((5, 5)).astype(np.float32)[iy, ix]
    bar = 1 - level(edge, 0.02, 0.028)
    pits = level(noise(n, n, 0.25), 0.7, 0.75)
    color = mix(tone('#8d8874'), tone('#a19c88'), v) * (1 - pits[..., None] * 0.45)
    ring = level(big, 0.62, 0.66) * (1 - level(big, 0.66, 0.8) * 0.5)
    color = mix(color, tone('#5a4426')[None, None], ring * 0.62)
    color = mix(color, tone('#070706')[None, None], (v >= v.max()).astype(np.float32))
    color = mix(color, tone('#77786c')[None, None], bar)
    height = 0.5 - pits * 0.08 + bar * 0.15 - (v >= v.max()) * 0.3 + ((lx - 0.5) ** 2 + (ly - 0.5) ** 2) * 0.2 * (v > 0.6)
    store('ceiling', color, height, 0.9 - bar * 0.4 - fine * 0.05, 0.0, 16)


def metal():
    n = 1024
    big, mid, fine = spread(noise(n, n, 1.6)), spread(noise(n, n, 1.0)), spread(noise(n, n, 0.45))
    drag = spread(noise(n, n, 0.9, (1.0, 0.06)))
    chip = level(big * 0.55 + mid * 0.45, 0.72, 0.735)
    rim = np.clip(blur(chip, 4) - chip, 0, 1)
    paint = np.ones((n, n, 3), np.float32) * 0.72 * (0.9 + mid[..., None] * 0.16)
    rust = mix(tone('#3c2113'), tone('#8a4b22'), fine)
    steel = mix(tone('#5c5a55'), tone('#8a8780'), drag)
    bare = mix(steel, rust, level(mid + fine * 0.4, 0.75, 1.05))
    color = mix(paint, bare, chip)
    color = mix(color, tone('#5a3a22')[None, None], rim * 0.75)
    scratch = level(drag, 0.8, 0.86) * level(noise(n, n, 1.3), 0.5, 0.6)
    color = mix(color, tone('#a5a297')[None, None], scratch * 0.35)
    color = mix(color, tone('#2b2519')[None, None], level(big, 0.1, 0.95) * 0.3)
    height = 0.6 - chip * 0.09 + rim * 0.03 + fine * chip * 0.07 - scratch * 0.02 + mid * 0.02
    store('metal', color, height, 0.4 + fine * 0.14 + chip * 0.3 - scratch * 0.12, np.clip(chip * 0.6 + scratch * 0.6, 0, 1), 20, (512, 512))


def wood():
    n = 1024
    warp = (noise(n, n, 1.7) - 0.5) * 110
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    plank = np.floor(yy / 256)
    rings = np.sin((yy + warp + plank * 77) * 0.115 + np.sin(xx * 2 * np.pi / n) * 2.2) * 0.5 + 0.5
    grain = spread(noise(n, n, 0.75, (0.05, 1.0)).T.T)
    grain = spread(noise(n, n, 0.7, (0.03, 1.0)))
    if np.abs(np.diff(grain, axis=0)).mean() < np.abs(np.diff(grain, axis=1)).mean():
        grain = grain.T
    fine, mid = spread(noise(n, n, 0.5)), spread(noise(n, n, 1.2))
    color = mix(tone('#7a5c3c'), tone('#a98259'), rings * 0.5 + grain * 0.5)
    color *= 0.88 + 0.12 * np.sin(plank * 5.1)[..., None]
    seam = level(np.minimum(yy % 256, 256 - yy % 256), 3, 0)
    color = mix(color, tone('#191008')[None, None], seam * 0.9)
    worn = level(mid, 0.55, 0.9)
    color = mix(color, tone('#4a3b2b')[None, None], worn * 0.6)
    gouge = level(grain, 0.9, 0.97)
    color *= 1 - gouge[..., None] * 0.4
    store('wood', color * 1.1, 0.5 + grain * 0.06 + rings * 0.03 - seam * 0.2 - gouge * 0.08, 0.52 + worn * 0.3 + fine * 0.08, 0.0, 18, (512, 512))


def cloth():
    n = 1024
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    weave = (np.sin(xx * np.pi / 4) * np.sin(yy * np.pi / 4)) * 0.5 + 0.5
    fold, mid = spread(noise(n, n, 1.8, (1.0, 0.4))), spread(noise(n, n, 1.3))
    color = np.ones((n, n, 3), np.float32) * 0.78 * (0.86 + weave[..., None] * 0.12)
    stain = level(mid, 0.62, 0.66) * (1 - level(mid, 0.66, 0.95) * 0.6)
    color = mix(color, tone('#6d5532')[None, None], stain * 0.5)
    store('cloth', color * (0.75 + fold[..., None] * 0.3), 0.4 + fold * 0.5 + weave * 0.012, np.full((n, n), 0.93, np.float32), 0.0, 22, (512, 512))


def skin():
    n = 1024
    mid, fine, big = spread(noise(n, n, 1.2)), spread(noise(n, n, 0.6)), spread(noise(n, n, 1.7))
    c = cracks(n, n, 170, 3.5)
    c2 = cracks(n, n, 900, 1.6)
    color = mix(tone('#a59c90'), tone('#c2b9aa'), mid)
    color = mix(color, tone('#7b6a72')[None, None], level(big, 0.55, 0.95) * 0.5)
    color = mix(color, tone('#2a1113')[None, None], np.clip(c * 1.1, 0, 1) * 0.92)
    color *= 1 - c2[..., None] * 0.18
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
