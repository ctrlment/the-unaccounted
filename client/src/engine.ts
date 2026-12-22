import * as THREE from 'three'
import {
  CELL, FIXTURES, GH, GW, ROOM_NAMES, ROOM_X, ROOM_Y, SYMBOL_SPOTS, WALL_H, circleFree, doorAt, doors, grid, hides, isFloor, roomAt, sight, slide, solidAt, toCell, toWorld
} from '../../shared/map'
import { CROUCH, GameEvent, HUNTER_SPEED, PlayerSnap, RUN, Snap, WALK, World } from '../../shared/types'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { Ground, ambience, hush, listen, occlude, play, step, unlock, vitals } from './audio'
import { MenuScene } from './menuScene'
import { Beacon, Lamp, SCREENS, SIGN_NAMES, doorSigns } from './facility'
import { Level, loadLevel } from './level'
import { light } from './lighting'
import { Materials, base, loadMaterials } from './materials'
import {
  Person, adopt, buildChair, buildDoor, buildFixtures, buildHand, buildItem, buildPalm, buildPanes, buildTank, newMannequin, newRemnant
} from './models'
import { Perf } from './perf'
import { Body, Pose, loadBody, loadMotion, rest } from './rig'
import { Mirror } from './mirror'
import { Post } from './post'
import { isSolo, leave, onEvent, send, snaps } from './net'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { lit } from './lighting'
import { Prompt, caption, load, set, state } from './store'
import { labelTexture, screenTexture, symbolTexture } from './textures'

const QUALITY = {
  low: { least: 0, ratio: 0.8, shine: 0, shadow: 0, dust: 0, post: 0, fine: 0, mirror: 0 },
  medium: { least: 0, ratio: 1.25, shine: 1, shadow: 768, dust: 90, post: 0, fine: 0, mirror: 0 },
  high: { least: 0, ratio: 1.6, shine: 1, shadow: 1536, dust: 160, post: 1, fine: 1, mirror: 0 },
  ultra: { least: 0, ratio: 2, shine: 1, shadow: 2048, dust: 260, post: 2, fine: 1, mirror: 0.5 },
  extreme: { least: 1.25, ratio: 2, shine: 1, shadow: 4096, dust: 260, post: 3, fine: 1, mirror: 0.75 }
}
const suggest = (device: string) => {
  if (/RTX (50[7-9]|40[89])\d/.test(device)) return 'extreme'
  return /RTX [2-9]\d{3}|RX (6[6-9]|7|9)\d{2,3}|Apple M[2-9]/.test(device) ? 'ultra' : null
}
export const INTRO = 11
const TICK = 1 / 120

const screenShape = new THREE.PlaneGeometry(0.56, 0.4)

interface Candidate extends Prompt { x: number; y: number; z: number }
interface Ghost { object: THREE.Object3D; life: number; tick?: (dt: number, life: number) => void; end?: () => void }

const lerpAngle = (a: number, b: number, t: number) => a + (((((b - a) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * t

export class Engine {
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(74, 1, 0.05, 70)
  private readonly menu: MenuScene
  private readonly ambient = new THREE.HemisphereLight(0x7f9490, 0x191611, 0.5)
  private readonly torch = new THREE.SpotLight(0xfff0d0, 0, 30, 0.7, 0.85, 1)
  private readonly accent = new THREE.PointLight(0xffc98a, 0, 12, 1.6)
  private readonly mate = new THREE.SpotLight(0xffeccb, 0, 13, 0.42, 0.75, 1.5)
  private readonly lamps: Lamp[]
  private readonly beacons: Beacon[]
  private readonly tubes: THREE.InstancedMesh
  private readonly globes: THREE.InstancedMesh
  private readonly doorSwing: number[] = doors.map(() => 0)
  private readonly doorMeshes: THREE.InstancedMesh[] = []
  private readonly doorLamps: THREE.InstancedMesh
  private readonly level: Level
  private readonly perf: Perf
  private readonly palm: THREE.Object3D
  private gesture = 1
  private readonly power = new Float32Array(20)
  private readonly phantoms: Body[] = []
  private steady = 0
  private shadowKey = ''
  private shadowSkip = 0
  private remainder = 0
  private bench: { t: number; frames: number[] } | null = null
  private readonly fixtures: ReturnType<typeof buildFixtures>
  private readonly tank: ReturnType<typeof buildTank>
  private readonly items = new Map<number, THREE.Object3D>()
  private readonly signs = new THREE.Group()
  private readonly people = new Map<string, { person: Person; reach: number }>()
  private readonly remnant: Body
  private readonly head: Body
  private readonly televisions: { material: THREE.MeshBasicMaterial; x: number; z: number }[] = []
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
  private frame = 0
  private stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 }
  private look = { id: -1, x: 0, y: 0 }
  private touchRun = false
  private holding = false
  private watch = 0
  private padHeld = 0
  private quality = ''
  private monsterAt = { x: 0, z: 0 }
  private readonly cleanup: (() => void)[] = []
  private readonly hand: THREE.Object3D
  private readonly carry = new THREE.Group()
  private readonly velocity = { x: 0, z: 0 }
  private readonly pings: { sprite: THREE.Sprite; life: number }[] = []
  private readonly outages = new Map<number, number>()
  private readonly slow = new Map<number, number>()
  private post: Post | null = null
  private mirror: Mirror | null = null
  private sinceCull = 9
  private lean = 0
  private exposure = 1.2
  private iris = 1
  private intro = -1
  private murmur = 12
  private pace = 16
  private settle = 0
  private adaptive = 1
  private hurtGlow = 0

  static async create(canvas: HTMLCanvasElement, progress: (k: number) => void) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    let done = 0
    const step = () => progress(Math.min(1, ++done / 28))
    try {
      const materials = await loadMaterials(renderer, step)
      adopt(materials)
      const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      const prop = async (name: string) => {
        try { return (await gltf.loadAsync(base(`props/${name}.glb`))).scene } catch { return null } finally { step() }
      }
      const [level, camera, cup] = await Promise.all([
        loadLevel(materials).then(l => (step(), l)), prop('AntiqueCamera'), prop('DiffuseTransmissionTeacup'),
        loadBody('remnant').then(step), loadBody('person'), loadBody('grip'), loadMotion(), loadBody('open').then(step)
      ])
      return new Engine(canvas, renderer, materials, level, camera, cup)
    } catch (error) {
      renderer.dispose()
      throw error
    }
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement, private readonly renderer: THREE.WebGLRenderer,
    materials: Materials, level: Level, tripod: THREE.Object3D | null, cup: THREE.Object3D | null
  ) {
    this.level = level
    this.lamps = level.lamps
    this.beacons = level.beacons
    this.perf = new Perf(renderer)
    const better = load('settings', null) === null && suggest(this.perf.device)
    if (better) set({ settings: { ...state.settings, quality: better } })
    this.menu = new MenuScene(materials)
    this.fixtures = buildFixtures()
    this.tank = buildTank()
    this.remnant = newRemnant()
    this.head = newRemnant()
    this.hand = buildHand()
    this.palm = buildPalm()
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    const s = this.scene
    s.background = new THREE.Color(0x030404)
    s.fog = new THREE.FogExp2(0x050707, 0.03)
    const pmrem = new THREE.PMREMGenerator(renderer)
    s.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    s.add(level.group, buildPanes(), this.fixtures.group, this.tank.group, this.signs, this.ambient, this.accent, this.mate, this.mate.target, this.remnant.group)
    this.torch.position.set(0.2, -0.17, -0.3)
    this.torch.target.position.set(0, 0.02, -7)
    this.torch.map = materials.torch
    this.hand.position.set(0.23, -0.2, -0.4)
    this.hand.scale.setScalar(0.8)
    this.palm.visible = false
    this.palm.scale.setScalar(0.85)
    this.carry.add(this.torch, this.torch.target, this.hand, this.palm)
    s.add(this.carry)
    this.torch.shadow.camera.near = 0.45
    this.torch.shadow.bias = -0.0009
    this.torch.shadow.normalBias = 0.022
    this.torch.shadow.radius = 2.4
    occlude((x, z) => !!this.world && !sight(this.pos.x, this.pos.z, x, z, this.world))
    this.head.group.visible = false
    this.camera.add(this.head.group)
    s.add(this.camera)

    const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1)
    this.tubes = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.019, 1.2, 3, 8).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial(), this.lamps.length * 2)
    this.lamps.forEach((l, i) => {
      turn.setFromEuler(new THREE.Euler(0, l.tilt ? 0.12 : 0, l.tilt))
      for (const k of [0, 1]) this.tubes.setMatrixAt(i * 2 + k, matrix.compose(new THREE.Vector3(l.x, l.y, l.z + (k ? 0.032 : -0.032)), turn, one))
    })
    this.globes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 14, 10).scale(0.95, 1.35, 0.8), new THREE.MeshBasicMaterial(), this.beacons.length)
    this.beacons.forEach((l, i) => this.globes.setMatrixAt(i, matrix.compose(new THREE.Vector3(l.x, l.y, l.z), turn.setFromEuler(new THREE.Euler(0, Math.atan2(l.nx, l.nz), 0)), one)))
    for (const m of [this.tubes, this.globes]) {
      m.frustumCulled = false
      for (let i = 0; i < m.count; i++) m.setColorAt(i, new THREE.Color(0))
      s.add(m)
    }

    const panel = buildDoor()
    panel.updateMatrixWorld(true)
    panel.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      const m = new THREE.InstancedMesh(o.geometry, o.material, doors.length)
      m.castShadow = m.receiveShadow = true
      this.doorMeshes.push(m)
    })
    this.doorMeshes.push(new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.46, 0.66).translate(0.7, 1.52, 0),
      new THREE.MeshStandardMaterial({ color: 0x8aa49a, transparent: true, opacity: 0.3, roughness: 0.08, side: THREE.DoubleSide, depthWrite: false }), doors.length))
    this.doorLamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.018, 10, 8).scale(1, 1, 2.4).translate(1.24, 1.27, 0), new THREE.MeshBasicMaterial(), doors.length)
    this.doorMeshes.push(this.doorLamps)
    for (const m of this.doorMeshes) {
      m.frustumCulled = false
      s.add(m)
    }

    const words = document.createElement('canvas')
    words.width = 512
    words.height = 1024
    const g = words.getContext('2d')!
    SIGN_NAMES.forEach((n, i) => {
      g.fillStyle = '#1b211d'
      g.fillRect(0, i * 96, 512, 96)
      g.strokeStyle = '#8d9282'
      g.lineWidth = 3
      g.strokeRect(9, i * 96 + 9, 494, 78)
      g.fillStyle = '#d8d4c0'
      g.font = '600 52px "Barlow Condensed", "Arial Narrow", sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(n, 256, i * 96 + 51, 460)
    })
    const print = new THREE.CanvasTexture(words)
    print.colorSpace = THREE.SRGBColorSpace
    print.anisotropy = 8
    const plates = doorSigns().map(d => {
      const plate = new THREE.PlaneGeometry(0.84, 0.158), uv = plate.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - ((d.text + 1 - uv.getY(i)) * 96) / 1024)
      return plate.rotateY(Math.atan2(d.nx, d.nz)).translate(d.x, 2.47, d.z)
    })
    s.add(new THREE.Mesh(mergeGeometries(plates), lit(new THREE.MeshStandardMaterial({ map: print, roughness: 0.55 }), 'probe')))

    for (const [cx, z, up] of SCREENS) {
      const material = new THREE.MeshBasicMaterial({ color: 0x070b0a })
      const mesh = new THREE.Mesh(screenShape, material)
      mesh.position.set(toWorld(cx), 2.2, z * CELL + up * 0.424)
      mesh.rotation.y = up > 0 ? 0 : Math.PI
      s.add(mesh)
      this.televisions.push({ material, x: toWorld(cx), z: z * CELL })
    }
    const settle = (o: THREE.Object3D, height: number, x: number, y: number, z: number, ry: number) => {
      const box = new THREE.Box3().setFromObject(o), size = box.getSize(new THREE.Vector3()), k = height / size.y
      const holder = new THREE.Group()
      o.position.sub(new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2))
      holder.add(o)
      holder.scale.setScalar(k)
      holder.position.set(x, y, z)
      holder.rotation.y = ry
      holder.traverse(c => {
        if (!(c instanceof THREE.Mesh)) return
        const old = c.material as THREE.MeshStandardMaterial
        c.material = lit(new THREE.MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, roughnessMap: old.roughnessMap, metalnessMap: old.metalnessMap, roughness: old.roughness, metalness: old.metalness, color: old.color }), 'probe')
        c.castShadow = c.receiveShadow = true
      })
      s.add(holder)
      this.antiques.push(holder)
      return holder
    }
    if (tripod) settle(tripod, 1.55, toWorld(20) + 0.1, 0, toWorld(2), Math.PI / 2)
    if (cup) {
      const hall = settle(cup, 0.075, toWorld(16) + 0.35, 1.053, toWorld(25) - 0.12, 0.8)
      for (const [x, y, z, r] of [[toWorld(17) + 0.4, 0.797, toWorld(3) - 0.2, 2.4], [toWorld(2) - 0.45, 0.797, toWorld(28) + 0.18, 4]]) {
        const other = hall.clone()
        other.position.set(x, y, z)
        other.rotation.y = r
        this.antiques.push(other)
        s.add(other)
      }
    }

    const dust = new THREE.BufferGeometry()
    const p = new Float32Array(260 * 3)
    for (let i = 0; i < p.length; i++) p[i] = Math.random() * 9
    dust.setAttribute('position', new THREE.BufferAttribute(p, 3))
    this.dust = new THREE.Points(dust, new THREE.PointsMaterial({ color: 0xd8d2b8, size: 0.011, transparent: true, opacity: 0.4 }))
    this.dust.frustumCulled = false
    s.add(this.dust)
    this.remnant.onStep = null
    this.bind()
    this.frame = requestAnimationFrame(this.loop)
  }

  private hangAll() {
    this.hung = true
    this.nearDoors.forEach((i, slot) => {
      const d = doors[i], k = this.doorSwing[i], angle = (d.vertical ? Math.PI / 2 : 0) + k * k * (3 - 2 * k) * 1.5
      const m = this.hinge.makeRotationY(angle).setPosition(toWorld(d.x) - (d.vertical ? 0 : 0.7), 0, toWorld(d.y) + (d.vertical ? 0.7 : 0))
      for (const mesh of this.doorMeshes) mesh.setMatrixAt(slot, m)
      this.doorLamps.setColorAt(slot, this.tint.setHex(this.doorTint[i] ?? 0x2c7a4c))
    })
    for (const mesh of this.doorMeshes) {
      mesh.count = this.nearDoors.length
      mesh.instanceMatrix.needsUpdate = true
    }
    if (this.doorLamps.instanceColor) this.doorLamps.instanceColor.needsUpdate = true
  }
  private readonly hinge = new THREE.Matrix4()

  private phantom() {
    const b = this.phantoms.pop() ?? newRemnant()
    b.reset()
    return b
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
      if (e.code === 'F3') {
        e.preventDefault()
        set({ settings: { ...state.settings, stats: !state.settings.stats } })
        return
      }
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
    play('torch')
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
    this.gesture = 0
    if (p.kind === 'panel') return set({ panel: { kind: p.id as 'breaker' | 'safe' | 'keypad' } })
    this.gesture = 0
    if (p.hold) this.holding = true
    send('act', { kind: p.kind, id: p.id })
  }
  release() {
    if (!this.holding) return
    this.holding = false
    send('act', { kind: 'revive-stop' })
  }

  private event(e: GameEvent) {
    if (e.type === 'document') play('paper')
    if (e.type === 'fix') {
      this.pos.x = e.x
      this.pos.z = e.z
    } else if (e.type === 'sfx') {
      const near = Math.hypot(e.x - this.pos.x, e.z - this.pos.z) < 14
      play(e.kind, { x: e.x, z: e.z }, near)
      if (e.kind === 'tread' && near) this.shake = Math.max(this.shake, 0.012)
      if (e.kind === 'open' || e.kind === 'close' || e.kind === 'lever' || e.kind === 'pickup') for (const o of this.people.values()) {
        if (Math.hypot(o.person.group.position.x - e.x, o.person.group.position.z - e.z) < 1.9) o.reach = 1
      }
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
        const r = this.phantom()
        this.haunt(r.group, e.x, e.z, 2.6, dt => r.update(dt, e.x, e.z, { ...rest, yaw: Math.atan2(e.x - this.pos.x, e.z - this.pos.z), watch: true }), () => { this.phantoms.push(r); this.dark = 0.35; play('whisper', at) })
        break
      }
      case 'crossing': {
        const r = this.phantom()
        const sx = Math.cos(this.yaw), sz = -Math.sin(this.yaw), yaw = this.yaw - Math.PI / 2
        let x = e.x - sx * 1.8, z = e.z - sz * 1.8
        this.haunt(r.group, x, z, 0.85, dt => {
          x += sx * dt * 4.4
          z += sz * dt * 4.4
          r.update(dt, x, z, { ...rest, yaw, chase: true })
        }, () => this.phantoms.push(r))
        play('tread', at)
        break
      }
      case 'glimpse': {
        const r = this.phantom()
        let caught = 0
        this.haunt(r.group, e.x, e.z, 9, dt => {
          const dx = e.x - this.pos.x, dz = e.z - this.pos.z, d = Math.hypot(dx, dz) || 1
          r.update(dt, e.x, e.z, { ...rest, yaw: Math.atan2(dx, dz), watch: true })
          if ((-Math.sin(this.yaw) * dx - Math.cos(this.yaw) * dz) / d > 0.86) caught += dt
          if (caught > 0.07) this.ghosts.find(g => g.object === r.group)!.life = 0
        }, () => {
          this.phantoms.push(r)
          if (caught) play('whisper', at)
        })
        break
      }
      case 'double': {
        const p = new Person(state.team.find(t => t.name === e.name)?.color ?? 0xa9a08a, e.name)
        const yaw = Math.atan2(this.pos.x - e.x, this.pos.z - e.z)
        this.haunt(p.group, e.x, e.z, 2.8, dt => p.update(dt, e.x, e.z, { ...rest, yaw, torch: true }, true), () => { p.dispose(); this.dark = 0.3; play('whisper', at) })
        break
      }
      case 'mannequin': {
        const m = newMannequin()
        let seen = 0
        this.haunt(m.group, e.x, e.z, 45, (dt, life) => {
          const dx = e.x - this.pos.x, dz = e.z - this.pos.z, d = Math.hypot(dx, dz)
          const facing = (-Math.sin(this.yaw) * dx - Math.cos(this.yaw) * dz) / (d || 1)
          if (facing > 0.6 && d < 10) {
            if (!seen) play('sting')
            seen += dt
          } else m.update(dt, e.x, e.z, { ...rest, yaw: Math.atan2(dx, dz), target: this.camera.position })
          if ((seen > 1.6 && facing < 0.2) || life < 0.1 || d > 14) this.ghosts.find(g => g.object === m.group)!.life = 0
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
      case 'breath': play('breathing', at); break
      case 'lull':
        hush(7)
        setTimeout(() => state.screen === 'game' && play('knock', { x: this.pos.x + Math.sin(this.yaw) * 1.2, z: this.pos.z + Math.cos(this.yaw) * 1.2 }), 7600)
        break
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
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.4), lit(new THREE.MeshStandardMaterial({ map: symbolTexture(s.symbol, s.tally), transparent: true, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -4 }), 'probe'))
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
    doors.forEach((_, i) => { this.doorTint[i] = w.locked[i] ? 0xd0221a : 0x2c7a4c })
    this.hung = false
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
    const raw = now - this.prev
    const dt = Math.min(0.1, raw / 1000 || 0.016)
    this.prev = now
    this.perf.frame(Math.min(500, raw))
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, q = QUALITY[state.settings.quality]
    this.pace += (Math.min(200, raw) - this.pace) * 0.04
    this.settle += dt
    if (state.screen === 'game' && this.settle > 2.5 && !this.bench) {
      const slow = this.pace > 21, quick = this.pace < 15
      if ((slow && this.adaptive > 0.6) || (quick && this.adaptive < 1)) {
        this.adaptive = Math.max(0.6, Math.min(1, this.adaptive + (slow ? -0.1 : 0.05)))
        this.settle = 0
      }
    }
    const ratio = Math.min(Math.max(devicePixelRatio, q.least), q.ratio) * state.settings.scale * this.adaptive
    const key = `${w}x${h}${state.settings.quality}${ratio}`
    if (this.quality !== key) {
      const preset = !this.quality.includes(state.settings.quality)
      this.quality = key
      this.renderer.setPixelRatio(ratio)
      this.renderer.setSize(w, h, false)
      if (preset) {
        this.renderer.shadowMap.enabled = this.torch.castShadow = q.shadow > 0
        if (q.shadow) this.torch.shadow.mapSize.set(q.shadow, q.shadow)
        this.torch.shadow.map?.dispose()
        this.torch.shadow.map = null
        light.uShine.value = q.shine
        this.mate.visible = q.shine > 0
        this.post?.dispose()
        this.post = q.post ? new Post(this.renderer, this.scene, this.camera, q.post, this.torch) : null
        light.uFine.value = q.fine
        this.mirror?.dispose()
        this.mirror = q.mirror ? new Mirror() : null
        this.mate.castShadow = q.post > 2
        this.mate.shadow.mapSize.set(1024, 1024)
        this.dust.geometry.setDrawRange(0, q.dust)
        this.shadowKey = ''
      }
      this.post?.size(w, h, ratio)
      this.mirror?.size(w * ratio * q.mirror, h * ratio * q.mirror)
    }
    const started = performance.now()
    this.submitted = 0
    this.perf.begin()
    if (state.screen !== 'game') {
      this.spawned = false
      ambience({ rain: 1, tension: 0, chase: 0, inside: 0, hum: 0 })
      if (document.pointerLockElement) document.exitPointerLock()
      this.menu.update(dt, w / h)
      this.renderer.toneMappingExposure = 1.25
      this.present(this.menu.scene, this.menu.camera, 0.15)
    } else this.play(dt, w / h)
    this.perf.end(performance.now() - started - this.submitted, this.submitted)
    if (this.bench) this.score(raw)
    this.steady += dt
    if (state.settings.stats && this.steady > 0.3) {
      this.steady = 0
      set({ stats: this.perf.stats() })
    }
  }
  private submitted = 0

  startBench() {
    this.skip()
    this.adaptive = 1
    this.bench = { t: -2.5, frames: [] }
    set({ benching: true, bench: null })
  }

  private route(t: number) {
    const stops = [[18.5, 28.5, 0], [18.5, 21, 0.6], [12, 21, 1.4], [12, 26.5, 1.57], [5, 26, 1.2], [12, 26, -0.4], [12, 10.4, 0], [18, 10.2, -0.5], [18.5, 5, 0.3], [25, 10.2, -1.57], [28.5, 5, -0.9], [25, 18, 2.6], [25, 21, 3.4], [28, 27, -1.2], [25, 21.2, 1.57], [18.5, 21.2, 3.14], [18.5, 27.5, 3.14]]
    const k = Math.min(stops.length - 1.001, Math.max(0, t / 24 * (stops.length - 1))), i = Math.floor(k), f = k - i, e = f * f * (3 - 2 * f)
    const a = stops[i], b = stops[i + 1]
    return { x: (a[0] + (b[0] - a[0]) * f) * CELL, z: (a[1] + (b[1] - a[1]) * f) * CELL, yaw: lerpAngle(a[2], b[2], e) }
  }

  private score(ms: number) {
    const b = this.bench!
    b.t += ms / 1000
    if (b.t > 0) b.frames.push(ms)
    if (b.t < 24) return
    this.bench = null
    setTimeout(() => { leave(); set({ screen: 'settings' }) })
    const list = b.frames.sort((p, q) => q - p), n = list.length, mean = list.reduce((p, q) => p + q, 0) / n
    const tail = list.slice(0, Math.max(1, Math.ceil(n * 0.01)))
    const s = this.perf.stats(), median = list[n >> 1]
    set({
      benching: false,
      bench: { average: 1000 / mean, low: 1000 / (tail.reduce((p, q) => p + q, 0) / tail.length), frame: mean, gpu: s.gpu, calls: s.calls, triangles: s.triangles, width: s.width, height: s.height, device: s.device, quality: state.settings.quality, capped: list.filter(v => Math.abs(v - median) < 0.6).length > n * 0.9 }
    })
  }

  private present(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dread: number) {
    const t = performance.now()
    if (this.mirror && scene === this.scene) this.mirror.render(this.renderer, scene, camera, [this.hand, this.palm, this.dust, this.head.group])
    else light.uMirrorOn.value = 0
    if (this.post) this.post.render(scene, camera, t / 1000, dread, this.hurtGlow)
    else this.renderer.render(scene, camera)
    this.submitted += performance.now() - t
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
    const moved = this.intro < 0 && !this.bench && me.status === 'ok' && me.hide < 0 ? this.control(dt, me, s.snap.t) : this.control(0, me, 0)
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
    for (const p of this.people.values()) {
      this.scene.remove(p.person.group)
      p.person.dispose()
    }
    this.people.clear()
    ambience({ rain: 0 })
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
    const grip = 1 - Math.exp(-TICK * (go ? 9 : 12))
    this.remainder = Math.min(0.12, this.remainder + dt)
    while (this.remainder >= TICK) {
      this.remainder -= TICK
      this.velocity.x += ((x * c + y * n) * go - this.velocity.x) * grip
      this.velocity.z += ((y * c - x * n) * go - this.velocity.z) * grip
      if (Math.hypot(this.velocity.x, this.velocity.z) > 0.03) slide(this.pos, this.velocity.x * TICK, this.velocity.z * TICK, 0.28, this.world!)
    }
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

  private survey(x: number, z: number) {
    const seen = this.seenCells.fill(0)
    for (const [ox, oz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
      const sx = x + ox, sz = z + oz
      if (grid[toCell(sz)]?.[toCell(sx)] === '#') continue
      for (let k = 0; k < 160; k++) {
        const a = (k / 160) * Math.PI * 2, dx = Math.cos(a) * 0.4, dz = Math.sin(a) * 0.4
        for (let px = sx, pz = sz, i = 0; i < 110; i++, px += dx, pz += dz) {
          const cx = toCell(px), cy = toCell(pz)
          if (cx < 0 || cy < 0 || cx >= GW || cy >= GH) break
          const c = cy * GW + cx
          seen[c] = 1
          if (grid[cy][cx] === '#') break
          const door = doorAt.get(c)
          if (door !== undefined && this.doorSwing[door] <= 0) break
        }
      }
    }
  }

  private cull(x: number, z: number) {
    const key = `${Math.round(x * 3)},${Math.round(z * 3)},${this.doorSwing.map(v => v > 0 ? 1 : 0).join('')}`
    const fresh = key !== this.cullKey
    if (fresh) {
      this.cullKey = key
      this.survey(x, z)
      const seen = this.seenCells, here = roomAt(x, z)
      const within = (x0: number, y0: number, x1: number, y1: number) => {
        for (let y = Math.max(0, y0); y <= Math.min(GH - 1, y1); y++) for (let q = Math.max(0, x0); q <= Math.min(GW - 1, x1); q++) if (seen[y * GW + q]) return true
        return false
      }
      this.shownRooms = ROOM_NAMES.map((_, r) => {
        if (r === here) return true
        const cx = toWorld(ROOM_X[r % 3] + 4), cz = toWorld(ROOM_Y[(r / 3) | 0] + 3)
        if (Math.hypot(Math.max(0, Math.abs(cx - x) - 7.2), Math.max(0, Math.abs(cz - z) - 5.6)) < 3) return true
        return within(ROOM_X[r % 3], ROOM_Y[(r / 3) | 0], ROOM_X[r % 3] + 8, ROOM_Y[(r / 3) | 0] + 6)
      })
      for (const o of this.level.rooms) {
        const r = o.userData.room as number, q = o.geometry.boundingBox!
        o.visible = r >= 0 ? this.shownRooms[r] : within(toCell(q.min.x - 0.1), toCell(q.min.z - 0.1), toCell(q.max.x + 0.1), toCell(q.max.z + 0.1))
      }
      this.tank.group.visible = this.shownRooms[4]
      this.nearDoors = doors.map((_, i) => i).filter(i => {
        const d = doors[i]
        return seen[d.y * GW + d.x] || Math.hypot(toWorld(d.x) - x, toWorld(d.y) - z) < 3
      })
      this.hung = false
    }
    if (!this.hung) this.hangAll()
    for (const o of this.items.values()) {
      const r = roomAt(o.position.x, o.position.z)
      o.visible = r < 0 ? this.seenCells[toCell(o.position.z) * GW + toCell(o.position.x)] > 0 : this.shownRooms[r]
    }
    for (const o of this.antiques) o.visible = this.shownRooms[roomAt(o.position.x, o.position.z)] && Math.hypot(o.position.x - x, o.position.z - z) < 11
  }
  private readonly antiques: THREE.Object3D[] = []
  private readonly seenCells = new Uint8Array(GW * GH)
  private shownRooms: boolean[] = []
  private nearDoors: number[] = []
  private cullKey = ''
  private hung = false
  private readonly doorTint: number[] = []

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
    if (this.bench) {
      const r = this.route(this.bench.t)
      Object.assign(this.pos, { x: r.x, z: r.z })
      cam.position.set(r.x, 1.62, r.z)
      cam.rotation.set(-0.02, r.yaw, 0, 'YXZ')
      this.carry.position.copy(cam.position)
      this.carry.quaternion.copy(cam.quaternion)
      return
    }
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
    const w = this.world!, cam = this.camera.position, t = s.snap.t, flicker = state.settings.flashes, clock = performance.now() / 1000
    this.dark = Math.max(0, this.dark - dt)
    this.sinceCull += dt
    if (this.sinceCull > 0.15) {
      this.sinceCull = 0
      this.cull(cam.x, cam.z)
    }
    const m = s.snap.monster, chasing = m.mode === 'chasing', awake = m.mode !== 'dormant'
    const seen = new Set<string>()
    let nearest: THREE.Vector3 | null = null, nearestAt = 9
    for (const p of s.snap.players) {
      if (p.monster || p.status === 'dead' || p.status === 'out') continue
      const at = p.id === me.id ? { ...p, x: this.pos.x, z: this.pos.z } : s.at(p.id)!
      const d = Math.hypot(at.x - s.mx, at.z - s.mz)
      if (d < nearestAt && p.hide < 0) {
        nearestAt = d
        nearest = this.gaze.set(at.x, 1.5, at.z)
      }
      if (p.id === me.id) continue
      seen.add(p.id)
      let o = this.people.get(p.id)
      if (!o) {
        const person = new Person(p.color, p.name)
        o = { person, reach: 0 }
        const id = p.id
        person.body.onStep = (x, z) => {
          const now = snaps[snaps.length - 1]?.snap.players.find(q => q.id === id)
          if (now && !now.crouch && now.status === 'ok') step({ x, z }, now.run, this.ground(x, z))
        }
        this.people.set(p.id, o)
        this.scene.add(person.group)
      }
      o.reach = Math.max(0, o.reach - dt * 1.6)
      o.person.group.visible = p.hide < 0 && state.watching !== p.name && p.online
      if (o.person.group.visible) o.person.update(dt, at.x, at.z, { ...rest, yaw: at.yaw, crouch: at.crouch, down: p.status === 'down', torch: true, pitch: at.pitch, reach: Math.min(1, o.reach * 2) }, p.light)
    }
    let lead = 144, glow = 0
    for (const p of s.snap.players) {
      const o = this.people.get(p.id)
      if (!o || !o.person.group.visible || !p.light || p.status !== 'ok') continue
      const at = s.at(p.id)!, d = (at.x - this.pos.x) ** 2 + (at.z - this.pos.z) ** 2
      if (d >= lead) continue
      lead = d
      glow = 34
      const fx = -Math.sin(at.yaw), fz = -Math.cos(at.yaw), y = at.crouch ? 0.9 : 1.2
      this.mate.position.set(at.x + fx * 0.62 - fz * -0.17, y, at.z + fz * 0.62 - fx * 0.17)
      this.mate.target.position.set(at.x + fx * 6, y + Math.tan(at.pitch) * 6, at.z + fz * 6)
    }
    this.mate.intensity += (glow - this.mate.intensity) * (1 - Math.exp(-dt * 14))
    for (const [id, o] of this.people) if (!seen.has(id)) {
      this.scene.remove(o.person.group)
      o.person.dispose()
      this.people.delete(id)
    }
    this.monsterAt.x = s.mx
    this.monsterAt.z = s.mz
    this.remnant.group.visible = !me.monster && awake
    if (this.remnant.group.visible) this.remnant.update(dt, s.mx, s.mz, {
      ...rest, yaw: s.myaw, chase: chasing || (m.mode === 'possessed' && Math.hypot(s.mx - cam.x, s.mz - cam.z) < 6), watch: m.mode === 'observing', listen: m.mode === 'listening', search: m.mode === 'searching',
      target: chasing || m.mode === 'observing' ? nearest : null
    })
    const near = Math.hypot(s.mx - cam.x, s.mz - cam.z)
    const threat = me.monster || !awake ? 0 : Math.max(0, 1 - near / 18)
    if (!me.monster && me.status === 'ok') vitals(dt, 1 - this.stamina, threat, awake ? near : 99)
    const inRoom = roomAt(cam.x, cam.z)
    ambience({ chase: chasing && near < 18 ? 1 : 0, tension: Math.min(1, threat + (w.exit ? 0.35 : 0) + (me.hp < 50 ? 0.15 : 0)), inside: this.intro < 0 ? 1 : 0, corridor: inRoom < 0 ? 1 : inRoom === 4 || inRoom === 7 ? 0.5 : 0 })
    this.murmur -= dt
    if (this.murmur < 0 && this.intro < 0) {
      this.murmur = 9 - Math.log(1 - Math.random()) * 11
      const a = Math.random() * 6.3, r = 5 + Math.random() * 10
      const sounds = ['groan', 'clang', 'wind', 'scrape', 'drip']
      play(sounds[Math.floor(Math.random() * sounds.length)], { x: cam.x + Math.cos(a) * r, z: cam.z + Math.sin(a) * r }, false)
    }
    for (const p of [...this.pings]) {
      p.life -= dt
      p.sprite.material.opacity = Math.min(1, p.life)
      if (p.life <= 0) {
        this.scene.remove(p.sprite)
        p.sprite.material.map?.dispose()
        p.sprite.material.dispose()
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
      this.head.update(dt, 0, 0, { ...rest, watch: true })
      this.head.group.rotation.set(0.32, Math.PI, 0)
      this.head.group.position.set((Math.random() - 0.5) * 0.03, -2.12, -1.12 - Math.min(0.3, this.face) * 0.5)
    }

    doors.forEach((_, i) => {
      const target = w.open[i] ? 1 : 0, was = this.doorSwing[i]
      if (was === target) return void this.slow.delete(i)
      this.doorSwing[i] = was + Math.sign(target - was) * Math.min(Math.abs(target - was), dt * (this.slow.has(i) ? 0.32 : 2.6))
      this.hung = false
      this.shadowKey = ''
    })
    this.fixtures.handles.forEach((h, i) => {
      const down = w.twin || w.levers[i] > t
      h.rotation.x += ((down ? Math.PI * 0.8 : 0) - h.rotation.x) * (1 - Math.exp(-dt * 8))
    })

    const live = w.power && this.dark <= 0, half = w.exit ? 0.5 : 1
    const target = this.goalPower.fill(0), weight = this.lampWeight.fill(0)
    this.lamps.forEach((l, i) => {
      const r = l.room < 0 ? 9 : l.room
      const out = !live || this.outages.has(l.room) || (w.exit && i % 2 === 1)
      const wave = l.faulty ? (flicker ? (Math.sin(clock * 3 + i * 7) + Math.sin(clock * 13.7 + i) > -0.55 ? 1 : 0.12) : 0.7) : 1
      const on = out ? 0 : wave
      weight[r]++
      target[r] += on
      this.tint.setRGB(0.95, 1, 0.9).multiplyScalar(on ? 0.4 + on * 2.2 : 0.045)
      this.tubes.setColorAt(i * 2, this.tint)
      this.tubes.setColorAt(i * 2 + 1, this.tint)
    })
    this.tubes.instanceColor!.needsUpdate = true
    const alarm = this.dark > 0 ? 0 : !w.power ? 1 : w.exit ? (flicker ? 0.55 + 0.45 * Math.sin(clock * 4.2) : 0.8) : 0
    this.beacons.forEach((_, i) => this.globes.setColorAt(i, this.tint.setRGB(1, 0.09, 0.05).multiplyScalar(0.06 + alarm * 2.4)))
    this.globes.instanceColor!.needsUpdate = true
    for (let r = 0; r < 10; r++) {
      const goal = weight[r] ? (target[r] / weight[r]) * (half === 0.5 ? 1 : 1) : 0
      this.power[r] += (goal - this.power[r]) * (1 - Math.exp(-dt * (goal < this.power[r] ? 26 : 16)))
      this.power[10 + r] += (alarm - this.power[10 + r]) * (1 - Math.exp(-dt * 14))
    }
    light.uRooms.value.set(this.power)
    const eye = me.monster ? 1.35 : 1
    light.uWhite.value.setRGB(1, 1, 1).multiplyScalar(36 * eye)
    light.uRed.value.setRGB(1, 0.13, 0.08).multiplyScalar(24 * eye)
    const close = this.lamps.map((l, i) => ({ l, i, d: (l.x - cam.x) ** 2 + (l.z - cam.z) ** 2 })).sort((a, b) => a.d - b.d)
    light.uLamps.value.forEach((v, i) => v.set(close[i].l.x, close[i].l.y, close[i].l.z, 0.5))

    if (this.intro >= 0) {
      const sweep = (this.intro * 0.95) % 1
      this.accent.position.set(toWorld(18), WALL_H * (1.1 - sweep * 1.3), toWorld(31) - 0.5)
      this.accent.color.setHex(0xffc98a)
      this.accent.intensity = flicker ? Math.sin(sweep * Math.PI) ** 2 * 9 : 4
      light.uRooms.value[9] = this.intro > INTRO - 0.7 ? 0 : 0.55
      light.uRooms.value[19] = 0
    } else {
      this.accent.position.set(this.tank.x, 1.7, this.tank.z)
      this.accent.color.setHex(w.purge ? 0xff4a30 : 0x58c79a)
      this.accent.intensity = !this.tank.group.visible ? 0 : w.purge ? 20 + Math.sin(clock * 9) * (flicker ? 12 : 2) : live ? 7 + Math.sin(clock * 0.9) * 1.5 : 0
    }
    const lantern: boolean = !!this.bench || (me.light && me.status === 'ok' && !me.monster && me.hide < 0)
    const low = me.battery < 18 && flicker ? (Math.sin(clock * 17) + Math.sin(clock * 7.3) > -0.6 ? 1 : 0.2) : 1
    const spooked = near < 7 && flicker && !me.monster && awake ? (Math.sin(clock * 31) > -0.75 ? 1 : 0.25) : 1
    this.camera.getWorldDirection(this.gaze)
    let hit = 9
    for (let d = 0.6; d < 9; d += 0.3) {
      const x = cam.x + this.gaze.x * d, z = cam.z + this.gaze.z * d, y = cam.y + this.gaze.y * d
      if (y < 0 || y > WALL_H || solidAt(toCell(x), toCell(z), w)) { hit = d; break }
    }
    const inView = (x: number, z: number) => {
      const dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz)
      if (d < hit && dx * this.gaze.x + dz * this.gaze.z > d * 0.93) hit = d
    }
    if (this.remnant.group.visible) inView(this.monsterAt.x, this.monsterAt.z)
    for (const o of this.people.values()) if (o.person.group.visible) inView(o.person.group.position.x, o.person.group.position.z)
    const iris = THREE.MathUtils.clamp(0.16 + hit / 6.5, 0.24, 1)
    this.iris += (iris - this.iris) * (1 - Math.exp(-dt * 5))
    const beam = this.dark > 0 || this.intro >= 0 ? 0 : lantern ? 46 * low * spooked * this.iris : state.watching ? 38 : 0
    this.torch.intensity += (beam - this.torch.intensity) * (1 - Math.exp(-dt * 28))
    this.torch.visible = this.torch.intensity > 0.05
    this.carry.visible = !!this.bench || (this.intro < 0 && !me.monster && me.status === 'ok' && me.hide < 0) || !!state.watching
    this.hand.visible = !state.watching
    light.uBounce.value.setRGB(1, 0.9, 0.72).multiplyScalar(this.torch.intensity / 46 / this.iris * 1.5)
    this.gesture = Math.min(1, this.gesture + dt * 2.3)
    this.palm.visible = this.gesture < 1 && this.hand.visible
    if (this.palm.visible) {
      const g = Math.sin(this.gesture ** 0.75 * Math.PI)
      this.palm.position.set(-0.34 + g * 0.27, -0.42 + g * 0.3, -0.3 - g * 0.2)
      this.palm.rotation.set(0.5 - g * 0.25, -0.35 + g * 0.2, 0.5 - g * 0.3)
    }
    this.shade(m, me)
    const lamp = this.power[inRoom < 0 ? 9 : inRoom]
    const wanted = me.monster ? 1.5 : 1.7 - (beam > 5 ? 0.4 : 0) - lamp * 0.42
    this.exposure += (wanted - this.exposure) * (1 - Math.exp(-dt * (wanted < this.exposure ? 2.2 : 0.7)))
    ambience({ hum: lamp })
    this.ambient.intensity = me.monster ? 1.6 : this.dark > 0 ? 0.06 : 0.42
    this.ambient.color.setHex(me.monster ? 0xb05a50 : 0x7f9490)
    this.scene.environmentIntensity = this.dark > 0 ? 0.01 : 0.03 + lamp * 0.13
    ;(this.scene.fog as THREE.FogExp2).density = me.monster ? 0.024 : 0.028
    this.dust.position.set(cam.x - 4.5 - ((cam.x + clock * 0.05) % 1), cam.y - 4.5, cam.z - 4.5 - (cam.z % 1))
    this.dust.visible = this.torch.intensity > 5
  }
  private readonly gaze = new THREE.Vector3()
  private readonly tint = new THREE.Color()
  private readonly goalPower = new Float32Array(10)
  private readonly lampWeight = new Float32Array(10)

  private shade(m: Snap['monster'], me: PlayerSnap) {
    if (!this.renderer.shadowMap.enabled || !this.torch.visible) return
    const q = this.carry.quaternion, p = this.carry.position, r = (v: number) => Math.round(v * 400)
    const moving = this.ghosts.length > 0 || (!me.monster && m.mode !== 'dormant' && Math.hypot(m.x - p.x, m.z - p.z) < 16)
      || [...this.people.values()].some(o => Math.hypot(o.person.group.position.x - p.x, o.person.group.position.z - p.z) < 14)
    const key = `${r(q.x)},${r(q.y)},${r(q.z)},${r(p.x)},${r(p.y)},${r(p.z)}`
    if (!moving && key === this.shadowKey) return
    if (state.settings.quality === 'medium' && ++this.shadowSkip % 2 && this.shadowKey) return
    this.shadowKey = key
    this.renderer.shadowMap.needsUpdate = true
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
        const back = Math.max(0, 1 - 0.95 / (flat || 1))
        if (flat > 1 && !sight(this.pos.x, this.pos.z, this.pos.x + (o.x - this.pos.x) * back, this.pos.z + (o.z - this.pos.z) * back, this.world!)) continue
        const dx = o.x - c.x, dy = o.y - c.y, dz = o.z - c.z, d = Math.hypot(dx, dy, dz)
        const facing = (dx * dir.x + dy * dir.y + dz * dir.z) / d
        const priority = o.kind === 'item' ? 0.22 : o.kind === 'revive' ? 0.5 : o.kind === 'door' || o.kind === 'hide' ? 0 : 0.14
        const kept = state.prompt?.kind === o.kind && state.prompt.id === o.id ? 0.06 : 0
        const score = facing + priority + kept - flat * 0.09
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
    set({ me, team: snap.players, prompt, heard, stamina: Math.round(this.stamina * 50) / 50, time: Math.floor(snap.t), place: room >= 0 ? ROOM_NAMES[room] : this.pos.z > 30 * CELL ? 'Lift' : 'Corridor' })
  }

  get debug() { return { stats: () => this.perf.stats(), pos: this.pos, view: (yaw: number, pitch: number) => { this.yaw = yaw; this.pitch = pitch }, info: this.renderer.info.render } }
}

export const planSize = { w: GW, h: GH }
export { labelTexture }
