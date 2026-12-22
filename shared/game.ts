import {
  CELL, EXIT_DOOR, FIXTURES, GW, ROOM, ROOM_NAMES, SPAWNS, SYMBOL_SPOTS, WallSpot, circleFree, doorAt, doors, findPath,
  hides, isFloor, openSurfaces, rng, roomAt, roomCell, sight, slide, toCell, toWorld
} from './map'
import {
  ActMsg, Difficulty, GameEvent, HUNTER_SPEED, Item, ItemKind, MonsterMode, MoveMsg, PageData, PlayerSnap, REACH, RUN,
  Result, ScareKind, Snap, SYMBOL_COUNT, World
} from './types'

export interface Seat { id: string; name: string; color: number }
export interface GameOptions { seats: Seat[]; difficulty: Difficulty; hunter?: string | null; seed?: number }
export interface Outgoing { to: string | null; event: GameEvent }

interface Player extends PlayerSnap {
  lastMove: number; reviving: string | null; secondWinds: number; safeUntil: number; hidAt: number; speed: number
}

const TUNING = {
  uneasy: { damage: 40, chase: 3.7, walk: 1.8, view: 13, wake: 40, bleed: 90 },
  afraid: { damage: 55, chase: 4.15, walk: 2.1, view: 16, wake: 28, bleed: 60 },
  nightmare: { damage: 100, chase: 4.45, walk: 2.5, view: 19, wake: 14, bleed: 40 }
}

const SCARES: ScareKind[] = ['figure', 'crossing', 'slam', 'phone', 'knock', 'steps', 'locker', 'mannequin', 'blackout', 'face', 'television', 'double', 'creak', 'chair', 'outage', 'glimpse', 'breath', 'lull']
const SHARED = new Set<ScareKind>(['slam', 'phone', 'blackout', 'locker', 'creak', 'outage'])

export class Game {
  time = 0
  over: Result | null = null
  worldDirty = true
  readonly players = new Map<string, Player>()
  readonly world: World
  readonly answers: { breaker: boolean[]; symbols: number[]; code: number[] }
  private readonly out: Outgoing[] = []
  private readonly rand: () => number
  private readonly tune: (typeof TUNING)['afraid']
  private readonly hunter: string | null
  private readonly solo: boolean
  private readonly pageTexts: PageData[]
  private readonly hideUse = hides.map(() => 0)
  private nextItem = 0
  private tension = 0
  private nextScare = 45
  private revives = 0
  private pending: { kind: ScareKind; id: string; at: number } | null = null
  private recent: ScareKind[] = []
  private readonly memory = new Map<string, { times: number; worked: number }>()
  private watching: { kind: ScareKind; id: string; until: number; yaw: number } | null = null
  private readonly pinged = new Map<string, number>()
  private readonly escaped: string[] = []
  private readonly lost: string[] = []
  readonly monster = {
    x: 0, z: 0, yaw: 0, mode: 'dormant' as MonsterMode, angry: false,
    timer: 0, target: '', gx: 0, gz: 0, lastSeen: -99, path: [] as { x: number; y: number }[], repath: 0,
    pathKey: -1, doorTime: 0, cooldown: 0, steps: 0, knows: -1, checks: 0
  }

  constructor(options: GameOptions) {
    this.rand = rng(options.seed ?? (Math.random() * 2 ** 31) | 0)
    this.tune = TUNING[options.difficulty]
    const survivors = options.seats.filter(s => s.id !== options.hunter)
    this.hunter = survivors.length && options.hunter && options.seats.length > survivors.length ? options.hunter : null
    this.solo = survivors.length === 1

    const digit = () => Math.floor(this.rand() * 10)
    const breaker = Array.from({ length: 8 }, () => this.rand() < 0.5)
    if (!breaker.includes(true)) breaker[3] = true
    this.answers = {
      breaker,
      symbols: this.shuffle(Array.from({ length: SYMBOL_COUNT }, (_, i) => i)).slice(0, 4),
      code: [digit(), digit(), digit(), digit()]
    }
    const spots = this.shuffle(SYMBOL_SPOTS.map((_, i) => i)).slice(0, 4)
    const locked = doors.map(d => d.id === EXIT_DOOR || d.room === ROOM.vault || d.room === ROOM.containment)
    this.world = {
      open: doors.map(d => !locked[d.id] && this.rand() < 0.25), locked, items: [],
      fuses: 0, power: false, breaker: false, levers: [0, 0], twin: false, safe: false,
      pages: [null, null, null, null], exit: false, purge: false,
      symbols: spots.map((spot, i) => ({ spot, symbol: this.answers.symbols[i], tally: i + 1 }))
    }
    this.pageTexts = this.writePages(survivors.map(s => s.name))
    this.placeItems(survivors.length)

    let n = 0
    for (const s of options.seats) {
      const isMonster = s.id === this.hunter
      const at = isMonster ? this.den() : SPAWNS[n++ % SPAWNS.length]
      this.players.set(s.id, {
        ...s, x: at.x, z: at.z, yaw: 0, pitch: 0, light: !isMonster, crouch: false, run: false, hp: 100, status: 'ok', hide: -1,
        inv: [], battery: 100, downFor: 0, revive: 0, online: true, monster: isMonster, lastMove: 0, reviving: null,
        secondWinds: this.solo ? 2 : 0, safeUntil: 0, hidAt: -99, speed: 0
      })
    }
    const den = this.den()
    this.monster.x = den.x
    this.monster.z = den.z
    if (this.hunter) this.monster.mode = 'possessed'
    for (const s of survivors) this.say(s.id, 'The entrance has sealed behind you. Find three fuses for the generator.')
  }

  private den() {
    const c = roomCell(ROOM.observation, 4, 3)
    return { x: toWorld(c.x), z: toWorld(c.y) }
  }

  private shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]]
    }
    return list
  }

  private writePages(names: string[]): PageData[] {
    const [a, b, c, d] = this.answers.code
    const roster = names.map((n, i) => `Subject ${i + 1}: ${n}`).join('\n')
    return [
      { title: 'Journal, 9 November 1998', digit: a, text: 'The transmission came through again last night. Six voices begging someone not to come in. We do not recognise any of them. Dr Hale says the timestamp on the recording is decades from now.' },
      { title: 'Intake record', digit: b, text: `${roster}\n\nAll subjects listed as present on the night of the sealing. All subjects listed as unaccounted for. None of them had been born into our files before that night.` },
      { title: 'Containment log', digit: c, text: 'It has no face because it has not decided on one. It learns us by watching. If the lift ever opens, purge the tank first. The console in Containment will answer once the exit is unlocked. If you leave without the purge, you will not be leaving alone.' },
      { title: 'Last entry', digit: d, text: 'It is wearing our footsteps now. I locked the final number in the drawer with the painted signs, because it cannot read them. To whoever hears us on the radio: that is not us. Do not come down.' }
    ]
  }

  private placeItems(survivors: number) {
    const spots = this.shuffle([...openSurfaces])
    const used = new Set<number>()
    const take = (separate: boolean) => {
      let i = separate ? spots.findIndex(s => !used.has(s.room) && s.room !== ROOM.hall) : 0
      if (i < 0) i = 0
      const s = spots.splice(i, 1)[0]
      if (separate) used.add(s.room)
      return s
    }
    const drop = (kind: ItemKind, separate: boolean, page?: number) => {
      const s = take(separate)
      this.world.items.push({ id: this.nextItem++, kind, x: toWorld(s.x), y: s.h, z: toWorld(s.y), page })
    }
    for (let i = 0; i < 3; i++) drop('fuse', true)
    drop('page', true, 0)
    for (let i = 0; i < 1 + Math.ceil(survivors / 2); i++) drop('medkit', false)
    for (let i = 0; i < 2 + survivors; i++) if (spots.length) drop('battery', false)
    const v = roomCell(ROOM.vault, 8, 3), k = roomCell(ROOM.containment, 0, 6)
    this.world.items.push({ id: this.nextItem++, kind: 'page', page: 1, x: toWorld(v.x), y: 0.82, z: toWorld(v.y) })
    this.world.items.push({ id: this.nextItem++, kind: 'page', page: 2, x: toWorld(k.x), y: 0.82, z: toWorld(k.y) })
  }

  save(): string {
    return JSON.stringify({
      v: 1, time: this.time, world: this.world, answers: this.answers, pages: this.pageTexts, players: [...this.players.values()],
      monster: this.monster, hideUse: this.hideUse, nextItem: this.nextItem, revives: this.revives, escaped: this.escaped, lost: this.lost
    })
  }

  static load(raw: string, options: GameOptions): Game | null {
    try {
      const s = JSON.parse(raw)
      if (s.v !== 1 || s.players.length !== 1 || s.world.open.length !== doors.length) return null
      const g = new Game(options)
      const p = g.players.get(options.seats[0].id)!
      Object.assign(p, s.players[0], { id: p.id, name: p.name, color: p.color, online: true, reviving: null })
      Object.assign(g.world, s.world)
      Object.assign(g.answers, s.answers)
      Object.assign(g.monster, s.monster, { path: [], pathKey: -1 })
      g.pageTexts.splice(0, 4, ...s.pages)
      g.hideUse.splice(0, g.hideUse.length, ...s.hideUse)
      g.escaped.push(...s.escaped)
      g.lost.push(...s.lost)
      g.time = s.time
      g.nextItem = s.nextItem
      g.revives = s.revives
      g.out.length = 0
      return g
    } catch {
      return null
    }
  }

  drain(): Outgoing[] {
    return this.out.splice(0)
  }
  private emit(to: string | null, event: GameEvent) { this.out.push({ to, event }) }
  private say(to: string | null, text: string) { this.emit(to, { type: 'say', text }) }
  private sfx(kind: string, x: number, z: number) { this.emit(null, { type: 'sfx', kind, x, z }) }

  snap(): Snap {
    const m = this.monster
    const round = (n: number) => Math.round(n * 100) / 100
    return {
      t: round(this.time),
      players: [...this.players.values()].map(p => ({
        id: p.id, name: p.name, color: p.color, x: round(p.x), z: round(p.z), yaw: round(p.yaw), pitch: round(p.pitch),
        light: p.light && p.battery > 0, crouch: p.crouch, run: p.run, hp: Math.round(p.hp), status: p.status, hide: p.hide,
        inv: p.inv, battery: Math.round(p.battery), downFor: Math.ceil(p.downFor), revive: round(p.revive), online: p.online, monster: p.monster
      })),
      monster: { x: round(m.x), z: round(m.z), yaw: round(m.yaw), mode: m.mode, angry: m.angry }
    }
  }

  setOnline(id: string, online: boolean) {
    const p = this.players.get(id)
    if (!p) return
    p.online = online
    p.lastMove = this.time
    if (!online) p.reviving = null
    else this.worldDirty = true
  }

  remove(id: string) {
    const p = this.players.get(id)
    if (!p) return
    this.dropAll(p)
    this.players.delete(id)
    if (p.monster) {
      this.monster.mode = 'wandering'
      this.monster.timer = 0
    } else if (p.status === 'ok' || p.status === 'down') this.lost.push(p.name)
  }

  move(id: string, msg: MoveMsg) {
    const p = this.players.get(id)
    if (!p || this.over) return
    if (![msg.x, msg.z, msg.yaw, msg.pitch].every(Number.isFinite)) return
    p.yaw = msg.yaw
    p.pitch = Math.max(-1.5, Math.min(1.5, msg.pitch))
    if (p.status !== 'ok' || p.hide >= 0) return
    const dt = Math.min(0.6, this.time - p.lastMove)
    const dist = Math.hypot(msg.x - p.x, msg.z - p.z)
    const held = p.monster && this.time < this.tune.wake * 0.5
    const top = p.monster ? HUNTER_SPEED : RUN
    if (held || dist > top * 1.15 * dt + 0.45 || !circleFree(msg.x, msg.z, 0.22, this.world)) {
      if (dist > 0.02) this.emit(id, { type: 'fix', x: p.x, z: p.z })
      p.lastMove = this.time
      return
    }
    p.speed = dt > 0 ? dist / dt : p.speed
    p.crouch = !!msg.crouch
    p.run = !!msg.run && dist > 0.01
    p.x = msg.x
    p.z = msg.z
    p.lastMove = this.time
    if (p.monster) {
      this.monster.x = p.x
      this.monster.z = p.z
      this.monster.yaw = p.yaw
    }
  }

  private ping(p: Player, msg: ActMsg) {
    if (p.monster || this.time - (this.pinged.get(p.id) ?? -9) < 1.5) return
    const at = [msg.x, msg.y, msg.z].map(Number)
    if (!at.every(Number.isFinite) || Math.hypot(at[0] - p.x, at[2] - p.z) > 16) return
    this.pinged.set(p.id, this.time)
    const event: GameEvent = { type: 'ping', x: at[0], y: Math.max(0, Math.min(3, at[1])), z: at[2], name: p.name, color: p.color }
    for (const o of this.players.values()) if (!o.monster) this.emit(o.id, event)
  }

  private near(p: Player, s: { x: number; z: number }, reach = REACH) { return Math.hypot(p.x - s.x, p.z - s.z) <= reach }

  act(id: string, msg: ActMsg) {
    const p = this.players.get(id)
    if (!p || this.over || p.status !== 'ok') return
    if (msg.kind === 'ping') return this.ping(p, msg)
    if (p.monster) return this.actMonster(p, msg)
    const n = typeof msg.id === 'number' ? msg.id : -1
    if (p.hide >= 0) {
      if (msg.kind === 'hide' || msg.kind === 'unhide') this.leaveHide(p)
      return
    }
    const w = this.world
    switch (msg.kind) {
      case 'light':
        p.light = !p.light
        break
      case 'door': this.useDoor(p, n); break
      case 'hide': {
        const h = hides[n]
        if (!h || !this.near(p, { x: toWorld(h.x), z: toWorld(h.y) })) return
        if ([...this.players.values()].some(o => o.hide === n)) return this.say(id, 'Someone is already in there.')
        p.hide = n
        p.hidAt = this.time
        p.x = toWorld(h.x)
        p.z = toWorld(h.y)
        this.hideUse[n]++
        this.sfx('hide', p.x, p.z)
        break
      }
      case 'item': {
        const i = w.items.findIndex(o => o.id === n)
        const item = w.items[i]
        if (!item || !this.near(p, item)) return
        if (item.kind === 'page') {
          const page = this.pageTexts[item.page!]
          w.pages[item.page!] = page
          this.emit(id, { type: 'document', title: page.title, text: page.text })
          this.say(null, `${p.name} found a journal page. ${w.pages.filter(Boolean).length} of 4.`)
        } else {
          if (p.inv.length >= 4) return this.say(id, 'Your hands are full. Drop something first.')
          p.inv.push(item.kind)
        }
        w.items.splice(i, 1)
        this.worldDirty = true
        this.sfx('pickup', p.x, p.z)
        break
      }
      case 'drop': this.dropItem(p, n); break
      case 'consume': this.consume(p, n); break
      case 'generator': this.useGenerator(p); break
      case 'schematic':
        if (this.near(p, FIXTURES.schematic)) this.emit(id, { type: 'document', title: 'Breaker schematic, Maintenance', text: 'Set the switches on the Maintenance panel to match. Up is on.', pattern: this.answers.breaker })
        break
      case 'breaker':
        if (!this.near(p, FIXTURES.breaker) || w.breaker) return
        if (!w.power) return this.say(id, 'The panel is dead. The generator comes first.')
        if (this.answers.breaker.every((v, i) => msg.values?.[i] === v)) {
          w.breaker = true
          this.solved(id, 'breaker', FIXTURES.breaker)
          this.unlock(ROOM.vault)
          this.say(null, 'Breakers set. The Records Vault has unlocked.')
        } else this.failed(id, 'breaker', FIXTURES.breaker)
        break
      case 'lever': this.useLever(p, n); break
      case 'safe':
        if (!this.near(p, FIXTURES.safe) || w.safe) return
        if (this.answers.symbols.every((v, i) => msg.values?.[i] === v)) {
          w.safe = true
          this.solved(id, 'safe', FIXTURES.safe)
          w.items.push({ id: this.nextItem++, kind: 'page', page: 3, x: FIXTURES.safe.x - 0.35, y: 1.2, z: FIXTURES.safe.z })
          this.say(null, 'The drawer in the Morgue has opened.')
        } else this.failed(id, 'safe', FIXTURES.safe)
        break
      case 'keypad':
        if (!this.near(p, FIXTURES.keypad) || w.exit) return
        if (!w.power) return this.say(id, 'No power. The generator comes first.')
        if (this.answers.code.every((v, i) => msg.values?.[i] === v)) {
          w.exit = true
          w.locked[EXIT_DOOR] = false
          w.open[EXIT_DOOR] = true
          this.monster.angry = true
          this.solved(id, 'keypad', FIXTURES.keypad)
          this.say(null, 'The lift is open. It knows. Purge Containment first, or run.')
        } else this.failed(id, 'keypad', FIXTURES.keypad)
        break
      case 'purge':
        if (!this.near(p, FIXTURES.purge) || w.purge) return
        if (!w.exit) return this.say(id, 'The console reads: EXIT SEALED. PURGE UNAVAILABLE.')
        w.purge = true
        this.worldDirty = true
        this.sfx('purge', FIXTURES.purge.x, FIXTURES.purge.z)
        this.noise(FIXTURES.purge.x, FIXTURES.purge.z, 60)
        this.say(null, `${p.name} started the purge. Get to the lift.`)
        break
      case 'revive': {
        const o = this.players.get(String(msg.id))
        if (o && o.status === 'down' && this.near(p, o)) p.reviving = o.id
        break
      }
      case 'revive-stop': p.reviving = null; break
    }
  }

  private actMonster(p: Player, msg: ActMsg) {
    const m = this.monster
    if (this.time < this.tune.wake * 0.5) return
    if (msg.kind === 'door' && typeof msg.id === 'number') return this.useDoor(p, msg.id)
    if (m.cooldown > 0) return
    if (msg.kind === 'attack') {
      m.cooldown = 1.2
      this.sfx('swipe', p.x, p.z)
      const victim = [...this.players.values()]
        .filter(o => this.vulnerable(o) && o.hide < 0 && Math.hypot(o.x - p.x, o.z - p.z) < 2.1 && sight(p.x, p.z, o.x, o.z, this.world))
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]
      if (victim) this.strike(victim)
    } else if (msg.kind === 'hide' && typeof msg.id === 'number' && hides[msg.id]) {
      const h = hides[msg.id]
      if (!this.near(p, { x: toWorld(h.x), z: toWorld(h.y) })) return
      m.cooldown = 2.5
      this.sfx('locker', toWorld(h.x), toWorld(h.y))
      const victim = [...this.players.values()].find(o => o.hide === msg.id)
      if (victim) this.strike(victim)
    }
  }

  private useDoor(p: Player, n: number) {
    const d = doors[n], w = this.world
    if (!d || !this.near(p, { x: toWorld(d.x), z: toWorld(d.y) })) return
    if (w.locked[n]) {
      this.sfx('locked', toWorld(d.x), toWorld(d.y))
      const why = n === EXIT_DOOR ? 'The lift needs a four digit code.' : d.room === ROOM.vault ? 'Magnetic lock. The breaker panel controls it.' : 'Containment seal. Two release levers, pulled together.'
      return this.say(p.id, why)
    }
    if (n === EXIT_DOOR) return
    if (w.open[n] && this.blocked(n)) return
    w.open[n] = !w.open[n]
    this.worldDirty = true
    this.sfx(w.open[n] ? 'open' : 'close', toWorld(d.x), toWorld(d.y))
    if (!p.monster) this.noise(p.x, p.z, p.crouch ? 3 : 7)
  }

  private blocked(n: number) {
    const x = toWorld(doors[n].x), z = toWorld(doors[n].y)
    const close = (o: { x: number; z: number }) => Math.max(Math.abs(o.x - x), Math.abs(o.z - z)) < CELL / 2 + 0.35
    return close(this.monster) || [...this.players.values()].some(o => o.status !== 'out' && o.status !== 'dead' && close(o))
  }

  private useGenerator(p: Player) {
    const w = this.world
    if (!this.near(p, FIXTURES.generator) || w.power) return
    let fitted = 0
    while (w.fuses < 3) {
      const i = p.inv.indexOf('fuse')
      if (i < 0) break
      p.inv.splice(i, 1)
      w.fuses++
      fitted++
    }
    if (!fitted) return this.say(p.id, `The generator needs fuses. ${w.fuses} of 3 fitted.`)
    this.worldDirty = true
    this.sfx('fuse', p.x, p.z)
    if (w.fuses < 3) return this.say(null, `${p.name} fitted a fuse. ${w.fuses} of 3.`)
    w.power = true
    this.solved(p.id, 'generator', FIXTURES.generator)
    this.sfx('power', FIXTURES.generator.x, FIXTURES.generator.z)
    this.noise(FIXTURES.generator.x, FIXTURES.generator.z, 26)
    this.say(null, 'Power restored. Panels, levers and the lift keypad are live.')
  }

  leverWindow() {
    return this.active().length <= 1 ? 45 : 6
  }

  private useLever(p: Player, n: number) {
    const w = this.world, spot = FIXTURES.levers[n]
    if (!spot || !this.near(p, spot) || w.twin) return
    if (!w.power) return this.say(p.id, 'The lever moves, but nothing answers. It needs power.')
    const span = this.leverWindow()
    if (w.levers[n] - this.time > span - 3) return
    w.levers[n] = this.time + span
    this.worldDirty = true
    this.sfx('lever', spot.x, spot.z)
    this.noise(spot.x, spot.z, 9)
    if (w.levers.every(t => t > this.time)) {
      w.twin = true
      this.solved(p.id, 'levers', spot)
      this.unlock(ROOM.containment)
      this.say(null, 'Both levers down. Containment has unlocked.')
    } else this.say(null, `${p.name} pulled the ${n ? 'Ward' : 'Laboratory'} lever. ${span} seconds to pull the one in the ${n ? 'Laboratory' : 'Ward'}.`)
  }

  private unlock(room: number) {
    for (const d of doors) if (d.room === room) this.world.locked[d.id] = false
    this.worldDirty = true
  }
  private solved(id: string, panel: string, at: { x: number; z: number }) {
    this.worldDirty = true
    this.emit(id, { type: 'solved', panel })
    this.sfx('solved', at.x, at.z)
  }
  private failed(id: string, panel: string, at: { x: number; z: number }) {
    this.emit(id, { type: 'wrong', panel })
    this.sfx('alarm', at.x, at.z)
    this.noise(at.x, at.z, 32)
    this.say(null, 'Wrong. Something heard that.')
  }

  private dropItem(p: Player, slot: number) {
    if (!p.inv[slot]) return
    const kind = p.inv.splice(slot, 1)[0]
    this.world.items.push({ id: this.nextItem++, kind, x: p.x, y: 0.08, z: p.z })
    this.worldDirty = true
    this.sfx('drop', p.x, p.z)
    this.noise(p.x, p.z, 8)
  }
  private dropAll(p: Player) {
    while (p.inv.length) {
      const kind = p.inv.pop()!
      this.world.items.push({ id: this.nextItem++, kind, x: p.x + (this.rand() - 0.5) * 0.5, y: 0.08, z: p.z + (this.rand() - 0.5) * 0.5 })
    }
    this.worldDirty = true
  }
  private consume(p: Player, slot: number) {
    const kind = p.inv[slot]
    if (kind === 'medkit' && p.hp < 100) p.hp = Math.min(100, p.hp + 60)
    else if (kind === 'battery' && p.battery < 95) p.battery = 100
    else {
      if (kind === 'fuse') this.say(p.id, 'This belongs in the generator, in Maintenance.')
      else if (kind) this.say(p.id, 'You do not need that yet.')
      return
    }
    p.inv.splice(slot, 1)
    this.sfx('pickup', p.x, p.z)
  }

  private leaveHide(p: Player) {
    const h = hides[p.hide]
    p.hide = -1
    p.x = toWorld(h.ox)
    p.z = toWorld(h.oy)
    p.lastMove = this.time
    this.sfx('hide', p.x, p.z)
    this.emit(p.id, { type: 'fix', x: p.x, z: p.z })
  }

  private active() { return [...this.players.values()].filter(p => !p.monster && p.status === 'ok') }
  private vulnerable(p: Player) { return !p.monster && p.status === 'ok' && p.online && this.time > p.safeUntil }

  private strike(p: Player) {
    if (p.hide >= 0) this.leaveHide(p)
    p.hp -= this.tune.damage
    p.safeUntil = this.time + 4
    this.monster.cooldown = 2.5
    this.sfx('attack', p.x, p.z)
    this.tension = 0
    if (p.hp <= 0) {
      p.hp = 0
      p.status = 'down'
      p.reviving = null
      p.revive = 0
      p.downFor = p.secondWinds > 0 ? 7 : this.tune.bleed
      this.say(null, p.secondWinds > 0 ? 'You are down. Hold on.' : `${p.name} is down.`)
    }
    this.emit(p.id, { type: 'hurt', hp: p.hp, down: p.status === 'down' })
    if (!this.hunter) this.retreat(p.status === 'down' ? 12 : 6)
  }

  noise(x: number, z: number, radius: number) {
    const m = this.monster
    if (m.mode === 'dormant' || m.mode === 'possessed' || m.mode === 'chasing' || m.mode === 'retreating') return
    if (Math.hypot(x - m.x, z - m.z) > radius) return
    m.gx = x + (this.rand() - 0.5) * 3
    m.gz = z + (this.rand() - 0.5) * 3
    m.mode = 'listening'
    m.timer = 0.8
  }

  private retreat(seconds: number) {
    const m = this.monster
    m.mode = 'retreating'
    m.timer = seconds
    m.knows = -1
    const far = [0, 1, 2, 3, 6, 8]
      .map(r => { const c = this.freeCell(r); return { x: toWorld(c.x), z: toWorld(c.y) } })
      .sort((a, b) => Math.hypot(b.x - m.x, b.z - m.z) - Math.hypot(a.x - m.x, a.z - m.z))[Math.floor(this.rand() * 2)]
    m.gx = far.x
    m.gz = far.z
  }

  private freeCell(room: number) {
    for (;;) {
      const c = roomCell(room, Math.floor(this.rand() * 9), Math.floor(this.rand() * 7))
      if (isFloor(c.x, c.y)) return c
    }
  }

  private walk(dt: number, speed: number, tx: number, tz: number): boolean {
    const m = this.monster, w = this.world
    let cx = toCell(tx), cy = toCell(tz)
    if (!isFloor(cx, cy)) {
      const n = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].find(([a, b]) => isFloor(cx + a, cy + b))
      if (!n) return true
      cx += n[0]
      cy += n[1]
      tx = toWorld(cx)
      tz = toWorld(cy)
    }
    const key = cy * GW + cx
    m.repath -= dt
    if (key !== m.pathKey || m.repath <= 0) {
      m.pathKey = key
      m.repath = 1
      const path = findPath(toCell(m.x), toCell(m.z), cx, cy, w.locked)
      if (!path) return true
      m.path = path
    }
    const next = m.path[0]
    const gx = next ? toWorld(next.x) : tx, gz = next ? toWorld(next.y) : tz
    const dist = Math.hypot(gx - m.x, gz - m.z)
    if (next) {
      const id = doorAt.get(next.y * GW + next.x)
      if (id !== undefined && !w.open[id]) {
        if (dist < CELL * 1.05) {
          m.doorTime += dt
          if (m.doorTime > (m.mode === 'chasing' ? 0.9 : 0.5)) {
            m.doorTime = 0
            w.open[id] = true
            this.worldDirty = true
            this.sfx(m.mode === 'chasing' ? 'burst' : 'open', gx, gz)
          }
          return false
        }
      }
    }
    const step = speed * dt
    if (dist <= step + 0.02) {
      m.x = gx
      m.z = gz
      if (next) m.path.shift()
      return !next
    }
    m.yaw = Math.atan2(-(gx - m.x), -(gz - m.z))
    m.x += ((gx - m.x) / dist) * step
    m.z += ((gz - m.z) / dist) * step
    m.steps += step
    if (m.steps > 1.5) {
      m.steps = 0
      this.sfx('tread', m.x, m.z)
    }
    return false
  }

  private canSee(p: Player): boolean {
    const m = this.monster
    if (!this.vulnerable(p) || p.hide >= 0) return false
    const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz)
    const lit = p.light && p.battery > 0
    const range = this.tune.view * (lit ? 1 : this.world.power ? 0.7 : 0.45) * (p.crouch ? 0.7 : 1)
    if (d > range) return false
    const facing = (-Math.sin(m.yaw) * dx - Math.cos(m.yaw) * dz) / (d || 1)
    if (facing < 0.1 && d > 2.2) return false
    return sight(m.x, m.z, p.x, p.z, this.world)
  }

  private think(dt: number) {
    const m = this.monster
    m.cooldown = Math.max(0, m.cooldown - dt)
    if (this.hunter && this.players.has(this.hunter)) {
      m.mode = 'possessed'
      return
    }
    m.timer -= dt
    const solved = [this.world.power, this.world.breaker, this.world.twin, this.world.safe].filter(Boolean).length
    const rage = 1 + solved * 0.025 + (m.angry ? 0.05 : 0)
    if (m.mode === 'dormant') {
      if (this.time > this.tune.wake) {
        m.mode = 'wandering'
        this.sfx('wake', m.x, m.z)
      }
      return
    }
    for (const p of this.active()) if (p.speed > 0.3 && this.time - p.lastMove < 0.3 && !p.crouch && p.hide < 0) {
      if (Math.hypot(p.x - m.x, p.z - m.z) < (p.run ? 11 : 3.5) && m.mode !== 'listening' && m.mode !== 'investigating') this.noise(p.x, p.z, 11)
    }
    if (m.mode !== 'retreating') {
      const seen = this.active().filter(p => this.canSee(p)).sort((a, b) => Math.hypot(a.x - m.x, a.z - m.z) - Math.hypot(b.x - m.x, b.z - m.z))[0]
      if (seen) {
        const far = Math.hypot(seen.x - m.x, seen.z - m.z) > 7
        if (m.mode === 'chasing' || (m.mode === 'observing' ? m.timer <= 0 || !far : !(far && !m.angry && this.rand() < 0.35))) {
          if (m.mode !== 'chasing') this.sfx('scream', m.x, m.z)
          m.mode = 'chasing'
        } else if (m.mode !== 'observing') {
          m.mode = 'observing'
          m.timer = 1.5 + this.rand() * 2.5
        }
        m.target = seen.id
        m.gx = seen.x
        m.gz = seen.z
        m.lastSeen = this.time
        m.yaw = Math.atan2(-(seen.x - m.x), -(seen.z - m.z))
      }
    }
    switch (m.mode) {
      case 'wandering':
        if (m.timer <= 0 || this.walk(dt, this.tune.walk * rage, m.gx, m.gz)) {
          if (m.timer > 0 && this.rand() < 0.3) {
            m.mode = 'listening'
            m.timer = 1.5 + this.rand() * 2
            break
          }
          const rooms = [0, 1, 2, 3, 6, 7, 8].concat(this.world.breaker ? [5] : [], this.world.twin ? [4] : [])
          const c = this.freeCell(rooms[Math.floor(this.rand() * rooms.length)])
          m.gx = toWorld(c.x)
          m.gz = toWorld(c.y)
          m.timer = 40
        }
        break
      case 'listening':
        if (m.timer <= 0) {
          m.mode = 'investigating'
          m.timer = 25
        }
        break
      case 'investigating':
        if (this.walk(dt, this.tune.walk * 1.35 * rage, m.gx, m.gz) || m.timer <= 0) this.search(6)
        break
      case 'observing':
        if (m.timer <= 0 && this.time - m.lastSeen > 0.5) this.retreat(5)
        break
      case 'chasing': {
        const p = this.players.get(m.target)
        if (!p || !this.vulnerable(p)) {
          this.search(5)
          break
        }
        if (p.hide >= 0 && p.hidAt - m.lastSeen < 1) m.knows = p.hide
        if (p.hide >= 0 && m.knows === p.hide) {
          const h = hides[p.hide]
          if (this.walk(dt, this.tune.chase * rage, toWorld(h.ox), toWorld(h.oy))) this.strike(p)
          break
        }
        const seenNow = this.time - m.lastSeen < 0.1
        const d = Math.hypot(p.x - m.x, p.z - m.z)
        if (seenNow && d < 1.25 && m.cooldown <= 0) {
          this.strike(p)
          break
        }
        if (seenNow && d < 2.4) {
          slide(m, ((p.x - m.x) / d) * this.tune.chase * rage * dt, ((p.z - m.z) / d) * this.tune.chase * rage * dt, 0.3, this.world)
          m.pathKey = -1
        } else if (this.walk(dt, this.tune.chase * rage, m.gx, m.gz) && !seenNow) this.search(9)
        break
      }
      case 'searching':
        if (m.timer <= 0) {
          m.mode = 'wandering'
          break
        }
        if (this.walk(dt, this.tune.walk * 1.25 * rage, m.gx, m.gz)) this.searchNext()
        break
      case 'retreating':
        this.walk(dt, this.tune.chase, m.gx, m.gz)
        if (m.timer <= 0) m.mode = 'wandering'
        break
    }
  }

  private search(seconds: number) {
    const m = this.monster
    m.mode = 'searching'
    m.timer = seconds
    m.checks = 0
    this.searchNext()
  }

  private searchNext() {
    const m = this.monster
    if (m.checks++ > 0) {
      const at = hides.findIndex(h => Math.hypot(toWorld(h.ox) - m.x, toWorld(h.oy) - m.z) < 0.4)
      if (at >= 0) {
        this.sfx('locker', toWorld(hides[at].x), toWorld(hides[at].y))
        const caught = [...this.players.values()].find(p => p.hide === at && this.vulnerable(p))
        if (caught) return this.strike(caught)
      }
    }
    const spots = hides.filter(h => Math.hypot(toWorld(h.x) - m.x, toWorld(h.y) - m.z) < 9)
    const known = spots.sort((a, b) => this.hideUse[b.id] - this.hideUse[a.id])[0]
    if (known && this.rand() < Math.min(0.6, this.hideUse[known.id] * 0.15)) {
      m.gx = toWorld(known.ox)
      m.gz = toWorld(known.oy)
      return
    }
    for (let i = 0; i < 12; i++) {
      const x = m.x + (this.rand() - 0.5) * 11, z = m.z + (this.rand() - 0.5) * 11
      const c = { x: toCell(x), y: toCell(z) }
      if (!isFloor(c.x, c.y)) continue
      const path = findPath(toCell(m.x), toCell(m.z), c.x, c.y, this.world.locked)
      if (path && path.length < 12) {
        m.gx = toWorld(c.x)
        m.gz = toWorld(c.y)
        return
      }
    }
    m.gx = m.x
    m.gz = m.z
  }

  private recall(id: string, kind: ScareKind) {
    const key = `${id}:${kind}`
    let m = this.memory.get(key)
    if (!m) this.memory.set(key, m = { times: 0, worked: 0 })
    return m
  }

  private react() {
    const w = this.watching
    if (!w) return
    const p = this.players.get(w.id)
    if (!p || this.time > w.until) return void (this.watching = null)
    const spun = Math.abs(Math.atan2(Math.sin(p.yaw - w.yaw), Math.cos(p.yaw - w.yaw)))
    if (p.run || p.hide >= 0 || spun > 1.6) {
      this.recall(w.id, w.kind).worked++
      this.watching = null
    }
  }

  private pause() {
    const calm = [...this.players.values()].filter(p => !p.monster).length > 1 ? 24 : 28
    return 12 + Math.min(85, -Math.log(1 - this.rand() * 0.985) * calm)
  }

  private weigh(kind: ScareKind, p: Player, alone: boolean, dark: boolean): number {
    if (this.recent.includes(kind)) return 0
    const solitary = kind === 'steps' || kind === 'double' || kind === 'chair' || kind === 'figure' || kind === 'breath' || kind === 'glimpse'
    let w = solitary && alone ? 2.4 : 1
    if (kind === 'double' && this.players.size < 2) return 0
    if ((kind === 'blackout' || kind === 'outage') && !this.world.power) return 0
    if (kind === 'lull') return p.hide >= 0 || this.time - p.hidAt < 40 ? 3 : 0.4
    if (kind === 'locker') w *= 0.6 + Math.min(2, this.hideUse.reduce((a, b) => a + b, 0) * 0.35)
    if ((kind === 'knock' || kind === 'creak' || kind === 'breath') && dark) w *= 1.6
    if (kind === 'face') w *= this.tension > 60 ? 1 : 0.15
    if (kind === 'crossing' && p.run) w *= 1.8
    const m = this.recall(p.id, kind)
    return (w * (1 + Math.min(1.5, m.worked * 0.5))) / (1 + m.times * 0.7)
  }

  private direct(dt: number) {
    const alive = this.active().filter(p => p.online)
    if (!alive.length) return
    const calm = this.monster.mode !== 'chasing'
    const isolation = (p: Player) => Math.min(99, ...[...this.players.values()].filter(o => o !== p && !o.monster && o.status === 'ok').map(o => Math.hypot(o.x - p.x, o.z - p.z)))
    const unlit = (p: Player) => !p.light || p.battery <= 0
    const stress = alive.reduce((n, p) => n + (unlit(p) ? 0.5 : 0) + (isolation(p) > 12 ? 0.35 : 0) + (p.hide >= 0 ? 0.3 : 0), 0) / alive.length
    this.tension = Math.max(0, this.tension + dt * (calm ? 1 + stress : -2))
    this.react()
    if (this.pending) {
      if (!calm) this.pending = null
      else if (this.time >= this.pending.at) {
        const { kind, id } = this.pending
        this.pending = null
        this.scare(kind, id)
        const p = this.players.get(id)
        if (p) {
          this.recall(id, kind).times++
          this.watching = { kind, id, until: this.time + 3, yaw: p.yaw }
        }
      }
      return
    }
    this.nextScare -= dt * (1 + stress * 0.4)
    if (this.nextScare > 0 || !calm) return
    if (this.rand() < 0.2 && this.tension < 120) {
      this.nextScare = this.pause()
      if (this.rand() < 0.5) this.emit(null, { type: 'hush', seconds: 6 })
      return
    }
    const p = alive.map(o => ({ o, k: this.rand() * (isolation(o) > 10 ? 2 : 1) })).sort((a, b) => b.k - a.k)[0].o
    const weights = SCARES.map(k => this.weigh(k, p, isolation(p) > 10, unlit(p) || !this.world.power))
    let roll = this.rand() * weights.reduce((a, b) => a + b, 0)
    const kind = SCARES[Math.max(0, weights.findIndex(w => (roll -= w) <= 0))]
    this.recent = [...this.recent.slice(-4), kind]
    this.nextScare = this.pause()
    this.tension = 0
    const hush = this.rand() < 0.6 ? 3 + this.rand() * 3 : 0
    if (hush) this.emit(p.id, { type: 'hush', seconds: hush })
    this.pending = { kind, id: p.id, at: this.time + hush }
  }

  scare(kind: ScareKind, playerId: string) {
    const p = this.players.get(playerId)
    if (!p) return
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw)
    let x = p.x, z = p.z, arg = 0
    const cast = (dx: number, dz: number, max: number) => {
      let d = 0
      while (d < max && circleFree(p.x + dx * (d + 0.4), p.z + dz * (d + 0.4), 0.2, this.world)) d += 0.4
      return d
    }
    if (kind === 'figure' || kind === 'crossing' || kind === 'double') {
      const d = cast(fx, fz, 13)
      if (d < 4) return void (this.nextScare = 4)
      x += fx * d
      z += fz * d
    } else if (kind === 'glimpse') {
      const side = this.rand() < 0.5 ? 1 : -1, a = p.yaw + side * (1.05 + this.rand() * 0.35)
      const gx = -Math.sin(a), gz = -Math.cos(a), d = cast(gx, gz, 7)
      if (d < 3) return void (this.nextScare = 4)
      x += gx * d
      z += gz * d
    } else if (kind === 'breath') {
      x -= fx * 1.1
      z -= fz * 1.1
    } else if (kind === 'slam') {
      const near = doors
        .filter(o => this.world.open[o.id] && o.id !== EXIT_DOOR && !this.blocked(o.id))
        .map(o => ({ o, d: Math.hypot(toWorld(o.x) - p.x, toWorld(o.y) - p.z) }))
        .filter(o => o.d < 9).sort((a, b) => a.d - b.d)[0]
      if (!near) return void (this.nextScare = 4)
      this.world.open[near.o.id] = false
      this.worldDirty = true
      x = toWorld(near.o.x)
      z = toWorld(near.o.y)
    } else if (kind === 'creak') {
      const shut = doors
        .filter(o => !this.world.open[o.id] && !this.world.locked[o.id])
        .map(o => ({ o, dx: toWorld(o.x) - p.x, dz: toWorld(o.y) - p.z }))
        .map(o => ({ ...o, d: Math.hypot(o.dx, o.dz) }))
        .filter(o => o.d < 9 && o.d > 2 && (o.dx * fx + o.dz * fz) / o.d < 0.3).sort((a, b) => a.d - b.d)[0]
      if (!shut) return void (this.nextScare = 4)
      this.world.open[shut.o.id] = true
      this.worldDirty = true
      arg = shut.o.id
      x = toWorld(shut.o.x)
      z = toWorld(shut.o.y)
    } else if (kind === 'locker') {
      const near = hides.filter(h => h.kind === 'locker')
        .map(h => ({ h, d: Math.hypot(toWorld(h.x) - p.x, toWorld(h.y) - p.z) })).sort((a, b) => a.d - b.d)[0]
      if (!near || near.d > 10) return void (this.nextScare = 4)
      arg = near.h.id
      x = toWorld(near.h.x)
      z = toWorld(near.h.y)
    } else if (kind === 'phone' || kind === 'knock' || kind === 'steps') {
      const a = this.rand() * Math.PI * 2, r = kind === 'phone' ? 8 : kind === 'steps' ? 2.5 : 4
      x += kind === 'steps' ? -fx * r : Math.cos(a) * r
      z += kind === 'steps' ? -fz * r : Math.sin(a) * r
    } else if (kind === 'mannequin' || kind === 'chair') {
      const b = cast(-fx, -fz, 3)
      if (b < 1.2) return void (this.nextScare = 4)
      x -= fx * b
      z -= fz * b
    }
    const others = [...this.players.values()].filter(o => !o.monster && o.id !== p.id)
    const name = others.length ? others[Math.floor(this.rand() * others.length)].name : p.name
    this.emit(SHARED.has(kind) ? null : p.id, { type: 'scare', kind, x, z, arg, name: kind === 'television' ? p.name : name })
  }

  tick(dt: number) {
    if (this.over) return
    this.time += dt
    const list = [...this.players.values()]
    for (const p of list) {
      if (p.monster) continue
      if (this.time - p.lastMove > 0.3) {
        p.speed = 0
        p.run = false
      }
      if (p.status === 'ok') {
        if (p.light && p.battery > 0) p.battery = Math.max(0, p.battery - dt / 2.6)
        else if (!p.light) p.battery = Math.min(100, p.battery + dt / 8)
        if (toCell(p.z) >= 31) {
          p.status = 'out'
          this.dropAll(p)
          this.escaped.push(p.name)
          this.say(null, `${p.name} reached the lift.`)
        }
        if (p.reviving) this.revive(p, dt)
      } else if (p.status === 'down') {
        const helped = list.some(o => o.reviving === p.id)
        if (!helped) {
          p.revive = Math.max(0, p.revive - dt / 4)
          p.downFor -= dt
        }
        if (p.downFor <= 0) {
          if (p.secondWinds > 0) {
            p.secondWinds--
            this.raise(p, 55)
            this.say(p.id, p.secondWinds ? 'You force yourself up. Once more, at most.' : 'You force yourself up. There will not be another time.')
          } else {
            p.status = 'dead'
            this.dropAll(p)
            this.lost.push(p.name)
            this.say(null, `${p.name} is unaccounted for.`)
          }
        }
      }
    }
    this.think(dt)
    this.direct(dt)
    this.checkEnd()
  }

  private revive(p: Player, dt: number) {
    const o = this.players.get(p.reviving!)
    if (!o || o.status !== 'down' || !this.near(p, o)) {
      p.reviving = null
      return
    }
    o.revive += dt / 4
    if (o.revive >= 1) {
      p.reviving = null
      this.revives++
      this.raise(o, 50)
      this.say(null, `${p.name} got ${o.name} back up.`)
    }
  }

  private raise(p: Player, hp: number) {
    p.status = 'ok'
    p.hp = hp
    p.revive = 0
    p.downFor = 0
    p.safeUntil = this.time + 5
    p.lastMove = this.time
    this.sfx('gasp', p.x, p.z)
  }

  private checkEnd() {
    const team = [...this.players.values()].filter(p => !p.monster)
    const standing = team.some(p => p.status === 'ok' || (p.status === 'down' && p.secondWinds > 0))
    if (standing) return
    for (const p of team) if (p.status === 'down') {
      p.status = 'dead'
      this.lost.push(p.name)
    }
    const w = this.world
    this.over = {
      ending: !this.escaped.length ? 'lost' : w.purge ? 'sealed' : 'released',
      escaped: this.escaped, lost: this.lost, time: Math.round(this.time), pages: w.pages.filter(Boolean).length,
      puzzles: [w.power, w.breaker, w.twin, w.safe, w.exit].filter(Boolean).length, revives: this.revives,
      hunter: this.hunter ? this.players.get(this.hunter)?.name ?? null : null
    }
    this.emit(null, { type: 'end', result: this.over })
  }

  describe() { return ROOM_NAMES[roomAt(this.monster.x, this.monster.z)] ?? 'Corridor' }
}

export type { WallSpot, Item }
