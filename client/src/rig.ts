import * as THREE from 'three'
import { unpack } from './level'
import { light, lit } from './lighting'
import type { Materials } from './materials'

interface Asset { geometry: THREE.BufferGeometry; bones: { name: string; parent: number; at: THREE.Vector3 }[]; index: Map<string, number> }
const assets: Record<string, Asset> = {}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)

export async function loadBody(name: string) {
  const { meta, data, from } = await unpack(`models/${name}.bin`)
  const n = meta.vertices as number, g = new THREE.BufferGeometry()
  let at = from
  const take = (bytes: number) => { const s = at; at += bytes + ((4 - (bytes % 4)) % 4); return s }
  const q = new Uint16Array(data, take(n * 6), n * 3), pos = new Float32Array(n * 3)
  for (let i = 0; i < n * 3; i++) pos[i] = meta.min[i % 3] + (q[i] / 65535) * (meta.max[i % 3] - meta.min[i % 3])
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const nor = new Int8Array(data, take(n * 3), n * 3), normal = new Float32Array(n * 3)
  for (let i = 0; i < n * 3; i++) normal[i] = nor[i] / 127
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  g.setAttribute('mask', new THREE.BufferAttribute(new Uint8Array(data, take(n * 4), n * 4), 4, true))
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(data, take(n * 4), n * 4), 4))
  g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(data, take(n * 4), n * 4), 4, true))
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(data, at, meta.triangles * 3), 1))
  g.boundingSphere = new THREE.Sphere(V(0, 1.2, 0), 2.4)
  g.boundingBox = new THREE.Box3(V(-1.6, -0.2, -1.6), V(1.6, 3, 1.6))
  const bones = meta.bones.map((b: { name: string; parent: number; at: number[] }) => ({ name: b.name, parent: b.parent, at: V(...(b.at as [number, number, number])) }))
  assets[name] = { geometry: g, bones, index: new Map(bones.map((b: { name: string }, i: number) => [b.name, i])) }
}

interface Clip { name: string; cycles: number; span: number[]; time: number[]; from: number }
const motion = { steps: 32, width: 61, clips: [] as Clip[], data: new Int16Array(0) }

export async function loadMotion() {
  const { meta, data, from } = await unpack('models/motion.bin')
  let at = 0
  Object.assign(motion, { steps: meta.steps, width: meta.width, data: new Int16Array(data, from) })
  motion.clips = meta.clips.map((c: Clip) => {
    const clip = { ...c, from: at }
    at += c.cycles * meta.steps
    return clip
  })
}

class Player {
  readonly out = new Float32Array(61)
  private readonly weight = new Map<string, number>()
  private readonly cycle = new Map<string, number>()
  private u = Math.random()

  span(length: number) {
    let span = 0, all = 0
    for (const c of motion.clips) {
      const w = this.weight.get(c.name) ?? 0
      span += w * c.span[(this.cycle.get(c.name) ?? 0) % c.cycles]
      all += w
    }
    return Math.max(0.2, (span / (all || 1)) * length)
  }

  advance(want: Record<string, number>, travelled: number, length: number, dt: number) {
    let all = 0
    for (const c of motion.clips) all += this.weight.get(c.name) ?? 0
    for (const c of motion.clips) {
      const goal = want[c.name] ?? 0
      this.weight.set(c.name, all < 0.01 ? goal : damp(this.weight.get(c.name) ?? 0, goal, 6, dt))
    }
    this.u += travelled / this.span(length)
    while (this.u >= 1 || this.u < 0) {
      const way = this.u < 0 ? -1 : 1
      this.u -= way
      for (const c of motion.clips) this.cycle.set(c.name, ((this.cycle.get(c.name) ?? 0) + way + c.cycles) % c.cycles)
    }
    const { out } = this, { steps, width, data } = motion
    out.fill(0)
    let sum = 0
    for (const c of motion.clips) {
      const w = this.weight.get(c.name) ?? 0
      if (w < 0.01) continue
      sum += w
      const f = (this.cycle.get(c.name) ?? 0) * steps + this.u * steps, i = Math.floor(f), k = f - i, n = c.cycles * steps
      const a = (c.from + (i % n)) * width, b = (c.from + ((i + 1) % n)) * width
      for (let j = 0; j < width; j++) {
        if (j >= 3 && j < 23 && (j - 3) % 4 === 0) {
          let ab = 0, ao = 0
          for (let q = 0; q < 4; q++) { ab += data[a + j + q] * data[b + j + q]; ao += data[a + j + q] * out[j + q] }
          const sb = ab < 0 ? -1 : 1, so = ao < 0 ? -1 : 1
          for (let q = 0; q < 4; q++) out[j + q] += so * w * (data[a + j + q] * (1 - k) + sb * data[b + j + q] * k) / 8192
          j += 3
        } else out[j] += w * (data[a + j] * (1 - k) + data[b + j] * k) / 8192
      }
    }
    if (sum) for (let j = 0; j < width; j++) out[j] /= sum
  }

  share(name: string) { return this.weight.get(name) ?? 0 }
  quat(k: number, to: THREE.Quaternion) { return to.fromArray(this.out, 3 + k * 4).normalize() }
  vec(side: number, k: number, to: THREE.Vector3) { return to.fromArray(this.out, 23 + side * 19 + k * 3) }
  planted(side: number) { return this.out[23 + side * 19 + 18] > 0.5 }
}

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))
const basis = (dir: THREE.Vector3, pole: THREE.Vector3, out: THREE.Matrix4) => {
  const y = tmp.a.copy(dir).normalize()
  const x = tmp.b.crossVectors(pole, y)
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0)
  x.normalize()
  return out.makeBasis(x, y, tmp.c.crossVectors(x, y))
}
const tmp = { a: V(), b: V(), c: V(), d: V(), e: V(), f: V(), g: V(), h: V(), m: new THREE.Matrix4(), n: new THREE.Matrix4(), q: new THREE.Quaternion(), r: new THREE.Quaternion(), u: new THREE.Euler() }

export interface Pose {
  speed: number; yaw: number; crouch: boolean; down: boolean; chase: boolean; watch: boolean; listen: boolean; search: boolean
  torch: boolean; pitch: number; target: THREE.Vector3 | null; reach: number
}
export const rest: Pose = { speed: 0, yaw: 0, crouch: false, down: false, chase: false, watch: false, listen: false, search: false, torch: false, pitch: 0, target: null, reach: 0 }

interface Foot { x: number; z: number; yaw: number; fx: number; fz: number; fy: number; t: number; time: number; swing: boolean; y: number; tilt: number; tx: number; tz: number }

export class Body {
  readonly group = new THREE.Group()
  readonly mesh: THREE.SkinnedMesh
  readonly bones: THREE.Bone[]
  onStep: ((x: number, z: number) => void) | null = null
  private readonly asset: Asset
  private readonly world: THREE.Quaternion[]
  private readonly place: THREE.Vector3[]
  private readonly feet: Foot[]
  private readonly tall: boolean
  private readonly s = { crouch: 0, down: 0, chase: 0, lean: 0, sway: 0, head: 0, headYaw: 0, tilt: 0, reach: 0, bob: 0, vx: 0, vz: 0, torch: 0, turn: 0, act: 0, drive: 0 }
  private readonly play = new Player()
  private gait = 'zombie'
  private readonly held = [false, false]
  private clock = Math.random() * 20
  private twitch = 0
  private yaw = 0
  private ready = false
  private lastX = 0
  private lastZ = 0
  private seenX = 0
  private seenZ = 0

  constructor(name: 'remnant' | 'person', material: THREE.Material) {
    this.asset = assets[name]
    this.tall = name === 'remnant'
    this.bones = this.asset.bones.map(b => {
      const bone = new THREE.Bone()
      bone.name = b.name
      return bone
    })
    this.asset.bones.forEach((b, i) => {
      if (b.parent >= 0) {
        this.bones[b.parent].add(this.bones[i])
        this.bones[i].position.copy(b.at).sub(this.asset.bones[b.parent].at)
      } else this.bones[i].position.copy(b.at)
    })
    this.mesh = new THREE.SkinnedMesh(this.asset.geometry, material)
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.add(this.bones[0])
    this.mesh.updateMatrixWorld(true)
    this.mesh.bind(new THREE.Skeleton(this.bones))
    this.mesh.boundingSphere = this.asset.geometry.boundingSphere!.clone()
    this.group.add(this.mesh)
    this.world = this.bones.map(() => new THREE.Quaternion())
    this.place = this.asset.bones.map(b => b.at.clone())
    this.feet = [1, -1].map(() => ({ x: 0, z: 0, yaw: 0, fx: 0, fz: 0, fy: 0, t: 0, time: 0.3, swing: false, y: 0, tilt: 0, tx: 0, tz: 0 }))
  }

  private id(name: string) { return this.asset.index.get(name)! }
  private at(name: string) { return this.asset.bones[this.id(name)].at }

  private turn(name: string, q: THREE.Quaternion) {
    const i = this.id(name), p = this.asset.bones[i].parent
    this.world[i].copy(q)
    if (p >= 0) {
      this.bones[i].quaternion.copy(this.world[p]).invert().multiply(q)
      this.place[i].copy(this.asset.bones[i].at).sub(this.asset.bones[p].at).applyQuaternion(this.world[p]).add(this.place[p])
    } else this.bones[i].quaternion.copy(q)
  }

  private bend(name: string, x: number, y: number, z: number) {
    const p = this.asset.bones[this.id(name)].parent
    this.turn(name, tmp.q.copy(this.world[p]).multiply(tmp.r.setFromEuler(tmp.u.set(x, y, z, 'YXZ'))))
  }

  private point(name: string, child: string, to: THREE.Vector3, pole: THREE.Vector3, restPole: THREE.Vector3) {
    const i = this.id(name), p = this.asset.bones[i].parent
    this.place[i].copy(this.asset.bones[i].at).sub(this.asset.bones[p].at).applyQuaternion(this.world[p]).add(this.place[p])
    basis(tmp.d.copy(this.at(child)).sub(this.at(name)), restPole, tmp.m)
    basis(tmp.d.copy(to).sub(this.place[i]), pole, tmp.n)
    this.turn(name, tmp.q.setFromRotationMatrix(tmp.n.multiply(tmp.m.transpose())))
  }

  private limb(a: string, b: string, c: string, target: THREE.Vector3, pole: THREE.Vector3, restPole: THREE.Vector3) {
    const i = this.id(a), p = this.asset.bones[i].parent
    const root = tmp.e.copy(this.asset.bones[i].at).sub(this.asset.bones[p].at).applyQuaternion(this.world[p]).add(this.place[p])
    const l1 = this.at(b).distanceTo(this.at(a)), l2 = this.at(c).distanceTo(this.at(b))
    const d = tmp.f.copy(target).sub(root)
    const far = Math.min(d.length(), (l1 + l2) * 0.998)
    d.normalize()
    const k = (l1 * l1 - l2 * l2 + far * far) / (2 * far)
    const h = Math.sqrt(Math.max(0, l1 * l1 - k * k))
    const side = tmp.g.copy(pole).addScaledVector(d, -pole.dot(d)).normalize()
    const mid = tmp.h.copy(root).addScaledVector(d, k).addScaledVector(side, h)
    const end = V().copy(root).addScaledVector(d, far)
    this.point(a, b, mid, side.clone(), restPole)
    this.point(b, c, end, side.clone(), restPole)
  }

  spot(name: string) { return this.place[this.id(name)] }

  reset() { this.ready = false }

  update(dt: number, x: number, z: number, pose: Pose) {
    const s = this.s, g = this.group, big = this.tall
    this.clock += dt
    const t = this.clock
    if (!this.ready || Math.hypot(x - this.lastX, z - this.lastZ) > 2) {
      this.ready = true
      this.yaw = pose.yaw
      s.vx = s.vz = s.act = 0
      this.seenX = x
      this.seenZ = z
      const c = Math.cos(pose.yaw), n = Math.sin(pose.yaw), w = big ? 0.11 : 0.105
      this.feet.forEach((f, i) => {
        const o = i ? -w : w
        Object.assign(f, { x: x + c * o, z: z - n * o, yaw: pose.yaw, swing: false, y: 0, tilt: 0 })
      })
      this.lastX = x
      this.lastZ = z
    }
    const step = Math.max(dt, 1e-4)
    s.vx = damp(s.vx, (x - this.lastX) / step, 14, dt)
    s.vz = damp(s.vz, (z - this.lastZ) / step, 14, dt)
    this.lastX = x
    this.lastZ = z
    const speed = Math.hypot(s.vx, s.vz)
    let turn = pose.yaw - this.yaw
    turn = Math.atan2(Math.sin(turn), Math.cos(turn))
    const was = this.yaw
    this.yaw += turn * (1 - Math.exp(-dt * (big ? 6 : 13)))
    s.turn = damp(s.turn, (this.yaw - was) / step, 8, dt)
    s.crouch = damp(s.crouch, pose.crouch ? 1 : 0, 8, dt)
    s.down = damp(s.down, pose.down ? 1 : 0, 5, dt)
    s.chase = damp(s.chase, pose.chase ? 1 : 0, 4, dt)
    s.torch = damp(s.torch, pose.torch ? 1 : 0, 8, dt)
    s.reach = damp(s.reach, pose.reach, 9, dt)
    g.position.set(x, 0, z)
    g.rotation.y = this.yaw

    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw)
    const width = big ? 0.11 : 0.105
    const stride = (big ? 0.34 : 0.24) + speed * (big ? 0.13 : 0.1)
    const time = THREE.MathUtils.clamp((big ? 0.5 : 0.42) - speed * 0.055, 0.17, 0.5)
    const stuck = pose.down
    const along = Math.hypot(x - this.seenX, z - this.seenZ)
    this.seenX = x
    this.seenZ = z
    s.act = damp(s.act, !pose.down && speed > 0.22 && motion.clips.length ? 1 : 0, speed > 0.22 ? 9 : 5, dt)
    const span = this.at('thighL').y - this.at('footL').y
    let drive = 0, way = 1
    if (speed > 0.22) {
      const lx = s.vx * Math.cos(this.yaw) - s.vz * Math.sin(this.yaw), lz = s.vx * Math.sin(this.yaw) + s.vz * Math.cos(this.yaw)
      drive = Math.atan2(-lx, -lz)
      if (Math.abs(drive) > 1.9) {
        drive -= Math.sign(drive) * Math.PI
        way = -1
      }
      s.drive = damp(s.drive, drive, 9, dt)
    }
    if (big && Math.random() < dt * 0.12) this.gait = this.gait === 'zombie' ? 'hurt' : 'zombie'
    const run = THREE.MathUtils.smoothstep(speed, 1.9, 3.4)
    const pace = big ? 1 : 0.8
    const want: Record<string, number> = big
      ? s.chase > 0.4 ? { chase: THREE.MathUtils.smoothstep(speed, 1.2, 2.6), hurt: 1 - THREE.MathUtils.smoothstep(speed, 1.2, 2.6) } : pose.search ? { creep: 1 } : { [this.gait]: 1 }
      : { crouch: s.crouch, walk: (1 - s.crouch) * (1 - run), run: (1 - s.crouch) * run }
    this.play.advance(want, s.act > 0.02 ? Math.max(along, speed > 0.22 ? dt * 0.12 : 0) * way : 0, span * pace, dt)
    const acted = s.act > 0.5
    if (acted) this.feet.forEach((f, i) => {
      const p = this.play.vec(i, 0, tmp.a).multiplyScalar(span * pace), c = Math.cos(this.yaw + s.drive), n = Math.sin(this.yaw + s.drive)
      const gx = x + p.x * c + p.z * n, gz = z - p.x * n + p.z * c
      const down = this.play.planted(i), far = Math.hypot(gx - f.x, gz - f.z)
      if (down && !this.held[i] && s.act > 0.8) this.onStep?.(gx, gz)
      const k = down && far < span * 0.3 ? 0.6 : 26
      f.x = damp(f.x, gx, k, dt)
      f.z = damp(f.z, gz, k, dt)
      f.y = Math.max(0, p.y)
      f.yaw = this.yaw + s.drive * 0.8
      const aim = this.play.vec(i, 1, tmp.b)
      f.tilt = damp(f.tilt, THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(aim.y, -1, 1)) + 0.27, -1, 0.5), 20, dt)
      f.swing = false
      this.held[i] = down
    })
    if (!acted) this.feet.forEach((f, i) => {
      const o = i ? -width : width
      const hx = x + cos * o, hz = z - sin * o
      const other = this.feet[1 - i]
      if (!f.swing && !stuck) {
        const gap = Math.hypot(f.x - hx - s.vx * 0.02, f.z - hz - s.vz * 0.02)
        const spun = Math.abs(Math.atan2(Math.sin(this.yaw - f.yaw), Math.cos(this.yaw - f.yaw)))
        const due = gap > (speed > 0.25 ? stride * 0.5 : 0.09) || spun > 0.6
        const otherGap = Math.hypot(other.x - (x - cos * o), other.z - (z + sin * o))
        if (due && (!other.swing || (speed > 2.6 && other.t > 0.55)) && gap >= otherGap * 0.92) Object.assign(f, { swing: true, t: 0, time, fx: f.x, fz: f.z, fy: f.yaw })
      }
      if (f.swing) {
        f.t = Math.min(1, f.t + dt / f.time)
        const left = (1 - f.t) * f.time
        f.tx = hx + s.vx * (left + time * 0.5)
        f.tz = hz + s.vz * (left + time * 0.5)
        const e = f.t * f.t * (3 - 2 * f.t)
        f.x = f.fx + (f.tx - f.fx) * e
        f.z = f.fz + (f.tz - f.fz) * e
        const spin = Math.atan2(Math.sin(this.yaw - f.fy), Math.cos(this.yaw - f.fy))
        f.yaw = f.fy + spin * e
        f.y = Math.sin(Math.PI * Math.min(1, f.t * 1.08)) * ((big ? 0.09 : 0.055) + speed * 0.028)
        f.tilt = f.t < 0.45 ? -Math.sin(f.t / 0.45 * Math.PI) * (0.35 + speed * 0.12) : Math.sin((f.t - 0.45) / 0.55 * Math.PI) * 0.3
        if (f.t >= 1) {
          f.swing = false
          f.y = f.tilt = 0
          this.onStep?.(f.x, f.z)
        }
      } else if (speed > 0.3) {
        const behind = -((f.x - hx) * -sin + (f.z - hz) * -cos)
        f.tilt = damp(f.tilt, -Math.max(0, behind - 0.12) * 1.5, 12, dt)
      }
    })
    const local = (f: Foot, out: THREE.Vector3) => {
      const dx = f.x - x, dz = f.z - z
      return out.set(dx * cos - dz * sin, f.y, dx * sin + dz * cos)
    }
    const a = local(this.feet[0], V()), b = local(this.feet[1], V())
    const ankle = this.at('footL').y
    const weight = (this.feet[0].swing ? -1 : 0) + (this.feet[1].swing ? 1 : 0)
    s.sway = damp(s.sway, weight * (big ? 0.045 : 0.026), 9, dt)
    s.lean = damp(s.lean, Math.min(1, speed / (big ? 4 : 4.6)), 6, dt)
    s.bob = damp(s.bob, (this.feet[0].y + this.feet[1].y) * 0.28, 14, dt)
    if (Math.random() < dt * (big ? 0.5 : 0.02)) this.twitch = (Math.random() - 0.5) * (big ? 1.4 : 0.25)
    this.twitch = damp(this.twitch, 0, 7, dt)
    const breathe = Math.sin(t * (big ? 1.5 + s.chase * 5 : 1.7 + s.lean * 3.4))

    const hipY = this.at('hips').y
    const spread = Math.max(Math.hypot(a.x - width, a.z), Math.hypot(b.x + width, b.z))
    const leg = this.at('thighL').y - ankle
    const sink = leg - Math.sqrt(Math.max(0.05, leg * leg - spread * spread))
    const low = hipY - s.crouch * 0.36 - s.chase * (big ? 0.17 : 0) - sink * 0.92 + s.bob - (big ? 0.03 : 0.012) + breathe * 0.004
    const rootAt = this.place[0]
    rootAt.set(0, 0, 0)
    this.world[0].identity()
    this.bones[0].quaternion.identity()
    const hips = this.id('hips')
    const hipPos = V(s.sway * (1 - s.down), low, (s.crouch * 0.09 + s.chase * (big ? 0.16 : 0)) * (1 - s.down))
    const lie = big ? 0.2 : 0.17
    hipPos.y += (lie - hipPos.y) * s.down
    hipPos.z += 0.45 * s.down
    const act = s.act, heading = new THREE.Quaternion().setFromAxisAngle(tmp.a.set(0, 1, 0), s.drive), half = new THREE.Quaternion().setFromAxisAngle(tmp.a.set(0, 1, 0), s.drive * 0.55)
    if (act > 0.01) {
      const m = V().fromArray(this.play.out, 0).multiplyScalar(span).applyQuaternion(heading)
      m.y += hipY - s.chase * (big ? 0.07 : 0)
      const reach = Math.max(...this.feet.map((f, i) => {
        const dx = f.x - x, dz = f.z - z, hx = dx * cos - dz * sin - m.x - (i ? -width : width), hz = dx * sin + dz * cos - m.z
        return Math.hypot(hx, hz)
      }))
      m.y = Math.max(m.y - 0.1, Math.min(m.y, ankle + Math.sqrt(Math.max(0.05, span * span * 1.01 - reach * reach)) + (hipY - this.at('thighL').y) + Math.max(0, Math.min(0.12, -Math.min(this.feet[0].tilt, this.feet[1].tilt) * 0.12))))
      hipPos.lerp(m, act)
    }
    this.bones[hips].position.copy(hipPos)
    const swingFront = (b.z - a.z)
    const pitch = -(s.lean * 0.09 + s.crouch * 0.32 + s.chase * (big ? 0.42 : 0))
    tmp.r.setFromEuler(tmp.u.set(pitch * 0.45 * (1 - s.down) - s.down * 1.42, swingFront * 0.22 * (1 - s.down) + s.down * 0.4, (-s.sway * 1.1 + s.turn * 0.01) * (1 - s.down) + s.down * 0.5, 'YXZ'))
    const lean = (k: number, a: number, q: THREE.Quaternion) => this.play.quat(k, q).premultiply(k ? new THREE.Quaternion().setFromAxisAngle(tmp.a.set(0, 1, 0), s.drive * 0.2) : half).premultiply(new THREE.Quaternion().setFromAxisAngle(tmp.a.set(1, 0, 0), a))
    const q = new THREE.Quaternion()
    const stoop = big ? s.chase * 0.34 + 0.1 : 0
    if (act > 0.01) tmp.r.slerp(lean(0, -stoop * 0.3, q), act)
    this.world[hips].copy(tmp.r)
    this.bones[hips].quaternion.copy(tmp.r)
    this.place[hips].copy(hipPos)
    const up = 1 - s.down
    this.bend('spine', pitch * 0.5 * up + breathe * 0.012 + s.down * 0.12, -swingFront * 0.2 * up + this.twitch * 0.12, s.sway * 0.9 * up + this.twitch * 0.1)
    this.bend('chest', (pitch * 0.42 - (big ? 0.16 : 0)) * up + breathe * 0.02 + s.down * 0.2, -swingFront * 0.24 * up + s.turn * 0.025, s.sway * 0.7 * up - this.twitch * 0.08)
    if (act > 0.01) {
      const spine = this.world[this.id('spine')].clone().slerp(lean(1, -stoop * 0.6, q), act)
      this.turn('spine', spine)
      const mine = new THREE.Quaternion().setFromEuler(tmp.u.set(breathe * 0.02, this.twitch * 0.12, this.twitch * 0.1))
      const upper = this.world[this.id('chest')].clone()
      upper.slerp(lean(2, -stoop, q).multiply(mine), act)
      this.turn('chest', upper)
    }
    const breath = 1 + breathe * (big ? 0.022 : 0.012)
    this.bones[this.id('chest')].scale.set(breath, 1, breath)

    let yaw = 0, nod = pose.pitch
    if (pose.target) {
      const dx = pose.target.x - x, dz = pose.target.z - z
      yaw = Math.atan2(dx * cos - dz * sin, -(dx * sin + dz * cos)) * -1
      nod = Math.atan2(pose.target.y - (big ? 2.2 : 1.6), Math.hypot(dx, dz))
    } else if (pose.search) yaw = Math.sin(t * 1.3) * 0.9
    s.headYaw = damp(s.headYaw, THREE.MathUtils.clamp(yaw, -1.1, 1.1), big ? 3.2 : 9, dt)
    s.head = damp(s.head, THREE.MathUtils.clamp(nod, -0.7, 0.6), 7, dt)
    s.tilt = damp(s.tilt, pose.watch ? 0.62 : pose.listen ? -0.5 : 0, 2.2, dt)
    const facing = tmp.a.set(0, 0, -1).applyQuaternion(this.world[this.id('chest')])
    const level = THREE.MathUtils.lerp(-pitch * 1.3 * up, -Math.asin(THREE.MathUtils.clamp(facing.y, -1, 1)) * 0.95, act)
    const square = -Math.atan2(-facing.x, -facing.z) * act
    this.bend('neck', level * 0.55 + s.head * 0.4 - s.down * 0.3, s.headYaw * 0.4 + square * 0.45, s.tilt * 0.4 + this.twitch * 0.4)
    this.bend('head', level * 0.55 + s.head * 0.55 + (big ? 0.12 : 0) - s.down * 0.35, s.headYaw * 0.55 + square * 0.45 + this.twitch * 0.5, s.tilt * 0.75 + this.twitch * 0.7)

    if (big && act > 0.01) {
      const loll = this.play.quat(2, q).invert().multiply(this.play.quat(4, new THREE.Quaternion()))
      this.turn('head', this.world[this.id('head')].clone().multiply(new THREE.Quaternion().slerp(loll, act * 0.55 * (1 - s.chase * 0.6))))
    }

    const forward = V(0, 0, -1), back = V(0, 0, 1)
    ;[['L', a, this.feet[0], 1], ['R', b, this.feet[1], -1]].forEach(([n, p, f, side]) => {
      const to = p as THREE.Vector3, foot = f as Foot, m = side as number
      to.y += ankle
      const heel = Math.max(0, -foot.tilt)
      to.y += heel * 0.09
      to.z += -heel * 0.03
      if (s.down > 0.02) to.lerp(V(m * 0.12 - 0.05, m > 0 ? 0.13 : 0.24, 0.45 + 0.42 + (m > 0 ? 0.28 : 0.06)), s.down)
      this.limb(`thigh${n}`, `shin${n}`, `foot${n}`, to, V(m * 0.12, 0.05 + s.down * 0.8, -1).lerp(this.play.vec(m > 0 ? 0 : 1, 2, V()).applyQuaternion(heading).setY(0).multiplyScalar(0.6).add(V(m * 0.06, 0, -1).applyQuaternion(half)), act), forward)
      const fy = Math.atan2(Math.sin(foot.yaw - this.yaw), Math.cos(foot.yaw - this.yaw))
      this.turn(`foot${n}`, tmp.q.setFromEuler(tmp.u.set(foot.tilt * up - s.down * 1, fy + m * -0.12, 0, 'YXZ')))
    })

    const chest = this.world[this.id('chest')]
    ;[['L', 1, b.z], ['R', -1, a.z]].forEach(([n, side, opposite]) => {
      const m = side as number, long = this.at(`arm${n}`).distanceTo(this.at(`fore${n}`)) + this.at(`fore${n}`).distanceTo(this.at(`hand${n}`))
      const from = V().copy(this.at(`arm${n}`)).sub(this.at('chest')).applyQuaternion(chest).add(this.place[this.id('chest')])
      const swing = THREE.MathUtils.clamp((opposite as number) * (big ? 0.5 : 0.62), -0.42, 0.42)
      const to = from.clone().add(V(m * (0.07 + s.crouch * 0.06), -long * (0.95 - Math.abs(swing) * 0.28 - s.lean * (big ? 0.02 : 0.2)), swing - 0.05 - s.lean * 0.13))
      const pole = V(m * 0.35, 0, 1)
      if (act > 0.01) {
        const k = m > 0 ? 0 : 1, l1 = this.at(`arm${n}`).distanceTo(this.at(`fore${n}`)), l2 = long - l1
        const elbow = from.clone().addScaledVector(this.play.vec(k, 3, tmp.a), l1), hand = elbow.clone().addScaledVector(this.play.vec(k, 4, tmp.b), l2 * 0.99)
        const line = hand.clone().sub(from).normalize(), out = elbow.sub(from)
        out.addScaledVector(line, -out.dot(line))
        to.lerp(hand, act * (1 - this.play.share('zombie') * 0.72))
        if (out.length() > 0.02) pole.lerp(out.normalize(), act)
      }
      if (big && s.chase > 0.02) {
        const grab = V(m * (0.2 + Math.sin(t * 5.1 + m) * 0.05), from.y - 0.12 + Math.sin(t * 6.3 + m * 1.7) * 0.13 + (opposite as number) * 0.25, from.z - 0.86 + (opposite as number) * 0.55)
        to.lerp(grab, s.chase)
        pole.set(m * 0.55, -0.8, 0.35)
      }
      if (!big && m > 0 && s.torch > 0.02) to.lerp(V(from.x - 0.04, from.y - 0.2 + s.head * 0.35, from.z - 0.42).add(V(0, breathe * 0.006 + s.bob * 0.4, 0)), s.torch * up)
      if (!big && m < 0 && s.reach > 0.02) to.lerp(V(-0.1, 1.15 - s.crouch * 0.4, -0.52), s.reach * up)
      if (s.down > 0.02) to.lerp(V(m * 0.2 + (m > 0 ? -0.1 : -0.12), m > 0 ? 0.07 : 0.17, m > 0 ? -0.62 : -0.05), s.down)
      this.limb(`arm${n}`, `fore${n}`, `hand${n}`, to, pole, back)
      const wrist = big ? -0.15 - s.chase * 0.5 : m > 0 ? 0.25 * s.torch : 0
      this.bend(`hand${n}`, wrist, 0, m * -0.05)
      const curl = big ? 0.12 + s.chase * 0.42 + Math.sin(t * 1.9 + m * 2) * 0.13 : m > 0 ? 0.5 + s.torch * 0.8 : 0.4
      this.bend(`finger${n}`, 0, 0, m * -curl * (big ? 0.5 : 0.9))
      if (big) this.bend(`tip${n}`, 0, 0, m * -curl * 0.7)
    })
  }
}

export const shape = (name: string) => assets[name].geometry
export const gloveMaterial = (m: Materials) => lit(new THREE.MeshStandardMaterial({ roughness: 0.8 }), 'glove', {
  uSkin: { value: m.sets.cloth.map }, uCloth: { value: m.sets.cloth.map }, uSuit: { value: new THREE.Color(0.16, 0.15, 0.12) }, uGrain: { value: 5 }, uKind: { value: 1 }
})
export const remnantMaterial = (m: Materials) => lit(new THREE.MeshStandardMaterial({ roughness: 0.5 }), 'body', {
  uSkin: { value: m.skin }, uCloth: { value: m.sets.cloth.map }, uSuit: { value: new THREE.Color(0.37, 0.335, 0.32) }, uGrain: { value: 1.15 }, uKind: { value: 0 }
})
export const suitMaterial = (m: Materials, color: number) => lit(new THREE.MeshStandardMaterial({ roughness: 0.8 }), 'body', {
  uSkin: { value: m.sets.cloth.map }, uCloth: { value: m.sets.cloth.map }, uSuit: { value: new THREE.Color(color).multiplyScalar(0.8) }, uGrain: { value: 2.6 }, uKind: { value: 1 }
})
export { light }
