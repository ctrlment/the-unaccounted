import * as THREE from 'three'
import { CELL, GH, GW } from '../../shared/map'
import type { Beacon, Lamp } from './facility'
import { light } from './lighting'
import { Materials, fetchBytes, loadImage } from './materials'

interface Info {
  kind: keyof Materials['level']; room: number; vertices: number; indices: number; box: number[][]; uvBox: number[][]
  pos: number; nor: number; col: number; uv: number; light: number; smooth: boolean; index: number; wide: boolean
}
interface Meta { meshes: Info[]; probe: { at: number; width: number; height: number }; lamps: Lamp[]; beacons: Beacon[]; white: number; red: number }
export interface Level { group: THREE.Group; rooms: THREE.Mesh[]; lamps: Lamp[]; beacons: Beacon[] }

export async function unpack(path: string): Promise<{ meta: any; data: ArrayBuffer; from: number }> {
  const stream = (await fetchBytes(path)).stream().pipeThrough(new DecompressionStream('gzip'))
  const data = await new Response(stream).arrayBuffer()
  const length = new DataView(data).getUint32(0, true)
  return { meta: JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))), data, from: 4 + length }
}

export async function loadLevel(materials: Materials): Promise<Level> {
  const [{ meta, data, from }, baked] = await Promise.all([unpack('level/facility.bin') as Promise<{ meta: Meta; data: ArrayBuffer; from: number }>, loadImage('level/light.webp', false, false)])
  baked.flipY = false
  baked.generateMipmaps = false
  baked.minFilter = baked.magFilter = THREE.LinearFilter
  light.uLight.value = baked
  const p = new THREE.DataTexture(new Uint8Array(data, from + meta.probe.at, meta.probe.width * meta.probe.height * 4), meta.probe.width, meta.probe.height)
  p.minFilter = p.magFilter = THREE.LinearFilter
  p.needsUpdate = true
  light.uProbe.value = p
  light.uGrid.value.set(GW * CELL, GH * CELL)

  const group = new THREE.Group(), rooms: THREE.Mesh[] = []
  for (const m of meta.meshes) {
    const g = new THREE.BufferGeometry(), n = m.vertices
    const q = new Uint16Array(data, from + m.pos, n * 4), pos = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = m.box[k][0] + (q[i * 4 + k] / 65535) * m.box[k][1]
    const u = new Uint16Array(data, from + m.uv, n * 2), uv = new Float32Array(n * 2)
    for (let i = 0; i < n * 2; i++) uv[i] = m.uvBox[i & 1][0] + (u[i] / 65535) * m.uvBox[i & 1][1]
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(data, from + m.nor, n * 4), 4), 3, 0, true))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    const tint = new Uint8Array(data, from + m.col, n * 4)
    for (let i = 0; i < n; i++) tint[i * 4 + 3] = m.room < 0 ? 9 : m.room
    const shared = new THREE.InterleavedBuffer(tint, 4)
    g.setAttribute('color', new THREE.InterleavedBufferAttribute(shared, 3, 0, true))
    g.setAttribute('room', new THREE.InterleavedBufferAttribute(shared, 1, 3, false))
    if (m.smooth) {
      const lm = new Uint16Array(data, from + m.light, n * 2)
      const flipped = new Uint16Array(lm.length)
      for (let i = 0; i < lm.length; i++) flipped[i] = i & 1 ? 65535 - lm[i] : lm[i]
      g.setAttribute('lm', new THREE.BufferAttribute(flipped, 2, true))
    } else g.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array(data, from + m.light, n * 4), 4, true))
    g.setIndex(new THREE.BufferAttribute(m.wide ? new Uint32Array(data, from + m.index, m.indices) : new Uint16Array(data, from + m.index, m.indices), 1))
    g.computeBoundingSphere()
    g.computeBoundingBox()
    const mesh = new THREE.Mesh(g, materials.level[m.kind])
    mesh.name = m.kind
    mesh.matrixAutoUpdate = false
    mesh.receiveShadow = true
    mesh.castShadow = m.kind !== 'decal' && m.kind !== 'floor' && m.kind !== 'ceiling' && m.kind !== 'gloss'
    mesh.renderOrder = m.kind === 'decal' ? 2 : m.kind === 'wall' ? -1 : 0
    mesh.userData.room = m.room
    group.add(mesh)
    rooms.push(mesh)
  }
  return { group, rooms, lamps: meta.lamps, beacons: meta.beacons }
}
