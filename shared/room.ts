import { Game } from './game'
import { ActMsg, COLORS, Difficulty, Lobby, MoveMsg, ServerMsg } from './types'

interface Member { id: string; token: string; name: string; color: number; ready: boolean; online: boolean; goneAt: number }

export const GRACE_SECONDS = 60
export const MAX_PLAYERS = 6

export const cleanName = (raw: unknown) => {
  const s = String(raw ?? '').replace(/[^\p{L}\p{N} _.\-']/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16)
  return s || 'Nobody'
}

export class Room {
  readonly members = new Map<string, Member>()
  game: Game | null = null
  host = ''
  difficulty: Difficulty = 'afraid'
  hunter: string | null = null
  open = false
  emptySince = 0
  private clock = 0
  private sinceSnap = 0
  private serial = 0

  constructor(
    readonly code: string,
    private readonly send: (id: string, msg: ServerMsg) => void,
    private readonly makeId: () => string,
    readonly solo = false,
    private readonly seed?: number
  ) {}

  get online() { return [...this.members.values()].filter(m => m.online) }

  join(name: unknown, token?: string, attach: (id: string) => void = () => {}): { ok: true; member: Member } | { ok: false; text: string } {
    const known = token ? [...this.members.values()].find(m => m.token === token) : undefined
    if (known) {
      attach(known.id)
      known.online = true
      this.game?.setOnline(known.id, true)
      this.welcome(known)
      return { ok: true, member: known }
    }
    if (this.game) return { ok: false, text: 'That match has already started. Try again when it ends.' }
    if (this.members.size >= MAX_PLAYERS) return { ok: false, text: 'That lobby is full.' }
    const taken = new Set([...this.members.values()].map(m => m.color))
    const member: Member = {
      id: `p${++this.serial}${this.makeId().slice(0, 5)}`, token: this.makeId() + this.makeId(), name: cleanName(name),
      color: COLORS.find(c => !taken.has(c)) ?? COLORS[0], ready: false, online: true, goneAt: 0
    }
    attach(member.id)
    this.members.set(member.id, member)
    if (!this.host) this.host = member.id
    this.welcome(member)
    return { ok: true, member }
  }

  private welcome(m: Member) {
    this.send(m.id, { type: 'joined', id: m.id, token: m.token, code: this.code })
    this.pickHost()
    this.syncLobby()
    if (this.game) {
      this.send(m.id, { type: 'started' })
      this.send(m.id, { type: 'world', world: this.game.world })
      this.send(m.id, { type: 'snap', snap: this.game.snap() })
    }
  }

  drop(id: string) {
    const m = this.members.get(id)
    if (!m) return
    m.online = false
    m.goneAt = this.clock
    this.game?.setOnline(id, false)
    this.pickHost()
    this.syncLobby()
  }

  leave(id: string) {
    this.members.delete(id)
    this.game?.remove(id)
    if (this.hunter === id) this.hunter = null
    this.pickHost()
    this.syncLobby()
  }

  private pickHost() {
    if (this.members.get(this.host)?.online) return
    this.host = this.online[0]?.id ?? [...this.members.keys()][0] ?? ''
  }

  lobby(): Lobby {
    return {
      code: this.code, host: this.host, difficulty: this.difficulty, hunter: this.hunter, open: this.open,
      playing: !!this.game, solo: this.solo,
      members: [...this.members.values()].map(({ id, name, color, ready, online }) => ({ id, name, color, ready, online }))
    }
  }

  private cast(msg: ServerMsg) { for (const m of this.online) this.send(m.id, msg) }
  syncLobby() { this.cast({ type: 'lobby', lobby: this.lobby() }) }

  ready(id: string, value: unknown) {
    const m = this.members.get(id)
    if (!m || this.game) return
    m.ready = !!value
    this.syncLobby()
  }

  configure(id: string, o: { difficulty?: unknown; hunter?: unknown; open?: unknown }) {
    if (id !== this.host || this.game || !o) return
    if (o.difficulty === 'uneasy' || o.difficulty === 'afraid' || o.difficulty === 'nightmare') this.difficulty = o.difficulty
    if (o.hunter === null) this.hunter = null
    else if (typeof o.hunter === 'string' && this.members.has(o.hunter)) this.hunter = o.hunter
    if (typeof o.open === 'boolean') this.open = o.open
    this.syncLobby()
  }

  kick(id: string, target: unknown) {
    if (id !== this.host || typeof target !== 'string' || target === id || !this.members.has(target)) return
    this.send(target, { type: 'left' })
    this.leave(target)
  }

  start(id: string) {
    if (id !== this.host || (this.game && !this.game.over)) return
    const here = this.online
    if (this.hunter && here.length < 2) return this.send(id, { type: 'error', text: 'A player hunter needs at least one other person to hunt.' })
    if (here.some(m => m.id !== this.host && !m.ready)) return this.send(id, { type: 'error', text: 'Everyone needs to be ready first.' })
    for (const m of [...this.members.values()]) if (!m.online) this.members.delete(m.id)
    this.game = new Game({ seats: here, difficulty: this.difficulty, hunter: this.hunter, seed: this.seed })
    this.syncLobby()
    this.cast({ type: 'started' })
    this.flush(true)
  }

  resume(id: string, raw: string): boolean {
    if (!this.solo || id !== this.host) return false
    this.game = Game.load(raw, { seats: this.online, difficulty: this.difficulty })
    if (!this.game) return false
    this.syncLobby()
    this.cast({ type: 'started' })
    this.game.worldDirty = true
    this.flush(true)
    return true
  }

  toLobby(id: string) {
    if (id !== this.host || !this.game?.over) return
    this.game = null
    for (const m of this.members.values()) m.ready = false
    this.syncLobby()
  }

  move(id: string, msg: MoveMsg) { if (msg && typeof msg === 'object') this.game?.move(id, msg) }
  act(id: string, msg: ActMsg) { if (msg && typeof msg.kind === 'string') this.game?.act(id, msg) }

  chat(id: string, raw: unknown) {
    const m = this.members.get(id)
    const text = String(raw ?? '').replace(/[\p{C}]/gu, '').trim().slice(0, 140)
    if (m && text) this.cast({ type: 'chat', name: m.name, text })
  }

  tick(dt: number) {
    this.clock += dt
    for (const m of [...this.members.values()]) if (!m.online && this.clock - m.goneAt > GRACE_SECONDS) this.leave(m.id)
    if (!this.game) return
    this.game.tick(dt)
    this.sinceSnap += dt
    this.flush(this.sinceSnap >= 0.066)
  }

  private flush(snap: boolean) {
    const g = this.game!
    if (g.worldDirty) {
      g.worldDirty = false
      this.cast({ type: 'world', world: g.world })
    }
    for (const { to, event } of g.drain()) {
      if (to === null) this.cast({ type: 'event', event })
      else if (this.members.get(to)?.online) this.send(to, { type: 'event', event })
    }
    if (snap) {
      this.sinceSnap = 0
      this.cast({ type: 'snap', snap: g.snap() })
    }
  }
}
