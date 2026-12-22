export const CELL = 1.6
export const GW = 37
export const GH = 35
export const WALL_H = 3.1

export const ROOM_X = [1, 14, 27]
export const ROOM_Y = [1, 12, 23]
export const ROOM_NAMES = [
  'Archive', 'Observation', 'Ward',
  'Laboratory', 'Containment', 'Records Vault',
  'Maintenance', 'Entrance Hall', 'Morgue'
]
export const ROOM = { archive: 0, observation: 1, ward: 2, lab: 3, containment: 4, vault: 5, maintenance: 6, hall: 7, morgue: 8 }

const LAYOUTS = [
  ['BBBBTBBBL', '.........', '.BB...BB.', '.........', '.BB.T.BB.', 'T........', 'T..L....T'],
  ['L.MMMMM.L', '.........', '..T...T..', '.........', '..T...T..', '.........', 'C.......C'],
  ['bpbpbpb.L', '.........', '........T', '.........', '........T', '.........', 'bpb...b.L'],
  ['SS.....SL', 'T........', 'T..TTT...', 'T........', 'T..TTT...', '.........', 'SL.....CC'],
  ['C.......C', '.........', '...XXX...', '...XXX...', '...XXX...', '.........', 'T.......T'],
  ['BBB...BBB', '.........', '..B.B.B.T', '........T', '..B.B.B.T', '.........', 'BBB...BBB'],
  ['CC.....SL', '.........', '..GGG....', '..GGG....', '.........', 'T.......C', 'T..CC...L'],
  ['L.......L', '.........', '.T.....T.', '.........', '.........', 'C.......C', 'C.......C'],
  ['SSS...SSL', '.........', '..b...b..', '.........', '..b...b..', '.........', 'T.C...T.L']
]

export interface Cell { x: number; y: number }
export interface DoorDef extends Cell { id: number; vertical: boolean; room: number }
export interface HideDef extends Cell { id: number; kind: 'locker' | 'bed'; ox: number; oy: number }
export interface WallSpot { x: number; z: number; nx: number; nz: number }

export const grid: string[][] = Array.from({ length: GH }, () => Array<string>(GW).fill('#'))
export const doors: DoorDef[] = []
export const hides: HideDef[] = []

const carve = (x0: number, y0: number, w: number, h: number) => {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) grid[y][x] = '.'
}
carve(11, 1, 2, 29)
carve(24, 1, 2, 29)
carve(1, 9, 35, 2)
carve(1, 20, 35, 2)
carve(17, 31, 3, 3)

for (let r = 0; r < 9; r++) {
  const c = r % 3, q = (r / 3) | 0
  for (let y = 0; y < 7; y++) for (let x = 0; x < 9; x++) grid[ROOM_Y[q] + y][ROOM_X[c] + x] = LAYOUTS[r][y][x]
  const add = (x: number, y: number, vertical: boolean) => {
    grid[y][x] = '.'
    doors.push({ id: doors.length, x, y, vertical, room: r })
  }
  if (c > 0) add(ROOM_X[c] - 1, ROOM_Y[q] + 3, true)
  if (c < 2) add(ROOM_X[c] + 9, ROOM_Y[q] + 3, true)
  if (q > 0) add(ROOM_X[c] + 4, ROOM_Y[q] - 1, false)
  if (q < 2) add(ROOM_X[c] + 4, ROOM_Y[q] + 7, false)
}
export const EXIT_DOOR = doors.length
grid[30][18] = '.'
doors.push({ id: EXIT_DOOR, x: 18, y: 30, vertical: false, room: ROOM.hall })

export const CLUTTER: [number, number, string][] = [[6, 10, 'w'], [25, 14, 'g'], [12, 25, 'C'], [30, 20, 'C'], [20, 9, 'g'], [11, 2, 'w']]
for (const [x, y, k] of CLUTTER) grid[y][x] = k

export const isFloor = (x: number, y: number) => grid[y]?.[x] === '.'
export const doorAt = new Map<number, number>(doors.map(d => [d.y * GW + d.x, d.id]))
const OPAQUE = new Set(['#', 'B', 'L', 'S', 'G', 'p'])
export const isOpaque = (x: number, y: number) => OPAQUE.has(grid[y]?.[x] ?? '#')

for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
  const k = grid[y][x]
  if (k !== 'L' && k !== 'b') continue
  const cx = GW / 2, cy = roomCenterY(y)
  const options = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([a, b]) => ({ x: x + a, y: y + b }))
    .filter(n => isFloor(n.x, n.y))
    .sort((a, b) => Math.abs(a.y - cy) - Math.abs(b.y - cy) || Math.abs(a.x - cx) - Math.abs(b.x - cx))
  if (options[0]) hides.push({ id: hides.length, x, y, kind: k === 'L' ? 'locker' : 'bed', ox: options[0].x, oy: options[0].y })
}

function roomCenterY(y: number) {
  const q = ROOM_Y.findIndex(r => y >= r && y < r + 7)
  return q < 0 ? y : ROOM_Y[q] + 3
}

export const toWorld = (c: number) => (c + 0.5) * CELL
export const toCell = (w: number) => Math.floor(w / CELL)

export function roomAt(x: number, z: number): number {
  const cx = toCell(x), cy = toCell(z)
  const c = ROOM_X.findIndex(r => cx >= r && cx < r + 9)
  const q = ROOM_Y.findIndex(r => cy >= r && cy < r + 7)
  return c < 0 || q < 0 ? -1 : q * 3 + c
}

export const roomCell = (room: number, x: number, y: number): Cell => ({ x: ROOM_X[room % 3] + x, y: ROOM_Y[(room / 3) | 0] + y })

const wallSpot = (room: number, y: number, side: 'w' | 'e'): WallSpot => {
  const c = roomCell(room, side === 'w' ? 0 : 8, y)
  return side === 'w'
    ? { x: c.x * CELL + 0.03, z: toWorld(c.y), nx: 1, nz: 0 }
    : { x: (c.x + 1) * CELL - 0.03, z: toWorld(c.y), nx: -1, nz: 0 }
}

export const FIXTURES = {
  generator: { x: toWorld(ROOM_X[0] + 3), z: (ROOM_Y[2] + 4) * CELL + 0.1, nx: 0, nz: 1 } as WallSpot,
  breaker: wallSpot(ROOM.maintenance, 3, 'w'),
  safe: wallSpot(ROOM.morgue, 3, 'e'),
  levers: [wallSpot(ROOM.lab, 5, 'w'), wallSpot(ROOM.ward, 1, 'e')],
  keypad: { x: toWorld(ROOM_X[1] + 5), z: 30 * CELL - 0.03, nx: 0, nz: -1 } as WallSpot,
  schematic: { x: toWorld(ROOM_X[0] + 4), z: toWorld(ROOM_Y[0] + 4), nx: 0, nz: 1 } as WallSpot,
  purge: { x: toWorld(ROOM_X[1] + 8), z: toWorld(ROOM_Y[1] + 6), nx: 0, nz: -1 } as WallSpot
}

export const SYMBOL_SPOTS: { room: number; spot: WallSpot }[] = [
  { room: ROOM.archive, spot: wallSpot(ROOM.archive, 1, 'w') },
  { room: ROOM.observation, spot: wallSpot(ROOM.observation, 1, 'w') },
  { room: ROOM.ward, spot: wallSpot(ROOM.ward, 1, 'w') },
  { room: ROOM.lab, spot: wallSpot(ROOM.lab, 1, 'e') },
  { room: ROOM.maintenance, spot: wallSpot(ROOM.maintenance, 1, 'w') },
  { room: ROOM.hall, spot: wallSpot(ROOM.hall, 1, 'w') }
]

export const SURFACE_Y: Record<string, number> = { T: 0.82, C: 0.92, M: 0.82 }

export const openSurfaces: (Cell & { room: number; h: number })[] = []
for (const room of [0, 1, 2, 3, 6, 7, 8]) for (let y = 0; y < 7; y++) for (let x = 0; x < 9; x++) {
  const c = roomCell(room, x, y)
  const k = grid[c.y][c.x]
  const schematic = room === 0 && x === 4 && y === 4
  const reachable = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => isFloor(c.x + a, c.y + b))
  if ((k === 'T' || k === 'C') && !schematic && reachable) openSurfaces.push({ ...c, room, h: SURFACE_Y[k] })
}

export const SPAWNS = [[4, 5], [3, 5], [5, 5], [3, 4], [5, 4], [4, 4]].map(([x, y]) => {
  const c = roomCell(ROOM.hall, x, y)
  return { x: toWorld(c.x), z: toWorld(c.y) }
})

export type DoorState = { open: boolean[]; locked: boolean[] }

export function solidAt(cx: number, cy: number, d: DoorState): boolean {
  if (!isFloor(cx, cy)) return true
  const id = doorAt.get(cy * GW + cx)
  return id !== undefined && !d.open[id]
}

export function circleFree(x: number, z: number, r: number, d: DoorState): boolean {
  for (const [a, b] of [[-r, -r], [r, -r], [-r, r], [r, r]]) if (solidAt(toCell(x + a), toCell(z + b), d)) return false
  return true
}

export function slide(p: { x: number; z: number }, dx: number, dz: number, r: number, d: DoorState) {
  if (circleFree(p.x + dx, p.z, r, d)) p.x += dx
  if (circleFree(p.x, p.z + dz, r, d)) p.z += dz
}

export function sight(ax: number, az: number, bx: number, bz: number, d: DoorState): boolean {
  const dist = Math.hypot(bx - ax, bz - az)
  const n = Math.ceil(dist / 0.3)
  for (let i = 1; i < n; i++) {
    const cx = toCell(ax + ((bx - ax) * i) / n), cy = toCell(az + ((bz - az) * i) / n)
    if (isOpaque(cx, cy)) return false
    const id = doorAt.get(cy * GW + cx)
    if (id !== undefined && !d.open[id]) return false
  }
  return true
}

export function findPath(sx: number, sy: number, tx: number, ty: number, locked: boolean[]): Cell[] | null {
  const start = sy * GW + sx, goal = ty * GW + tx
  if (start === goal) return []
  const prev = new Int32Array(GW * GH).fill(-1)
  prev[start] = start
  const queue = [start]
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i], x = c % GW, y = (c / GW) | 0
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + a, ny = y + b, n = ny * GW + nx
      if (!isFloor(nx, ny) || prev[n] !== -1) continue
      const id = doorAt.get(n)
      if (id !== undefined && locked[id]) continue
      prev[n] = c
      if (n === goal) {
        const out: Cell[] = []
        for (let k = n; k !== start; k = prev[k]) out.push({ x: k % GW, y: (k / GW) | 0 })
        return out.reverse()
      }
      queue.push(n)
    }
  }
  return null
}

export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
