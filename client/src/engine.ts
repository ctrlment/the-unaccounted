import * as THREE from 'three'
import {
  CELL, FIXTURES, GH, GW, ROOM_NAMES, ROOM_X, ROOM_Y, SYMBOL_SPOTS, WALL_H, circleFree, doors, hides, isFloor, roomAt, sight, slide, toCell, toWorld
} from '../../shared/map'
import { CROUCH, GameEvent, HUNTER_SPEED, PlayerSnap, RUN, Snap, WALK, World } from '../../shared/types'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { Ground, ambience, heartbeat, hush, listen, occlude, play, step, unlock } from './audio'
import { MenuScene } from './menuScene'
import { LightSpot, buildFacility } from './facility'
import { Materials, loadMaterials } from './materials'
import {
  adopt, buildChair, buildDoor, buildFixtures, buildHand, buildItem, buildMannequin, buildPerson, buildRemnant, buildTank
} from './models'
import { Post } from './post'
import { isSolo, onEvent, send, snaps } from './net'
import { Prompt, caption, set, state } from './store'
import { labelTexture, screenTexture, symbolTexture } from './textures'

const QUALITY = {
  low: { ratio: 0.8, lights: 2, shadow: 0, dust: 0, post: 0 },
  medium: { ratio: 1.25, lights: 3, shadow: 512, dust: 90, post: 0 },
  high: { ratio: 1.6, lights: 4, shadow: 1024, dust: 160, post: 1 },
  ultra: { ratio: 2, lights: 6, shadow: 2048, dust: 260, post: 2 }
}
export const INTRO = 11

interface Candidate extends Prompt { x: number; y: number; z: number }
interface Ghost { object: THREE.Object3D; life: number; tick?: (dt: number, life: number) => void; end?: () => void }

const lerpAngle = (a: number, b: number, t: number) => a + (((((b - a) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * t

export class Engine {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(74, 1, 0.05, 70)
  private readonly menu: MenuScene
  private readonly ambient = new THREE.HemisphereLight(0x7f9490, 0x191611, 0.5)
  private readonly torch = new THREE.SpotLight(0xfff0d0, 0, 30, 0.7, 0.85, 1)
  private readonly pool: THREE.PointLight[] = []
  private lamps: LightSpot[] = []
  private readonly doorParts: ReturnType<typeof buildDoor>[] = []
  private readonly doorSwing: number[] = doors.map(() => 0)
  private readonly fixtures: ReturnType<typeof buildFixtures>
  private readonly tank: ReturnType<typeof buildTank>
  private readonly items = new Map<number, THREE.Object3D>()
  private readonly signs = new THREE.Group()
  private readonly people = new Map<string, ReturnType<typeof buildPerson> & { x: number; z: number; walked: number }>()
  private readonly remnant: ReturnType<typeof buildRemnant>
  private readonly head: ReturnType<typeof buildRemnant>
  private readonly televisions: { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; x: number; z: number }[] = []
  private readonly dust: THREE.Points
  private ghosts: Ghost[] = []
  private world: World | null = null
  private symbolKey = ''
  private readonly keys = new Set<string>()
  private readonly pos = { x: 0, z: 0 }
  private yaw = 0
  private pitch = 0
  private crouch = false
  private stamina = 1
  private winded = false
  private bob = 0
  private stride = 0
  private eye = 1.6
  private shake = 0
  private dark = 0
  private face = 0
  private spawned = false
  private lastStatus = ''
  private lastHide = -1
  private sinceMove = 0
  private sinceHud = 0
  private prev = 0
  private last = 0
  private frame = 0
  private stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 }
  private look = { id: -1, x: 0, y: 0 }
  private touchRun = false
  private holding = false
  private watch = 0
  private padHeld = 0
  private quality = ''
  private monsterAt = { x: 0, z: 0, yaw: 0, speed: 0 }
  private readonly cleanup: (() => void)[] = []
  private readonly hand: THREE.Object3D
  private readonly carry = new THREE.Group()
  private readonly velocity = { x: 0, z: 0 }
  private readonly pings: { sprite: THREE.Sprite; life: number }[] = []
  private readonly outages = new Map<number, number>()
  private readonly slow = new Map<number, number>()
  private post: Post | null = null
  private readonly rooms: THREE.Object3D[] = []
  private sinceCull = 9
  private lean = 0
  private exposure = 1.2
  private intro = -1
  private murmur = 12
  private pace = 16
  private settle = 0
  private adaptive = 1
  private hurtGlow = 0

  static async create(canvas: HTMLCanvasElement, progress: (k: number) => void) {
    const materials = await loadMaterials(progress)
    adopt(materials)
    return new Engine(canvas, materials)
  }

  private constructor(private readonly canvas: HTMLCanvasElement, materials: Materials) {
    this.menu = new MenuScene(materials)
    this.fixtures = buildFixtures()
    this.tank = buildTank()
    this.remnant = buildRemnant()
    this.head = buildRemnant()
    this.hand = buildHand()
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    const s = this.scene
    s.background = new THREE.Color(0x030404)
    s.fog = new THREE.FogExp2(0x050707, 0.062)
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    s.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    s.environmentIntensity = 0.05
    pmrem.dispose()
    const built = buildFacility(materials)
    this.lamps = built.lights
    built.group.traverse(o => { if (o.userData.room >= 0) this.rooms.push(o) })
    s.add(built.group, this.fixtures.group, this.tank.group, this.signs, this.ambient, this.remnant.group)
    this.torch.position.set(0.2, -0.17, -0.62)
    this.torch.target.position.set(0, 0.02, -7)
    this.torch.map = materials.torch
    this.hand.position.set(0.23, -0.2, -0.4)
    this.hand.scale.setScalar(0.8)
    this.hand.rotation.set(0.05, 0.06, 0)
    this.carry.add(this.torch, this.torch.target, this.hand)
    s.add(this.carry)
    this.torch.shadow.camera.near = 0.25
    this.torch.shadow.bias = -0.0012
    this.torch.shadow.normalBias = 0.03
    this.torch.shadow.radius = 2
    occlude((x, z) => !!this.world && !sight(this.pos.x, this.pos.z, x, z, this.world))
    this.head.group.visible = false
    this.camera.add(this.head.group)
    s.add(this.camera)
    for (const d of doors) {
      const part = buildDoor()
      part.pivot.position.set(toWorld(d.x) - (d.vertical ? 0 : 0.7), 0, toWorld(d.y) + (d.vertical ? 0.7 : 0))
      part.pivot.rotation.y = d.vertical ? Math.PI / 2 : 0
      s.add(part.pivot)
      this.doorParts.push(part)
    }
    for (const [cx, z, up] of [[2, 9, 1], [8, 9, 1], [16, 9, 1], [21, 9, 1], [29, 9, 1], [34, 9, 1], [2, 22, -1], [8, 22, -1], [16, 22, -1], [21, 22, -1], [29, 22, -1], [34, 22, -1]]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.56, 0.36), new THREE.MeshStandardMaterial({ color: 0x5f5a49, roughness: 0.55, normalMap: materials.metal.normalMap }))
      box.position.set(toWorld(cx), 2.2, z * CELL + up * 0.24)
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.4), new THREE.MeshStandardMaterial({ color: 0x3a3d38, roughness: 0.5, metalness: 0.6 }))
      bracket.position.set(toWorld(cx), 1.9, z * CELL + up * 0.2)
      s.add(bracket)
      const material = new THREE.MeshBasicMaterial({ color: 0x070b0a })
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.42), material)
      mesh.position.set(toWorld(cx), 2.2, z * CELL + up * 0.43)
      mesh.rotation.y = up > 0 ? 0 : Math.PI
      s.add(box, mesh)
      this.televisions.push({ mesh, material, x: toWorld(cx), z: z * CELL })
    }
    const dust = new THREE.BufferGeometry()
    const p = new Float32Array(260 * 3)
    for (let i = 0; i < p.length; i++) p[i] = Math.random() * 9
    dust.setAttribute('position', new THREE.BufferAttribute(p, 3))
    this.dust = new THREE.Points(dust, new THREE.PointsMaterial({ color: 0xd8d2b8, size: 0.013, transparent: true, opacity: 0.5 }))
    this.dust.frustumCulled = false
    s.add(this.dust)
    this.bind()
    this.frame = requestAnimationFrame(this.loop)
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.cleanup.forEach(f => f())
    this.renderer.dispose()
  }

  private on<K extends keyof WindowEventMap>(target: EventTarget, type: K | string, f: (e: any) => void, options?: AddEventListenerOptions) {
    target.addEventListener(type, f, options)
    this.cleanup.push(() => target.removeEventListener(type, f, options))
  }

  private bind() {
    const typing = (e: Event) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement
    this.on(window, 'keydown', (e: KeyboardEvent) => {
      if (state.screen !== 'game' || typing(e)) return
      const is = (action: string) => state.settings.binds[action] === e.code
      if (this.intro >= 0) {
        if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') this.skip()
        return
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        set({ panel: state.panel ? null : { kind: 'pause' } })
        return
      }
      if (is('casebook')) {
        e.preventDefault()
        set({ panel: state.panel ? null : { kind: 'casebook' } })
        return
      }
      if (state.panel) return
      if (e.repeat) return
      this.keys.add(e.code)
      if (is('use')) this.press()
      if (is('light')) this.light()
      if (is('crouch')) this.toggleCrouch()
      if (is('ping')) this.point()
      if (is('drop')) send('act', { kind: 'drop', id: (state.me?.inv.length ?? 0) - 1 })
      if (/^Digit[1-4]$/.test(e.code)) send('act', { kind: 'consume', id: Number(e.code[5]) - 1 })
      if (e.code === 'Space') e.preventDefault()
    })
    this.on(window, 'keyup', (e: KeyboardEvent) => {
      this.keys.delete(e.code)
      if (state.settings.binds.use === e.code) this.release()
    })
    this.on(window, 'blur', () => { this.keys.clear(); this.release() })
    this.on(window, 'pointerdown', () => { unlock(); set({ touch: state.touch }) }, { capture: true })
    this.on(document, 'mousemove', (e: MouseEvent) => {
      if (document.pointerLockElement === this.canvas) this.turn(e.movementX * 0.0022, e.movementY * 0.0022)
    })
    this.on(this.canvas, 'pointerdown', (e: PointerEvent) => {
      if (state.screen !== 'game' || state.panel) return
      if (e.pointerType === 'mouse') {
        if (document.pointerLockElement === this.canvas) {
          if (state.me?.monster) this.attack()
          else if (state.me && state.me.status !== 'ok') this.watch++
        } else {
          const lock = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined
          lock?.catch?.(() => {})
          this.look = { id: e.pointerId, x: e.clientX, y: e.clientY }
        }
        return
      }
      if (!state.touch) set({ touch: true })
      try { this.canvas.setPointerCapture(e.pointerId) } catch { return }
      if (e.clientX < innerWidth * 0.45 && this.stick.id < 0) this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 }
      else this.look = { id: e.pointerId, x: e.clientX, y: e.clientY }
      this.drawStick()
    })
    this.on(this.canvas, 'pointermove', (e: PointerEvent) => {
      if (e.pointerId === this.stick.id) {
        let x = (e.clientX - this.stick.ox) / 56, y = (e.clientY - this.stick.oy) / 56
        const l = Math.hypot(x, y)
        this.touchRun = l > 1.25
        if (l > 1) { x /= l; y /= l }
        this.stick.x = x
        this.stick.y = y
        this.drawStick()
      } else if (e.pointerId === this.look.id && document.pointerLockElement !== this.canvas) {
        const k = e.pointerType === 'mouse' ? 0.004 : 0.0062
        this.turn((e.clientX - this.look.x) * k, (e.clientY - this.look.y) * k)
        this.look.x = e.clientX
        this.look.y = e.clientY
      }
    })
    const up = (e: PointerEvent) => {
      if (e.pointerId === this.stick.id) {
        this.stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 }
        this.touchRun = false
        this.drawStick()
      }
      if (e.pointerId === this.look.id) this.look.id = -1
    }
    this.on(window, 'pointerup', up)
    this.on(window, 'pointercancel', up)
    this.on(this.canvas, 'contextmenu', (e: Event) => e.preventDefault())
    this.on(document, 'visibilitychange', () => { if (document.hidden && state.screen === 'game' && isSolo()) set({ panel: { kind: 'pause' } }) })
    const hear = (e: GameEvent) => this.event(e)
    onEvent.add(hear)
    this.cleanup.push(() => onEvent.delete(hear))
  }

  private drawStick() {
    const ring = document.getElementById('stick')
    if (!ring) return
    ring.classList.toggle('held', this.stick.id >= 0)
    ring.classList.toggle('running', this.touchRun)
    if (this.stick.id >= 0) {
      ring.style.left = `${this.stick.ox}px`
      ring.style.top = `${this.stick.oy}px`
    } else ring.removeAttribute('style')
    ;(ring.firstElementChild as HTMLElement).style.transform = `translate(${this.stick.x * 38}px, ${this.stick.y * 38}px)`
  }

  private turn(x: number, y: number) {
    const k = state.settings.sensitivity
    this.yaw -= x * k
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - y * k))
  }

  light() {
    if (state.me?.status !== 'ok') return
    play('click')
    send('act', { kind: 'light' })
  }
  skip() {
    if (this.intro < 0) return
    this.intro = -1
    this.dark = 0.5
    set({ intro: -1 })
    play('slam', undefined, false)
  }
  toggleCrouch() { this.crouch = !this.crouch }
  point() {
    const dir = new THREE.Vector3()
    this.camera.getWorldDirection(dir)
    const p = this.camera.position.clone()
    for (let d = 0; d < 14; d += 0.15) {
      p.addScaledVector(dir, 0.15)
      if (p.y < 0.05 || p.y > WALL_H - 0.1 || !isFloor(toCell(p.x), toCell(p.z))) break
    }
    p.addScaledVector(dir, -0.2)
    send('act', { kind: 'ping', x: p.x, y: p.y, z: p.z })
  }
  attack() { send('act', { kind: 'attack' }) }
  cycle() { this.watch++ }

  press() {
    const p = state.prompt
    if (!p || state.panel) return
    if (p.kind === 'panel') return set({ panel: { kind: p.id as 'breaker' | 'safe' | 'keypad' } })
    if (p.hold) this.holding = true
    send('act', { kind: p.kind, id: p.id })
  }
  release() {
    if (!this.holding) return
    this.holding = false
    send('act', { kind: 'revive-stop' })
  }

  private event(e: GameEvent) {
    if (e.type === 'fix') {
      this.pos.x = e.x
      this.pos.z = e.z
    } else if (e.type === 'sfx') {
      const near = Math.hypot(e.x - this.pos.x, e.z - this.pos.z) < 14
      play(e.kind, { x: e.x, z: e.z }, near)
      if (e.kind === 'tread' && near) this.shake = Math.max(this.shake, 0.012)
    } else if (e.type === 'hush') hush(e.seconds)
    else if (e.type === 'ping') {
      const color = '#' + e.color.toString(16).padStart(6, '0')
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(e.name, color, 'rgba(0,0,0,0)'), depthTest: false, transparent: true }))
      sprite.position.set(e.x, Math.max(0.3, e.y), e.z)
      sprite.scale.set(0.8, 0.15, 1)
      this.scene.add(sprite)
      this.pings.push({ sprite, life: 7 })
      play('ping')
    } else if (e.type === 'hurt') {
      this.hurtGlow = 1
      this.shake = 0.35
      this.face = state.settings.scares === 'full' ? 0.45 : 0
      play('sting')
      set({ hurt: state.hurt + 1, panel: null })
    } else if (e.type === 'scare') this.scare(e)
  }

  private haunt(object: THREE.Object3D, x: number, z: number, life: number, tick?: Ghost['tick'], end?: Ghost['end']) {
    object.position.set(x, 0, z)
    object.rotation.y = Math.atan2(object.position.x - this.pos.x, object.position.z - this.pos.z)
    this.scene.add(object)
    this.ghosts.push({ object, life, tick, end })
  }

  private scare(e: Extract<GameEvent, { type: 'scare' }>) {
    if (state.me?.monster) return
    const at = { x: e.x, z: e.z }
    const full = state.settings.scares === 'full'
    switch (e.kind) {
      case 'figure': {
        const r = buildRemnant()
        this.haunt(r.group, e.x, e.z, 2.6, dt => r.animate(dt, 0, false, true), () => { this.dark = 0.35; play('whisper', at) })
        break
      }
      case 'crossing': {
        const r = buildRemnant()
        const sx = Math.cos(this.yaw), sz = -Math.sin(this.yaw)
        this.haunt(r.group, e.x - sx * 1.6, e.z - sz * 1.6, 0.75, dt => {
          r.group.position.x += sx * dt * 4.6
          r.group.position.z += sz * dt * 4.6
          r.group.rotation.y = this.yaw - Math.PI / 2
          r.animate(dt, 6, true, false)
        })
        play('tread', at)
        break
      }
      case 'double': {
        const p = buildPerson(state.team.find(t => t.name === e.name)?.color ?? 0xa9a08a, e.name, true)
        this.haunt(p.group, e.x, e.z, 2.4, dt => p.animate(dt, 0, false, false, true), () => { this.dark = 0.3; play('whisper', at) })
        break
      }
      case 'mannequin': {
        const m = buildMannequin()
        let seen = 0
        this.haunt(m, e.x, e.z, 45, (dt, life) => {
          const dx = m.position.x - this.pos.x, dz = m.position.z - this.pos.z, d = Math.hypot(dx, dz)
          const facing = (-Math.sin(this.yaw) * dx - Math.cos(this.yaw) * dz) / (d || 1)
          if (facing > 0.6 && d < 10) {
            if (!seen) play('sting')
            seen += dt
          }
          if ((seen > 1.6 && facing < 0.2) || life < 0.1 || d > 14) this.ghosts.find(g => g.object === m)!.life = 0
        })
        break
      }
      case 'locker': {
        const h = hides[e.arg]
        const shell = new THREE.Mesh(new THREE.BoxGeometry(1.36, 2.2, 0.95), new THREE.MeshStandardMaterial({ color: 0x48605e, roughness: 0.6, metalness: 0.3 }))
        const quarter = h.ox !== h.x
        this.haunt(shell, e.x, e.z, 0.9, () => {
          shell.rotation.set((Math.random() - 0.5) * 0.05, quarter ? Math.PI / 2 : 0, (Math.random() - 0.5) * 0.07)
          shell.position.y = 1.1
        })
        play('shake', at)
        break
      }
      case 'television': {
        const tv = [...this.televisions].sort((a, b) => Math.hypot(a.x - this.pos.x, a.z - this.pos.z) - Math.hypot(b.x - this.pos.x, b.z - this.pos.z))[0]
        tv.material.map = screenTexture(e.name)
        tv.material.color.setHex(0xffffff)
        tv.material.needsUpdate = true
        play('gasp', tv)
        this.ghosts.push({ object: new THREE.Object3D(), life: 9, end: () => {
          tv.material.map?.dispose()
          tv.material.map = null
          tv.material.color.setHex(0x070b0a)
          tv.material.needsUpdate = true
        } })
        break
      }
      case 'creak':
        this.slow.set(e.arg, 1)
        play('creak', at)
        break
      case 'chair': {
        const c = buildChair()
        this.haunt(c, e.x, e.z, 50, (_, life) => {
          const d = Math.hypot(c.position.x - this.pos.x, c.position.z - this.pos.z)
          if (life < 0.1 || d > 13) this.ghosts.find(g => g.object === c)!.life = 0
        })
        play('steps', at, false)
        break
      }
      case 'outage':
        this.outages.set(roomAt(this.pos.x, this.pos.z), 22)
        play('fuse', at)
        caption('The lights in this room die')
        break
      case 'blackout':
        this.dark = 3.2
        play('power', at, false)
        caption('Every light goes out')
        break
      case 'face':
        if (full) {
          this.face = 0.3
          this.shake = 0.12
        }
        play('sting')
        break
      default: play(e.kind, at)
    }
  }

  private applyWorld(w: World) {
    this.world = w
    const key = JSON.stringify(w.symbols)
    if (key !== this.symbolKey) {
      this.symbolKey = key
      this.signs.clear()
      for (const s of w.symbols) {
        const { spot } = SYMBOL_SPOTS[s.spot]
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.4), new THREE.MeshStandardMaterial({ map: symbolTexture(s.symbol, s.tally), transparent: true, roughness: 0.5, emissive: 0x2a0604 }))
        m.position.set(spot.x, 1.72, spot.z)
        m.rotation.y = Math.atan2(spot.nx, spot.nz)
        this.signs.add(m)
      }
    }
    const live = new Set(w.items.map(i => i.id))
    for (const [id, o] of this.items) if (!live.has(id)) {
      this.scene.remove(o)
      this.items.delete(id)
    }
    for (const i of w.items) {
      let o = this.items.get(i.id)
      if (!o || o.name !== i.kind) {
        if (o) this.scene.remove(o)
        o = buildItem(i.kind)
        o.name = i.kind
        this.items.set(i.id, o)
        this.scene.add(o)
      }
      o.position.set(i.x, i.y, i.z)
    }
    this.fixtures.fuses.forEach((f, i) => { f.visible = i < w.fuses })
    const paint = (k: string, on: boolean, live: boolean) => this.fixtures.lamps[k].color.setHex(on ? 0x35c36e : live ? 0xd8a02a : 0x5a1410)
    paint('breaker', w.breaker, w.power)
    paint('safe', w.safe, true)
    paint('keypad', w.exit, w.power)
    paint('lever0', w.twin, w.power)
    paint('lever1', w.twin, w.power)
    paint('purge', w.purge, w.exit)
    this.doorParts.forEach((d, i) => { (d.lamp.material as THREE.MeshBasicMaterial).color.setHex(w.locked[i] ? 0xd0221a : 0x2c7a4c) })
  }

  private sample(): { snap: Snap; at: (id: string) => PlayerSnap | undefined; mx: number; mz: number; myaw: number } | null {
    if (!snaps.length) return null
    const when = performance.now() - 110
    let i = snaps.length - 1
    while (i > 0 && snaps[i].at > when) i--
    const a = snaps[i], b = snaps[i + 1] ?? a
    const k = b === a ? 0 : Math.max(0, Math.min(1, (when - a.at) / (b.at - a.at || 1)))
    const mix = (p: number, q: number) => Math.abs(q - p) > 4 ? q : p + (q - p) * k
    return {
      snap: snaps[snaps.length - 1].snap,
      at: id => {
        const p = a.snap.players.find(o => o.id === id), q = b.snap.players.find(o => o.id === id)
        return p && q ? { ...q, x: mix(p.x, q.x), z: mix(p.z, q.z), yaw: lerpAngle(p.yaw, q.yaw, k) } : q
      },
      mx: mix(a.snap.monster.x, b.snap.monster.x), mz: mix(a.snap.monster.z, b.snap.monster.z),
      myaw: lerpAngle(a.snap.monster.yaw, b.snap.monster.yaw, k)
    }
  }

  private pad() {
    const p = navigator.getGamepads?.().find(g => g?.connected)
    if (!p) return null
    const dead = (v: number) => Math.abs(v) < 0.16 ? 0 : v
    const bits = p.buttons.reduce((n, b, i) => n | (b.pressed ? 1 << i : 0), 0)
    const fresh = bits & ~this.padHeld, gone = this.padHeld & ~bits
    this.padHeld = bits
    if (fresh & 1) this.press()
    if (gone & 1) this.release()
    if (fresh & 2) this.toggleCrouch()
    if (fresh & 4) this.light()
    if (fresh & 8) set({ panel: state.panel ? null : { kind: 'casebook' } })
    if (fresh & 512) set({ panel: state.panel ? null : { kind: 'pause' } })
    if (fresh & 128 && state.me?.monster) this.attack()
    return { x: dead(p.axes[0]), y: dead(p.axes[1]), lx: dead(p.axes[2]), ly: dead(p.axes[3]), run: !!(bits & 64) || !!(bits & 1024) }
  }

  private loop = (now: number) => {
    this.frame = requestAnimationFrame(this.loop)
    const dt = Math.min(0.1, (now - this.prev) / 1000 || 0.016)
    this.prev = now
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, q = QUALITY[state.settings.quality]
    this.pace += (Math.min(200, now - this.last) - this.pace) * 0.04
    this.last = now
    this.settle += dt
    if (state.screen === 'game' && this.settle > 2.5) {
      const slow = this.pace > 23, quick = this.pace < 14.5
      if ((slow && this.adaptive > 0.6) || (quick && this.adaptive < 1)) {
        this.adaptive = Math.max(0.6, Math.min(1, this.adaptive + (slow ? -0.1 : 0.05)))
        this.settle = 0
      }
    }
    const ratio = Math.min(devicePixelRatio, q.ratio) * state.settings.scale * this.adaptive
    const key = `${w}x${h}${state.settings.quality}${ratio}`
    if (this.quality !== key) {
      const preset = !this.quality.includes(state.settings.quality)
      this.quality = key
      this.renderer.setPixelRatio(ratio)
      this.renderer.setSize(w, h, false)
      this.renderer.shadowMap.enabled = q.shadow > 0
      this.torch.castShadow = q.shadow > 0
      if (q.shadow) this.torch.shadow.mapSize.set(q.shadow, q.shadow)
      if (preset) {
        this.torch.shadow.map?.dispose()
        this.torch.shadow.map = null
        this.post?.dispose()
        this.post = q.post ? new Post(this.renderer, this.scene, this.camera, q.post > 1) : null
      }
      this.post?.size(w, h, ratio)
      while (this.pool.length < q.lights) {
        const l = new THREE.PointLight(0xffffff, 0, 9.5, 1.6)
        this.pool.push(l)
        this.scene.add(l)
      }
      while (this.pool.length > q.lights) this.scene.remove(this.pool.pop()!)
      this.dust.geometry.setDrawRange(0, q.dust)
    }
    if (state.screen !== 'game') {
      this.spawned = false
      ambience({ rain: true, chase: 0 })
      if (document.pointerLockElement) document.exitPointerLock()
      this.menu.update(dt, w / h)
      this.renderer.toneMappingExposure = 1.25
      this.present(this.menu.scene, this.menu.camera, 0.15)
      return
    }
    this.play(dt, w / h)
  }

  private present(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dread: number) {
    if (this.post) this.post.render(scene, camera, performance.now() / 1000, dread, this.hurtGlow)
    else this.renderer.render(scene, camera)
  }

  private play(dt: number, aspect: number) {
    if (state.world && state.world !== this.world) this.applyWorld(state.world)
    const s = this.sample()
    if (!s || !this.world) return
    const me = s.snap.players.find(p => p.id === state.id)
    if (!me) return
    if (!this.spawned) this.arrive(me)
    if (state.panel && document.pointerLockElement) document.exitPointerLock()
    if (state.panel?.kind === 'pause' && isSolo()) return this.present(this.scene, this.camera, 0)
    if (me.status !== this.lastStatus || me.hide !== this.lastHide) {
      if (this.lastStatus !== 'ok' || me.status !== 'ok' || me.hide >= 0) Object.assign(this.pos, { x: me.x, z: me.z })
      if (me.hide >= 0) {
        const h = hides[me.hide]
        this.yaw = Math.atan2(-(h.ox - h.x), -(h.oy - h.y))
        this.pitch = 0
      }
      this.lastStatus = me.status
      this.lastHide = me.hide
    }
    const moved = this.intro < 0 && me.status === 'ok' && me.hide < 0 ? this.control(dt, me, s.snap.t) : this.control(0, me, 0)
    this.place(dt, me, s, moved)
    this.dress(dt, me, s)
    this.sinceHud += dt
    if (this.sinceHud > 0.09) {
      this.sinceHud = 0
      this.hud(me, s.snap)
    }
    this.camera.aspect = aspect
    this.camera.fov = state.settings.fov + (aspect < 0.8 ? 10 : 0) + (moved > 3.4 && !me.monster ? 3 : 0)
    this.camera.updateProjectionMatrix()
    this.hurtGlow = Math.max(0, this.hurtGlow - dt * 0.6)
    const near = Math.hypot(this.monsterAt.x - this.pos.x, this.monsterAt.z - this.pos.z)
    this.renderer.toneMappingExposure = this.exposure * state.settings.brightness
    this.present(this.scene, this.camera, me.monster || s.snap.monster.mode === 'dormant' ? 0 : Math.max(0, 1 - near / 12))
  }

  private arrive(me: PlayerSnap) {
    this.spawned = true
    Object.assign(this.pos, { x: me.x, z: me.z })
    this.yaw = me.monster ? Math.PI : 0
    this.pitch = 0
    this.crouch = false
    this.stamina = 1
    this.lastStatus = me.status
    this.lastHide = me.hide
    this.dark = this.face = this.shake = this.lean = 0
    this.velocity.x = this.velocity.z = 0
    this.outages.clear()
    this.slow.clear()
    this.settle = 0
    this.intro = !me.monster && (snaps[snaps.length - 1]?.snap.t ?? 99) < 3 ? 0 : -1
    set({ intro: this.intro })
    if (this.intro === 0) play('lift')
    for (const g of this.ghosts) { g.end?.(); this.scene.remove(g.object) }
    this.ghosts = []
    for (const p of this.people.values()) this.scene.remove(p.group)
    this.people.clear()
    ambience({ rain: false })
  }

  private control(dt: number, me: PlayerSnap, time: number) {
    const pad = this.pad()
    if (state.panel) {
      this.velocity.x = this.velocity.z = 0
      return 0
    }
    if (pad) this.turn(pad.lx * 0.045, pad.ly * 0.035)
    if (!dt) return 0
    const binds = state.settings.binds
    const k = (a: string, b = '') => this.keys.has(binds[a]) || this.keys.has(b) ? 1 : 0
    let x = k('right', 'ArrowRight') - k('left', 'ArrowLeft') + this.stick.x + (pad?.x ?? 0)
    let y = k('back', 'ArrowDown') - k('forward', 'ArrowUp') + this.stick.y + (pad?.y ?? 0)
    const tilt = me.monster ? 0 : k('leanRight') - k('leanLeft')
    this.lean += (tilt - this.lean) * Math.min(1, dt * 8)
    const l = Math.hypot(x, y)
    if (l > 1) { x /= l; y /= l }
    const wants = (k('run', 'ShiftRight') || this.touchRun || !!pad?.run) && l > 0.3
    if (wants && this.crouch) this.crouch = false
    const run = wants && !this.winded && !me.monster
    this.stamina = Math.max(0, Math.min(1, this.stamina + (run ? -dt / 6.5 : dt / 8)))
    if (this.stamina <= 0) {
      if (!this.winded) play('gasp')
      this.winded = true
    }
    if (this.stamina > 0.3) this.winded = false
    const speed = me.monster ? HUNTER_SPEED : run ? RUN : this.crouch ? CROUCH : WALK
    const held = me.monster && time < 8
    const c = Math.cos(this.yaw), n = Math.sin(this.yaw)
    const bx = this.pos.x, bz = this.pos.z
    const go = l > 0.05 && !held ? speed : 0
    const grip = Math.min(1, dt * (go ? 9 : 12))
    this.velocity.x += ((x * c + y * n) * go - this.velocity.x) * grip
    this.velocity.z += ((y * c - x * n) * go - this.velocity.z) * grip
    if (Math.hypot(this.velocity.x, this.velocity.z) > 0.03) slide(this.pos, this.velocity.x * dt, this.velocity.z * dt, 0.28, this.world!)
    const moved = Math.hypot(this.pos.x - bx, this.pos.z - bz)
    this.stride += moved
    if (this.stride > (run ? 1.7 : 1.25)) {
      this.stride = 0
      if (!this.crouch || me.monster) step(undefined, run || me.monster, this.ground(this.pos.x, this.pos.z))
    }
    this.sinceMove += dt
    if (this.sinceMove > 0.066) {
      this.sinceMove = 0
      send('move', { x: this.pos.x, z: this.pos.z, yaw: this.yaw, pitch: this.pitch, crouch: this.crouch, run })
    }
    return moved / dt
  }

  private cull(x: number, z: number) {
    const w = this.world!, here = roomAt(x, z)
    const shown = ROOM_NAMES.map((_, r) => {
      if (r === here) return true
      const cx = toWorld(ROOM_X[r % 3] + 4), cz = toWorld(ROOM_Y[(r / 3) | 0] + 3)
      const d = Math.hypot(Math.max(0, Math.abs(cx - x) - 7.2), Math.max(0, Math.abs(cz - z) - 5.6))
      if (d < 3) return true
      return d < 24 && doors.some(o => o.room === r && this.doorSwing[o.id] > 0 && Math.hypot(toWorld(o.x) - x, toWorld(o.y) - z) < 34)
    })
    for (const o of this.rooms) o.visible = shown[o.userData.room]
    this.tank.group.visible = shown[4]
    const close = (o: { x: number; z: number }) => Math.hypot(o.x - x, o.z - z) < 26
    this.doorParts.forEach(d => { d.pivot.visible = close(d.pivot.position) })
    for (const o of this.items.values()) {
      const r = roomAt(o.position.x, o.position.z)
      o.visible = close(o.position) && (r < 0 || shown[r])
    }
  }

  private ground(x: number, z: number): Ground {
    if (z > 30 * CELL) return 'metal'
    return Math.sin(x * 1.7) + Math.cos(z * 1.3) > 1.35 ? 'wet' : 'tile'
  }

  private place(dt: number, me: PlayerSnap, s: NonNullable<ReturnType<Engine['sample']>>, speed: number) {
    const cam = this.camera
    let { x, z } = this.pos
    let eye = this.crouch ? 0.95 : 1.62, roll = 0
    if (me.monster) eye = 2.25
    if (me.hide >= 0) {
      const h = hides[me.hide]
      const f = h.kind === 'bed' ? 0.35 : 0.52
      x = toWorld(h.x) + (h.ox - h.x) * f
      z = toWorld(h.y) + (h.oy - h.y) * f
      eye = h.kind === 'bed' ? 0.34 : 1.5
    }
    if (me.status === 'down') {
      eye = 0.32
      roll = 0.7
    }
    if (me.status === 'dead' || me.status === 'out') {
      const alive = s.snap.players.filter(p => !p.monster && p.id !== me.id && (p.status === 'ok' || p.status === 'down'))
      const t = alive.length ? s.at(alive[this.watch % alive.length].id) : undefined
      set({ watching: t?.name ?? '' })
      if (t) {
        this.pos.x = x = t.x
        this.pos.z = z = t.z
        this.yaw = t.yaw
        this.pitch = t.pitch
        eye = t.status === 'down' ? 0.4 : t.crouch ? 0.95 : 1.62
      }
    } else if (state.watching) set({ watching: '' })
    this.eye += (eye - this.eye) * Math.min(1, dt * 9)
    const sway = state.settings.sway ? 1 : 0
    if (this.intro >= 0) {
      this.intro += dt
      const t = this.intro
      if (Math.floor(t) !== state.intro) set({ intro: Math.floor(t) })
      if (t > INTRO) this.skip()
      cam.position.set(toWorld(18) + 0.25, 1.62 + (Math.sin(t * 31) * 0.004 + Math.sin(t * 7) * 0.006) * sway, toWorld(32) + 0.55)
      cam.rotation.set(-0.02 + Math.sin(t * 0.8) * 0.03, Math.sin(t * 0.45) * 0.16, Math.sin(t * 0.6) * 0.008, 'YXZ')
      this.carry.visible = false
      listen(cam.position.x, cam.position.z, 0)
      return
    }
    this.bob += speed * dt * 2.3
    this.shake = Math.max(0, this.shake - dt * 0.7)
    const j = this.shake * (sway ? 1 : 0.25)
    const lx = Math.cos(this.yaw) * this.lean * 0.42, lz = -Math.sin(this.yaw) * this.lean * 0.42
    if (Math.abs(this.lean) > 0.01 && this.world && circleFree(x + lx, z + lz, 0.12, this.world)) {
      x += lx
      z += lz
      roll -= this.lean * 0.13
    }
    cam.position.set(x + (Math.random() - 0.5) * j * 0.3, this.eye + Math.sin(this.bob * 2) * 0.028 * sway * Math.min(1, speed), z + (Math.random() - 0.5) * j * 0.3)
    cam.rotation.set(this.pitch, this.yaw, roll + Math.sin(this.bob) * 0.004 * sway * Math.min(1, speed) + (Math.random() - 0.5) * j * 0.1, 'YXZ')
    this.carry.position.copy(cam.position)
    this.carry.quaternion.slerp(cam.quaternion, 1 - Math.exp(-dt * 11))
    this.hand.position.set(0.23 + Math.sin(this.bob) * 0.006 * sway, -0.2 + Math.abs(Math.cos(this.bob)) * 0.007 * sway * Math.min(1, speed) + Math.sin(performance.now() / 1300) * 0.002, -0.4)
    listen(x, z, this.yaw)
  }

  private dress(dt: number, me: PlayerSnap, s: NonNullable<ReturnType<Engine['sample']>>) {
    const w = this.world!, cam = this.camera.position, t = s.snap.t, flicker = state.settings.flashes
    this.dark = Math.max(0, this.dark - dt)
    this.sinceCull += dt
    if (this.sinceCull > 0.15) {
      this.sinceCull = 0
      this.cull(cam.x, cam.z)
    }
    const seen = new Set<string>()
    for (const p of s.snap.players) {
      if (p.id === me.id || p.monster || p.status === 'dead' || p.status === 'out') continue
      const at = s.at(p.id)!
      seen.add(p.id)
      let o = this.people.get(p.id)
      if (!o) {
        o = { ...buildPerson(p.color, p.name, true), x: at.x, z: at.z, walked: 0 }
        this.people.set(p.id, o)
        this.scene.add(o.group)
      }
      const v = Math.hypot(at.x - o.x, at.z - o.z) / dt
      o.walked += v * dt
      if (o.walked > 1.4) {
        o.walked = 0
        if (!at.crouch) step(at, at.run, this.ground(at.x, at.z))
      }
      o.x = at.x
      o.z = at.z
      o.group.position.set(at.x, 0, at.z)
      o.group.rotation.y = at.yaw
      o.group.visible = p.hide < 0 && !(state.watching === p.name) && p.online
      o.animate(dt, Math.min(6, v), at.crouch, p.status === 'down', p.light)
    }
    for (const [id, o] of this.people) if (!seen.has(id)) {
      this.scene.remove(o.group)
      this.people.delete(id)
    }
    const m = s.snap.monster, chasing = m.mode === 'chasing'
    const mv = Math.hypot(s.mx - this.monsterAt.x, s.mz - this.monsterAt.z) / dt
    this.monsterAt = { x: s.mx, z: s.mz, yaw: lerpAngle(this.monsterAt.yaw, s.myaw, Math.min(1, dt * 9)), speed: mv }
    this.remnant.group.visible = !me.monster && m.mode !== 'dormant'
    this.remnant.group.position.set(s.mx, 0, s.mz)
    this.remnant.group.rotation.y = this.monsterAt.yaw
    this.remnant.animate(dt, Math.min(6, mv), chasing || (m.mode === 'possessed' && mv > 3), m.mode === 'observing' || m.mode === 'listening')
    const near = Math.hypot(s.mx - cam.x, s.mz - cam.z)
    if (!me.monster && m.mode !== 'dormant') heartbeat(dt, near)
    ambience({ chase: chasing && near < 18 ? 1 : 0, dread: m.mode === 'dormant' ? 0.2 : Math.max(0.15, 1 - near / 20) })
    this.murmur -= dt
    if (this.murmur < 0 && this.intro < 0) {
      this.murmur = 9 + Math.random() * 17
      const a = Math.random() * 6.3, r = 5 + Math.random() * 10
      const sounds = ['drip', 'drip', 'groan', 'clang', 'wind', 'drip']
      play(sounds[Math.floor(Math.random() * sounds.length)], { x: cam.x + Math.cos(a) * r, z: cam.z + Math.sin(a) * r }, false)
    }
    for (const p of [...this.pings]) {
      p.life -= dt
      p.sprite.material.opacity = Math.min(1, p.life)
      if (p.life <= 0) {
        this.scene.remove(p.sprite)
        this.pings.splice(this.pings.indexOf(p), 1)
      }
    }
    for (const [room, left] of this.outages) left - dt > 0 ? this.outages.set(room, left - dt) : this.outages.delete(room)

    for (const g of [...this.ghosts]) {
      g.life -= dt
      g.tick?.(dt, g.life)
      const close = g.object.children.length > 0 && g.life < 3 && Math.hypot(g.object.position.x - cam.x, g.object.position.z - cam.z) < 2.6 && g.life > 0.9
      if (g.life <= 0 || close) {
        g.end?.()
        this.scene.remove(g.object)
        this.ghosts = this.ghosts.filter(o => o !== g)
      }
    }
    this.face = Math.max(0, this.face - dt)
    this.head.group.visible = this.face > 0
    if (this.face > 0) {
      this.head.animate(0.1, 0, false, true)
      this.head.group.rotation.set(0.1, Math.PI, 0)
      this.head.group.position.set((Math.random() - 0.5) * 0.03, -2.48, -0.5 - Math.min(0.3, this.face) * 0.5)
    }

    this.doorParts.forEach((d, i) => {
      const target = w.open[i] ? 1 : 0
      const was = this.doorSwing[i]
      this.doorSwing[i] = was + Math.sign(target - was) * Math.min(Math.abs(target - was), dt * (this.slow.has(i) ? 0.32 : 2.6))
      if (this.doorSwing[i] === target) this.slow.delete(i)
      const swing = this.doorSwing[i]
      d.pivot.rotation.y = (doors[i].vertical ? Math.PI / 2 : 0) + swing * swing * (3 - 2 * swing) * 1.5
    })
    this.fixtures.handles.forEach((h, i) => {
      const down = w.twin || w.levers[i] > t
      h.rotation.x += ((down ? Math.PI * 0.8 : 0) - h.rotation.x) * Math.min(1, dt * 8)
    })
    this.tank.glow.intensity = w.purge ? 22 + Math.sin(t * 9) * (flicker ? 14 : 2) : w.power ? 5 + Math.sin(t * 0.9) * 1.5 : 0
    this.tank.glow.color.setHex(w.purge ? 0xff4a30 : 0x58c79a)

    const power = w.power && this.dark <= 0
    const red = !w.power || w.exit
    const spots = this.lamps
      .map((l, i) => {
        const on = this.dark > 0 || (l.room >= 0 && this.outages.has(l.room)) ? 0 : power && !(w.exit && i % 2)
          ? (l.faulty && flicker ? (Math.sin(t * 3 + i * 7) + Math.sin(t * 13 + i) > -0.5 ? 1 : 0.12) : l.faulty ? 0.6 : 1)
          : red && i % 3 === 0 ? 0.55 : 0
        const crimson = !(power && !(w.exit && i % 2))
        const c = (l.mesh.material as THREE.MeshBasicMaterial).color
        c.setHex(crimson ? 0x7a1510 : 0xdfeee2).multiplyScalar(on ? 0.25 + on * 0.75 : 0.06)
        return { l, on, crimson, d: (l.x - cam.x) ** 2 + (l.z - cam.z) ** 2 }
      })
      .filter(o => o.on > 0).sort((a, b) => a.d - b.d)
    this.pool.forEach((p, i) => {
      const o = spots[i]
      if (!o) return void (p.intensity = 0)
      p.position.set(o.l.x, WALL_H - 0.35, o.l.z)
      p.color.setHex(o.crimson ? 0xff3322 : 0xd6ecd9)
      p.intensity = (o.crimson ? 9 : 19) * o.on * Math.max(0, 1 - Math.sqrt(o.d) / 24)
    })
    const lit = s.snap.players.find(p => p.id === me.id)!.light && me.status === 'ok' && !me.monster && me.hide < 0
    const low = me.battery < 18 && flicker ? (Math.sin(t * 17) + Math.sin(t * 7.3) > -0.6 ? 1 : 0.2) : 1
    const spooked = near < 7 && flicker && !me.monster && m.mode !== 'dormant' ? (Math.sin(t * 31) > -0.75 ? 1 : 0.25) : 1
    const beam = this.dark > 0 || this.intro >= 0 ? 0 : lit ? 58 * low * spooked : state.watching ? 38 : 0
    this.torch.intensity += (beam - this.torch.intensity) * Math.min(1, dt * 28)
    this.carry.visible = this.intro < 0 && !me.monster && me.status === 'ok' && me.hide < 0 || !!state.watching
    this.hand.visible = !state.watching
    const glare = (beam > 5 ? 0.55 : 0) + (spots[0] && !spots[0].crimson ? Math.max(0, 0.5 - Math.sqrt(spots[0].d) / 20) : 0)
    const wanted = me.monster ? 1.5 : 1.85 - glare
    this.exposure += (wanted - this.exposure) * Math.min(1, dt * (wanted < this.exposure ? 2.2 : 0.7))
    if (this.intro >= 0) {
      const sweep = (this.intro * 0.95) % 1
      this.pool[0].position.set(toWorld(18), WALL_H * (1.1 - sweep * 1.3), toWorld(31) - 0.5)
      this.pool[0].color.setHex(0xffc98a)
      this.pool[0].intensity = flicker ? Math.sin(sweep * Math.PI) ** 2 * 9 : 4
      this.pool[1].position.set(toWorld(18), WALL_H - 0.3, toWorld(32))
      this.pool[1].color.setHex(0xd6ecd9)
      this.pool[1].intensity = this.intro > INTRO - 0.7 ? 0 : 2.4
    }
    ambience({ hum: spots[0] && !spots[0].crimson ? Math.max(0, 1 - Math.sqrt(spots[0].d) / 9) : 0 })
    this.ambient.intensity = me.monster ? 2.4 : this.dark > 0 ? 0.1 : 0.8 + (w.power ? 0.35 : 0)
    this.scene.environmentIntensity = this.dark > 0 ? 0.01 : w.power ? 0.16 : 0.07
    this.ambient.color.setHex(me.monster ? 0xb05a50 : 0x7f9490)
    ;(this.scene.fog as THREE.FogExp2).density = me.monster ? 0.034 : 0.042
    this.dust.position.set(cam.x - 4.5 - ((cam.x + t * 0.05) % 1), cam.y - 4.5, cam.z - 4.5 - (cam.z % 1))
    this.dust.visible = this.torch.intensity > 5
  }

  private candidates(me: PlayerSnap, snap: Snap): Candidate[] {
    const w = this.world!, out: Candidate[] = []
    const add = (label: string, kind: string, x: number, y: number, z: number, id?: number | string, hold = false) => out.push({ label, kind, x, y, z, id, hold })
    doors.forEach((d, i) => {
      if (i === doors.length - 1 && (w.exit || me.monster)) return
      add(w.locked[i] ? 'Try the door' : w.open[i] ? 'Close door' : 'Open door', 'door', toWorld(d.x), 1.3, toWorld(d.y), i)
    })
    hides.forEach((h, i) => add(me.monster ? 'Tear it open' : h.kind === 'bed' ? 'Hide underneath' : 'Hide in the locker', 'hide', toWorld(h.x), h.kind === 'bed' ? 0.5 : 1.2, toWorld(h.y), i))
    if (me.monster) return out
    const names = { fuse: 'Take fuse', medkit: 'Take medical kit', battery: 'Take batteries', page: 'Read journal page' }
    for (const i of w.items) add(names[i.kind], 'item', i.x, i.y, i.z, i.id)
    const f = FIXTURES
    if (!w.power) add(me.inv.includes('fuse') ? 'Fit fuses' : 'Inspect generator', 'generator', f.generator.x, 0.95, f.generator.z)
    if (!w.breaker) {
      add('Use breaker panel', 'panel', f.breaker.x, 1.45, f.breaker.z, 'breaker')
      add('Read breaker schematic', 'schematic', f.schematic.x, 0.85, f.schematic.z + 0.2)
    }
    if (!w.safe) add('Turn the drawer dials', 'panel', f.safe.x, 1.35, f.safe.z, 'safe')
    if (!w.exit) add('Use lift keypad', 'panel', f.keypad.x, 1.4, f.keypad.z, 'keypad')
    if (!w.twin) f.levers.forEach((l, i) => add('Pull release lever', 'lever', l.x, 1.35, l.z, i))
    if (!w.purge) add('Purge console', 'purge', f.purge.x, 1, f.purge.z)
    for (const p of snap.players) if (p.id !== me.id && p.status === 'down') add(`Hold to revive ${p.name}`, 'revive', p.x, 0.4, p.z, p.id, true)
    return out
  }

  private hud(me: PlayerSnap, snap: Snap) {
    let prompt: Prompt | null = null
    if (me.status === 'ok' && me.hide >= 0) prompt = { label: 'Step out', kind: 'unhide' }
    else if (me.status === 'ok') {
      const dir = new THREE.Vector3()
      this.camera.getWorldDirection(dir)
      const c = this.camera.position
      let best = 0.55
      for (const o of this.candidates(me, snap)) {
        const flat = Math.hypot(o.x - this.pos.x, o.z - this.pos.z)
        if (flat > 2.35) continue
        const dx = o.x - c.x, dy = o.y - c.y, dz = o.z - c.z, d = Math.hypot(dx, dy, dz)
        const facing = (dx * dir.x + dy * dir.y + dz * dir.z) / d
        const priority = o.kind === 'item' ? 0.22 : o.kind === 'revive' ? 0.5 : o.kind === 'door' || o.kind === 'hide' ? 0 : 0.14
        const score = facing + priority - flat * 0.09
        if ((facing > 0.5 || (flat < 1.1 && facing > 0)) && score > best) {
          best = score
          prompt = { label: o.label, kind: o.kind, id: o.id, hold: o.hold }
        }
      }
    }
    const old = state.prompt
    if (old && prompt && old.kind === prompt.kind && old.id === prompt.id && old.label === prompt.label) prompt = old
    if (this.holding && prompt?.kind !== 'revive') this.release()
    let heard: number | null = null
    if (me.monster) {
      const loud = snap.players.filter(p => !p.monster && p.status === 'ok' && p.run && p.hide < 0)
        .map(p => ({ d: Math.hypot(p.x - this.pos.x, p.z - this.pos.z), a: Math.atan2(-(p.x - this.pos.x), -(p.z - this.pos.z)) }))
        .filter(p => p.d < 15).sort((a, b) => a.d - b.d)[0]
      if (loud) heard = Math.round((((this.yaw - loud.a) * 180) / Math.PI) / 5) * 5
    }
    const room = roomAt(this.pos.x, this.pos.z)
    set({ fps: Math.round(1000 / this.pace), me, team: snap.players, prompt, heard, stamina: Math.round(this.stamina * 50) / 50, time: Math.floor(snap.t), place: room >= 0 ? ROOM_NAMES[room] : this.pos.z > 30 * CELL ? 'Lift' : 'Corridor' })
  }

  get debug() { return { pos: this.pos, view: (yaw: number, pitch: number) => { this.yaw = yaw; this.pitch = pitch }, info: this.renderer.info.render } }
}

export const planSize = { w: GW, h: GH }
export { labelTexture }
