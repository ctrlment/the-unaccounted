import * as THREE from 'three'
import { CELL, GH, GW, ROOM, ROOM_NAMES, ROOM_X, ROOM_Y, WALL_H, doors, grid, isFloor, roomAt, roomCell, toWorld } from '../../shared/map'
import { Builder } from './builder'

export interface Lamp { x: number; y: number; z: number; tilt: number; faulty: boolean; room: number }
export interface Beacon { x: number; y: number; z: number; nx: number; nz: number; room: number }

const TINTS = [0xf4e8cc, 0xd6e2e4, 0xe6f0e4, 0xdcead2, 0xc9dcd8, 0xeadbc0, 0xf0d8b8, 0xe8e4d2, 0xd0dce6]
const D = { stain: 0, blood: 1, drag: 2, claws: 3, notice: 4, log: 5, photo: 6, poster: 7, calendar: 8, hand: 9, shadow: 10, roll: 11, papers: 12 }

export function layoutFacility(b: Builder) {
  const plainTint = new THREE.Color(0xd4d2c4), steel = new THREE.Color(0x9aa29c), white = new THREE.Color(0xffffff)
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    if (grid[y][x] === '#') continue
    const lift = y >= 31
    const room = roomAt(toWorld(x), toWorld(y))
    const tint = lift ? steel : room >= 0 ? new THREE.Color(TINTS[room]) : plainTint
    const x0 = x * CELL, x1 = x0 + CELL, z0 = y * CELL, z1 = z0 + CELL
    b.room = room
    const wall = (p: number, q: number) => (grid[y + q]?.[x + p] ?? '#') === '#'
    const kind = lift ? 'metal' : 'wall'
    const face = (k: 'metal' | 'wall' | 'floor' | 'ceiling', c: number[][], n: number[], t: number[], color: THREE.Color) => {
      if (k !== 'metal') return b.surface(k, c, n, t, color)
      const cut = 5, at = (a: number, q: number) => c[0].map((_, i) => (c[0][i] * (1 - a) + c[1][i] * a) * (1 - q) + (c[3][i] * (1 - a) + c[2][i] * a) * q)
      for (let i = 0; i < cut; i++) for (let j = 0; j < cut; j++) {
        const [a0, a1, b0, b1] = [i / cut, (i + 1) / cut, j / cut, (j + 1) / cut]
        const mix = (p: number, q: number, k: number) => p + (q - p) * k
        b.quad(k, [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)], n, [mix(t[0], t[2], a0), mix(t[1], t[3], b0), mix(t[0], t[2], a1), mix(t[1], t[3], b1)], color)
      }
    }
    const uv = (k: number) => lift ? [0, 0, 0.9, 1.7] : [k / 4, 0, (k + 1) / 4, 1]
    if (wall(0, -1)) face(kind, [[x0, 0, z0], [x1, 0, z0], [x1, WALL_H, z0], [x0, WALL_H, z0]], [0, 0, 1], uv(x + y * 2), tint)
    if (wall(0, 1)) face(kind, [[x1, 0, z1], [x0, 0, z1], [x0, WALL_H, z1], [x1, WALL_H, z1]], [0, 0, -1], uv(50 - x + y), tint)
    if (wall(-1, 0)) face(kind, [[x0, 0, z1], [x0, 0, z0], [x0, WALL_H, z0], [x0, WALL_H, z1]], [1, 0, 0], uv(50 - y + x), tint)
    if (wall(1, 0)) face(kind, [[x1, 0, z0], [x1, 0, z1], [x1, WALL_H, z1], [x1, WALL_H, z0]], [-1, 0, 0], uv(y + x * 2), tint)
    const f = [x / 4, -y / 4 - 0.25, (x + 1) / 4, -y / 4]
    face(lift ? 'metal' : 'floor', [[x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0]], [0, 1, 0], f, lift ? steel : white)
    face('ceiling', [[x0, WALL_H, z0], [x1, WALL_H, z0], [x1, WALL_H, z1], [x0, WALL_H, z1]], [0, -1, 0], [x / 4, y / 4, (x + 1) / 4, (y + 1) / 4], white)
    if (grid[y][x] !== '.') {
      furnish(b, x, y, grid[y][x], room)
    }
  }
  for (const d of doors) {
    b.at(toWorld(d.x), 0, toWorld(d.y), d.vertical ? Math.PI / 2 : 0)
    b.box('metal', 0x6f7a72, 0, (2.24 + WALL_H) / 2, 0, CELL, WALL_H - 2.24, 0.22)
    for (const s of [-1, 1]) {
      b.box('metal', 0x59635c, s * 0.75, 1.12, 0, 0.1, 2.24, 0.3)
      b.box('metal', 0x59635c, 0, 2.2, s * 0.13, 1.5, 0.08, 0.05)
    }
    b.box('metal', 0x7a7a70, 0, 0.012, 0, 1.4, 0.024, 0.34)
  }
  services(b)
  fittings(b)
  entrance(b)
  story(b)

  const lamps: Lamp[] = []
  const lamp = (cx: number, cy: number, hanging = false) => {
    const x = toWorld(cx), z = toWorld(cy), tilt = hanging ? 0.16 : 0
    b.at(x, 0, z, hanging ? 0.12 : 0)
    b.box('metal', 0xb4b8ac, 0, WALL_H - 0.035, 0, 1.42, 0.07, 0.24, 0, 0, tilt)
    for (const s of [-1, 1]) {
      b.box('metal', 0xc8ccbf, 0, WALL_H - 0.085, s * 0.15, 1.42, 0.012, 0.13, s * 0.62, 0, tilt)
      b.box('plain', 0xb8b49c, s * 0.655, WALL_H - 0.12 + s * Math.sin(tilt) * 0.655, 0, 0.05, 0.075, 0.075, 0, 0, tilt)
    }
    if (hanging) b.pipe('plain', 0x141412, [[-0.6, WALL_H, 0], [-0.62, WALL_H - 0.12, 0.05], [-0.55, WALL_H - 0.18, 0]], 0.008)
    lamps.push({ x, y: WALL_H - 0.125, z, tilt, faulty: b.random() < 0.3 || hanging, room: roomAt(x, z) })
  }
  ROOM_Y.forEach((y, q) => ROOM_X.forEach((x, c) => {
    lamp(x + 2, y + (q === 1 ? 2 : 3), q === 0 && c === 2)
    lamp(x + 6, y + (c === 0 ? 4 : 3), q === 2 && c === 0)
  }))
  for (const y of [9, 21]) for (const x of [5, 12, 18, 25, 31]) lamp(x, y, x === 25 && y === 9)
  for (const y of [4, 15, 26]) for (const x of [11, 25]) lamp(x, y)
  lamp(18, 32)

  const beacons: Beacon[] = []
  const beacon = (x: number, z: number, nx: number, nz: number) => {
    b.at(x, 0, z, Math.atan2(nx, nz))
    b.box('metal', 0x8a4038, 0, 2.72, 0.02, 0.17, 0.24, 0.04)
    for (let i = -1; i <= 1; i++) b.pipe('metal', 0x9aa19a, [[i * 0.045, 2.63, 0.03], [i * 0.05, 2.66, 0.11], [i * 0.05, 2.78, 0.11], [i * 0.045, 2.81, 0.03]], 0.004, 5)
    b.tube('metal', 0x9aa19a, 0, 2.97, 0.015, 0.011, 0.27)
    beacons.push({ x: x + nx * 0.065, y: 2.72, z: z + nz * 0.065, nx, nz, room: roomAt(x + nx * 0.3, z + nz * 0.3) })
  }
  ROOM_X.forEach((x, c) => ROOM_Y.forEach((y, q) => beacon(toWorld(x + (c === 1 ? 2 : 6)), (q === 2 ? y : y + 7) * CELL, 0, q === 2 ? 1 : -1)))
  for (const x of [8, 21, 30]) beacon(toWorld(x), 9 * CELL, 0, 1)
  for (const x of [3, 15, 27]) beacon(toWorld(x), 22 * CELL, 0, -1)
  for (const y of [6, 18, 28]) {
    beacon(11 * CELL, toWorld(y), 1, 0)
    beacon(26 * CELL, toWorld(y), -1, 0)
  }
  beacon(17 * CELL, toWorld(32), 1, 0)
  b.at(0, 0, 0)
  return { lamps, beacons }
}

export const doorSigns = () => doors.map(d => {
  const exit = d.y === 30
  const rx = toWorld(ROOM_X[d.room % 3] + 4), rz = toWorld(ROOM_Y[(d.room / 3) | 0] + 3)
  const nx = d.vertical ? Math.sign(toWorld(d.x) - rx) : 0
  const nz = d.vertical ? 0 : exit ? -1 : Math.sign(toWorld(d.y) - rz)
  return { text: exit ? 9 : d.room, x: toWorld(d.x) + nx * 0.126, z: toWorld(d.y) + nz * 0.126, nx, nz }
})
export const SIGN_NAMES = [...ROOM_NAMES, 'Surface lift']

function onSide(b: Builder, room: number, x: number, y: number, side: 'n' | 's' | 'w' | 'e', along = 0) {
  const c = roomCell(room, x, y)
  const n = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] }[side]
  b.at(toWorld(c.x) - n[0] * (CELL / 2) + (n[1] ? along : 0), 0, toWorld(c.y) - n[1] * (CELL / 2) + (n[0] ? along : 0), Math.atan2(n[0], n[1]))
}

function fittings(b: Builder) {
  const flat = (color: number, x: number, y: number, z: number, w: number, h: number, d: number) => b.add('plain', new THREE.BoxGeometry(w, h, d), color, x, y, z)
  for (let y = 0; y < 31; y++) for (let x = 0; x < GW; x++) {
    if (grid[y][x] === '#') continue
    const cx = toWorld(x), cz = toWorld(y)
    for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (grid[y + q]?.[x + p] !== '#') continue
      b.at(cx + p * 0.8, 0, cz + q * 0.8, Math.atan2(-p, -q))
      flat(0x24261f, 0, 0.055, 0.008, CELL, 0.11, 0.016)
      flat(0x2e3029, 0, 0.012, 0.016, CELL, 0.024, 0.014)
      b.add('metal', new THREE.BoxGeometry(CELL, 0.03, 0.03), 0xa4a89a, 0, WALL_H - 0.015, 0.015)
    }
  }
  for (const d of doors) {
    if (d.y === 30) continue
    const inward = d.vertical ? [Math.sign(toWorld(ROOM_X[d.room % 3] + 4) - toWorld(d.x)), 0] : [0, Math.sign(toWorld(ROOM_Y[(d.room / 3) | 0] + 3) - toWorld(d.y))]
    b.at(toWorld(d.x) + inward[0] * 0.8, 0, toWorld(d.y) + inward[1] * 0.8, Math.atan2(inward[0], inward[1]))
    b.box('plain', 0xc9c2a8, 1.0, 1.22, 0.008, 0.085, 0.13, 0.016)
    b.box('plain', 0x8f8970, 1.0, 1.225, 0.022, 0.018, 0.04, 0.02, 0.5)
    b.tube('metal', 0x9aa19a, 1.0, 2.2, 0.012, 0.011, 1.8)
    for (const y of [1.5, 2.2, 2.9]) b.box('metal', 0x7b8178, 1.0, y, 0.01, 0.05, 0.02, 0.026)
    for (const s of [-1, 1]) b.box('metal', 0x8c9488, s * 0.86, 1.12, 0.012, 0.13, 2.3, 0.024)
    b.box('metal', 0x8c9488, 0, 2.31, 0.012, 1.85, 0.12, 0.024)
  }
  for (let r = 0; r < 9; r++) {
    for (const [x, side] of [[2, 'n'], [6, 's']] as const) {
      onSide(b, r, x, side === 'n' ? 0 : 6, side, 0.25)
      b.box('metal', 0x8d9488, 0, 2.62, 0.012, 0.74, 0.44, 0.024)
      b.box('plain', 0x070807, 0, 2.62, 0.02, 0.62, 0.32, 0.012)
      for (let i = 0; i < 7; i++) b.box('metal', 0xa4ab9e, 0, 2.5 + i * 0.041, 0.034, 0.63, 0.005, 0.04, 0.7)
      for (const p of [-0.34, 0.34]) for (const q of [-0.19, 0.19]) b.tube('metal', 0xc2c6b8, p, 2.62 + q, 0.026, 0.008, 0.006, Math.PI / 2, 0, 8)
    }
    for (const [x, y, side] of [[1, 0, 'n'], [7, 6, 's'], [0, 5, 'w'], [8, 1, 'e']] as const) {
      onSide(b, r, x, y, side, 0.35)
      b.box('plain', 0xc4bda2, 0, 0.36, 0.007, 0.082, 0.125, 0.014)
      for (const s of [-0.026, 0.026]) for (const q of [-0.011, 0.011]) flat(0x14130f, q, 0.36 + s, 0.0146, 0.004, 0.015, 0.002)
    }
  }
  const radiator = (room: number, x: number, y: number, side: 'n' | 's' | 'w' | 'e') => {
    onSide(b, room, x, y, side)
    for (let i = 0; i < 11; i++) for (const z of [0.07, 0.15]) {
      b.tube('metal', 0xb9bba6, -0.5 + i * 0.1, 0.45, z, 0.026, 0.56, 0, 0, 8)
      b.add('metal', new THREE.SphereGeometry(0.034, 8, 6), 0xb9bba6, -0.5 + i * 0.1, 0.74, z)
      b.add('metal', new THREE.SphereGeometry(0.034, 8, 6), 0xb9bba6, -0.5 + i * 0.1, 0.165, z)
    }
    for (const y2 of [0.18, 0.72]) b.tube('metal', 0xb9bba6, 0, y2, 0.11, 0.022, 1.04, 0, Math.PI / 2, 8)
    for (const s of [-0.5, 0.5]) b.box('metal', 0x8c8e7c, s, 0.07, 0.11, 0.04, 0.14, 0.1)
    b.pipe('metal', 0xa9735a, [[0.52, 0.18, 0.11], [0.64, 0.18, 0.11], [0.66, 0.1, 0.1], [0.66, 0, 0.1]], 0.014)
    b.tube('metal', 0x7a2a20, 0.6, 0.23, 0.11, 0.024, 0.02)
  }
  radiator(ROOM.hall, 1, 0, 'n')
  radiator(ROOM.archive, 0, 5, 'w')
  radiator(ROOM.observation, 0, 5, 'w')
  radiator(ROOM.ward, 6, 6, 's')
  radiator(ROOM.lab, 2, 6, 's')
  radiator(ROOM.vault, 5, 0, 'n')
  for (const [x, z, nx, nz] of [[14.7, 9, 0, 1], [28.3, 22, 0, -1], [3.4, 22, 0, -1]]) {
    b.at(x * CELL, 0, z * CELL, Math.atan2(nx, nz))
    b.box('metal', 0x7b8178, 0, 1.1, 0.02, 0.06, 0.3, 0.04)
    b.lathe('metal', 0xc2392c, [[0, 0], [0.075, 0.005], [0.08, 0.03], [0.08, 0.4], [0.06, 0.46], [0.022, 0.49], [0.02, 0.53], [0, 0.53]], 0, 0.82, 0.12, 18)
    b.box('metal', 0x2a2a26, 0, 1.38, 0.12, 0.03, 0.05, 0.11)
    b.pipe('plain', 0x171613, [[0.02, 1.35, 0.12], [0.09, 1.32, 0.13], [0.1, 1.1, 0.14], [0.085, 0.95, 0.14]], 0.011, 6)
    b.box('plain', 0xd9d0b0, 0, 1.12, 0.202, 0.09, 0.13, 0.002)
  }
  const duct = (x: number, z0: number, z1: number) => {
    b.at(0, 0, 0)
    b.box('metal', 0xaab0a6, x, 2.83, ((z0 + z1) / 2) * CELL, 0.52, 0.34, (z1 - z0) * CELL)
    for (let z = z0; z <= z1; z += 0.9) {
      b.box('metal', 0x8e958b, x, 2.83, z * CELL, 0.57, 0.39, 0.035)
      b.box('metal', 0x5f655e, x - 0.3, 2.95, z * CELL, 0.02, 0.3, 0.02)
      b.box('metal', 0x5f655e, x + 0.3, 2.95, z * CELL, 0.02, 0.3, 0.02)
    }
  }
  duct(12.62 * CELL, 1.4, 8.6)
  duct(24.38 * CELL, 23, 29.6)
  b.at(0, 0, 0)
  for (const [r, x, y] of [[ROOM.morgue, 4, 3], [ROOM.lab, 1, 5], [ROOM.containment, 4, 5]]) {
    const c = roomCell(r, x, y)
    b.at(toWorld(c.x), 0, toWorld(c.y))
    b.tube('metal', 0x8b9187, 0, 0.004, 0, 0.13, 0.008, 0, 0, 20)
    for (let i = -4; i <= 4; i++) b.box('plain', 0x080808, i * 0.024, 0.0095, 0, 0.011, 0.002, Math.sqrt(0.0135 - (i * 0.024) ** 2) * 1.7)
  }
}

function entrance(b: Builder) {
  const counter = roomCell(ROOM.hall, 1, 2)
  b.at(toWorld(counter.x) + 0.8, 0, toWorld(counter.y))
  b.box('wood', 0x8f6f4d, 0, 0.5, 0.02, 3.02, 0.98, 0.52)
  for (let i = 0; i < 6; i++) {
    b.box('wood', 0xa98560, -1.26 + i * 0.504, 0.53, 0.287, 0.43, 0.78, 0.022)
    b.box('wood', 0x7d5f40, -1.26 + i * 0.504, 0.53, 0.302, 0.33, 0.66, 0.012)
  }
  b.box('metal', 0x575d52, 0, 0.06, 0.3, 3.0, 0.1, 0.02)
  b.box('wood', 0xb08a60, 0, 1.03, 0, 3.16, 0.045, 0.72)
  b.box('wood', 0x9b7b57, 0, 0.8, -0.36, 3.0, 0.035, 0.36)
  for (const x of [-1.5, 0, 1.5]) b.box('metal', 0xb9bdb0, x, 1.36, 0.16, 0.026, 0.62, 0.03)
  b.box('metal', 0xb9bdb0, 0, 1.675, 0.16, 3.02, 0.022, 0.034)
  b.box('metal', 0xb9bdb0, 0, 1.18, 0.16, 3.0, 0.02, 0.03)
  b.box('plain', 0xcfc5a2, -0.72, 1.058, 0.05, 0.34, 0.012, 0.24, 0.04, 0.12)
  b.box('plain', 0xd8cfb0, -0.8, 1.07, 0.045, 0.16, 0.008, 0.22, 0.04, 0.12)
  b.box('plain', 0xd8cfb0, -0.63, 1.07, 0.065, 0.16, 0.008, 0.22, 0.04, 0.12)
  for (let i = 0; i < 8; i++) b.box('plain', 0x3a332a, -0.8 + (i % 2) * 0.004, 1.0755, -0.03 + i * 0.021, 0.11 + (i % 3) * 0.012, 0.0008, 0.003, 0.04, 0.12)
  b.tube('gloss', 0x1c2430, -0.55, 1.08, 0.09, 0.005, 0.14, 0.3, 1.45, 8)
  b.lathe('metal', 0xd8b86a, [[0.045, 0], [0.047, 0.008], [0.04, 0.022], [0.022, 0.036], [0.006, 0.041], [0.006, 0.05], [0, 0.052]], -0.2, 1.053, 0.24, 20)
  b.box('plain', 0x1a1a18, 0.62, 1.085, -0.04, 0.2, 0.06, 0.22, 0.12, -0.25)
  b.lathe('plain', 0x2b2b28, [[0.062, 0], [0.062, 0.012], [0.03, 0.018], [0, 0.018]], 0.635, 1.116, 0.0, 20, 0.12)
  for (let i = 0; i < 10; i++) b.tube('plain', 0xcfc8b0, 0.635 + Math.cos(i * 0.55) * 0.045, 1.13, Math.sin(i * 0.55) * 0.045, 0.0075, 0.003, 0.12, 0, 8)
  b.pipe('plain', 0x141413, [[0.72, 1.07, 0.02], [0.86, 1.06, 0.14], [0.98, 1.05, 0.26], [1.0, 1.0, 0.38], [1.0, 0.8, 0.39], [1.03, 0.62, 0.37], [1.0, 0.46, 0.38]], 0.007, 6)
  b.pipe('plain', 0x161614, [[1.0, 0.46, 0.38], [0.99, 0.41, 0.4], [1.0, 0.33, 0.405], [1.01, 0.25, 0.4], [1.0, 0.21, 0.37]], 0.017, 9)
  for (const y of [0.45, 0.22]) b.lathe('plain', 0x161614, [[0, 0], [0.028, 0.004], [0.03, 0.02], [0.02, 0.03], [0, 0.032]], 1.0, y - 0.012, 0.385, 14, 1.2)
  b.box('wood', 0x8f6f4d, 1.2, 1.075, 0.12, 0.32, 0.045, 0.22, 0, 0.3)
  for (let i = 0; i < 9; i++) b.box('plain', 0xd6cba8, 1.12 + i * 0.018, 1.13, 0.14 - i * 0.006, 0.003, 0.09, 0.14, 0.12, 0.3)

  const bench = roomCell(ROOM.hall, 6, 2)
  b.at(toWorld(bench.x) + 0.8, 0, toWorld(bench.y), Math.PI)
  for (let i = 0; i < 4; i++) b.box('wood', 0xa8845c, 0, 0.445, -0.2 + i * 0.115, 2.5, 0.028, 0.1)
  for (let i = 0; i < 3; i++) b.box('wood', 0xa8845c, 0, 0.62 + i * 0.125, 0.25 + i * 0.022, 2.5, 0.1, 0.024, 0.16)
  for (const x of [-1.1, 0, 1.1]) {
    b.pipe('metal', 0x4a4f48, [[x, 0.01, -0.22], [x, 0.4, -0.19], [x, 0.425, 0.0], [x, 0.43, 0.22], [x, 0.9, 0.31]], 0.02, 8)
    b.pipe('metal', 0x4a4f48, [[x, 0.01, 0.3], [x, 0.22, 0.22], [x, 0.42, 0.2]], 0.02, 8)
    b.box('metal', 0x4a4f48, x, 0.01, 0.04, 0.05, 0.02, 0.62)
  }
  b.box('cloth', 0x6a5a44, -0.72, 0.5, -0.02, 0.62, 0.07, 0.42, 0, 0.25)
  b.box('cloth', 0x5d4d3a, -0.5, 0.56, 0.02, 0.4, 0.05, 0.3, 0.06, -0.3)
  b.box('plain', 0xcfc4a0, 0.62, 0.465, -0.05, 0.3, 0.012, 0.4, 0, 0.3)
  b.box('plain', 0xc4b894, 0.6, 0.475, -0.04, 0.3, 0.008, 0.2, 0, 0.36)

  onSide(b, ROOM.hall, 2, 6, 's', 0.1)
  b.box('metal', 0x6e7a6a, 0.42, 1.5, 0.09, 0.32, 0.42, 0.18)
  b.tube('plain', 0xe0d8bc, 0.42, 1.57, 0.182, 0.105, 0.006, Math.PI / 2, 0, 28)
  b.add('metal', new THREE.TorusGeometry(0.108, 0.009, 8, 30), 0xc6c9b8, 0.42, 1.57, 0.184)
  for (let i = 0; i < 12; i++) b.box('plain', 0x1c1a15, 0.42 + Math.sin(i * 0.5236) * 0.088, 1.57 + Math.cos(i * 0.5236) * 0.088, 0.186, 0.004, 0.014, 0.001, 0, 0, -i * 0.5236)
  b.box('plain', 0x14120e, 0.395, 1.588, 0.188, 0.007, 0.062, 0.002, 0, 0, 0.95)
  b.box('plain', 0x14120e, 0.39, 1.535, 0.189, 0.005, 0.09, 0.002, 0, 0, -2.4)
  b.box('plain', 0x090908, 0.42, 1.38, 0.182, 0.12, 0.014, 0.008)
  b.box('metal', 0xc9ccba, 0.6, 1.44, 0.12, 0.03, 0.12, 0.03, 0.5)
  b.box('metal', 0x59635c, -0.12, 1.46, 0.02, 0.56, 0.78, 0.04)
  for (let c = 0; c < 2; c++) for (let i = 0; i < 9; i++) {
    const x = -0.25 + c * 0.26, y = 1.78 - i * 0.082
    b.box('metal', 0x9aa392, x, y - 0.03, 0.062, 0.21, 0.05, 0.008, 0.18)
    const still = c === 1 && i < 6
    b.box('plain', still ? 0xd8caa0 : 0xc8bd9a, x, y + (still ? 0.022 : 0.004), 0.05, 0.17, 0.085, 0.004, 0.1)
    if (still) b.box('plain', 0xa8281e, x, y + 0.05, 0.054, 0.17, 0.012, 0.003, 0.1)
  }
  onSide(b, ROOM.hall, 6, 0, 'n', 0.1)
  b.box('cloth', 0xb58a5c, 0, 1.62, 0.014, 1.5, 0.96, 0.028)
  for (const s of [-1, 1]) {
    b.box('wood', 0x8f6f4d, s * 0.77, 1.62, 0.02, 0.05, 1.06, 0.045)
    b.box('wood', 0x8f6f4d, 0, 1.62 + s * 0.5, 0.02, 1.58, 0.05, 0.045)
  }
  b.at(toWorld(18), 0, 30 * CELL, Math.PI)
  b.tube('metal', 0x7b8178, 0, 2.8, 0.035, 0.17, 0.07, Math.PI / 2, 0, 30)
  b.tube('plain', 0xe4dcc2, 0, 2.8, 0.073, 0.155, 0.004, Math.PI / 2, 0, 30)
  for (let i = 0; i < 12; i++) b.box('plain', 0x1c1a15, Math.sin(i * 0.5236) * 0.13, 2.8 + Math.cos(i * 0.5236) * 0.13, 0.077, 0.006, 0.022, 0.001, 0, 0, -i * 0.5236)
  b.box('plain', 0x14120e, -0.03, 2.83, 0.078, 0.009, 0.09, 0.002, 0, 0, 0.8)
  b.box('plain', 0x14120e, -0.045, 2.755, 0.079, 0.007, 0.125, 0.002, 0, 0, 2.35)
  b.at(toWorld(18), 0, 29.25 * CELL)
  b.box('plain', 0x1d1e1a, 0, 0.008, 0, 1.3, 0.016, 0.9)
  for (let i = 0; i < 14; i++) b.box('plain', 0x2c2d27, -0.59 + i * 0.09, 0.018, 0, 0.03, 0.008, 0.84)

  onSide(b, ROOM.hall, 0, 4, 'w', 0.35)
  b.box('wood', 0x8f6f4d, 0, 1.66, 0.014, 1.2, 0.11, 0.028)
  for (let i = 0; i < 5; i++) b.pipe('metal', 0xb9bdb0, [[-0.48 + i * 0.24, 1.66, 0.028], [-0.48 + i * 0.24, 1.65, 0.08], [-0.48 + i * 0.24, 1.7, 0.095]], 0.006, 6)
  const coat = (x: number, color: number, long: number) => {
    const g = new THREE.CylinderGeometry(0.06, 0.2, long, 22, 12, true), p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const t = 0.5 - p.getY(i) / long, a = Math.atan2(p.getX(i), p.getZ(i))
      const fold = 1 + Math.sin(a * 6 + x * 9) * 0.13 * t + Math.sin(a * 11) * 0.05 * t
      p.setXYZ(i, p.getX(i) * fold * (1 + Math.sin(t * 5) * 0.06), p.getY(i) - Math.abs(Math.sin(a * 3)) * 0.03 * t, Math.max(-0.05, p.getZ(i) * fold * 0.52))
    }
    g.computeVertexNormals()
    b.add('cloth', g, color, x, 1.68 - long / 2, 0.1)
    b.pipe('cloth', color, [[x - 0.05, 1.6, 0.1], [x - 0.14, 1.4, 0.13], [x - 0.15, 1.12, 0.12], [x - 0.13, 0.98, 0.11]], 0.046, 9)
  }
  coat(-0.48, 0x5b5546, 1.05)
  coat(0, 0x3f4a50, 0.86)
  coat(0.24, 0x6e4b38, 1.1)
  b.lathe('metal', 0x5f655a, [[0.11, 0], [0.12, 0.01], [0.115, 0.5], [0.125, 0.52], [0.12, 0.52], [0.105, 0.02], [0, 0.02]], 0.62, 0, 0.15, 18)
  b.pipe('cloth', 0x1c1d1c, [[0.6, 0.04, 0.16], [0.62, 0.4, 0.14], [0.64, 0.74, 0.11]], 0.026, 8)
  b.pipe('wood', 0x7d5f40, [[0.64, 0.74, 0.11], [0.65, 0.86, 0.1], [0.62, 0.92, 0.1], [0.58, 0.88, 0.11]], 0.011, 8)

  onSide(b, ROOM.hall, 8, 4, 'e', 0.5)
  b.lathe('metal', 0xaab0a6, [[0.1, 0], [0.105, 0.01], [0.135, 0.27], [0.142, 0.28], [0.134, 0.28], [0.1, 0.02], [0, 0.02]], 0, 0, 0.36, 22)
  b.tube('gloss', 0x23251d, 0, 0.21, 0.36, 0.126, 0.004, 0, 0, 22)
  b.pipe('metal', 0xaab0a6, [[-0.135, 0.27, 0.36], [-0.15, 0.2, 0.42], [-0.08, 0.13, 0.5], [0.08, 0.13, 0.5], [0.15, 0.2, 0.42], [0.135, 0.27, 0.36]], 0.005, 6)
  b.box('cloth', 0x9a9484, 0.05, 0.02, 0.62, 0.44, 0.03, 0.3, 0, 0.4)
}

export const SCREENS = [[2, 9, 1], [8, 9, 1], [16, 9, 1], [21, 9, 1], [29, 9, 1], [34, 9, 1], [2, 22, -1], [8, 22, -1], [16, 22, -1], [21, 22, -1], [29, 22, -1], [34, 22, -1]]

function services(b: Builder) {
  b.at(0, 0, 0)
  const run = (z: number, x0: number, x1: number, y: number, r: number, color: number) => {
    b.tube('metal', color, ((x0 + x1) / 2) * CELL, y, z, r, (x1 - x0) * CELL, 0, Math.PI / 2, 12)
    for (let x = x0 + 1; x < x1; x += 3) {
      b.tube('metal', 0x8b8f86, x * CELL, y, z, r * 1.35, 0.09, 0, Math.PI / 2, 12)
      b.box('metal', 0x5f655e, x * CELL + 0.4, (y + WALL_H) / 2, z, 0.03, WALL_H - y, 0.03)
    }
  }
  run(9 * CELL + 0.16, 1, 36, 2.82, 0.085, 0xa9735a)
  run(9 * CELL + 0.36, 1, 36, 2.9, 0.045, 0x9aa19a)
  run(22 * CELL - 0.18, 1, 36, 2.8, 0.1, 0x8c9c92)
  for (const [x, y0, y1] of [[11 * CELL + 0.17, 1, 30], [26 * CELL - 0.17, 1, 30]]) {
    b.tube('metal', 0xa08a70, x, 2.84, ((y0 + y1) / 2) * CELL, 0.08, (y1 - y0) * CELL, Math.PI / 2)
    for (let y = y0 + 2; y < y1; y += 4) b.tube('metal', 0x8b8f86, x, 2.84, y * CELL, 0.108, 0.1, Math.PI / 2)
  }
  for (const [cx, z, up] of SCREENS) {
    b.at(toWorld(cx), 0, z * CELL, up > 0 ? 0 : Math.PI)
    b.box('plain', 0x8c866f, 0, 2.2, 0.24, 0.7, 0.54, 0.36)
    b.box('plain', 0x6f6a56, 0, 2.2, 0.06, 0.46, 0.36, 0.14)
    b.box('plain', 0x3a382e, 0, 2.2, 0.416, 0.62, 0.46, 0.012)
    b.box('metal', 0x7b8178, 0, 1.9, 0.2, 0.32, 0.035, 0.4)
    b.pipe('metal', 0x7b8178, [[0, 1.88, 0.34], [0, 1.72, 0.1], [0, 1.68, 0.01]], 0.014)
    b.pipe('plain', 0x141412, [[0.2, 2.3, 0.05], [0.26, 2.6, 0.03], [0.26, WALL_H, 0.03]], 0.008, 6)
  }
  const wire = (x: number, z: number, seed: number) => {
    b.at(x, 0, z, seed)
    for (let i = 0; i < 4; i++) {
      const l = 0.5 + b.random() * 1.1, dx = (b.random() - 0.5) * 0.5
      b.pipe('plain', [0x14130f, 0x4d1712, 0x1c1c18, 0x55491c][i], [[i * 0.05, WALL_H, 0], [i * 0.05 + dx * 0.4, WALL_H - l * 0.4, 0.04], [dx, WALL_H - l * 0.85, (b.random() - 0.5) * 0.3], [dx * 1.3, WALL_H - l, 0.1]], 0.008, 6)
    }
  }
  for (const [x, y] of [[4, 24], [8, 9], [24, 12], [18, 20], [29, 3], [16, 5], [34, 21]]) wire(toWorld(x) + 0.3, toWorld(y) - 0.2, x)
}

function story(b: Builder) {
  const spot = (room: number, x: number, y: number) => { const c = roomCell(room, x, y); return [toWorld(c.x), toWorld(c.y)] }
  const wall = (index: number, room: number, x: number, y: number, side: 'n' | 's' | 'w' | 'e', h: number, w = 0.52, tall = 0.52, turn = 0, out = 0.012, slide = 0) => {
    const [cx, cz] = spot(room, x, y)
    const n = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] }[side] as [number, number]
    b.decal(index, cx - n[0] * (CELL / 2 - out) + (n[1] ? slide : 0), h, cz - n[1] * (CELL / 2 - out) + (n[0] ? slide : 0), w, tall, n, turn)
  }
  const ground = (index: number, x: number, z: number, w: number, h: number, turn: number) => b.decal(index, x, 0.009 + index * 0.0004, z, w, h, 'up', turn)

  wall(D.notice, ROOM.hall, 3, 6, 's', 1.62, 0.5, 0.5, 0.03)
  wall(D.poster, ROOM.hall, 6, 0, 'n', 1.66, 0.66, 0.66, -0.02, 0.031, -0.28)
  wall(D.roll, ROOM.hall, 6, 0, 'n', 1.72, 0.42, 0.42, 0.06, 0.031, 0.24)
  wall(D.photo, ROOM.hall, 6, 0, 'n', 1.4, 0.34, 0.34, -0.09, 0.032, 0.3)
  wall(D.log, ROOM.hall, 6, 0, 'n', 1.75, 0.38, 0.38, -0.04, 0.031, 0.6)
  wall(D.calendar, ROOM.hall, 3, 0, 'n', 1.65, 0.6, 0.6)
  wall(D.hand, ROOM.hall, 5, 6, 's', 1.05, 0.36, 0.36, 0.5, 0.012, 0.45)
  wall(D.roll, ROOM.archive, 0, 3, 'w', 1.6, 0.5, 0.5, -0.05)
  wall(D.photo, ROOM.observation, 8, 1, 'e', 1.6, 0.62, 0.62, 0.06)
  wall(D.log, ROOM.observation, 8, 5, 'e', 1.58, 0.5, 0.5, -0.03)
  wall(D.hand, ROOM.ward, 0, 2, 'w', 1.32, 0.42, 0.42, 0.4)
  wall(D.hand, ROOM.ward, 0, 5, 'w', 1.08, 0.4, 0.4, -0.3)
  wall(D.claws, ROOM.containment, 0, 2, 'w', 1.5, 1.3, 1.5, 0.1)
  wall(D.claws, ROOM.containment, 6, 0, 'n', 1.9, 1.4, 1.5, -0.5)
  wall(D.notice, ROOM.lab, 8, 5, 'e', 1.6, 0.46, 0.46, 0.05)
  wall(D.poster, ROOM.morgue, 0, 5, 'w', 1.7, 0.72, 0.72, 0.04)
  wall(D.calendar, ROOM.maintenance, 8, 2, 'e', 1.62, 0.56, 0.56, -0.05)
  wall(D.photo, ROOM.vault, 8, 1, 'e', 1.55, 0.62, 0.62, -0.1)
  for (const [x, z, nx, nz] of [[7, 9, 0, 1], [28, 22, 0, -1], [23, 9, 0, 1]]) b.decal(D.poster, toWorld(x), 1.68, z * CELL + nz * 0.012, 0.76, 0.76, [nx, nz], 0.02 * x - 0.3)
  b.decal(D.hand, toWorld(29) + 0.3, 1.2, 9 * CELL + 0.012, 0.42, 0.42, [0, 1], 0.7)
  b.decal(D.claws, 13 * CELL - 0.012, 1.4, toWorld(17), 1.2, 1.5, [-1, 0], 0.2)

  const [wx, wz] = spot(ROOM.ward, 3, 4)
  ground(D.blood, wx, wz, 1.5, 1.5, 0.6)
  ground(D.drag, wx - 1.6, wz - 0.5, 1.6, 3.2, 1.3)
  ground(D.drag, toWorld(25), toWorld(6), 1.5, 3.6, 0.1)
  ground(D.drag, toWorld(25) - 0.2, toWorld(9), 1.4, 3.6, -0.2)
  ground(D.drag, toWorld(24), toWorld(12), 1.4, 3.4, 0.15)
  ground(D.blood, toWorld(24), toWorld(14) + 0.7, 1.2, 1.2, 2)
  const scatter: [number, number, number, number][] = [[ROOM.archive, 3, 3, 0], [ROOM.archive, 6, 3, 1], [ROOM.archive, 2, 5, 2], [ROOM.archive, 5, 1, 3], [ROOM.hall, 6, 1, 1], [ROOM.vault, 3, 3, 0], [ROOM.vault, 6, 5, 2], [ROOM.observation, 4, 1, 3], [ROOM.lab, 6, 3, 1]]
  scatter.forEach(([r, x, y, k], i) => { const [px, pz] = spot(r, x, y); ground(D.papers + k, px + 0.2, pz - 0.1, 1.7, 1.7, i * 1.9) })
  for (let i = 0; i < 34; i++) {
    const x = 1 + Math.floor(b.random() * 35), y = 1 + Math.floor(b.random() * 29)
    if (isFloor(x, y)) ground(D.stain, toWorld(x), toWorld(y), 1.2 + b.random() * 1.6, 1.2 + b.random() * 1.6, b.random() * 6)
  }
  for (const [r, x, y, turn, fallen] of [[ROOM.hall, 2, 1, 0.5, 1], [ROOM.observation, 3, 1, 3.4, 0], [ROOM.observation, 6, 1, 2.6, 0], [ROOM.lab, 2, 3, 1.1, 1], [ROOM.archive, 1, 5, 2, 0]] as number[][]) {
    const [px, pz] = spot(r, x, y)
    chair(b, px + 0.35, pz - 0.4, turn, !!fallen)
  }
  drip(b, ...(spot(ROOM.ward, 7, 1) as [number, number]), 0.4)
  drip(b, ...(spot(ROOM.ward, 3, 5) as [number, number]), 2)
}

export function chair(b: Builder, x: number, z: number, turn: number, fallen: boolean) {
  b.at(x, 0, z, turn)
  const lift = (px: number, py: number, pz: number): [number, number, number] => fallen ? [px, 0.23 - pz, py - 0.42] : [px, py, pz]
  const rx = fallen ? Math.PI / 2 : 0
  const part = (kind: 'wood' | 'metal', color: number, px: number, py: number, pz: number, w: number, h: number, d: number, tilt = 0) => b.box(kind, color, ...lift(px, py, pz), w, h, d, rx + tilt)
  part('wood', 0xb39a78, 0, 0.45, 0, 0.42, 0.03, 0.42)
  part('wood', 0xa58a66, 0, 0.8, 0.22, 0.4, 0.2, 0.025, 0.12)
  for (const s of [-0.18, 0.18]) {
    b.tube('metal', 0x7d8078, ...lift(s, 0.22, -0.18), 0.013, 0.45, rx)
    b.tube('metal', 0x7d8078, ...lift(s, 0.44, 0.2), 0.013, 0.9, rx)
    b.tube('metal', 0x7d8078, ...lift(s, 0.14, 0), 0.01, 0.38, rx + Math.PI / 2)
  }
}

function drip(b: Builder, x: number, z: number, turn: number) {
  b.at(x + 0.45, 0, z - 0.5, turn)
  b.tube('metal', 0xc8ccc4, 0, 0.95, 0, 0.014, 1.8)
  for (let i = 0; i < 4; i++) b.box('metal', 0x9ea29a, Math.cos(i * 1.57) * 0.14, 0.05, Math.sin(i * 1.57) * 0.14, 0.3, 0.025, 0.03, 0, -i * 1.57)
  b.pipe('metal', 0xc8ccc4, [[-0.13, 1.8, 0], [-0.08, 1.88, 0], [0.08, 1.88, 0], [0.13, 1.8, 0]], 0.008, 6)
  b.box('gloss', 0xb8b294, 0.13, 1.66, 0, 0.11, 0.2, 0.04)
  b.pipe('gloss', 0x9a937c, [[0.13, 1.56, 0], [0.16, 1.1, 0.05], [0.04, 0.7, 0.12], [0.2, 0.25, 0.2]], 0.005, 5)
}

function furnish(b: Builder, cx: number, cy: number, k: string, room: number) {
  const r = b.random
  const open = [[0, 1], [0, -1], [1, 0], [-1, 0]].filter(([p, q]) => isFloor(cx + p, cy + q))
  const [ox, oz] = open[0] ?? [0, 1]
  const jitter = (r() - 0.5) * 0.06
  const face = Math.atan2(ox, oz)
  const place = (turn = face + jitter) => b.at(toWorld(cx), 0, toWorld(cy), turn)
  const same = (p: number, q: number) => grid[cy + q]?.[cx + p] === k
  if (k === 'R' || k === 'h' || k === 'k') return
  if (k === 'T') {
    const row = same(1, 0) || same(-1, 0), column = same(0, 1) || same(0, -1)
    if (room === ROOM.lab || room === ROOM.morgue || room === ROOM.containment) {
      place(row ? 0 : column ? Math.PI / 2 : face)
      b.box('metal', 0xd2d8d2, 0, 0.8, 0, row || column ? CELL : 1.4, 0.045, 0.82)
      b.box('metal', 0xaab0aa, 0, 0.24, 0, row || column ? CELL : 1.3, 0.025, 0.7)
      for (const s of [-0.62, 0.62]) for (const q of [-0.34, 0.34]) b.tube('metal', 0xb8beb6, s, 0.4, q, 0.02, 0.8)
      if (r() < 0.7) b.lathe('gloss', 0x5f8274, [[0, 0], [0.07, 0], [0.075, 0.02], [0.03, 0.12], [0.026, 0.2], [0.032, 0.205]], 0.42, 0.825, -0.2)
      if (r() < 0.6) b.lathe('gloss', 0x8a6a3c, [[0, 0], [0.04, 0], [0.042, 0.13], [0.015, 0.16], [0.018, 0.2]], -0.5, 0.825, -0.22)
      if (r() < 0.6) {
        b.box('metal', 0xc6ccc4, -0.1, 0.835, 0.12, 0.34, 0.015, 0.22, 0, 0.2)
        for (let i = 0; i < 3; i++) b.box('metal', 0xe0e4dc, -0.18 + i * 0.07, 0.85, 0.12, 0.012, 0.006, 0.16, 0, 0.2 + i * 0.08)
      }
      return
    }
    place(row ? 0 : face + jitter)
    b.box('wood', 0xc4a37c, 0, 0.775, 0, row ? CELL : 1.4, 0.04, 0.78)
    b.box('wood', 0x9b7d5c, 0, 0.66, -0.36, 1.3, 0.2, 0.025)
    b.box('metal', 0x8f988c, 0.46, 0.38, 0, 0.4, 0.72, 0.68)
    const pulled = r() < 0.5 ? 0.12 + r() * 0.16 : 0
    for (let i = 0; i < 3; i++) {
      const out = i === 1 ? pulled : 0.012
      b.box('metal', 0x99a296, 0.46, 0.62 - i * 0.23, 0.34 + out, 0.36, 0.2, 0.03)
      b.box('metal', 0xc2c4b8, 0.46, 0.64 - i * 0.23, 0.365 + out, 0.12, 0.02, 0.02)
      if (out > 0.02) b.box('metal', 0x62685f, 0.46, 0.6 - i * 0.23, 0.2 + out / 2, 0.34, 0.14, out + 0.1)
    }
    for (const q of [-0.32, 0.32]) b.box('metal', 0x7b8278, -0.64, 0.38, q, 0.04, 0.76, 0.04)
    if (r() < 0.75) b.decal(D.papers + ((r() * 4) | 0), toWorld(cx) - 0.2, 0.799, toWorld(cy), 0.62, 0.62, 'up', r() * 6)
    if (r() < 0.5) {
      b.lathe('gloss', [0xd8d2be, 0x7a2f26, 0x3f5560][(r() * 3) | 0], [[0, 0], [0.036, 0], [0.04, 0.09], [0.034, 0.088], [0.032, 0.012], [0, 0.012]], -0.45, 0.796, -0.16)
      b.add('gloss', new THREE.TorusGeometry(0.024, 0.006, 6, 12), 0xd8d2be, -0.492, 0.842, -0.16)
    }
    if (r() < 0.4) {
      b.lathe('metal', 0x4b5f50, [[0, 0], [0.08, 0], [0.085, 0.02], [0.012, 0.035], [0.012, 0.3]], 0.3, 0.796, -0.2)
      b.lathe('metal', 0x4b5f50, [[0.02, 0.06], [0.05, 0.04], [0.1, -0.05], [0.096, -0.05]], 0.3, 1.12, -0.12, 16, 0.5)
    }
    return
  }
  if (k === 'C') {
    if (room === ROOM.hall) return luggage(b, cx, cy)
    place(face + (r() - 0.5) * 0.3)
    if (room === ROOM.maintenance || room === -1 || room === ROOM.lab) {
      b.box('wood', 0x8d7350, 0, 0.45, 0, 0.94, 0.86, 0.84)
      for (const s of [-0.46, 0.46]) for (const y of [0.09, 0.45, 0.82]) {
        b.box('wood', 0xb7976c, 0, y, s, 1.02, 0.11, 0.025)
        b.box('wood', 0xb7976c, s * 1.08, y, 0, 0.025, 0.11, 0.94)
      }
      b.box('wood', 0xa98a60, 0, 0.9, 0, 1.02, 0.03, 0.92)
      if (r() < 0.5) b.box('metal', 0x56695a, 0.1, 0.99, -0.1, 0.42, 0.16, 0.22, 0, 0.4)
      return
    }
    if (room === ROOM.containment) {
      for (const [x, z, c] of [[-0.36, 0.1, 0x6d7f5c], [0.32, -0.22, 0x84643a], [0.2, 0.46, 0x5f7078]]) {
        b.lathe('metal', c, [[0, 0], [0.28, 0], [0.29, 0.02], [0.28, 0.3], [0.295, 0.31], [0.28, 0.33], [0.28, 0.6], [0.295, 0.61], [0.28, 0.63], [0.28, 0.9], [0.27, 0.9], [0.26, 0.88], [0, 0.88]], x, 0, z, 22)
      }
      return
    }
    for (const [x, y, z, w, t] of [[-0.3, 0.17, 0, 0.62, 0.1], [0.36, 0.17, 0.05, 0.58, -0.12], [-0.26, 0.5, 0, 0.6, 0.22], [0.3, 0.5, 0.02, 0.56, 0.05], [0, 0.78, 0, 0.6, -0.2]]) {
      b.box('cloth', 0xb79468, x, y, z, w, y > 0.7 ? 0.22 : 0.32, 0.6, 0, t)
      b.box('plain', 0xcfc6a8, x + Math.sin(t) * 0.3, y, z + 0.302, 0.18, 0.1, 0.006, 0, t)
    }
    return
  }
  if (k === 'B') {
    place(face)
    b.box('wood', 0x7d6247, 0, 1.1, -0.38, 1.54, 2.2, 0.03)
    for (const s of [-0.76, 0.76]) b.box('wood', 0x94775a, s, 1.12, -0.14, 0.035, 2.24, 0.5)
    for (let i = 0; i < 6; i++) b.box('wood', 0x94775a, 0, 0.08 + i * 0.425, -0.14, 1.5, 0.03, 0.48)
    for (let s = 0; s < 5; s++) {
      let x = -0.72
      while (x < 0.66) {
        if (r() < 0.12) { x += 0.12 + r() * 0.2; continue }
        const w = 0.035 + r() * 0.05, h = 0.25 + r() * 0.1, lean = r() < 0.12 ? 0.16 : 0
        const c = [0x6b4f39, 0x51604f, 0x7c4034, 0x9d9270, 0x47566a, 0x39352c, 0x83704a][(r() * 7) | 0]
        b.box('cloth', c, x + w / 2 + lean * 0.12, 0.1 + s * 0.425 + h / 2, -0.12 + r() * 0.03, w, h, 0.26, 0, 0, -lean)
        if (w > 0.055) b.box('plain', 0xd8cfae, x + w / 2 + lean * 0.12, 0.13 + s * 0.425 + h * 0.6, 0.02 + r() * 0.004, w * 0.7, 0.06, 0.004, 0, 0, -lean)
        x += w + 0.004 + lean * 0.4
      }
    }
    return
  }
  if (k === 'S') {
    place(face)
    if (room === ROOM.morgue) {
      b.box('metal', 0xaeb7b2, 0, 1.1, -0.1, CELL, 2.2, 1.1)
      for (let i = 0; i < 3; i++) for (const s of [-0.4, 0.4]) {
        const out = i === 1 && s > 0 && r() < 0.4 ? 0.34 : 0
        b.box('metal', 0xc4ccc6, s, 0.4 + i * 0.7, 0.47 + out, 0.74, 0.64, 0.05)
        b.box('metal', 0xe2e6de, s + 0.24, 0.4 + i * 0.7, 0.53 + out, 0.05, 0.2, 0.05)
        b.box('plain', 0xd8d0b0, s - 0.12, 0.56 + i * 0.7, 0.498 + out, 0.16, 0.08, 0.004)
        if (out) b.box('metal', 0x9aa29c, s, 0.26 + i * 0.7, 0.3, 0.6, 0.04, 0.7)
      }
      return
    }
    b.box('metal', room === ROOM.maintenance ? 0x8a5a3c : 0x9da69b, 0, 1.02, -0.14, 1.3, 2.04, 0.6)
    const ajar = r() < 0.5 ? 0.5 : 0
    b.box('metal', 0xaab3a8, -0.33, 1.05, 0.18, 0.62, 1.92, 0.025)
    b.box('metal', 0xaab3a8, 0.33 + ajar * 0.12, 1.05, 0.18 + ajar * 0.26, 0.62, 1.92, 0.025, 0, -ajar)
    b.box('metal', 0xd4d8cc, -0.08, 1.05, 0.205, 0.03, 0.16, 0.03)
    for (let i = 0; i < 3; i++) b.box('cloth', [0xb79468, 0x8f8a72, 0x7c5a42][i], -0.35 + i * 0.34, 2.13, -0.12, 0.3, 0.18, 0.4, 0, (r() - 0.5) * 0.4)
    return
  }
  if (k === 'L') {
    place(face)
    b.box('metal', 0x5f7776, 0, 1.0, -0.2, 1.24, 1.98, 0.56)
    b.box('metal', 0x4c5f5e, 0, 2.0, -0.2, 1.28, 0.04, 0.6)
    for (const s of [-0.41, 0, 0.41]) {
      b.box('metal', 0x7e9997, s, 1.02, 0.095, 0.385, 1.88, 0.022)
      for (let i = 0; i < 6; i++) b.box('plain', 0x0a0e0e, s, 1.62 + i * 0.045, 0.108, 0.22, 0.014, 0.006)
      b.box('metal', 0xc8ccbf, s + 0.14, 1.08, 0.115, 0.022, 0.11, 0.022)
      b.box('plain', 0xcfc7a6, s, 1.5, 0.108, 0.1, 0.045, 0.004)
    }
    if (r() < 0.6) b.box('cloth', 0x7a6a50, 0.2, 2.1, -0.2, 0.46, 0.2, 0.36, 0, 0.3)
    return
  }
  if (k === 'M') {
    place(0)
    b.box('metal', 0x7f8a86, 0, 0.4, -0.1, CELL, 0.78, 0.8)
    b.box('metal', 0x99a39e, 0, 0.8, 0.02, CELL, 0.04, 1.0)
    b.box('plain', 0x8c866f, 0, 1.12, -0.24, 0.62, 0.52, 0.44)
    b.box('plain', 0x7a7560, 0, 1.12, -0.5, 0.44, 0.38, 0.3)
    const screen = new THREE.PlaneGeometry(0.46, 0.36, 10, 8), sp = screen.attributes.position
    for (let i = 0; i < sp.count; i++) sp.setZ(i, 0.035 * (1 - (sp.getX(i) / 0.3) ** 2 - (sp.getY(i) / 0.3) ** 2))
    screen.computeVertexNormals()
    b.add('gloss', screen, 0x0c1713, 0, 1.15, -0.03)
    for (const [w, h, x, y] of [[0.54, 0.045, 0, 1.35], [0.54, 0.05, 0, 0.945], [0.045, 0.44, -0.25, 1.15], [0.045, 0.44, 0.25, 1.15]]) b.box('plain', 0x7d775f, x, y, -0.015, w, h, 0.05)
    for (let i = 0; i < 3; i++) b.tube('plain', 0x2a2820, 0.14 + i * 0.045, 0.945, 0.015, 0.013, 0.02, Math.PI / 2)
    b.box('plain', 0x4b4739, 0, 0.845, 0.24, 0.5, 0.035, 0.18, 0.08)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 12; j++) b.box('plain', 0xb9b299, -0.21 + j * 0.038, 0.87, 0.19 + i * 0.045, 0.028, 0.014, 0.032)
    for (let i = 0; i < 5; i++) b.tube('metal', 0xc2c4b4, 0.52 + (i % 2) * 0.09, 0.84, -0.2 + i * 0.09, 0.016, 0.05)
    return
  }
  if (k === 'b' || k === 'g') {
    const gurney = k === 'g' || room === ROOM.morgue
    const long = isFloor(cx, cy + 1) || isFloor(cx, cy - 1)
    place(long ? (cy % 2 ? 0 : Math.PI) + jitter * 2 : Math.PI / 2 + jitter * 2)
    const h = gurney ? 0.74 : 0.52
    b.box('metal', 0xb4bbb4, 0, h, 0, 0.72, 0.05, 1.5)
    b.box('cloth', 0xd9d6c6, 0, h + 0.09, 0, 0.7, 0.13, 1.46)
    for (const s of [-0.36, 0.36]) {
      b.tube('metal', 0xc6ccc4, s, h + 0.05, 0, 0.016, 1.55, Math.PI / 2)
      for (const q of [-0.66, 0.66]) {
        b.tube('metal', 0xc6ccc4, s, h / 2 + 0.04, q, 0.018, h - 0.06)
        b.tube('plain', 0x1d1d1b, s, 0.05, q, 0.05, 0.03, 0, Math.PI / 2)
      }
    }
    if (gurney) {
      const sheet = new THREE.PlaneGeometry(0.98, 1.72, 28, 44).rotateX(-Math.PI / 2), p = sheet.attributes.position
      const bump = (v: number, c: number, w: number) => Math.exp(-(((v - c) / w) ** 2))
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i), v = p.getZ(i), side = Math.abs(u)
        const body = Math.max(
          0.23 * bump(v, -0.62, 0.11) * bump(u, 0, 0.12), 0.2 * bump(v, -0.24, 0.3) * bump(u, 0, 0.24),
          0.15 * bump(v, 0.2, 0.42) * bump(side, 0.1, 0.11), 0.21 * bump(v, 0.72, 0.07) * bump(side, 0.1, 0.07))
        const over = Math.max(0, side - 0.37) + Math.max(0, Math.abs(v) - 0.76)
        p.setY(i, body - over * 2.6 + Math.sin(v * 21 + u * 9) * 0.006 + Math.sin(u * 31 - v * 5) * 0.004)
        if (over) p.setXYZ(i, u * (1 - over * 0.8), p.getY(i), v * (1 - over * 0.2) + Math.sin(v * 17) * 0.012)
      }
      sheet.computeVertexNormals()
      b.add('cloth', sheet, 0xe9e6da, 0, h + 0.17, 0)
      return
    }
    for (const q of [-0.76, 0.76]) {
      const top = q < 0 ? 1.12 : 0.84
      b.pipe('metal', 0xd8d8cb, [[-0.36, 0.1, q], [-0.36, top - 0.1, q], [-0.28, top, q], [0.28, top, q], [0.36, top - 0.1, q], [0.36, 0.1, q]], 0.018)
      for (let i = -2; i <= 2; i++) b.tube('metal', 0xd8d8cb, i * 0.11, (top + 0.45) / 2, q, 0.007, top - 0.45)
    }
    b.box('cloth', 0xe9e6da, (r() - 0.5) * 0.1, h + 0.2, -0.54, 0.5, 0.12, 0.32, 0.1, r() * 0.4)
    b.box('cloth', [0x8a9a92, 0x9c8a78][(r() * 2) | 0], 0.05, h + 0.165, 0.28, 0.8, 0.045, 0.78, 0, (r() - 0.5) * 0.2)
    b.box('cloth', 0x8a9a92, 0.4, h - 0.02, 0.3, 0.02, 0.36, 0.66, 0, 0, 0.08)
    for (const q of [-0.2, 0.2]) b.box('cloth', 0x6b4a32, 0, h + 0.175, q - 0.1, 0.74, 0.012, 0.06)
    b.decal(D.blood, toWorld(cx), h + 0.192, toWorld(cy) + 0.1, 0.5, 0.5, 'up', r() * 6)
    return
  }
  if (k === 'p') {
    const front = cy === ROOM_Y[0] ? 0 : Math.PI
    b.at(toWorld(cx), 0, toWorld(cy), front)
    for (const [x, turn] of [[0, 0.25], [0.02, -0.25]]) {
      const z = turn > 0 ? -0.38 : 0.36
      for (const q of [-0.36, 0.36]) b.tube('metal', 0xc8ccc4, x + Math.sin(turn) * q, 0.9, z + Math.cos(turn) * q, 0.012, 1.74)
      const hang = new THREE.PlaneGeometry(0.7, 1.3, 18, 4), hp = hang.attributes.position
      for (let i = 0; i < hp.count; i++) hp.setZ(i, Math.sin(hp.getX(i) * 34) * 0.018)
      hang.computeVertexNormals()
      b.add('cloth', hang, 0xaebfae, x, 1.05, z, 0, Math.PI / 2 + turn)
      const back = hang.clone().rotateY(Math.PI)
      b.add('cloth', back, 0xaebfae, x, 1.05, z, 0, Math.PI / 2 + turn)
    }
    return
  }
  if (k === 'w') {
    place(2.5)
    b.box('cloth', 0x4a5a58, 0, 0.5, 0, 0.44, 0.05, 0.42)
    b.box('cloth', 0x4a5a58, 0, 0.78, 0.22, 0.44, 0.5, 0.03, 0.12)
    for (const s of [-0.27, 0.27]) {
      b.add('plain', new THREE.TorusGeometry(0.29, 0.018, 8, 28), 0x24231f, s, 0.31, 0.12, 0, Math.PI / 2)
      b.add('metal', new THREE.TorusGeometry(0.25, 0.008, 6, 28), 0xd0d4cc, s * 1.12, 0.31, 0.12, 0, Math.PI / 2)
      for (let i = 0; i < 6; i++) b.add('metal', new THREE.CylinderGeometry(0.003, 0.003, 0.56, 4), 0xc0c4bc, s, 0.31, 0.12, (i * Math.PI) / 6, 0, 0)
      b.add('plain', new THREE.TorusGeometry(0.08, 0.014, 6, 16), 0x24231f, s * 0.85, 0.095, -0.3, 0, Math.PI / 2)
      b.pipe('metal', 0xc8ccc4, [[s * 0.85, 0.15, -0.32], [s * 0.85, 0.5, -0.22], [s * 0.85, 0.7, -0.2], [s * 0.85, 0.72, 0.2], [s * 0.85, 1.0, 0.27], [s * 0.85, 1.02, 0.4]], 0.011, 7)
    }
    b.box('metal', 0x9da39b, -0.1, 0.13, -0.42, 0.15, 0.015, 0.2, 0.2)
    b.box('metal', 0x9da39b, 0.1, 0.13, -0.42, 0.15, 0.015, 0.2, 0.2)
    return
  }
  if (k === 'G') {
    const col = cx - ROOM_X[0] - 2, back = cy === ROOM_Y[2] + 2
    b.at(toWorld(cx), 0, toWorld(cy))
    b.box('metal', 0x4d5148, 0, 0.12, 0, CELL, 0.24, CELL)
    if (back) {
      b.box('metal', 0x748467, 0, 0.86, 0.2, CELL, 1.2, 1.2)
      for (let i = 0; i < 7; i++) b.box('plain', 0x11120f, -0.54 + i * 0.18, 1.0, -0.41, 0.1, 0.7, 0.02)
      if (col === 0) b.pipe('metal', 0x8a5b42, [[0, 1.4, 0], [0, 2, 0], [-0.1, 2.5, -0.2], [-0.1, WALL_H, -0.4]], 0.11, 12)
      if (col === 1) for (let i = 0; i < 3; i++) b.lathe('metal', 0x9aa090, [[0.15, 0], [0.17, 0.05], [0.15, 0.09], [0.17, 0.14], [0.15, 0.18], [0.1, 0.24], [0, 0.25]], -0.5 + i * 0.5, 1.45, 0.1, 18)
      if (col === 2) b.tube('metal', 0x69715f, 0, 1.75, 0.1, 0.3, 1.3, 0, Math.PI / 2, 20)
    } else {
      b.box('metal', 0x748467, 0, 0.62, -0.2, CELL, 0.76, 1.1)
      b.box('metal', 0x8a977c, 0, 1.12, -0.35, CELL, 0.24, 0.8)
      if (col === 0) for (const q of [-0.4, 0.05]) {
        b.tube('metal', 0xb4b6a6, q, 1.42, -0.3, 0.14, 0.36, 0, 0, 18)
        b.tube('metal', 0x7c8272, q, 1.62, -0.3, 0.09, 0.08, 0, 0, 18)
      }
      if (col === 1) for (let i = 0; i < 4; i++) {
        b.tube('metal', 0xc9ccbc, -0.5 + i * 0.33, 1.42, 0.06, 0.1, 0.04, Math.PI / 2, 0, 20)
        b.tube('plain', 0xe5dfc6, -0.5 + i * 0.33, 1.42, 0.083, 0.085, 0.01, Math.PI / 2, 0, 20)
        b.box('plain', 0x8d1f16, -0.5 + i * 0.33, 1.44, 0.092, 0.008, 0.07, 0.004, 0, 0, i * 0.8 - 1)
      }
      if (col === 1) b.box('metal', 0x646c5c, 0, 1.38, -0.05, 1.5, 0.34, 0.2)
      if (col === 2) {
        b.add('metal', new THREE.TorusGeometry(0.4, 0.04, 10, 30), 0x5d6656, 0.2, 0.78, 0.38)
        for (let i = 0; i < 5; i++) b.add('metal', new THREE.BoxGeometry(0.05, 0.76, 0.03), 0x5d6656, 0.2, 0.78, 0.38, 0, 0, (i * Math.PI) / 5)
      }
      b.pipe('metal', 0xa9735a, [[-0.8, 0.4, 0.42], [-0.3, 0.42, 0.45], [0.1, 0.34, 0.45], [0.8, 0.36, 0.42]], 0.028)
    }
  }
}

function luggage(b: Builder, cx: number, cy: number) {
  const r = b.random
  b.at(toWorld(cx), 0, toWorld(cy), r() * 0.4)
  const bag = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, turn: number) => {
    b.box('cloth', color, x, y + h / 2, z, w, h, d, 0, turn)
    const c = Math.cos(turn), s = Math.sin(turn)
    for (const q of [-0.3, 0.3]) b.box('metal', 0xb9a26a, x + q * w * c + (d / 2 + 0.004) * s, y + h * 0.62, z - q * w * s + (d / 2 + 0.004) * c, 0.05, 0.06, 0.012, 0, turn)
    b.pipe('plain', 0x2b2018, [[x - 0.08 * c, y + h, z + 0.08 * s], [x - 0.06 * c, y + h + 0.05, z + 0.06 * s], [x + 0.06 * c, y + h + 0.05, z - 0.06 * s], [x + 0.08 * c, y + h, z - 0.08 * s]], 0.012, 6)
  }
  const trunk = (color: number, y: number, h: number, w: number, d: number, turn: number) => {
    b.box('wood', color, 0, y + h / 2, 0, w, h, d, 0, turn)
    const c = Math.cos(turn), s = Math.sin(turn)
    for (const q of [-0.36, 0, 0.36]) b.box('metal', 0xb9a26a, q * w * c, y + h / 2, -q * w * s, 0.05, h + 0.012, d + 0.012, 0, turn)
    b.box('metal', 0xd0b878, (d / 2 + 0.008) * s, y + h * 0.66, (d / 2 + 0.008) * c, 0.09, 0.1, 0.02, 0, turn)
  }
  trunk(0x6d5a48, 0, 0.5, 1.0, 0.62, 0.05)
  trunk(0x8a4f38, 0.5, 0.4, 0.86, 0.54, -0.12)
  bag(0x9a6a45, -0.3, 0, 0.52, 0.66, 0.46, 0.2, 0.16)
  bag(0x5f6f60, 0.36, 0, 0.56, 0.5, 0.38, 0.2, -0.24)
}
