import json
import struct
import sys
import zlib
from pathlib import Path

import fast_simplification
import numpy as np
from skimage.measure import marching_cubes

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else 'client/public/models')
OUT.mkdir(parents=True, exist_ok=True)
KIND = np.array([0.0, 0.25, 0.75, 0.5, 1.0, 0.0])
A = lambda *v: np.array(v, np.float32)


def wobble(p, scale, seed):
    r = np.random.default_rng(seed)
    out = np.zeros(p.shape[:-1], np.float32)
    for _ in range(7):
        k = r.normal(0, 1, 3)
        k = k / np.linalg.norm(k) * scale * r.uniform(0.6, 1.6)
        out += np.sin(p @ k.astype(np.float32) + r.uniform(0, 6.28))
    return out / 7


def capsule(p, a, b, ra, rb, squash=None):
    q, a, b = p, A(*a), A(*b)
    if squash is not None:
        s = 1 / A(*squash)
        c = (a + b) / 2
        q, a, b = (p - c) * s + c, (a - c) * s + c, (b - c) * s + c
    d = b - a
    t = np.clip(((q - a) @ d) / max(1e-9, d @ d), 0, 1)
    dist = np.linalg.norm(q - a - t[..., None] * d, axis=-1) - (ra + (rb - ra) * t)
    return dist * (min(squash) if squash is not None else 1)


def ball(p, c, r):
    r = A(*r)
    k = np.linalg.norm((p - A(*c)) / r, axis=-1)
    return (k - 1) * r.min() * np.clip(k, 0.6, 1.4)


def blend(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def curve(points, n=14):
    p = np.array(points, float)
    t = np.linspace(0, len(p) - 1, n)
    i = np.clip(t.astype(int), 0, len(p) - 2)
    f = (t - i)[:, None]
    g = lambda j: p[np.clip(j, 0, len(p) - 1)]
    a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3)


class Sculpt:
    def __init__(self, lo, hi, step):
        self.lo, self.step = A(*lo), step
        n = np.ceil((A(*hi) - self.lo) / step).astype(int) + 1
        axes = [self.lo[i] + np.arange(n[i], dtype=np.float32) * step for i in range(3)]
        self.p = np.stack(np.meshgrid(*axes, indexing='ij'), -1)
        self.f = np.full(self.p.shape[:3], 9, np.float32)
        self.tint = np.zeros(self.p.shape[:3], np.uint8)

    def region(self, points, pad):
        pts = np.array(points, np.float32)
        lo = np.maximum(0, ((pts.min(0) - pad - self.lo) / self.step).astype(int))
        hi = np.minimum(self.f.shape, ((pts.max(0) + pad - self.lo) / self.step).astype(int) + 2)
        return tuple(slice(a, max(a + 1, b)) for a, b in zip(lo, hi))

    def put(self, d, s, k, tint):
        old = self.f[s]
        if tint is not None:
            self.tint[s] = np.where(d < old, tint, self.tint[s])
        self.f[s] = blend(old, d, k)

    def limb(self, a, b, ra, rb, k=0.02, tint=None, squash=None):
        s = self.region([a, b], max(ra, rb) * (max(1, *squash) if squash else 1) + k * 2 + 0.03)
        self.put(capsule(self.p[s], a, b, ra, rb, squash), s, k, tint)
        return self

    def both(self, a, b, ra, rb, k=0.02, tint=None, squash=None):
        for m in (1, -1):
            self.limb((a[0] * m, *a[1:]), (b[0] * m, *b[1:]), ra, rb, k, tint, squash)
        return self

    def rope(self, points, r, k=0.008, tint=None, n=14, taper=1.0):
        c = curve(points, n)
        for i, (a, b) in enumerate(zip(c, c[1:])):
            ra, rb = r * (1 + (taper - 1) * i / n), r * (1 + (taper - 1) * (i + 1) / n)
            self.limb(tuple(a), tuple(b), ra, rb, k, tint)
        return self

    def blob(self, c, r, k=0.02, tint=None):
        s = self.region([c], max(r) + k * 2 + 0.03)
        self.put(ball(self.p[s], c, r), s, k, tint)
        return self

    def dig(self, d, s, k, tint=None):
        old = self.f[s]
        new = -blend(-old, d, k)
        if tint is not None:
            self.tint[s] = np.where(np.abs(d) < k * 0.8, tint, self.tint[s])
        self.f[s] = new

    def mesh(self, triangles):
        v, t, _, _ = marching_cubes(self.f, 0)
        v = v * self.step + self.lo
        if len(t) > triangles:
            v, t = fast_simplification.simplify(v.astype(np.float32), t.astype(np.int32), 1 - triangles / len(t), agg=4)
        i = np.clip(((v - self.lo) / self.step), 0, np.array(self.f.shape) - 1.01)
        g = np.zeros_like(v)
        for ax in range(3):
            e = np.zeros(3)
            e[ax] = 0.8
            g[:, ax] = self.sample(i + e) - self.sample(i - e)
        n = g / np.maximum(1e-9, np.linalg.norm(g, axis=1, keepdims=True))
        fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
        if (fn * n[t[:, 0]]).sum() < 0:
            t = t[:, ::-1]
        occ = np.zeros(len(v))
        for d in (0.012, 0.03, 0.06, 0.1):
            occ += np.clip((d - self.sample(i + n * d / self.step)) / d, 0, 1)
        ti = np.round(i - n * 0.5).astype(int)
        ti = np.clip(ti, 0, np.array(self.f.shape) - 1)
        return v.astype(np.float32), n.astype(np.float32), t.astype(np.uint32), 1 - occ / 4, self.tint[ti[:, 0], ti[:, 1], ti[:, 2]]

    def sample(self, i):
        i = np.clip(i, 0, np.array(self.f.shape) - 1.001)
        b = i.astype(int)
        f = i - b
        out = 0
        for x in (0, 1):
            for y in (0, 1):
                for z in (0, 1):
                    w = np.abs(1 - x - f[:, 0]) * np.abs(1 - y - f[:, 1]) * np.abs(1 - z - f[:, 2])
                    out = out + w * self.f[b[:, 0] + x, b[:, 1] + y, b[:, 2] + z]
        return out


def weights(v, bones, only=None, reach=0.215):
    names = [b[0] for b in bones]
    use = [i for i, b in enumerate(bones) if b[3] is not None and (only is None or b[0] in only)]
    d = np.stack([np.maximum(1e-4, capsule(v, bones[i][2], bones[i][3], bones[i][4], bones[i][4]) + bones[i][4]) for i in use], 1)
    for j, i in enumerate(use):
        n = names[i]
        if n[:3] == 'arm':
            d[:, j] += np.where((np.abs(v[:, 0]) < reach - 0.035) & (v[:, 1] < bones[3][3][1] - 0.02), 9, 0)
        if n[:4] in ('hand', 'fing', 'fore') or n[:3] == 'tip':
            d[:, j] += np.where((np.abs(v[:, 0]) < reach) & (v[:, 1] < bones[1][2][1] + 0.2), 9, 0)
        elif n[:5] in ('thigh', 'shinL', 'shinR') or n == 'hips':
            d[:, j] += np.where(np.abs(v[:, 0]) > reach, 9, 0)
    order = np.argsort(d, 1)[:, :4]
    near = np.take_along_axis(d, order, 1)
    w = 1 / near ** 5
    w[near > near[:, :1] * 2.4] = 0
    w /= w.sum(1, keepdims=True)
    if w.shape[1] < 4:
        pad = 4 - w.shape[1]
        w, order = np.pad(w, ((0, 0), (0, pad))), np.pad(order, ((0, 0), (0, pad)))
    return np.array(use)[order].astype(np.uint8), w


def write(name, parts, bones):
    pos, nor, tri, col, si, sw = [], [], [], [], [], []
    base = 0
    for v, n, t, c, i, w in parts:
        pos.append(v)
        nor.append(n)
        tri.append(t + base)
        col.append(c)
        si.append(i)
        sw.append(w)
        base += len(v)
    pos, nor, tri, col, si, sw = map(np.concatenate, (pos, nor, tri, col, si, sw))
    lo, hi = pos.min(0), pos.max(0)
    q = np.round((pos - lo) / (hi - lo) * 65535).astype('<u2')
    wq = np.round(sw * 255).astype(np.int32)
    wq[:, 0] += 255 - wq.sum(1)
    index = {b[0]: i for i, b in enumerate(bones)}
    head = json.dumps({
        'vertices': len(pos), 'triangles': len(tri), 'min': lo.tolist(), 'max': hi.tolist(),
        'bones': [{'name': b[0], 'parent': index.get(b[1], -1), 'at': [round(float(x), 4) for x in b[2]]} for b in bones]
    }).encode()
    head += b' ' * (-len(head) % 4)
    col[:, 3] = np.where(col[:, 3] > 0.5, 1, 0)
    chunks = [q, np.zeros(len(pos), '<u2'), np.round(nor * 127).astype(np.int8), np.zeros(len(pos), np.int8),
              np.round(np.clip(col, 0, 1) * 255).astype(np.uint8), si, wq.astype(np.uint8), tri.astype('<u4')]
    planes = [chunks[0].tobytes(), chunks[2].tobytes(), chunks[4].tobytes(), chunks[5].tobytes(), chunks[6].tobytes()]
    body = b''
    for p in planes:
        body += p + b'\0' * (-len(p) % 4)
    body += chunks[7].tobytes()
    raw = struct.pack('<I', len(head)) + head + body
    z = zlib.compressobj(9, zlib.DEFLATED, 31)
    data = z.compress(raw) + z.flush()
    (OUT / f'{name}.bin').write_bytes(data)
    print(name, len(pos), 'vertices', len(tri), 'triangles', len(data) // 1024, 'KB')


def remnant():
    hip, knee, ankle = 1.26, 0.68, 0.085
    sh, el, wr = 2.02, 1.42, 0.8
    b = Sculpt((-0.52, -0.02, -0.34), (0.52, 2.36, 0.3), 0.0072)
    b.limb((0, 1.24, 0.01), (0, 1.34, 0.0), 0.085, 0.07, 0.03, squash=(1.45, 1, 1))
    b.both((0.115, 1.33, -0.03), (0.06, 1.24, -0.055), 0.022, 0.018, 0.02)
    b.limb((0, 1.34, 0.005), (0, 1.62, 0.02), 0.074, 0.08, 0.04, squash=(1.25, 1, 0.85))
    b.limb((0, 1.62, 0.012), (0, 1.94, -0.004), 0.104, 0.119, 0.03, squash=(1.4, 1, 0.94))
    b.both((0.03, 1.36, 0.075), (0.032, 1.95, 0.09), 0.02, 0.018, 0.018)
    for i in range(15):
        y = 1.3 + i * 0.05
        b.blob((0, y, 0.088 + 0.02 * np.sin(i / 3.0)), (0.013, 0.017, 0.022), 0.016)
    for i in range(8):
        y = 1.96 - i * 0.047
        w = [0.09, 0.125, 0.146, 0.156, 0.158, 0.152, 0.14, 0.118][i]
        for s in (1, -1):
            front = 0.022 if i < 6 else 0.05 + (i - 6) * 0.03
            b.rope([(0.012 * s, y + 0.03, 0.085), (w * 0.72 * s, y + 0.025, 0.08), (w * s, y, 0.0), (w * 0.72 * s, y - 0.03, -0.088), (front * s, y - 0.035 + (0.012 * i if i > 3 else 0), -0.118 + (0.014 * max(0, i - 4)))], 0.0098, 0.021)
    b.limb((0, 1.97, -0.105), (0, 1.74, -0.12), 0.017, 0.013, 0.014, squash=(1.5, 1, 0.8))
    for s in (1, -1):
        b.rope([(0.02 * s, 1.985, -0.112), (0.09 * s, 2.02, -0.1), (0.16 * s, 2.04, -0.03), (0.2 * s, 2.03, 0.0)], 0.0125, 0.012)
        b.limb((0.1 * s, 1.98, 0.085), (0.13 * s, 1.82, 0.095), 0.034, 0.016, 0.02, squash=(1.2, 1, 0.6))
        b.limb((0.2 * s, sh, 0), (0.214 * s, 1.95, 0), 0.046, 0.034, 0.026)
        b.limb((0.21 * s, 1.97, 0.0), (0.262 * s, el, 0.0), 0.038, 0.03, 0.022)
        b.limb((0.222 * s, 1.86, -0.02), (0.246 * s, 1.62, -0.022), 0.027, 0.022, 0.024)
        b.blob((0.264 * s, el, 0.012), (0.031, 0.038, 0.032), 0.016)
        b.limb((0.264 * s, el - 0.01, 0), (0.3 * s, wr, -0.03), 0.032, 0.0185, 0.018)
        b.limb((0.268 * s, el - 0.05, -0.012), (0.282 * s, 1.16, -0.018), 0.026, 0.014, 0.02)
        b.rope([(0.277 * s, 1.3, -0.03), (0.29 * s, 1.0, -0.036), (0.3 * s, 0.82, -0.044)], 0.0052, 0.009)
        b.blob((0.303 * s, wr - 0.052, -0.034), (0.022, 0.056, 0.037), 0.014)
        for f in range(4):
            z = -0.066 + f * 0.0225
            l = [0.27, 0.31, 0.3, 0.24][f]
            top = (0.304 * s, wr - 0.09, z)
            mid = (0.314 * s, wr - 0.09 - l * 0.46, z * 1.35 + 0.012)
            tip = (0.302 * s, wr - 0.09 - l, z * 1.6 + 0.02)
            b.limb(top, mid, 0.0095, 0.0078, 0.009)
            b.blob(mid, (0.0112, 0.0125, 0.0112), 0.006)
            b.limb(mid, tip, 0.0078, 0.0032, 0.006)
        b.limb((0.296 * s, wr - 0.03, -0.062), (0.29 * s, wr - 0.13, -0.118), 0.011, 0.008, 0.012)
        b.limb((0.29 * s, wr - 0.13, -0.118), (0.292 * s, wr - 0.21, -0.128), 0.0078, 0.0034, 0.006)
        b.limb((0.086 * s, hip, 0), (0.098 * s, 0.98, -0.012), 0.07, 0.055, 0.034)
        b.limb((0.098 * s, 0.98, -0.012), (0.104 * s, knee + 0.03, -0.004), 0.053, 0.034, 0.026)
        b.blob((0.104 * s, knee, -0.02), (0.033, 0.041, 0.034), 0.016)
        b.limb((0.105 * s, knee - 0.03, 0.0), (0.108 * s, 0.46, 0.022), 0.035, 0.036, 0.022)
        b.limb((0.108 * s, 0.46, 0.018), (0.11 * s, ankle, 0.018), 0.034, 0.019, 0.02)
        b.rope([(0.105 * s, knee - 0.06, -0.024), (0.108 * s, 0.35, -0.008), (0.11 * s, 0.12, -0.002)], 0.0075, 0.014)
        b.blob((0.124 * s, ankle + 0.01, 0.018), (0.0125, 0.0155, 0.0125), 0.008)
        b.limb((0.11 * s, 0.042, 0.05), (0.112 * s, 0.03, -0.12), 0.029, 0.019, 0.02, squash=(1.15, 0.85, 1))
        for f in range(5):
            x = 0.083 + f * 0.0135
            b.limb((x * s, 0.022, -0.115), (x * s, 0.013, -0.175 + abs(f - 1) * 0.011), 0.0095, 0.0062, 0.006)
    b.limb((0, 2.0, 0.0), (0, 2.2, -0.03), 0.052, 0.045, 0.028)
    for s in (1, -1):
        b.rope([(0.018 * s, 1.99, -0.108), (0.03 * s, 2.08, -0.075), (0.044 * s, 2.2, -0.03)], 0.0095, 0.009)
        b.limb((0.07 * s, 2.03, 0.02), (0.032 * s, 2.16, 0.02), 0.026, 0.02, 0.03)
    creases = np.sin(b.p[..., 1] * 150 + wobble(b.p, 22, 12) * 5) * np.clip(1 - np.abs(b.p[..., 1] - 1.45) / 0.18, 0, 1) * 0.0022
    b.f += wobble(b.p, 34, 3) * 0.0026 + wobble(b.p, 95, 4) * 0.0009 + creases
    body = b.mesh(20000)

    g = Sculpt((-0.31, 0.6, -0.29), (0.31, 2.1, 0.29), 0.0054)
    x, y, z = g.p[..., 0], g.p[..., 1], g.p[..., 2]
    at = [0.6, 0.9, 1.2, 1.38, 1.62, 1.86, 1.93, 2.1]
    rx = np.interp(y, at, [0.27, 0.245, 0.205, 0.165, 0.18, 0.196, 0.2, 0.2])
    rz = np.interp(y, at, [0.22, 0.2, 0.165, 0.135, 0.142, 0.15, 0.142, 0.142]) * np.sqrt(np.clip(1 - (np.clip(y - 1.9, 0, 1) / 0.165) ** 2, 0.004, 1))
    a = np.arctan2(x, z)
    loose = np.clip((1.62 - y) * 1.5, 0.3, 1.1)
    folds = (np.sin(a * 11 + y * 3 + wobble(g.p, 6, 31) * 2) * 0.55 + np.sin(a * 19 - y * 5) * 0.25) * 0.016 * loose + wobble(g.p, 24, 32) * 0.007
    k = np.sqrt((x / rx) ** 2 + (z / rz) ** 2)
    shell = np.abs((k - 1) * np.minimum(rx, rz) * 0.9 + folds) - 0.0046
    hem = 0.8 + wobble(np.stack([np.sin(a), np.cos(a), a * 0], -1).astype(np.float32), 5, 33) * 0.2 + np.abs(np.sin(a * 13 + wobble(g.p, 9, 35) * 2)) ** 3 * 0.09
    neck = 0.066 - np.sqrt(x ** 2 + (np.maximum(0, y - 1.93) * -0.2) ** 2)
    neck = np.where(y > 1.9 + np.clip(z, -1, 0) * 0.5, neck, -1)
    sleeve = np.minimum(np.abs(x) - 0.168, y - 1.76)
    torn = np.minimum(x + 0.03, y - 1.86 - x * 0.5 + wobble(g.p, 40, 34) * 0.02)
    rips = 0.02 - np.abs(np.sin(a * 2.5 + 0.8)) * 0.16 - np.clip(y - 1.12, 0, 1) * 0.35
    g.f = np.max([shell, hem - y, neck, sleeve, torn, rips], 0).astype(np.float32)
    g.tint[:] = 0
    gown = g.mesh(9000)

    h = Sculpt((-0.17, 2.1, -0.28), (0.17, 2.62, 0.16), 0.0029)
    h.limb((0, 2.06, -0.012), (0, 2.24, -0.036), 0.043, 0.039, 0.02)
    h.blob((0, 2.44, -0.035), (0.098, 0.122, 0.122), 0.02)
    h.blob((0, 2.33, -0.07), (0.07, 0.115, 0.082), 0.05)
    h.both((0.062, 2.41, -0.118), (0.078, 2.37, -0.06), 0.017, 0.012, 0.022)
    h.both((0.02, 2.475, -0.142), (0.066, 2.47, -0.115), 0.0125, 0.011, 0.014)
    h.both((0.055, 2.34, -0.075), (0.026, 2.235, -0.128), 0.0145, 0.012, 0.018)
    h.limb((-0.024, 2.228, -0.13), (0.024, 2.228, -0.13), 0.0135, 0.0135, 0.014)
    s = h.region([(0, 2.36, -0.13)], 0.2)
    d = ball(h.p[s], (0, 2.352, -0.158), (0.05, 0.106, 0.082))
    d = blend(d, ball(h.p[s], (0.027, 2.43, -0.15), (0.024, 0.026, 0.05)), 0.02)
    d = blend(d, ball(h.p[s], (-0.027, 2.43, -0.15), (0.024, 0.026, 0.05)), 0.02)
    h.dig(d, s, 0.012, 1)
    r = np.random.default_rng(6)
    for i in range(13):
        x = -0.042 + i * 0.007
        top, low = 2.45 - abs(x) * 0.7 + r.uniform(-0.01, 0.01), 2.25 + abs(x) * 0.9 + r.uniform(-0.006, 0.01)
        z = -0.128 + abs(x) * 0.5
        h.rope([(x * 1.05, top, z - 0.002), (x * 0.8 + r.uniform(-0.006, 0.006), (top + low) / 2 + 0.02, z + r.uniform(0.002, 0.018)), (x * 1.1, low, z - 0.004)], r.uniform(0.0021, 0.0038), 0.005, 0, 9)
    for i in range(16):
        a = r.uniform(-1.5, 1.5)
        x, z0 = np.sin(a) * 0.092, np.cos(a) * 0.1 - 0.02
        l = r.uniform(0.06, 0.26)
        h.rope([(x, 2.5 + r.uniform(-0.03, 0.04), z0), (x * 1.12, 2.46 - l * 0.4, z0 + 0.018), (x * 1.08, 2.46 - l, z0 + 0.014)], 0.0028, 0.006, 2, 8, 0.6)
    h.f += wobble(h.p, 70, 8) * 0.0012 + wobble(h.p, 190, 9) * 0.0005
    head = h.mesh(13000)

    bones = [('root', None, (0, 0, 0), None, 0), ('hips', 'root', (0, 1.28, 0), (0, 1.36, 0.01), 0.1), ('spine', 'hips', (0, 1.38, 0.02), (0, 1.62, 0.03), 0.08),
             ('chest', 'spine', (0, 1.66, 0.03), (0, 1.97, 0.0), 0.13), ('neck', 'chest', (0, 2.02, 0.01), (0, 2.18, -0.03), 0.045), ('head', 'neck', (0, 2.22, -0.03), (0, 2.5, -0.04), 0.1)]
    for n, s in (('L', 1), ('R', -1)):
        bones += [(f'arm{n}', 'chest', (0.21 * s, 2.0, 0), (0.262 * s, el, 0), 0.034), (f'fore{n}', f'arm{n}', (0.264 * s, el, 0), (0.3 * s, wr, -0.03), 0.024),
                  (f'hand{n}', f'fore{n}', (0.3 * s, wr, -0.03), (0.304 * s, wr - 0.09, -0.034), 0.03), (f'finger{n}', f'hand{n}', (0.305 * s, wr - 0.1, -0.034), (0.313 * s, wr - 0.21, -0.03), 0.03),
                  (f'tip{n}', f'finger{n}', (0.313 * s, wr - 0.225, -0.03), (0.303 * s, wr - 0.37, -0.03), 0.032),
                  (f'thigh{n}', 'hips', (0.088 * s, hip, 0), (0.104 * s, knee, -0.004), 0.048), (f'shin{n}', f'thigh{n}', (0.104 * s, knee, -0.006), (0.11 * s, ankle, 0.018), 0.026),
                  (f'foot{n}', f'shin{n}', (0.11 * s, ankle, 0.018), (0.112 * s, 0.03, -0.11), 0.03)]

    def finish(m, only, hollow, cloth=0):
        v, n, t, ao, tint = m
        i, w = weights(v, bones, only)
        extremity = np.clip((np.abs(v[:, 0]) - 0.24) * 6, 0, 1) * np.clip((1.3 - v[:, 1]) * 1.6, 0, 1)
        stain = np.clip(extremity + np.clip((0.4 - v[:, 1]) * 1.6, 0, 0.7), 0, 1)
        dark = np.where(tint == 1, 1.0, np.where(tint == 2, 0.8, 0)) if hollow else np.zeros(len(v))
        return v, n, t, np.stack([dark, np.clip(stain + cloth * (0.42 + wobble(v, 9, 40) * 0.8 + np.clip(1.25 - v[:, 1], 0, 0.5)), 0, 1), ao, np.full(len(v), cloth)], 1), i, w

    write('remnant', [finish(body, None, False), finish(head, ['neck', 'head'], True), finish(gown, ['hips', 'spine', 'chest', 'thighL', 'thighR'], False, 1)], bones)


def person():
    hip, knee, ankle = 0.93, 0.5, 0.09
    b = Sculpt((-0.42, -0.02, -0.24), (0.42, 1.86, 0.36), 0.0062)
    SUIT, GEAR, SKIN, RUBBER, TEAM = 0, 1, 2, 3, 5
    b.limb((0, 0.92, 0), (0, 1.08, 0), 0.124, 0.122, 0.05, SUIT, (1.32, 1, 0.98))
    b.limb((0, 0.93, 0.0), (0, 0.985, 0.0), 0.134, 0.128, 0.006, SUIT, (1.3, 1, 1))
    b.limb((0, 1.08, 0), (0, 1.32, 0.004), 0.122, 0.138, 0.05, SUIT, (1.36, 1, 0.96))
    b.limb((-0.135, 1.4, 0.012), (0.135, 1.4, 0.012), 0.074, 0.074, 0.05, SUIT)
    for s in (1, -1):
        b.limb((0.178 * s, 1.4, 0.01), (0.235 * s, 1.14, 0.012), 0.072, 0.06, 0.03, SUIT)
        b.limb((0.2 * s, 1.31, 0.011), (0.212 * s, 1.255, 0.011), 0.071, 0.069, 0.003, TEAM)
        b.limb((0.235 * s, 1.14, 0.012), (0.275 * s, 0.9, -0.03), 0.059, 0.049, 0.022, SUIT)
        b.limb((0.272 * s, 0.925, -0.026), (0.276 * s, 0.885, -0.033), 0.047, 0.044, 0.006, RUBBER)
        b.blob((0.283 * s, 0.835, -0.042), (0.026, 0.05, 0.043), 0.014, RUBBER)
        for f in range(4):
            z = -0.075 + f * 0.021
            b.limb((0.285 * s, 0.8, z), (0.29 * s, 0.755, z + 0.002), 0.0115, 0.0105, 0.007, RUBBER)
            b.limb((0.29 * s, 0.755, z + 0.002), (0.278 * s, 0.72, z + 0.004), 0.0105, 0.009, 0.006, RUBBER)
        b.limb((0.273 * s, 0.852, -0.074), (0.262 * s, 0.795, -0.096), 0.0135, 0.0105, 0.01, RUBBER)
        b.limb((0.088 * s, hip, 0), (0.1 * s, knee + 0.02, -0.004), 0.098, 0.079, 0.035, SUIT)
        b.blob((0.1 * s, knee, -0.045), (0.05, 0.075, 0.042), 0.008, GEAR)
        b.limb((0.1 * s, knee + 0.02, -0.004), (0.103 * s, 0.2, 0.01), 0.076, 0.07, 0.03, SUIT)
        b.limb((0.103 * s, 0.25, 0.01), (0.104 * s, 0.17, 0.01), 0.066, 0.062, 0.008, GEAR)
        b.limb((0.104 * s, 0.18, 0.012), (0.105 * s, 0.07, 0.014), 0.058, 0.053, 0.014, GEAR)
        b.limb((0.105 * s, 0.048, 0.03), (0.107 * s, 0.042, -0.125), 0.053, 0.047, 0.018, GEAR, (1, 0.9, 1))
        s_ = b.region([(0.106 * s, 0, 0.09), (0.106 * s, 0, -0.18)], 0.08)
        q = b.p[s_]
        sole = np.maximum(np.abs(q[..., 1] - 0.012) - 0.012, capsule(q * A(1, 0, 1), (0.105 * s, 0, 0.036), (0.108 * s, 0, -0.125), 0.059, 0.053))
        b.put(sole, s_, 0.004, RUBBER)
        b.rope([(0.1 * s, 1.03, 0.12), (0.125 * s, 1.02, -0.112), (0.115 * s, 1.24, -0.145), (0.105 * s, 1.455, -0.05), (0.095 * s, 1.465, 0.07)], 0.0165, 0.004, GEAR)
        b.blob((0.155 * s, 0.77, 0.0), (0.045, 0.085, 0.06), 0.008, SUIT)
        b.limb((0.07 * s, 1.24, -0.125), (0.07 * s, 1.17, -0.125), 0.042, 0.042, 0.006, GEAR, (1, 1, 0.6))
    b.limb((-0.128, 1.0, 0), (0.128, 1.0, 0), 0.14, 0.14, 0.003, GEAR, (0.72, 0.17, 0.98))
    b.limb((0.12, 1.0, -0.118), (0.12, 0.95, -0.12), 0.026, 0.024, 0.006, GEAR)
    for y, r, z in ((1.13, 0.105, 0.19), (1.27, 0.115, 0.195), (1.38, 0.1, 0.18)):
        b.limb((-0.075, y, z), (0.075, y, z), r * 0.86, r * 0.86, 0.03, GEAR, (1, 1, 0.8))
    b.limb((-0.06, 1.12, 0.285), (0.06, 1.12, 0.285), 0.05, 0.05, 0.01, GEAR, (1, 1.1, 0.7))
    b.limb((-0.14, 1.5, 0.17), (0.14, 1.5, 0.17), 0.046, 0.046, 0.008, SUIT)
    b.limb((0, 1.43, 0.012), (0, 1.55, 0), 0.064, 0.058, 0.02, SUIT)
    b.rope([(0.0, 1.525, 0.085), (0.092, 1.515, 0.03), (0.064, 1.49, -0.066), (0, 1.47, -0.088), (-0.064, 1.49, -0.066), (-0.092, 1.515, 0.03), (0.0, 1.525, 0.085)], 0.031, 0.008, SUIT, 18)
    folds = wobble(b.p * A(1, 2.4, 1), 24, 11) * 0.011 + wobble(b.p, 60, 12) * 0.0022
    b.f += folds * (b.tint == SUIT) * np.clip((b.p[..., 1] - 0.12) * 5, 0, 1)
    body = b.mesh(20000)

    h = Sculpt((-0.16, 1.44, -0.27), (0.16, 1.88, 0.19), 0.0034)
    h.limb((0, 1.45, 0.01), (0, 1.56, 0), 0.058, 0.056, 0.02, SKIN)
    h.blob((0, 1.7, -0.002), (0.078, 0.092, 0.097), 0.02, SKIN)
    h.blob((0, 1.632, -0.034), (0.057, 0.072, 0.062), 0.04, SKIN)
    h.both((0.014, 1.705, -0.09), (0.052, 1.702, -0.07), 0.0105, 0.01, 0.014, SKIN)
    h.both((0.045, 1.655, -0.072), (0.058, 1.65, -0.045), 0.0135, 0.012, 0.018, SKIN)
    h.limb((0, 1.692, -0.094), (0, 1.652, -0.114), 0.008, 0.0125, 0.012, SKIN)
    h.both((0.078, 1.67, 0.004), (0.08, 1.645, 0.0), 0.0115, 0.0085, 0.006, SKIN, (0.6, 1.3, 1.1))
    for m in (1, -1):
        s = h.region([(0.031 * m, 1.683, -0.09)], 0.06)
        h.dig(ball(h.p[s], (0.031 * m, 1.683, -0.098), (0.016, 0.0095, 0.018)), s, 0.012)
        h.blob((0.031 * m, 1.682, -0.079), (0.0118, 0.0118, 0.0118), 0.0015, 4)
        h.blob((0.043 * m, 1.61, -0.112), (0.026, 0.026, 0.022), 0.004, GEAR)
    h.blob((0, 1.625, -0.082), (0.054, 0.052, 0.046), 0.01, RUBBER)
    h.rope([(0.04, 1.63, -0.09), (0.075, 1.648, -0.03), (0.082, 1.65, 0.05), (0, 1.652, 0.102), (-0.082, 1.65, 0.05), (-0.075, 1.648, -0.03), (-0.04, 1.63, -0.09)], 0.0062, 0.003, RUBBER, 20)
    s = h.region([(0, 1.75, 0)], 0.16)
    q = h.p[s]
    cap = np.maximum(ball(q, (0, 1.712, 0.002), (0.107, 0.116, 0.126)), 1.722 - q[..., 1] + 0.05 * np.clip(q[..., 2], 0, 1))
    rib = np.exp(-(q[..., 0] / 0.012) ** 2) * 0.007
    cap -= rib * np.clip((q[..., 1] - 1.74) * 20, 0, 1)
    h.put(cap, s, 0.004, TEAM)
    brim = np.maximum(ball(q, (0, 1.722, -0.09), (0.09, 0.03, 0.075)), np.abs(q[..., 1] - 1.722) - 0.005)
    h.put(brim, s, 0.004, TEAM)
    h.rope([(0, 1.728, -0.122), (0.09, 1.725, -0.06), (0.107, 1.722, 0.02), (0.058, 1.72, 0.108), (0, 1.718, 0.127), (-0.058, 1.72, 0.108), (-0.107, 1.722, 0.02), (-0.09, 1.725, -0.06), (0, 1.728, -0.122)], 0.007, 0.003, TEAM, 34)
    h.limb((-0.02, 1.772, -0.12), (0.02, 1.772, -0.12), 0.019, 0.019, 0.003, RUBBER)
    head = h.mesh(11000)

    bones = [('root', None, (0, 0, 0), None, 0), ('hips', 'root', (0, 0.95, 0), (0, 1.02, 0), 0.13), ('spine', 'hips', (0, 1.04, 0), (0, 1.2, 0), 0.13),
             ('chest', 'spine', (0, 1.22, 0), (0, 1.42, 0.02), 0.15), ('neck', 'chest', (0, 1.46, 0.01), (0, 1.54, 0), 0.05), ('head', 'neck', (0, 1.56, 0), (0, 1.76, 0), 0.09)]
    for n, s in (('L', 1), ('R', -1)):
        bones += [(f'arm{n}', 'chest', (0.18 * s, 1.41, 0.01), (0.235 * s, 1.15, 0.012), 0.055), (f'fore{n}', f'arm{n}', (0.235 * s, 1.14, 0.012), (0.274 * s, 0.9, -0.03), 0.045),
                  (f'hand{n}', f'fore{n}', (0.276 * s, 0.885, -0.033), (0.284 * s, 0.82, -0.045), 0.04), (f'finger{n}', f'hand{n}', (0.285 * s, 0.8, -0.046), (0.282 * s, 0.73, -0.044), 0.036),
                  (f'thigh{n}', 'hips', (0.09 * s, 0.92, 0), (0.1 * s, 0.52, -0.004), 0.075), (f'shin{n}', f'thigh{n}', (0.1 * s, knee, -0.004), (0.104 * s, 0.13, 0.012), 0.055),
                  (f'foot{n}', f'shin{n}', (0.105 * s, ankle, 0.014), (0.107 * s, 0.045, -0.12), 0.045)]

    def finish(m, only):
        v, n, t, ao, tint = m
        i, w = weights(v, bones, only)
        kind = KIND[np.minimum(tint, 5)]
        return v, n, t, np.stack([kind, np.clip((0.5 - v[:, 1]) * 1.4, 0, 1), ao, tint == 5], 1), i, w

    write('person', [finish(body, None), finish(head, ['neck', 'head'])], bones)


def hands():
    SUIT, GEAR, RUBBER = 0, 1, 3
    solo = [('root', None, (0, 0, 0), (0, 0, 0), 0.01)]

    def finish(m):
        v, n, t, ao, tint = m
        i, w = weights(v, solo)
        return v, n, t, np.stack([KIND[np.minimum(tint, 5)], np.clip(0.25 + wobble(v, 60, 5) * 0.5, 0, 1), ao, tint == 5], 1), i, w

    g = Sculpt((-0.06, -0.24, -0.1), (0.2, 0.07, 0.42), 0.0021)
    g.limb((0.036, -0.004, -0.062), (0.04, -0.008, 0.012), 0.022, 0.026, 0.014, GEAR, (0.8, 1.35, 1))
    for f in range(4):
        z = -0.074 + f * 0.0235
        r = [0.0112, 0.0118, 0.0114, 0.0102][f]
        g.rope([(0.043, 0.004, z), (0.043, -0.022, z - 0.002), (0.02, -0.0365, z - 0.004), (-0.012, -0.032, z - 0.005), (-0.031, -0.01, z - 0.005), (-0.027, 0.01, z - 0.004)], r, 0.0035, GEAR, 18, 0.88)
        g.blob((0.049, -0.004, z), (0.008, 0.0125, 0.0095), 0.003, RUBBER)
        g.blob((0.031, -0.039, z - 0.003), (0.01, 0.006, 0.0085), 0.003, RUBBER)
    g.rope([(0.042, 0.012, 0.014), (0.034, 0.03, -0.012), (0.018, 0.0365, -0.042), (0.004, 0.0335, -0.074)], 0.0142, 0.007, GEAR, 14, 0.82)
    g.blob((0.012, 0.045, -0.052), (0.008, 0.0045, 0.012), 0.003, RUBBER)
    g.limb((0.041, -0.008, 0.012), (0.053, -0.026, 0.08), 0.029, 0.031, 0.02, GEAR)
    g.limb((0.047, -0.018, 0.045), (0.049, -0.021, 0.055), 0.0335, 0.0335, 0.003, RUBBER)
    g.limb((0.053, -0.026, 0.078), (0.06, -0.036, 0.105), 0.036, 0.042, 0.004, GEAR)
    g.limb((0.06, -0.036, 0.1), (0.11, -0.125, 0.4), 0.044, 0.062, 0.004, SUIT)
    g.f += (wobble(g.p * A(1, 1, 2.2), 38, 21) * 0.0055) * (g.tint == SUIT) * np.clip((g.p[..., 2] - 0.09) * 20, 0, 1)
    write('grip', [finish(g.mesh(8000))], solo)

    o = Sculpt((-0.18, -0.14, -0.16), (0.1, 0.05, 0.42), 0.0021)
    o.limb((-0.018, 0, -0.012), (0.018, 0, -0.012), 0.03, 0.03, 0.014, GEAR, (1.1, 0.5, 1.25))
    for i in range(4):
        x, l = -0.032 + i * 0.0212, [0.068, 0.084, 0.08, 0.062][i]
        r = [0.0098, 0.0112, 0.0112, 0.0102][i]
        o.rope([(x * 0.85, 0.002, -0.026), (x * 1.08, 0.007, -0.05 - l * 0.35), (x * 1.2, 0.002, -0.05 - l)], r, 0.005, GEAR, 12, 0.86)
        o.blob((x, 0.0115, -0.046), (0.0095, 0.0055, 0.01), 0.003, RUBBER)
    o.rope([(0.026, -0.004, 0.018), (0.05, -0.006, -0.008), (0.064, -0.009, -0.045)], 0.0135, 0.008, GEAR, 12, 0.85)
    o.limb((0, -0.001, 0.0), (-0.012, -0.008, 0.07), 0.027, 0.03, 0.02, GEAR)
    o.limb((-0.012, -0.008, 0.066), (-0.018, -0.014, 0.095), 0.035, 0.041, 0.004, GEAR)
    o.limb((-0.018, -0.014, 0.09), (-0.09, -0.07, 0.4), 0.043, 0.06, 0.004, SUIT)
    o.f += (wobble(o.p * A(1, 1, 2.2), 38, 31) * 0.0055) * (o.tint == SUIT) * np.clip((o.p[..., 2] - 0.09) * 20, 0, 1)
    write('open', [finish(o.mesh(6000))], solo)


remnant()
person()
hands()
