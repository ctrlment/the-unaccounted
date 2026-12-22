import * as THREE from 'three'
import { CELL, FIXTURES, ROOM_X, ROOM_Y, WallSpot, toWorld } from '../../shared/map'
import { ItemKind } from '../../shared/types'
import { Builder } from './builder'
import { chair } from './facility'
import { Materials } from './materials'
import { labelTexture } from './textures'

let M: Materials
export const adopt = (materials: Materials) => { M = materials }

const make = (paint: (b: Builder) => void) => {
  const b = new Builder()
  b.at(0, 0, 0)
  paint(b)
  return b.single(M)
}

const onWall = (o: THREE.Object3D, s: WallSpot, y: number, out = 0.02) => {
  o.position.set(s.x + s.nx * out, y, s.z + s.nz * out)
  o.rotation.y = Math.atan2(s.nx, s.nz)
  return o
}

export function buildTank() {
  const g = new THREE.Group()
  const c = { x: toWorld(ROOM_X[1] + 4), z: toWorld(ROOM_Y[1] + 3) }
  g.add(make(b => {
    b.at(c.x, 0, c.z)
    b.lathe('metal', 0x7f8b88, [[0, 0], [2.42, 0], [2.42, 0.1], [2.3, 0.14], [2.3, 0.42], [2.18, 0.5], [2.04, 0.5], [2.04, 0.44], [0, 0.44]], 0, 0, 0, 40)
    b.lathe('metal', 0x7f8b88, [[0, 2.7], [2.04, 2.7], [2.04, 2.62], [2.18, 2.62], [2.3, 2.7], [2.3, 3.1], [0, 3.1]], 0, 0, 0, 40)
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2
      b.tube('metal', 0xa7ada4, Math.cos(a) * 2.16, 1.56, Math.sin(a) * 2.16, 0.03, 2.2)
      b.tube('metal', 0xc2c6b8, Math.cos(a) * 2.32, 0.28, Math.sin(a) * 2.32, 0.04, 0.05, Math.PI / 2)
    }
    for (const a of [0.7, 2.5, 4.4]) b.pipe('metal', 0xa9735a, [[Math.cos(a) * 2.2, 0.3, Math.sin(a) * 2.2], [Math.cos(a) * 2.55, 0.5, Math.sin(a) * 2.55], [Math.cos(a) * 2.5, 1.8, Math.sin(a) * 2.5], [Math.cos(a) * 2.2, 2.86, Math.sin(a) * 2.2]], 0.05, 10)
    b.pipe('plain', 0x2a2723, [[0, 2.7, 0], [0.1, 2.2, 0.1], [-0.15, 1.9, 0.05], [0.05, 1.5, -0.1]], 0.03)
    b.pipe('plain', 0x2a2723, [[0.3, 2.7, -0.2], [0.35, 2.1, -0.1], [0.12, 1.75, -0.05]], 0.022)
  }))
  const water = new THREE.Mesh(new THREE.CylinderGeometry(1.98, 1.98, 1.5, 40), new THREE.MeshStandardMaterial({ color: 0x2f5a4a, transparent: true, opacity: 0.4, roughness: 0.08, emissive: 0x0d2a20, depthWrite: false }))
  water.position.set(c.x, 1.2, c.z)
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 2.2, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0x9fc4b4, transparent: true, opacity: 0.16, roughness: 0.06, side: THREE.DoubleSide, depthWrite: false }))
  glass.position.set(c.x, 1.56, c.z)
  const glow = new THREE.PointLight(0x58c79a, 0, 10, 1.6)
  glow.position.set(c.x, 1.7, c.z)
  g.add(water, glass, glow)
  return { group: g, glow, water }
}

export function buildDoor() {
  const pivot = new THREE.Group()
  pivot.add(make(b => {
    b.box('metal', 0x9fb0a4, 0.7, 0.62, 0, 1.38, 1.16, 0.055)
    b.box('metal', 0x9fb0a4, 0.7, 2.02, 0, 1.38, 0.34, 0.055)
    for (const x of [0.24, 1.16]) b.box('metal', 0x9fb0a4, x, 1.52, 0, 0.46, 0.68, 0.055)
    for (const s of [-1, 1]) {
      b.box('metal', 0xb4b8a8, 0.7, 0.22, s * 0.032, 1.28, 0.32, 0.008)
      b.box('metal', 0x7e8d84, 0.7, 1.19, s * 0.034, 0.52, 0.03, 0.02)
      b.box('metal', 0x7e8d84, 0.7, 1.85, s * 0.034, 0.52, 0.03, 0.02)
      b.box('metal', 0xc9ccba, 1.24, 1.04, s * 0.035, 0.09, 0.26, 0.012)
      b.pipe('metal', 0xd9dccb, [[1.24, 1.08, s * 0.04], [1.24, 1.08, s * 0.085], [1.12, 1.075, s * 0.09]], 0.012, 8)
    }
    for (const y of [0.3, 1.1, 1.95]) b.tube('metal', 0x8a5a3c, 0.0, y, 0, 0.022, 0.14)
  }))
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.66), new THREE.MeshStandardMaterial({ color: 0x8aa49a, transparent: true, opacity: 0.34, roughness: 0.12, side: THREE.DoubleSide, depthWrite: false }))
  pane.position.set(0.7, 1.52, 0)
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), new THREE.MeshBasicMaterial({ color: 0xb01712 }))
  lamp.scale.z = 2.4
  lamp.position.set(1.24, 1.27, 0)
  pivot.add(pane, lamp)
  return { pivot, lamp }
}

export function buildFixtures() {
  const group = new THREE.Group()
  const lamps: Record<string, THREE.MeshBasicMaterial> = {}
  const lamp = (key: string, s: WallSpot, y: number) => {
    lamps[key] = new THREE.MeshBasicMaterial({ color: 0x3a0f0c })
    const collar = make(b => b.lathe('metal', 0x80867c, [[0, 0], [0.06, 0], [0.055, 0.03], [0.036, 0.034]], 0, 0, 0, 16, Math.PI / 2))
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), lamps[key])
    group.add(onWall(m, s, y, 0.05), onWall(collar, s, y, 0.01))
  }
  const breaker = make(b => {
    b.box('metal', 0x82907f, 0, 0, 0, 0.94, 0.84, 0.14)
    b.box('metal', 0x5b665a, 0, 0, 0.066, 0.82, 0.72, 0.02)
    b.box('metal', 0x93a18f, -0.62, 0, 0.3, 0.025, 0.82, 0.6, 0, 0.55)
    for (let i = 0; i < 8; i++) {
      const x = -0.29 + (i % 4) * 0.194, y = 0.16 - ((i / 4) | 0) * 0.32
      b.box('plain', 0x1a1a17, x, y, 0.09, 0.11, 0.22, 0.05)
      b.box('gloss', 0xb7a988, x, y - 0.03, 0.125, 0.045, 0.09, 0.05, 0.35)
      b.box('plain', 0xd8cfae, x, y - 0.135, 0.078, 0.09, 0.024, 0.004)
    }
    b.pipe('metal', 0x9aa19a, [[-0.3, 0.42, 0], [-0.3, 1.2, -0.02], [-0.3, 1.7, -0.02]], 0.026)
    b.pipe('metal', 0x9aa19a, [[0.2, 0.42, 0], [0.2, 1.2, -0.02], [0.2, 1.7, -0.02]], 0.026)
  })
  group.add(onWall(breaker, FIXTURES.breaker, 1.45, 0.07))
  lamp('breaker', FIXTURES.breaker, 2.04)
  const safe = make(b => {
    b.box('metal', 0xb3bbb2, 0, 0, 0, 1.16, 0.74, 0.12)
    b.box('metal', 0x98a199, 0, 0, 0.062, 1.06, 0.64, 0.015)
    for (let i = 0; i < 4; i++) {
      b.lathe('metal', 0xd8c792, [[0, 0.05], [0.07, 0.05], [0.085, 0.03], [0.1, 0.03], [0.105, 0]], -0.39 + i * 0.26, 0.09, 0.07, 24, Math.PI / 2)
      b.box('plain', 0x1c1510, -0.39 + i * 0.26, 0.17, 0.078, 0.012, 0.03, 0.004)
    }
    b.pipe('metal', 0xd4d8cc, [[-0.2, -0.2, 0.07], [-0.2, -0.2, 0.14], [0.2, -0.2, 0.14], [0.2, -0.2, 0.07]], 0.016)
  })
  group.add(onWall(safe, FIXTURES.safe, 1.35, 0.06))
  lamp('safe', FIXTURES.safe, 1.86)
  const keypad = make(b => {
    b.box('metal', 0x737b74, 0, 0, 0, 0.26, 0.42, 0.06)
    b.box('gloss', 0x16281f, 0, 0.135, 0.032, 0.19, 0.07, 0.01)
    for (let i = 0; i < 12; i++) b.box('plain', 0xc3beaa, -0.062 + (i % 3) * 0.062, 0.05 - ((i / 3) | 0) * 0.06, 0.036, 0.042, 0.04, 0.016)
    b.pipe('metal', 0x9aa19a, [[0, 0.21, 0], [0, 0.9, 0], [0, 1.7, 0]], 0.018)
  })
  group.add(onWall(keypad, FIXTURES.keypad, 1.36, 0.03))
  lamp('keypad', FIXTURES.keypad, 1.7)
  const handles = FIXTURES.levers.map((s, i) => {
    const plate = make(b => {
      b.box('metal', 0xc79a3c, 0, 0, 0, 0.32, 0.72, 0.05)
      for (let k = 0; k < 5; k++) b.box('plain', 0x1a1812, 0, -0.29 + k * 0.145, 0.026, 0.32, 0.035, 0.003, 0, 0, 0.5)
      b.box('metal', 0x59635c, 0, 0, 0.04, 0.12, 0.5, 0.05)
      b.pipe('metal', 0x9aa19a, [[0, 0.36, 0], [0, 1, 0], [0, 1.7, 0]], 0.022)
    })
    group.add(onWall(plate, s, 1.35, 0.03))
    const pivot = new THREE.Group()
    pivot.add(make(b => {
      b.box('metal', 0xc9ccba, 0, 0.17, 0.03, 0.035, 0.36, 0.028)
      b.tube('gloss', 0x9c1f18, 0, 0.36, 0.03, 0.024, 0.18, 0, Math.PI / 2)
    }))
    group.add(onWall(pivot, s, 1.35, 0.08))
    lamp('lever' + i, s, 1.86)
    return pivot
  })
  group.add(onWall(make(b => {
    b.box('metal', 0x5b665a, 0, 0, 0, 0.96, 0.5, 0.08)
    b.box('metal', 0x93a18f, 0, 0.27, 0.05, 1, 0.03, 0.2, 0.3)
    for (let i = 0; i < 3; i++) {
      b.box('plain', 0x0b0b0a, -0.3 + i * 0.3, 0, 0.042, 0.11, 0.34, 0.008)
      for (const y of [-0.15, 0.15]) b.box('metal', 0xd8b46a, -0.3 + i * 0.3, y, 0.055, 0.07, 0.035, 0.03)
    }
  }), FIXTURES.generator, 0.95, 0.03))
  const fuses = [0, 1, 2].map(i => {
    const f = buildItem('fuse')
    f.rotation.z = Math.PI / 2
    f.position.set(FIXTURES.generator.x - 0.3 + i * 0.3 + 0.06, 0.95, FIXTURES.generator.z + 0.11)
    f.visible = false
    group.add(f)
    return f
  })
  const print = make(b => {
    b.box('plain', 0x5d8294, 0, 0, 0, 0.62, 0.006, 0.44)
    for (let i = 0; i < 8; i++) {
      b.box('plain', 0xd6e4e6, -0.2 + (i % 4) * 0.135, 0.004, -0.08 + ((i / 4) | 0) * 0.17, 0.09, 0.002, 0.004)
      b.box('plain', 0xd6e4e6, -0.2 + (i % 4) * 0.135, 0.004, -0.03 + ((i / 4) | 0) * 0.17, 0.004, 0.002, 0.1)
    }
    b.lathe('gloss', 0x7a2f26, [[0, 0], [0.036, 0], [0.04, 0.09], [0.034, 0.088], [0, 0.01]], 0.24, 0.004, -0.14)
  })
  print.position.set(FIXTURES.schematic.x - 0.12, 0.803, FIXTURES.schematic.z + 0.12)
  print.rotation.y = 0.12
  group.add(print)
  const purge = make(b => {
    b.box('metal', 0x8b9490, 0, 0.06, 0, 0.62, 0.16, 0.4, 0.2)
    b.tube('metal', 0xd8b03c, 0, 0.16, 0.03, 0.1, 0.03, 0.2, 0, 24)
    b.lathe('gloss', 0xb3221a, [[0, 0.09], [0.04, 0.085], [0.072, 0.05], [0.072, 0.03], [0.03, 0.02], [0.03, 0]], 0, 0.165, 0.03, 20, 0.2)
    for (let i = 0; i < 4; i++) b.tube('plain', 0x1b1b18, -0.22, 0.17 - i * 0.012, -0.08 + i * 0.06, 0.012, 0.03, 0.2)
  })
  purge.position.set(FIXTURES.purge.x, 0.83, FIXTURES.purge.z)
  purge.rotation.y = Math.PI
  group.add(purge)
  lamps.purge = new THREE.MeshBasicMaterial({ color: 0x3a0f0c })
  const pl = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), lamps.purge)
  pl.position.set(FIXTURES.purge.x - 0.22, 1.02, FIXTURES.purge.z)
  group.add(pl)
  return { group, lamps, handles, fuses }
}

export function buildItem(kind: ItemKind): THREE.Object3D {
  const g = make(b => {
    if (kind === 'fuse') {
      b.tube('gloss', 0xc98f3c, 0, 0.05, 0, 0.034, 0.16, 0, Math.PI / 2, 14)
      for (const s of [-0.1, 0.1]) {
        b.tube('metal', 0xe2d6a4, s, 0.05, 0, 0.04, 0.06, 0, Math.PI / 2, 14)
        b.box('metal', 0xe2d6a4, s * 1.5, 0.05, 0, 0.05, 0.012, 0.035)
      }
    } else if (kind === 'medkit') {
      b.box('metal', 0xf0ecde, 0, 0.06, 0, 0.3, 0.11, 0.2)
      b.box('plain', 0xa3261e, 0, 0.117, 0, 0.12, 0.003, 0.035)
      b.box('plain', 0xa3261e, 0, 0.117, 0, 0.035, 0.003, 0.12)
      b.pipe('metal', 0xc8ccc4, [[-0.05, 0.08, 0.1], [-0.05, 0.08, 0.13], [0.05, 0.08, 0.13], [0.05, 0.08, 0.1]], 0.007, 6)
      for (const s of [-0.1, 0.1]) b.box('metal', 0xc8ccc4, s, 0.07, 0.102, 0.03, 0.04, 0.008)
    } else if (kind === 'battery') {
      for (const [x, z, t] of [[-0.05, 0, 0], [0.02, 0.02, 0.2], [0.04, -0.07, 1.4]]) {
        b.tube('gloss', 0x24483b, x, 0.02, z, 0.017, 0.055, Math.PI / 2, t, 12)
        b.tube('metal', 0xd0a64a, x, 0.02, z + 0.034, 0.0165, 0.014, Math.PI / 2, t, 12)
      }
    } else {
      b.box('plain', 0xe3d8b4, 0, 0.006, 0, 0.21, 0.004, 0.3, 0, 0.3)
      for (let i = 0; i < 9; i++) b.box('plain', 0x3b3022, -0.01 + (i % 3) * 0.004, 0.009, -0.11 + i * 0.026, 0.13 + (i % 4) * 0.012, 0.001, 0.004, 0, 0.3)
      b.box('plain', 0x7a2a20, 0.02, 0.009, 0.115, 0.03, 0.001, 0.03, 0, 0.3)
    }
  })
  return g
}

const flesh = (length: number, a: number, belly: number, c: number) => new THREE.LatheGeometry(
  Array.from({ length: 11 }, (_, i) => {
    const t = i / 10
    const r = a + (c - a) * t + Math.sin(Math.PI * Math.min(1, t * 1.5)) * belly
    return new THREE.Vector2(i === 0 || i === 10 ? 0.0001 : r, -length * t)
  }), 12)

const limb = (material: THREE.Material, r0: number, r1: number, length: number, belly = r0 * 0.25) => {
  const joint = new THREE.Group()
  const m = new THREE.Mesh(flesh(length, r0, belly, r1), material)
  m.material = material
  m.castShadow = true
  const knob = new THREE.Mesh(new THREE.SphereGeometry(r0 * 1.12, 12, 10), material)
  knob.scale.set(1, 1.2, 1)
  joint.add(m, knob)
  return joint
}

export function buildRemnant() {
  const group = new THREE.Group()
  const skin = M.skin
  const dark = new THREE.MeshBasicMaterial({ color: 0x020101 })
  const rag = M.cloth.clone()
  rag.vertexColors = false
  rag.color.set(0x5f5a4c)
  rag.side = THREE.DoubleSide
  const hips = new THREE.Group()
  hips.position.y = 1.32
  group.add(hips)
  const blob = (parent: THREE.Object3D, sx: number, sy: number, sz: number, y: number, z = 0, x = 0) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), skin)
    m.scale.set(sx, sy, sz)
    m.position.set(x, y, z)
    m.castShadow = true
    parent.add(m)
    return m
  }
  blob(hips, 0.155, 0.12, 0.11, 0.02)
  const spine = new THREE.Group()
  hips.add(spine)
  const torso = new THREE.Mesh(new THREE.LatheGeometry([[0.001, 0], [0.12, 0.02], [0.092, 0.16], [0.088, 0.28], [0.135, 0.4], [0.182, 0.55], [0.19, 0.68], [0.165, 0.79], [0.1, 0.86], [0.001, 0.88]].map(p => new THREE.Vector2(p[0], p[1])), 28), skin)
  torso.scale.z = 0.66
  torso.castShadow = true
  spine.add(torso)
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
    const y = 0.76 - i * 0.055
    const w = 0.185 - Math.abs(i - 2) * 0.008
    const curve = new THREE.CatmullRomCurve3([[0.015, 0, -0.128], [w * 0.62, -0.03, -0.112], [w * 1.01, -0.01, -0.02], [w * 0.7, 0.05, 0.09]].map(p => new THREE.Vector3(p[0] * s, y + p[1], p[2])))
    const rib = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.0095, 6), skin)
    spine.add(rib)
  }
  for (let i = 0; i < 11; i++) blob(spine, 0.017, 0.024, 0.024, 0.08 + i * 0.07, 0.075 + Math.sin(i / 3.2) * 0.045)
  for (const s of [-1, 1]) {
    const collar = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.02 * s, 0.84, -0.09), new THREE.Vector3(0.13 * s, 0.86, -0.09), new THREE.Vector3(0.235 * s, 0.81, -0.01)]), 10, 0.014, 7), skin)
    spine.add(collar)
  }
  const cloth = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.23, 0.62, 22, 6, true, 0.4, 5.1), rag)
  const cp = cloth.geometry.attributes.position
  for (let i = 0; i < cp.count; i++) {
    const t = 0.5 - cp.getY(i) / 0.62, a = Math.atan2(cp.getX(i), cp.getZ(i))
    const k = 1 + Math.sin(a * 7) * 0.1 * t
    cp.setXYZ(i, cp.getX(i) * k, cp.getY(i) - Math.max(0, Math.sin(a * 5 + 1)) * 0.2 * t, cp.getZ(i) * k)
  }
  cloth.geometry.computeVertexNormals()
  cloth.position.y = -0.24
  cloth.castShadow = true
  hips.add(cloth)
  const neck = new THREE.Group()
  neck.position.y = 0.84
  spine.add(neck)
  const throat = limb(skin, 0.05, 0.062, 0.32, 0)
  throat.position.y = 0.3
  neck.add(throat)
  for (const s of [-1, 1]) {
    const cord = limb(skin, 0.012, 0.014, 0.3, 0.004)
    cord.position.set(s * 0.034, 0.29, -0.036)
    cord.rotation.z = s * 0.12
    neck.add(cord)
  }
  const head = new THREE.Group()
  head.position.set(0, 0.4, -0.045)
  neck.add(head)
  const skull = new THREE.SphereGeometry(1, 40, 32)
  const sp = skull.attributes.position
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i)
    const front = Math.max(0, -z), pit = Math.exp(-((x / 0.62) ** 2 + ((y + 0.08) / 0.74) ** 2) * 1.7) * front
    sp.setXYZ(i, x * (0.112 - Math.max(0, -y) * 0.03), y * (y > 0 ? 0.165 : 0.215), z * 0.145 + pit * 0.13)
  }
  skull.computeVertexNormals()
  const face = new THREE.Mesh(skull, skin)
  face.castShadow = true
  head.add(face)
  const hollow = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 16), dark)
  hollow.scale.set(0.066, 0.135, 0.05)
  hollow.position.set(0, -0.02, -0.05)
  head.add(hollow)
  for (let i = 0; i < 11; i++) {
    const x = -0.056 + i * 0.0112, bend = Math.abs(i - 5) * 0.004
    const strand = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x * 1.05, 0.1, -0.102 + bend), new THREE.Vector3(x * 0.85 + Math.sin(i * 7) * 0.008, 0.01, -0.092 + bend + Math.sin(i * 3) * 0.012), new THREE.Vector3(x * 1.05, -0.13 - Math.abs(Math.sin(i)) * 0.03, -0.098 + bend)]), 8, 0.0028 + (i % 3) * 0.0008, 5), skin)
    head.add(strand)
  }
  const arms: { up: THREE.Group; low: THREE.Group; fingers: THREE.Group[] }[] = []
  const legs: { up: THREE.Group; low: THREE.Group }[] = []
  for (const s of [-1, 1]) {
    const upper = limb(skin, 0.044, 0.03, 0.66, 0.012)
    upper.position.set(s * 0.225, 0.79, 0)
    spine.add(upper)
    const lower = limb(skin, 0.034, 0.021, 0.7, 0.012)
    lower.position.y = -0.66
    upper.add(lower)
    const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), skin)
    palm.scale.set(0.042, 0.068, 0.02)
    palm.position.y = -0.74
    palm.castShadow = true
    lower.add(palm)
    const fingers: THREE.Group[] = []
    for (let f = 0; f < 5; f++) {
      const one = limb(skin, 0.0125, 0.0095, f === 4 ? 0.1 : 0.15, 0.001)
      one.position.set(f === 4 ? s * -0.04 : (f - 1.5) * 0.024, f === 4 ? -0.72 : -0.79, 0)
      one.rotation.z = f === 4 ? s * -0.7 : (f - 1.5) * 0.12
      const two = limb(skin, 0.0105, 0.003, f === 4 ? 0.1 : 0.17, 0)
      two.position.y = f === 4 ? -0.1 : -0.15
      one.add(two)
      lower.add(one)
      fingers.push(one, two)
    }
    arms.push({ up: upper, low: lower, fingers })
    const thigh = limb(skin, 0.062, 0.04, 0.68, 0.016)
    thigh.position.set(s * 0.09, 0, 0)
    hips.add(thigh)
    const shin = limb(skin, 0.044, 0.024, 0.62, 0.012)
    shin.position.y = -0.68
    thigh.add(shin)
    const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), skin)
    foot.scale.set(0.036, 0.028, 0.13)
    foot.position.set(0, -0.62, -0.07)
    shin.add(foot)
    legs.push({ up: thigh, low: shin })
  }
  let phase = 0, twitch = 0, clock = 0, breath = 0
  const animate = (dt: number, speed: number, chasing: boolean, watching: boolean) => {
    clock += dt
    breath += dt
    if (clock < (chasing ? 0.03 : 0.055)) return
    phase += speed * clock * 2.1
    clock = 0
    if (Math.random() < 0.035) twitch = (Math.random() - 0.5) * 1.3
    twitch *= 0.84
    const s = Math.sin(phase), k = Math.min(1, speed / 2)
    legs.forEach((l, i) => {
      const p = i ? s : -s
      l.up.rotation.x = p * 0.62 * k + (chasing ? 0.3 : 0.08)
      l.low.rotation.x = -Math.max(0, -p) * 0.95 * k - (chasing ? 0.42 : 0.14)
    })
    arms.forEach((a, i) => {
      const p = i ? -s : s
      a.up.rotation.x = chasing ? 1.15 + p * 0.5 : p * 0.35 * k + 0.12
      a.up.rotation.z = (i ? 1 : -1) * (chasing ? 0.2 : 0.09) + twitch * 0.2
      a.low.rotation.x = chasing ? 0.5 + p * 0.2 : 0.26
      a.fingers.forEach((f, j) => { f.rotation.x = (chasing ? 0.5 : 0.16) + Math.sin(breath * 1.7 + j + i) * 0.09 })
    })
    torso.scale.x = 1 + Math.sin(breath * (chasing ? 7 : 1.6)) * 0.025
    spine.rotation.x = chasing ? -0.72 : -0.24 - k * 0.14
    spine.rotation.z = twitch * 0.16
    neck.rotation.x = chasing ? 0.62 : 0.2
    head.rotation.z = watching ? 0.55 + twitch * 0.4 : twitch
    head.rotation.y = twitch * 0.5
    hips.position.y = 1.32 - (chasing ? 0.16 : 0.02) + Math.abs(s) * 0.05 * k
  }
  animate(1, 0, false, false)
  return { group, animate, head }
}

export function buildPerson(color: number, name: string, beam: boolean) {
  const group = new THREE.Group()
  const suit = M.cloth.clone()
  suit.vertexColors = false
  suit.color.set(color).multiplyScalar(1.1)
  const body = new THREE.Group()
  group.add(body)
  const jacket = new THREE.Mesh(new THREE.LatheGeometry([[0.001, 0.78], [0.17, 0.79], [0.185, 0.9], [0.175, 1.05], [0.2, 1.25], [0.205, 1.36], [0.16, 1.44], [0.075, 1.49], [0.07, 1.54], [0.001, 1.55]].map(p => new THREE.Vector2(p[0], p[1])), 22), suit)
  jacket.scale.z = 0.72
  jacket.castShadow = true
  const pack = make(b => {
    b.box('cloth', 0x474b40, 0, 1.2, 0.22, 0.3, 0.42, 0.16)
    b.box('cloth', 0x3a3e35, 0, 1.12, 0.31, 0.22, 0.18, 0.05)
    for (const s of [-0.11, 0.11]) b.pipe('cloth', 0x2f322b, [[s, 1.0, 0.15], [s * 1.2, 1.1, -0.13], [s * 1.1, 1.36, -0.12], [s, 1.44, 0.08]], 0.016, 6)
    b.box('cloth', 0x2f322b, 0, 0.86, 0, 0.4, 0.045, 0.3)
    b.box('plain', 0x1d211d, 0.17, 0.92, -0.08, 0.05, 0.12, 0.04)
  })
  const head = new THREE.Group()
  head.position.y = 1.64
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.105, 22, 18), new THREE.MeshStandardMaterial({ color: 0x9a7358, roughness: 0.6 }))
  face.scale.set(0.88, 1.18, 1)
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.117, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), suit)
  cap.scale.set(0.92, 1.12, 1.03)
  cap.position.set(0, 0.018, 0.008)
  head.add(face, cap, make(b => {
    b.box('plain', 0x1b1512, 0, 0.0, -0.096, 0.13, 0.016, 0.02)
    b.box('cloth', 0x8b9288, 0, -0.055, -0.075, 0.13, 0.075, 0.07)
  }))
  body.add(jacket, pack, head)
  const trousers = M.cloth.clone()
  trousers.vertexColors = false
  trousers.color.set(0x4a4a42)
  const legs = [-1, 1].map(s => {
    const l = limb(trousers, 0.085, 0.052, 0.78, 0.01)
    l.position.set(s * 0.09, 0.84, 0)
    const boot = make(b => b.box('plain', 0x1c1914, 0, -0.77, -0.045, 0.1, 0.11, 0.27))
    l.add(boot)
    body.add(l)
    return l
  })
  const arms = [-1, 1].map(s => {
    const a = limb(suit, 0.058, 0.036, 0.52, 0.008)
    a.position.set(s * 0.215, 1.38, 0)
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), trousers)
    hand.position.y = -0.54
    a.add(hand)
    body.add(a)
    return a
  })
  arms[1].add(make(b => b.tube('metal', 0x8b9288, 0, -0.62, 0, 0.022, 0.2)))
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.8, 3.6, 24, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying float h; void main(){ h = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying float h; void main(){ gl_FragColor = vec4(1.,.93,.76, .13*h*h); }'
  }))
  cone.rotation.x = Math.PI / 2
  cone.position.set(0.22, 1.28, -2.35)
  cone.visible = beam
  body.add(cone)
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(name, '#e9e4d0', 'rgba(0,0,0,0)'), transparent: true, opacity: 0.75 }))
  label.scale.set(0.7, 0.13, 1)
  label.position.y = 1.98
  group.add(label)
  let phase = 0
  const animate = (dt: number, speed: number, crouch: boolean, down: boolean, light: boolean) => {
    phase += speed * dt * 2.6
    const s = Math.sin(phase) * Math.min(1, speed / 2)
    legs[0].rotation.x = s * 0.7 + (crouch ? 0.7 : 0)
    legs[1].rotation.x = -s * 0.7 + (crouch ? 0.7 : 0)
    arms[0].rotation.x = -s * 0.5 + 0.1
    arms[0].rotation.z = -0.1
    arms[1].rotation.x = 1.3
    body.rotation.x = down ? -Math.PI / 2 : crouch ? -0.3 : -0.03
    body.position.y = down ? 0.2 : crouch ? -0.32 : Math.abs(s) * 0.03
    cone.visible = light && !down
    label.position.y = down ? 0.7 : 1.98
  }
  return { group, animate }
}

export function buildHand() {
  const g = make(b => {
    b.tube('metal', 0x6f746c, 0, 0, -0.06, 0.021, 0.2, Math.PI / 2, 0, 20)
    b.lathe('metal', 0x7d827a, [[0.021, 0], [0.034, 0.03], [0.036, 0.07], [0.033, 0.072], [0.03, 0.05]], 0, 0, -0.155, 24, -Math.PI / 2)
    b.tube('gloss', 0xfff4d8, 0, 0, -0.205, 0.03, 0.004, Math.PI / 2, 0, 20)
    b.box('plain', 0x7a2a20, 0, 0.022, -0.07, 0.012, 0.007, 0.022)
    for (let i = 0; i < 4; i++) b.pipe('cloth', 0x6d6452, [[0.034, -0.012, -0.012 - i * 0.026], [0.03, 0.022, -0.016 - i * 0.026], [0.002, 0.034, -0.018 - i * 0.026], [-0.027, 0.018, -0.014 - i * 0.026]], 0.0125, 9)
    b.pipe('cloth', 0x6d6452, [[0.02, -0.03, 0.02], [-0.02, -0.014, -0.02], [-0.032, 0.012, -0.066]], 0.015, 9)
    b.add('cloth', new THREE.SphereGeometry(0.043, 16, 12).scale(0.85, 0.8, 1.25), 0x6d6452, 0.016, -0.022, -0.03)
    b.pipe('cloth', 0x5d6652, [[0.018, -0.03, 0.02], [0.034, -0.05, 0.12], [0.07, -0.1, 0.32]], 0.043, 12)
  })
  g.traverse(o => { if (o instanceof THREE.Mesh) o.castShadow = false })
  return g
}

export function buildMannequin() {
  const g = new THREE.Group()
  const m = new THREE.MeshStandardMaterial({ color: 0xa99c86, roughness: 0.32 })
  const add = (geo: THREE.BufferGeometry, y: number, x = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, m)
    o.position.set(x, y, 0)
    o.rotation.z = rz
    o.castShadow = true
    g.add(o)
  }
  add(new THREE.LatheGeometry([[0.001, 0.86], [0.15, 0.88], [0.16, 0.96], [0.115, 1.1], [0.16, 1.3], [0.17, 1.38], [0.06, 1.46], [0.045, 1.54]].map(p => new THREE.Vector2(p[0], p[1])), 22).scale(1, 1, 0.7), 0)
  add(new THREE.SphereGeometry(0.1, 24, 18).scale(0.86, 1.25, 1), 1.64)
  for (const s of [-1, 1]) {
    add(flesh(0.88, 0.075, 0.012, 0.035), 0.92, s * 0.085)
    add(flesh(0.6, 0.045, 0.006, 0.02), 1.38, s * 0.2, s * 0.13)
  }
  return g
}

export const buildChair = () => make(b => chair(b, 0, 0, 0, false))
export const WIDTH = CELL
