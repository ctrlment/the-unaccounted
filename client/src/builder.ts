import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { CELL, rng, roomAt } from '../../shared/map'
import { Materials } from './materials'

export type Kind = Exclude<keyof Materials, 'torch'>
interface Bucket { pos: number[]; nor: number[]; uv: number[]; col: number[] }

const SCALE: Partial<Record<Kind, number>> = { metal: 0.55, wood: 0.75, cloth: 0.8, skin: 1.4 }
const up = new THREE.Vector3(1, 1, 1)

export class Builder {
  readonly random = rng(1998)
  private readonly buckets = new Map<string, Bucket>()
  private origin = new THREE.Matrix4()
  room = -1

  at(x: number, y: number, z: number, ry = 0) {
    this.room = roomAt(x, z)
    this.origin = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), up)
    return this
  }

  private bucket(kind: Kind, x: number, z: number) {
    const key = this.room >= 0 ? `${kind}:${this.room}` : `${kind}:-1:${Math.floor(x / CELL / 13)}:${Math.floor(z / CELL / 11.6)}`
    let b = this.buckets.get(key)
    if (!b) this.buckets.set(key, b = { pos: [], nor: [], uv: [], col: [] })
    return b
  }

  add(kind: Kind, geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, project = true) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv
    if (project && SCALE[kind]) {
      g.computeBoundingBox()
      const size = g.boundingBox!.getSize(new THREE.Vector3())
      const s = SCALE[kind]!, ox = this.random(), oy = this.random()
      const tall = size.y > size.x && size.y > size.z
      for (let i = 0; i < p.count; i++) {
        const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i))
        let u: number, v: number
        if (ay >= ax && ay >= az) [u, v] = size.x >= size.z ? [p.getX(i), p.getZ(i)] : [p.getZ(i), p.getX(i)]
        else {
          const side = ax > az ? p.getZ(i) : p.getX(i);
          [u, v] = tall ? [p.getY(i), side] : [side, p.getY(i)]
        }
        uv.setXY(i, u * s + ox, v * s + oy)
      }
    }
    const m = this.origin.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), up))
    g.applyMatrix4(m)
    const b = this.bucket(kind, m.elements[12], m.elements[14])
    const c = new THREE.Color(color).multiplyScalar(0.92 + this.random() * 0.16)
    for (let i = 0; i < p.count; i++) {
      b.pos.push(p.getX(i), p.getY(i), p.getZ(i))
      b.nor.push(n.getX(i), n.getY(i), n.getZ(i))
      b.uv.push(uv.getX(i), uv.getY(i))
      b.col.push(c.r, c.g, c.b)
    }
    return this
  }

  box(kind: Kind, color: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
    const least = Math.min(w, h, d)
    const g = least > 0.035 && Math.max(w, h, d) > 0.42 ? new RoundedBoxGeometry(w, h, d, 1, Math.min(0.014, least / 4)) : new THREE.BoxGeometry(w, h, d)
    return this.add(kind, g, color, x, y, z, rx, ry, rz)
  }
  tube(kind: Kind, color: number, x: number, y: number, z: number, r: number, h: number, rx = 0, rz = 0, sides = 12, top = r) {
    return this.add(kind, new THREE.CylinderGeometry(top, r, h, sides), color, x, y, z, rx, 0, rz)
  }
  pipe(kind: Kind, color: number, points: [number, number, number][], r: number, sides = 8) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'catmullrom', 0.2)
    return this.add(kind, new THREE.TubeGeometry(curve, points.length * 5, r, sides), color, 0, 0, 0)
  }
  lathe(kind: Kind, color: number, profile: [number, number][], x: number, y: number, z: number, sides = 16, rx = 0, rz = 0) {
    return this.add(kind, new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(...p)), sides), color, x, y, z, rx, 0, rz)
  }

  quad(kind: Kind, corners: number[][], normal: number[], uv: number[], color: THREE.Color) {
    const b = this.bucket(kind, corners[0][0], corners[0][2])
    for (const [i, u, v] of [[0, uv[0], uv[1]], [1, uv[2], uv[1]], [2, uv[2], uv[3]], [0, uv[0], uv[1]], [2, uv[2], uv[3]], [3, uv[0], uv[3]]]) {
      b.pos.push(...corners[i])
      b.nor.push(...normal)
      b.uv.push(u, v)
      b.col.push(color.r, color.g, color.b)
    }
  }

  decal(index: number, x: number, y: number, z: number, w: number, h: number, facing: 'up' | [number, number], turn = 0, kind: 'decal' | 'shade' = 'decal') {
    this.room = facing === 'up' ? roomAt(x, z) : roomAt(x + facing[0] * 0.3, z + facing[1] * 0.3)
    const u = (index % 4) / 4, v = 1 - (Math.floor(index / 4) + 1) / 4, e = 0.002
    const c = Math.cos(turn), s = Math.sin(turn)
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
      const p = (a * c * w - b * s * h) / 2, q = (a * s * w + b * c * h) / 2
      return facing === 'up' ? [x + p, y, z - q] : [x + p * facing[1], y + q, z - p * facing[0]]
    })
    this.quad(kind, corners, facing === 'up' ? [0, 1, 0] : [facing[0], 0, facing[1]], [u + e, v + e, u + 0.25 - e, v + 0.25 - e], new THREE.Color(0xffffff))
  }

  build(materials: Materials) {
    const group = new THREE.Group()
    for (const [key, b] of this.buckets) {
      const kind = key.split(':')[0] as Kind
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3))
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2))
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3))
      g.computeBoundingSphere()
      const m = new THREE.Mesh(g, materials[kind])
      m.userData.room = Number(key.split(':')[1])
      m.receiveShadow = kind !== 'shade'
      m.castShadow = kind !== 'decal' && kind !== 'shade' && kind !== 'floor' && kind !== 'ceiling'
      m.renderOrder = kind === 'shade' ? 1 : kind === 'decal' ? 2 : 0
      m.matrixAutoUpdate = false
      group.add(m)
    }
    return group
  }

  single(materials: Materials) {
    const g = this.build(materials)
    g.traverse(o => { o.matrixAutoUpdate = true })
    return g
  }
}
