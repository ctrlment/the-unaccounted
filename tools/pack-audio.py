import json
import subprocess
import sys
from pathlib import Path

import numpy as np

SRC, OUT = Path(sys.argv[1]), Path('client/public/audio')
OUT.mkdir(parents=True, exist_ok=True)
RATE = 44100
LOOPS = {'air1': ('air', 4, 22), 'fan1': ('fan', 0.2, 13), 'motor1': ('motor', 6, 20), 'drip1': ('drips', 12, 26)}
LIMIT = {'drag': 3.2, 'metalHit': 2.6, 'clang': 3, 'doorSlam': 1.8, 'scrape': 2.4, 'lever': 1.6, 'phone': 3.3, 'glass': 2.4}


def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def mp3(data, name, rate):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-i', '-', '-b:a', rate, str(OUT / f'{name}.mp3')], input=data.astype(np.float32).tobytes(), check=True)


sprite, index, at = [], {}, 0
for path in sorted(SRC.glob('*.wav')):
    x = read(path)
    if path.stem in LOOPS:
        name, start, length = LOOPS[path.stem]
        n, fade = int(length * RATE), RATE
        cut = x[int(start * RATE):int(start * RATE) + n + fade]
        t = np.linspace(0, 1, fade)
        cut[:fade] = cut[:fade] * np.sqrt(t) + cut[n:n + fade][:fade] * np.sqrt(1 - t) if len(cut) >= n + fade else cut[:fade]
        cut = cut[:n]
        mp3(cut / np.abs(cut).max() * 0.8, name, '64k')
        continue
    if path.stem in ('fan2', 'drip2'):
        continue
    key = path.stem.rstrip('0123456789')
    loud = np.flatnonzero(np.abs(x) > np.abs(x).max() * 0.02)
    x = x[max(0, loud[0] - 200):loud[-1] + 2000][:int(LIMIT.get(key, 2.6) * RATE)]
    x = x / np.abs(x).max() * 0.85
    tail = min(len(x), 3000)
    x[-tail:] *= np.linspace(1, 0, tail)
    index.setdefault(key, []).append([round(at / RATE, 4), round(len(x) / RATE, 4)])
    gap = np.zeros(int(0.15 * RATE), np.float32)
    sprite += [x, gap]
    at += len(x) + len(gap)
mp3(np.concatenate(sprite), 'effects', '80k')
Path('client/src/sounds.json').write_text(json.dumps(index, indent=1) + '\n')
print(len(index), 'sounds,', round(at / RATE, 1), 'seconds')
