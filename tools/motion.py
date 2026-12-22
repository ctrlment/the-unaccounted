import gzip
import json
import sys
from pathlib import Path

import numpy as np

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2])
STEPS = 32


def turn(axis, a):
    c, s = np.cos(a), np.sin(a)
    o, z = np.ones_like(a), np.zeros_like(a)
    m = {'X': [[o, z, z], [z, c, -s], [z, s, c]], 'Y': [[c, z, s], [z, o, z], [-s, z, c]], 'Z': [[c, -s, z], [s, c, z], [z, z, o]]}[axis]
    return np.moveaxis(np.array(m), 2, 0)


def load(path):
    head, body = path.read_text().split('MOTION')
    joints, stack, at = [], [], None
    for line in head.split('\n'):
        w = line.split()
        if not w:
            continue
        if w[0] in ('ROOT', 'JOINT', 'End'):
            at = len(joints)
            joints.append(dict(name=w[1] if w[0] != 'End' else joints[stack[-1]]['name'] + 'End', parent=stack[-1] if stack else -1, offset=np.zeros(3), channels=[]))
        elif w[0] == '{':
            stack.append(at)
        elif w[0] == '}':
            stack.pop()
        elif w[0] == 'OFFSET':
            joints[at]['offset'] = np.array(w[1:4], float)
        elif w[0] == 'CHANNELS':
            joints[at]['channels'] = w[2:]
    lines = body.strip().split('\n')
    dt = float(lines[1].split(':')[1])
    data = np.array([l.split() for l in lines[2:] if l.strip()], float)
    n, k, pos, rot = len(data), 0, {}, {}
    for j in joints:
        local, move = np.tile(np.eye(3), (n, 1, 1)), np.tile(j['offset'], (n, 1))
        for c in j['channels']:
            v = data[:, k]
            k += 1
            if 'position' in c:
                move = move.copy()
                move[:, 'XYZ'.index(c[0])] = v
            else:
                local = local @ turn(c[0], np.radians(v))
        if j['parent'] < 0:
            pos[j['name']], rot[j['name']] = move, local
        else:
            p = joints[j['parent']]['name']
            pos[j['name']] = pos[p] + np.einsum('nij,nj->ni', rot[p], move)
            rot[j['name']] = rot[p] @ local
    return pos, rot, dt


def soft(a, w):
    k = np.hanning(w * 2 + 1)
    k /= k.sum()
    p = np.pad(a, ((w, w),) + ((0, 0),) * (a.ndim - 1), mode='edge')
    return np.apply_along_axis(lambda v: np.convolve(v, k, 'valid'), 0, p)


def quat(m):
    w = np.sqrt(np.maximum(0, 1 + m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2])) / 2
    x = np.sqrt(np.maximum(0, 1 + m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2])) / 2 * np.where(m[:, 2, 1] < m[:, 1, 2], -1, 1)
    y = np.sqrt(np.maximum(0, 1 - m[:, 0, 0] + m[:, 1, 1] - m[:, 2, 2])) / 2 * np.where(m[:, 0, 2] < m[:, 2, 0], -1, 1)
    z = np.sqrt(np.maximum(0, 1 - m[:, 0, 0] - m[:, 1, 1] + m[:, 2, 2])) / 2 * np.where(m[:, 1, 0] < m[:, 0, 1], -1, 1)
    return np.stack([x, y, z, w], 1)


def clip(path, first=1, last=None, most=6, show=False):
    pos, rot, dt = load(path)
    zero = {k: v[0] for k, v in rot.items()}
    leg = np.linalg.norm(pos['LeftUpLeg'] - pos['LeftLeg'], axis=1).mean() + np.linalg.norm(pos['LeftLeg'] - pos['LeftFoot'], axis=1).mean()
    floor0 = min(pos['LeftToeBase'][0, 1], pos['RightToeBase'][0, 1])
    tall = (pos['Hips'][0, 1] - floor0) / leg
    heel = {k: (pos[f'{k}Foot'][0, 1] - floor0) / leg for k in ('Left', 'Right')}
    pos = {k: v[first:last] / leg for k, v in pos.items()}
    rot = {k: (v @ zero[k].T)[first:last] for k, v in rot.items()}
    across = pos['LeftUpLeg'] - pos['RightUpLeg'] + (pos['LeftArm'] - pos['RightArm']) * 0.5
    fwd = np.cross(across, [0, 1, 0])
    yaw = np.unwrap(np.arctan2(fwd[:, 0], fwd[:, 2]))
    yaw = soft(yaw[:, None], 70)[:, 0]
    path_ = soft(pos['Hips'] * [1, 0, 1], 60)
    if len(yaw) < 420:
        at = np.arange(len(yaw))
        yaw = np.full(len(yaw), np.median(yaw))
        path_ = np.stack([np.polyval(np.polyfit(at, pos['Hips'][:, k], 1), at) * (k != 1) for k in range(3)], 1)
    back = turn('Y', np.pi - yaw)
    spin = lambda v: np.einsum('nij,nj->ni', back, v)
    ground = np.percentile(np.minimum(pos['LeftToeBase'][:, 1], pos['RightToeBase'][:, 1]), 4)
    speed = np.linalg.norm(np.gradient(path_, dt, axis=0), axis=1)
    feet = {s: spin(pos[f'{s}Foot'] - path_) for s in ('Left', 'Right')}
    toes = {s: pos[f'{s}ToeBase'] for s in ('Left', 'Right')}
    lead = soft(-feet['Left'][:, 2:], 8)[:, 0] - soft(-feet['Right'][:, 2:], 8)[:, 0]
    marks = [i for i in range(3, len(lead) - 3) if lead[i] == lead[max(0, i - 14):i + 15].max() and lead[i] > max(0.12, np.percentile(lead, 90) * 0.45)]
    turning = np.abs(np.gradient(yaw, dt))
    cycles = []
    for a, b in zip(marks, marks[1:]):
        if 0.35 < (b - a) * dt < 3.4 and turning[a:b].max() < 0.7 and lead[a:b].min() < 0:
            cycles.append((a, b))
    if show:
        print(path.name, 'leg', round(leg, 2), 'speed', np.round(np.percentile(speed, [10, 50, 90]), 2), 'cycles', [(a, b, round((b - a) * dt, 2), round(float(speed[a:b].mean()), 2)) for a, b in cycles][:12])
        return
    run = []
    for c in cycles:
        if run and run[-1][1] != c[0]:
            if len(run) >= most:
                break
            run = []
        run.append(c)
    run = run[:most]
    frames, rate, span = [], [], []
    toe = {}
    for s in toes:
        v = np.linalg.norm(np.gradient(soft(toes[s], 5), dt, axis=0), axis=1)
        toe[s] = (v < max(0.35, speed.mean() * 0.2)) & (toes[s][:, 1] < ground + 0.12)
    dirs = lambda a, b: (lambda d: d / np.linalg.norm(d, axis=1, keepdims=True))(spin(pos[b] - pos[a]))
    local = lambda name: quat(np.einsum('nij,njk,nlk->nil', back, rot[name], turn('Y', np.full(len(yaw), np.pi))))
    hips = spin(pos['Hips'] - path_)
    hips[:, 1] = pos['Hips'][:, 1] - ground - tall
    parts = [hips] + [local(n) for n in ('Hips', 'Spine', 'Spine1', 'Neck1', 'Head')]
    for side in ('Right', 'Left'):
        foot = spin(pos[f'{side}Foot'] - path_)
        foot[:, 1] = pos[f'{side}Foot'][:, 1] - ground - heel[side]
        aim = dirs(f'{side}Foot', f'{side}ToeBase')
        parts += [foot, aim, dirs(f'{side}UpLeg', f'{side}Leg'), dirs(f'{side}Arm', f'{side}ForeArm'), dirs(f'{side}ForeArm', f'{side}Hand'), dirs(f'{side}Hand', f'{side}HandIndex1'), toe[side].astype(float)[:, None]]
    whole = np.concatenate(parts, 1)
    for a, b in run:
        t = np.linspace(a, b, STEPS, endpoint=False)
        i, f = np.floor(t).astype(int), (t % 1)[:, None]
        p, q = whole[i], whole[np.minimum(i + 1, len(whole) - 1)].copy()
        for k in range(5):
            s = slice(3 + k * 4, 7 + k * 4)
            q[:, s] *= np.where((p[:, s] * q[:, s]).sum(1, keepdims=True) < 0, -1, 1)
        frames.append(p * (1 - f) + q * f)
        rate.append((b - a) * dt)
        span.append(float(np.linalg.norm(path_[b] - path_[a])))
    all_ = np.concatenate(frames)
    n, tail = len(all_), 5
    for k in range(5):
        s = slice(3 + k * 4, 7 + k * 4)
        for i in range(1, n):
            if (all_[i, s] * all_[i - 1, s]).sum() < 0:
                all_[i, s] *= -1
    for i in range(tail):
        w = (i + 1) / (tail + 1) * 0.5
        all_[n - tail + i] = all_[n - tail + i] * (1 - w) + all_[0] * w
    return all_, [round(v, 3) for v in span], [round(v, 3) for v in rate]


if len(sys.argv) > 3:
    for p in sorted(SRC.rglob('*.bvh')):
        try:
            clip(p, show=True)
        except Exception as e:
            print(p.name, 'skipped', e)
    sys.exit()


PLAN = [
    ('zombie', '104/104_41.bvh', 280, 1400, 6),
    ('hurt', '105/105_24.bvh', 840, 1800, 4),
    ('creep', '077/77_29.bvh', 1270, 1900, 3),
    ('chase', '016/16_55.bvh', 1, None, 2),
    ('walk', '007/07_01.bvh', 1, None, 1),
    ('run', '035/35_20.bvh', 1, None, 1),
    ('crouch', '136/136_09.bvh', 420, 1100, 4),
]
meta, blob = [], []
for name, path, a, b, most in PLAN:
    all_, span, rate = clip(SRC / path, a, b, most)
    blob.append(np.clip(np.round(all_ * 8192), -32767, 32767).astype('<i2').tobytes())
    meta.append(dict(name=name, cycles=len(span), span=span, time=rate))
    print(name, path, len(span), 'cycles', span, rate)
head = json.dumps(dict(steps=STEPS, width=all_.shape[1], clips=meta), separators=(',', ':')).encode()
head += b' ' * (-(len(head) + 4) % 4)
raw = len(head).to_bytes(4, 'little') + head + b''.join(blob)
OUT.write_bytes(gzip.compress(raw, 9))
print(OUT, OUT.stat().st_size)
