import * as THREE from 'three'
import { play } from './audio'
import { newRemnant } from './models'
import { Body, rest } from './rig'
import { state } from './store'
import { Materials } from './materials'
import { glowTexture } from './textures'

export class MenuScene {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 120)
  private readonly rain: THREE.Points
  private readonly drops: Float32Array
  private readonly windows: { m: THREE.MeshBasicMaterial; base: number; seed: number }[] = []
  private readonly sky = new THREE.HemisphereLight(0x5d7480, 0x0c0e0d, 0.5)
  private readonly bolt = new THREE.DirectionalLight(0xc6dcf0, 0)
  private readonly lamp = new THREE.PointLight(0xffc37a, 30, 18)
  private readonly lampGlow: THREE.Sprite
  private readonly watcher: Body
  private clock = 0
  private storm = 6
  private flash = 0

  constructor(materials: Materials) {
    this.watcher = newRemnant()
    const s = this.scene
    s.background = new THREE.Color(0x0d1416)
    s.fog = new THREE.FogExp2(0x0d1416, 0.031)
    s.add(this.sky, this.bolt)
    this.bolt.position.set(-14, 20, 14)
    const tiled = (t: THREE.Texture, x: number, y: number) => {
      const c = t.clone()
      c.repeat.set(x, y)
      c.needsUpdate = true
      return c
    }
    const concrete = new THREE.MeshStandardMaterial({ map: tiled(materials.sets.metal.map, 5, 2), normalMap: tiled(materials.sets.metal.normalMap, 5, 2), color: 0x767c76, roughness: 0.92 })
    const block = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = concrete) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
      o.position.set(x, y, z)
      s.add(o)
      return o
    }
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b2020, roughness: 0.9 })
    block(26, 9, 8, 0, 4.5, -14)
    block(7, 13, 7, -6.5, 6.5, -15)
    block(26.6, 0.5, 8.6, 0, 9.1, -14, dark)
    block(7.6, 0.5, 7.6, -6.5, 13.1, -15, dark)
    block(5, 0.35, 3, 3, 3.4, -9.2, dark)
    for (const x of [0.8, 5.2]) block(0.25, 3.3, 0.25, x, 1.65, -8, dark)
    block(2.6, 2.9, 0.2, 3, 1.45, -9.98, new THREE.MeshStandardMaterial({ color: 0x28302d, roughness: 0.5, metalness: 0.4 }))
    const pane = (x: number, y: number, z: number) => {
      const lit = Math.random() < 0.3
      const m = new THREE.MeshBasicMaterial({ color: 0x050808 })
      const o = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.45), m)
      o.position.set(x, y, z)
      s.add(o)
      block(1.35, 0.1, 0.2, x, y - 0.8, z, dark)
      block(0.06, 1.45, 0.05, x, y, z + 0.02, dark)
      this.windows.push({ m, base: lit ? 1 : 0, seed: Math.random() * 99 })
    }
    for (const x of [-11, 0.2, 2.6, 5, 7.4, 9.8, 12]) for (const y of [5, 7.4]) pane(x, y, -9.97)
    for (const x of [-11, 8.4, 11]) pane(x, 2.2, -9.97)
    for (const x of [-8.6, -6.5, -4.4]) for (const y of [4, 6.6, 9.2, 11.4]) pane(x, y, -11.47)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 80), new THREE.MeshStandardMaterial({ map: tiled(materials.sets.metal.map, 20, 14), normalMap: tiled(materials.sets.metal.normalMap, 20, 14), roughnessMap: tiled(materials.sets.floor.orm, 9, 6), color: 0x3c4344, roughness: 0.7, metalness: 0 }))
    ground.rotation.x = -Math.PI / 2
    s.add(ground)
    for (let i = 0; i < 26; i++) {
      const x = -13 + i * 1.05
      if (x > 1 && x < 5) continue
      block(0.05, 2.5, 0.05, x, 1.25, -2.6, dark)
      if (i < 25) block(1.05, 0.04, 0.04, x + 0.5, 2.2, -2.6, dark)
    }
    for (let i = 0; i < 9; i++) {
      const x = i % 2 ? 15 + Math.random() * 9 : -16 - Math.random() * 9, z = -6 - Math.random() * 16, h = 8 + Math.random() * 6
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.3, h, 6), dark)
      trunk.position.set(x, h / 2, z)
      s.add(trunk)
      for (let b = 0; b < 7; b++) {
        const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.07, 2.6, 4), dark)
        branch.position.set(x + (Math.random() - 0.5), h * (0.45 + b * 0.08), z)
        branch.rotation.set(Math.random() * 1.5, Math.random() * 6, 0.8 + Math.random() * 0.5)
        s.add(branch)
      }
    }
    this.lamp.position.set(3, 3, -8.6)
    s.add(this.lamp)
    this.lampGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffc98a, blending: THREE.AdditiveBlending, depthWrite: false }))
    this.lampGlow.position.set(3, 3.05, -8.2)
    this.lampGlow.scale.setScalar(2.2)
    s.add(this.lampGlow)
    s.add(this.watcher.group)
    const n = 2600
    this.drops = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) this.drops.set([(Math.random() - 0.5) * 34, Math.random() * 14, -16 + Math.random() * 24], i * 3)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.drops, 3))
    this.rain = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9fb4bd, size: 0.045, transparent: true, opacity: 0.55 }))
    this.rain.frustumCulled = false
    s.add(this.rain)
  }

  update(dt: number, aspect: number) {
    this.clock += dt
    const t = this.clock, tall = aspect < 0.8
    this.camera.aspect = aspect
    this.camera.fov = tall ? 62 : 46
    this.camera.updateProjectionMatrix()
    this.camera.position.set((tall ? 2.8 : 0.6) + Math.sin(t * 0.09) * 0.8, 1.7 + Math.sin(t * 0.13) * 0.12, tall ? 9 : 10)
    this.camera.lookAt(tall ? 2.4 : -3.2, tall ? -1.6 : 4.4, -11)
    for (let i = 1; i < this.drops.length; i += 3) {
      this.drops[i] -= dt * 13
      this.drops[i - 1] -= dt * 1.4
      if (this.drops[i] < 0) {
        this.drops[i] = 14
        this.drops[i - 1] = (Math.random() - 0.5) * 34
      }
    }
    this.rain.geometry.attributes.position.needsUpdate = true
    const flicker = state.settings.flashes
    for (const w of this.windows) {
      const on = w.base && (!flicker || Math.sin(t * 1.7 + w.seed) + Math.sin(t * 5.1 + w.seed * 2) > -0.9)
      w.m.color.setHex(on ? 0xb08d4e : 0x06090a)
    }
    const alive = !flicker || Math.sin(t * 2.3) + Math.sin(t * 9.7) * 0.5 > -0.75
    this.lamp.intensity = alive ? 34 : 2
    ;(this.lampGlow.material as THREE.SpriteMaterial).opacity = alive ? 0.75 : 0.06
    this.watcher.group.visible = t % 23 > 9 && t % 23 < 19
    if (this.watcher.group.visible) this.watcher.update(dt, 3.1, -7.6, { ...rest, yaw: Math.PI, watch: true })
    this.storm -= dt
    if (this.storm < 0) {
      this.storm = 9 + Math.random() * 14
      this.flash = 1
      setTimeout(() => state.screen !== 'game' && play('thunder'), 700)
    }
    this.flash = Math.max(0, this.flash - dt * 1.6)
    const f = flicker ? this.flash * (Math.sin(t * 60) > -0.3 ? 1 : 0.3) : this.flash * 0.25
    this.bolt.intensity = f * 4
    this.sky.intensity = 2.6 * state.settings.brightness + f * 2
  }
}
