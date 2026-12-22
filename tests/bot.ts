import { EXIT_DOOR, FIXTURES, ROOM, WallSpot, doorAt, doors, findPath, GW, toCell, toWorld, isFloor } from '../shared/map'
import { ActMsg, ItemKind, MoveMsg, PlayerSnap, World } from '../shared/types'

export interface Answers { breaker: boolean[]; symbols: number[]; code: number[] }
export interface BotView { me: PlayerSnap; world: World; time: number; team?: PlayerSnap[] }

export class Bot {
  x = 0
  z = 0
  private ready = false
  private wait = 0
  constructor(
    private readonly send: { move: (m: MoveMsg) => void; act: (a: ActMsg) => void },
    private readonly answers: Answers,
    private readonly speed = 4.2,
    private readonly lever: number | null = null,
    private readonly helper = false,
    private readonly patience = 0.4
  ) {}

  fix(x: number, z: number) {
    this.x = x
    this.z = z
  }

  step(dt: number, view: BotView) {
    const { me, world } = view
    if (!this.ready) {
      this.fix(me.x, me.z)
      this.ready = true
    }
    if (me.status !== 'ok') return this.fix(me.x, me.z)
    this.wait -= dt
    const fallen = view.team?.find(p => p.id !== me.id && p.status === 'down')
    if (fallen) {
      if (Math.hypot(fallen.x - this.x, fallen.z - this.z) > 1.7) return this.walk(dt, fallen.x, fallen.z, world)
      if (this.wait <= 0) {
        this.wait = this.patience
        this.send.act({ kind: 'revive', id: fallen.id })
      }
      return
    }
    const heal = me.hp < 60 ? me.inv.indexOf('medkit') : -1
    if (heal >= 0 && this.wait <= 0) {
      this.wait = this.patience
      return this.send.act({ kind: 'consume', id: heal })
    }
    const goal = this.goal(view)
    if (!goal) return
    if (Math.hypot(goal.x - this.x, goal.z - this.z) < 1.9 && goal.act && this.wait <= 0) {
      this.wait = this.patience
      return this.send.act(goal.act)
    }
    this.walk(dt, goal.x, goal.z, world)
  }

  private spot(s: WallSpot, act: ActMsg) { return { x: s.x + s.nx * 0.8, z: s.z + s.nz * 0.8, act } }

  private goal({ me, world: w }: BotView): { x: number; z: number; act?: ActMsg } | null {
    const nearest = (kind: ItemKind) => w.items.filter(i => i.kind === kind && this.reach(i, w))
      .sort((a, b) => Math.hypot(a.x - this.x, a.z - this.z) - Math.hypot(b.x - this.x, b.z - this.z))[0]
    const take = (i?: { id: number; x: number; z: number }) => i && { x: i.x, z: i.z, act: { kind: 'item', id: i.id } }
    if (this.helper && !w.power && !me.inv.includes('fuse')) return null
    const kit = !me.inv.includes('medkit') && me.inv.length < 3 ? nearest('medkit') : undefined
    if (kit && Math.hypot(kit.x - this.x, kit.z - this.z) < 9) return take(kit)!
    if (!w.power) {
      const fuse = nearest('fuse')
      if (fuse) return take(fuse)!
      return me.inv.includes('fuse') ? this.spot(FIXTURES.generator, { kind: 'generator' }) : null
    }
    if (!w.twin) {
      if (this.lever !== null) return this.spot(FIXTURES.levers[this.lever], { kind: 'lever', id: this.lever })
      const next = w.levers[0] > 0 && w.levers[0] > w.levers[1] ? 1 : 0
      return this.spot(FIXTURES.levers[next], { kind: 'lever', id: next })
    }
    if (this.helper && !w.exit) return null
    if (!w.breaker) return this.spot(FIXTURES.breaker, { kind: 'breaker', values: this.answers.breaker })
    if (!w.safe) return this.spot(FIXTURES.safe, { kind: 'safe', values: this.answers.symbols })
    const page = nearest('page')
    if (page) return take(page)!
    if (!w.exit) return this.spot(FIXTURES.keypad, { kind: 'keypad', values: this.answers.code })
    if (!w.purge && !this.helper) return this.spot(FIXTURES.purge, { kind: 'purge' })
    return { x: toWorld(18), z: toWorld(32) }
  }

  private standing(x: number, z: number) {
    const cx = toCell(x), cy = toCell(z)
    if (isFloor(cx, cy)) return { x: cx, y: cy }
    const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([a, b]) => isFloor(cx + a, cy + b))
    return n ? { x: cx + n[0], y: cy + n[1] } : null
  }

  private reach(i: { x: number; z: number }, w: World) {
    const s = this.standing(i.x, i.z)
    return !!s && !!findPath(toCell(this.x), toCell(this.z), s.x, s.y, w.locked)
  }

  private walk(dt: number, tx: number, tz: number, w: World) {
    const s = this.standing(tx, tz)
    if (!s) return
    const path = findPath(toCell(this.x), toCell(this.z), s.x, s.y, w.locked)
    if (!path) return
    const next = path[0] ?? s
    const id = doorAt.get(next.y * GW + next.x)
    if (id !== undefined && !w.open[id] && id !== EXIT_DOOR) {
      if (this.wait <= 0) {
        this.wait = this.patience
        this.send.act({ kind: 'door', id })
      }
      return
    }
    const gx = toWorld(next.x), gz = toWorld(next.y), d = Math.hypot(gx - this.x, gz - this.z)
    const k = Math.min(1, (this.speed * dt) / (d || 1))
    this.x += (gx - this.x) * k
    this.z += (gz - this.z) * k
    this.send.move({ x: this.x, z: this.z, yaw: Math.atan2(-(gx - this.x), -(gz - this.z)), pitch: 0, crouch: false, run: true })
  }
}

export const lockedRooms = doors.filter(d => d.room === ROOM.vault || d.room === ROOM.containment)
