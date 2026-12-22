import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { Builder, Kind } from '../client/src/builder'
import { layoutFacility } from '../client/src/facility'
import { CELL, GH, GW, doors, isFloor, roomAt, toWorld } from '../shared/map'

const OUT = process.argv[2] ?? 'client/public/level'
const RAYS = process.argv[3] ?? '96'
const BOUNCES = '4'
const TMP = 'dist/bake'
mkdirSync(OUT, { recursive: true })
mkdirSync(TMP, { recursive: true })

const TILE = 32, PITCH = TILE + 2, ATLAS = 2048, ROW = Math.floor(ATLAS / PITCH)
const ALBEDO: Record<string, number> = { wall: 0.36, floor: 0.15, ceiling: 0.42, metal: 0.38, wood: 0.24, cloth: 0.4, plain: 0.5, gloss: 0.3 }
const SMOOTH = new Set<Kind>(['wall', 'floor', 'ceiling'])

const b = new Builder()
const { lamps, beacons } = layoutFacility(b)

const triangles: number[] = [], samples: number[] = []
const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
  samples.push(x, y, z, nx, ny, nz)
  return samples.length / 6 - 1
}
interface Mesh { kind: Kind; room: number; pos: number[]; nor: number[]; uv: number[]; col: number[]; lm: number[]; at: number[]; index: number[] }
const meshes: Mesh[] = []
let tile = 0
const tiles: number[] = []

for (const [key, src] of b.buckets) {
  const [kind, room] = key.split(':') as [Kind, string]
  const count = src.pos.length / 3
  if (kind in ALBEDO) for (let i = 0; i < count; i += 3) {
    const lum = Math.min(0.8, ALBEDO[kind] * (0.4 + 0.7 * (src.col[i * 3] + src.col[i * 3 + 1] + src.col[i * 3 + 2]) / 3))
    for (let k = 0; k < 9; k++) triangles.push(src.pos[i * 3 + k])
    triangles.push(lum)
  }
  if (kind === 'shade') continue
  const m: Mesh = { kind, room: Number(room), pos: [], nor: [], uv: [], col: [], lm: [], at: [], index: [] }
  const seen = new Map<string, number>()
  const flat = SMOOTH.has(kind) && src.tile.length * 6 === count
  for (let i = 0; i < count; i++) {
    const p = src.pos.slice(i * 3, i * 3 + 3), n = src.nor.slice(i * 3, i * 3 + 3)
    const uv = src.uv.slice(i * 2, i * 2 + 2), c = src.col.slice(i * 3, i * 3 + 3)
    let lm = [0, 0]
    if (flat) {
      if (i % 6 === 0) {
        const v = (k: number) => src.pos.slice((i + k) * 3, (i + k) * 3 + 3)
        const [a, q, r, d] = [v(0), v(1), v(2), v(5)]
        for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
          const s = 0.012 + (x / (TILE - 1)) * 0.976, t = 0.012 + (y / (TILE - 1)) * 0.976
          const at = [0, 1, 2].map(k => (a[k] * (1 - s) + q[k] * s) * (1 - t) + (d[k] * (1 - s) + r[k] * s) * t)
          tiles.push(push(at[0], at[1], at[2], n[0], n[1], n[2]))
        }
        tile++
      }
      const [x, y] = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]][i % 6]
      const id = tile - 1
      lm = [((id % ROW) * PITCH + 1.5 + x * (TILE - 1)) / ATLAS, (Math.floor(id / ROW) * PITCH + 1.5 + y * (TILE - 1)) / ATLAS]
    }
    const q = (v: number, k: number) => Math.round(v * k)
    const id = [q(p[0], 2000), q(p[1], 2000), q(p[2], 2000), q(n[0], 60), q(n[1], 60), q(n[2], 60), q(uv[0], 3000), q(uv[1], 3000), q(c[0], 200), q(c[1], 200), q(c[2], 200), q(lm[0], 18000), q(lm[1], 18000)].join()
    let k = seen.get(id)
    if (k === undefined) {
      k = m.pos.length / 3
      seen.set(id, k)
      m.pos.push(...p)
      m.nor.push(...n)
      m.uv.push(...uv)
      m.col.push(...c)
      m.lm.push(...lm)
      m.at.push(flat ? -1 : push(p[0], p[1], p[2], n[0], n[1], n[2]))
    }
    m.index.push(k)
  }
  meshes.push(m)
}
if (tile > ROW * ROW) throw new Error(`Lightmap is full: ${tile} of ${ROW * ROW}`)

const shut = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
  const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]
  for (const [a, q, r, d] of [[0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]]) for (const t of [[a, q, r], [a, r, d]]) triangles.push(...t.flatMap(i => c[i]), 0.3)
}
for (const d of doors) {
  const x = toWorld(d.x), z = toWorld(d.y)
  shut(x - (d.vertical ? 0.03 : 0.7), 0, z - (d.vertical ? 0.7 : 0.03), x + (d.vertical ? 0.03 : 0.7), 2.2, z + (d.vertical ? 0.7 : 0.03))
}

const PW = GW * 2, PH = GH * 2
const probes: number[] = []
for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
  const open = isFloor(x >> 1, y >> 1)
  probes.push(open ? push((x + 0.5) * CELL / 2, 1.25, (y + 0.5) * CELL / 2, 0, 0, 0) : -1)
}

const lights = Buffer.alloc((lamps.length + beacons.length) * 32)
;[...lamps.map(l => [l.x, l.y - 0.03, l.z, 0, -1, 0, 0.58, 0]), ...beacons.map(l => [l.x + l.nx * 0.09, l.y, l.z + l.nz * 0.09, l.nx * 0.8, -0.6, l.nz * 0.8, 0.05, 1])].forEach((l, i) => {
  l.slice(0, 7).forEach((v, k) => lights.writeFloatLE(v, i * 32 + k * 4))
  lights.writeInt32LE(l[7], i * 32 + 28)
})
const head = Buffer.from(new Int32Array([triangles.length / 10, lamps.length + beacons.length, samples.length / 6]).buffer)
writeFileSync(`${TMP}/scene.raw`, Buffer.concat([head, Buffer.from(new Float32Array(triangles).buffer), lights, Buffer.from(new Float32Array(samples).buffer)]))
execFileSync('gcc', ['-O3', '-march=native', '-ffast-math', '-o', `${TMP}/bake`, 'tools/bake.c', '-lm', '-lpthread'])
const started = Date.now()
if (RAYS !== 'keep') console.log(execFileSync(`${TMP}/bake`, [`${TMP}/scene.raw`, `${TMP}/light.raw`, RAYS, '2', BOUNCES]).toString().trim(), `${((Date.now() - started) / 1000).toFixed(1)}s`)
const raw = readFileSync(`${TMP}/light.raw`)
const lit = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)

const WHITE = 1, RED = 0.5
const pack = (v: number, top: number) => Math.round(Math.sqrt(Math.min(1, Math.max(0, v / top))) * 255)
const at = (i: number) => [pack(lit[i * 3], WHITE), pack(lit[i * 3 + 1], RED), Math.round(lit[i * 3 + 2] * 255)]

const image = Buffer.alloc(ATLAS * ATLAS * 3)
for (let id = 0; id < tile; id++) for (let y = -1; y <= TILE; y++) for (let x = -1; x <= TILE; x++) {
  const cx = Math.min(TILE - 1, Math.max(0, x)), cy = Math.min(TILE - 1, Math.max(0, y))
  const px = (id % ROW) * PITCH + 1 + x, py = Math.floor(id / ROW) * PITCH + 1 + y
  image.set(at(tiles[id * TILE * TILE + cy * TILE + cx]), (py * ATLAS + px) * 3)
}
await sharp(image, { raw: { width: ATLAS, height: ATLAS, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/light.webp`)

let grid = probes.map(p => p < 0 ? null : at(p))
for (let pass = 0; pass < 4; pass++) grid = grid.map((v, i) => {
  if (v) return v
  const x = i % PW, y = Math.floor(i / PW), near: number[][] = []
  for (const [a, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const n = x + a >= 0 && x + a < PW && y + q >= 0 && y + q < PH ? grid[(y + q) * PW + x + a] : null
    if (n) near.push(n)
  }
  return near.length ? [0, 1, 2].map(k => Math.round(near.reduce((s, n) => s + n[k], 0) / near.length)) : null
})
const probe = Buffer.alloc(PW * PH * 4)
grid.forEach((v, i) => {
  const x = ((i % PW) + 0.5) * CELL / 2, z = (Math.floor(i / PW) + 0.5) * CELL / 2
  probe.set([...(v ?? [0, 0, 128]), roomAt(x, z) < 0 ? 9 : roomAt(x, z)], i * 4)
})

const chunks: Buffer[] = []
let size = 0
const store = (data: ArrayBufferView) => {
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  const from = size
  chunks.push(buf, Buffer.alloc((4 - (buf.length % 4)) % 4))
  size += buf.length + ((4 - (buf.length % 4)) % 4)
  return from
}
const info = meshes.map(m => {
  const n = m.pos.length / 3
  const range = (list: number[], width: number) => Array.from({ length: width }, (_, k) => {
    let lo = Infinity, hi = -Infinity
    for (let i = k; i < list.length; i += width) { lo = Math.min(lo, list[i]); hi = Math.max(hi, list[i]) }
    return [lo, Math.max(hi - lo, 1e-6)]
  })
  const quant = (list: number[], r: number[][]) => Uint16Array.from(list, (v, i) => Math.round((v - r[i % r.length][0]) / r[i % r.length][1] * 65535))
  const box = range(m.pos, 3), uvBox = range(m.uv, 2)
  const pos = new Uint16Array(n * 4), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), bake = new Uint8Array(n * 4)
  const qp = quant(m.pos, box)
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      pos[i * 4 + k] = qp[i * 3 + k]
      nor[i * 4 + k] = Math.round(m.nor[i * 3 + k] * 127)
      col[i * 4 + k] = Math.min(255, Math.round(m.col[i * 3 + k] / 1.5 * 255))
    }
    if (m.at[i] >= 0) bake.set(at(m.at[i]), i * 4)
  }
  const smooth = m.at[0] < 0
  return {
    kind: m.kind, room: m.room, vertices: n, indices: m.index.length, box, uvBox,
    pos: store(pos), nor: store(nor), col: store(col), uv: store(quant(m.uv, uvBox)),
    light: smooth ? store(Uint16Array.from(m.lm, v => Math.round(v * 65535))) : store(bake), smooth,
    index: store(n > 65535 ? Uint32Array.from(m.index) : Uint16Array.from(m.index)), wide: n > 65535
  }
})
const probeAt = store(probe)
const meta = Buffer.from(JSON.stringify({ meshes: info, probe: { at: probeAt, width: PW, height: PH }, lamps, beacons, white: WHITE, red: RED }))
const padded = Buffer.concat([meta, Buffer.alloc((4 - (meta.length % 4)) % 4, 32)])
const length = Buffer.alloc(4)
length.writeUInt32LE(padded.length)
const packed = gzipSync(Buffer.concat([length, padded, ...chunks]), { level: 9 })
writeFileSync(`${OUT}/facility.bin`, packed)
console.log(`${meshes.length} meshes, ${info.reduce((s, m) => s + m.indices / 3, 0)} triangles, ${info.reduce((s, m) => s + m.vertices, 0)} vertices, ${tile} light tiles, ${(packed.length / 1024).toFixed(0)} KB`)
