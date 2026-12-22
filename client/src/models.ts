import * as THREE from 'three'
import { CELL, FIXTURES, ROOM_X, ROOM_Y, WallSpot, toWorld } from '../../shared/map'
import { ItemKind } from '../../shared/types'
import { Builder } from './builder'
import { chair } from './facility'
import { Materials } from './materials'
import { lit } from './lighting'
import { Body, Pose, gloveMaterial, remnantMaterial, shape, suitMaterial } from './rig'
import { labelTexture } from './textures'

let M: Materials
export const adopt = (materials: Materials) => { M = materials }

const make = (paint: (b: Builder) => void) => {
  const b = new Builder()
  b.at(0, 0, 0)
  paint(b)
  return b.single(M.props)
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
  g.add(water, glass)
  return { group: g, water, x: c.x, z: c.z }
}

export function buildDoor() {
  return make(b => {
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
    for (const y of [0.3, 1.1, 1.95]) for (let i = 0; i < 3; i++) b.tube('metal', i % 2 ? 0x8a5a3c : 0x9aa19a, 0, y - 0.042 + i * 0.042, 0, 0.019, 0.04, 0, 0, 10)
    b.box('metal', 0x7b8178, 0.34, 2.1, 0.055, 0.24, 0.07, 0.05)
    b.pipe('metal', 0x9aa19a, [[0.42, 2.12, 0.08], [0.3, 2.13, 0.2], [0.06, 2.14, 0.07]], 0.009, 6)
    b.box('metal', 0x8e9a8e, 1.385, 1.05, 0, 0.012, 0.2, 0.03)
  })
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

const cache = new Map<ItemKind, THREE.Object3D>()
export function buildItem(kind: ItemKind): THREE.Object3D {
  const known = cache.get(kind)
  if (known) return known.clone()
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
  cache.set(kind, g)
  return g.clone()
}

export const newRemnant = () => new Body('remnant', skin ??= remnantMaterial(M))
let skin: THREE.Material | null = null
let dummy: THREE.Material | null = null
export const newMannequin = () => new Body('person', dummy ??= lit(new THREE.MeshStandardMaterial({ color: 0x8a8071, roughness: 0.34 }), 'probe'))

const cone = new THREE.ConeGeometry(0.8, 3.6, 24, 1, true)
const haze = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'varying float h; varying vec3 n, e; void main(){ h = uv.y; vec4 q = modelViewMatrix * vec4(position,1.); n = normalMatrix * normal; e = -q.xyz; gl_Position = projectionMatrix * q; }',
  fragmentShader: 'varying float h; varying vec3 n, e; void main(){ float k = abs(dot(normalize(n), normalize(e))); gl_FragColor = vec4(vec3(1.,.93,.76) * .05 * k * k * pow(h, 2.4) * (1. - smoothstep(.93, 1., h)), 1.); }'
})

export class Person {
  readonly body: Body
  readonly group: THREE.Group
  private readonly material: THREE.MeshStandardMaterial
  private readonly beam = new THREE.Mesh(cone, haze)
  private readonly label: THREE.Sprite
  constructor(color: number, name: string) {
    this.material = suitMaterial(M, color)
    this.body = new Body('person', this.material)
    this.group = this.body.group
    const torch = make(b => {
      b.tube('metal', 0x6f746c, 0, 0, -0.06, 0.02, 0.2, Math.PI / 2, 0, 14)
      b.lathe('metal', 0x7d827a, [[0.021, 0], [0.034, 0.03], [0.036, 0.07], [0.03, 0.05]], 0, 0, -0.155, 16, -Math.PI / 2)
    })
    const hand = this.body.bones.find(o => o.name === 'handL')!
    torch.position.set(0.012, -0.09, -0.012)
    torch.rotation.set(-0.35, 0, 0)
    hand.add(torch)
    this.beam.rotation.x = Math.PI / 2
    this.beam.position.set(0.17, 1.2, -2.4)
    this.group.add(this.beam)
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(name, '#e9e4d0', 'rgba(0,0,0,0)'), transparent: true, opacity: 0.75 }))
    this.label.scale.set(0.7, 0.13, 1)
    this.label.position.y = 2.02
    this.group.add(this.label)
  }
  update(dt: number, x: number, z: number, pose: Pose, light: boolean) {
    this.body.update(dt, x, z, pose)
    this.beam.visible = light && !pose.down
    const hand = this.body.spot('handL')
    this.beam.position.set(hand.x, hand.y - 0.03 + Math.sin(pose.pitch) * 2.55, hand.z - Math.cos(pose.pitch) * 2.55)
    this.beam.rotation.x = Math.PI / 2 + pose.pitch
    this.label.position.y = pose.down ? 0.7 : pose.crouch ? 1.65 : 2.02
  }
  dispose() {
    this.material.dispose()
    this.label.material.map?.dispose()
    this.label.material.dispose()
    this.body.mesh.skeleton.dispose()
  }
}

export function buildHand() {
  const g = make(b => {
    b.tube('metal', 0x4a4e49, 0, 0, -0.05, 0.0215, 0.22, Math.PI / 2, 0, 24)
    for (let i = 0; i < 5; i++) b.tube('metal', 0x2d302d, 0, 0, -0.098 - i * 0.006, 0.0232, 0.003, Math.PI / 2, 0, 24)
    b.lathe('metal', 0x565b55, [[0.0215, 0], [0.034, 0.024], [0.037, 0.03], [0.037, 0.066], [0.0345, 0.069], [0.031, 0.05]], 0, 0, -0.15, 28, -Math.PI / 2)
    b.box('metal', 0x7a2a20, 0, 0.0235, -0.115, 0.012, 0.006, 0.02)
  })
  g.traverse(o => { if (o instanceof THREE.Mesh) o.material = M.held })
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.031, 24).rotateY(Math.PI).translate(0, 0, -0.205), new THREE.MeshBasicMaterial({ color: 0xfff1cf }))
  g.add(lens, new THREE.Mesh(shape('grip'), glove ??= gloveMaterial(M)))
  return g
}
let glove: THREE.Material | null = null

export const buildChair = () => make(b => chair(b, 0, 0, 0, false))
export const WIDTH = CELL

export const buildPalm = () => new THREE.Mesh(shape('open'), glove ??= gloveMaterial(M))

export function buildPanes() {
  const g = new THREE.Group(), glass = new THREE.MeshStandardMaterial({ color: 0xa9c4b8, transparent: true, opacity: 0.13, roughness: 0.05, envMapIntensity: 4, side: THREE.DoubleSide, depthWrite: false })
  const whole = new THREE.Shape([[-1.48, 1.19], [-0.015, 1.19], [-0.015, 1.66], [-1.48, 1.66]].map(([x, y]) => new THREE.Vector2(x, y)))
  const broken = new THREE.Shape([[0.015, 1.19], [1.48, 1.19], [1.48, 1.5], [1.33, 1.41], [1.21, 1.29], [1.02, 1.33], [0.86, 1.23], [0.7, 1.27], [0.55, 1.36], [0.47, 1.34], [0.4, 1.52], [0.33, 1.55], [0.3, 1.66], [0.015, 1.66]].map(([x, y]) => new THREE.Vector2(x, y)))
  for (const s of [whole, broken]) g.add(new THREE.Mesh(new THREE.ShapeGeometry(s), glass))
  g.position.set(toWorld(ROOM_X[1] + 1) + 0.8, 0, toWorld(ROOM_Y[2] + 2) + 0.16)
  return g
}
