import { describe, expect, it } from 'vitest'
import { Game } from '../shared/game'
import { EXIT_DOOR, FIXTURES, ROOM, doors, findPath, grid, hides, isFloor, openSurfaces, roomAt, toCell, toWorld } from '../shared/map'
import { GameEvent } from '../shared/types'
import { Bot } from './bot'

const seat = (n: number) => ({ id: `p${n}`, name: `Player${n}`, color: 0 })

function play(count: number, seed: number, peaceful = true, limit = 900) {
  const game = new Game({ seats: Array.from({ length: count }, (_, i) => seat(i)), difficulty: 'uneasy', seed })
  if (peaceful) game.monster.timer = 0
  const bots = Array.from({ length: count }, (_, i) => new Bot(
    { move: m => game.move(`p${i}`, m), act: a => game.act(`p${i}`, a) },
    game.answers, 4.2, count > 1 ? i % 2 : null, i > 0
  ))
  const events: GameEvent[] = []
  for (let t = 0; t < limit * 20 && !game.over; t++) {
    if (peaceful) game.monster.mode = 'dormant'
    if (peaceful) game.time = Math.min(game.time, 1e9)
    game.tick(0.05)
    if (peaceful) for (const p of game.players.values()) p.safeUntil = game.time + 10
    const snap = game.snap()
    bots.forEach((b, i) => b.step(0.05, { me: snap.players[i], world: game.world, time: snap.t }))
    for (const { to, event } of game.drain()) {
      events.push(event)
      if (event.type === 'fix' && to) bots[Number(to.slice(1))].fix(event.x, event.z)
    }
  }
  return { game, events }
}

describe('map', () => {
  it('connects every room, fixture and hiding place', () => {
    const free = doors.map(() => false)
    const start = { x: 18, y: 27 }
    for (let y = 0; y < grid.length; y++) for (let x = 0; x < grid[0].length; x++) {
      if (isFloor(x, y)) expect(findPath(start.x, start.y, x, y, free), `${x},${y}`).not.toBeNull()
    }
    for (const f of [FIXTURES.generator, FIXTURES.breaker, FIXTURES.safe, FIXTURES.keypad, ...FIXTURES.levers]) {
      expect(isFloor(toCell(f.x + f.nx * 0.8), toCell(f.z + f.nz * 0.8))).toBe(true)
    }
    expect(hides.length).toBeGreaterThan(12)
    expect(openSurfaces.length).toBeGreaterThan(20)
  })
})

describe('puzzles', () => {
  it('never puts required items behind the locks they open, for 300 seeds', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const g = new Game({ seats: [seat(0)], difficulty: 'afraid', seed })
      const fuses = g.world.items.filter(i => i.kind === 'fuse')
      expect(fuses).toHaveLength(3)
      for (const i of [...fuses, ...g.world.items.filter(i => i.page === 0)]) {
        expect([ROOM.vault, ROOM.containment]).not.toContain(roomAt(i.x, i.z))
      }
    }
  })

  it('solo matches can be completed with legal movement, for 12 seeds', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { game } = play(1, seed)
      expect(game.over, `seed ${seed}`).toMatchObject({ ending: 'sealed', puzzles: 5, pages: 4, escaped: ['Player0'] })
    }
  })

  it('cooperative matches need two people on the levers inside six seconds', () => {
    for (const seed of [3, 9]) {
      const { game } = play(2, seed)
      expect(game.over).toMatchObject({ ending: 'sealed', puzzles: 5 })
      expect(game.over!.escaped).toHaveLength(2)
    }
  })

  it('rejects wrong answers, remote actions and unpowered panels', () => {
    const g = new Game({ seats: [seat(0)], difficulty: 'afraid', seed: 5 })
    g.act('p0', { kind: 'keypad', values: g.answers.code })
    expect(g.world.exit).toBe(false)
    g.world.power = true
    const p = g.players.get('p0')!
    p.x = FIXTURES.keypad.x
    p.z = FIXTURES.keypad.z - 0.8
    g.act('p0', { kind: 'keypad', values: g.answers.code.map(n => (n + 1) % 10) })
    expect(g.world.exit).toBe(false)
    g.act('p0', { kind: 'keypad', values: g.answers.code })
    expect(g.world.exit).toBe(true)
    expect(g.world.open[EXIT_DOOR]).toBe(true)
    g.act('p0', { kind: 'breaker', values: g.answers.breaker })
    expect(g.world.breaker).toBe(false)
  })
})

describe('movement', () => {
  it('refuses teleporting and walking through walls', () => {
    const g = new Game({ seats: [seat(0)], difficulty: 'afraid', seed: 5 })
    for (let i = 0; i < 20; i++) g.tick(0.05)
    const p = g.players.get('p0')!
    const { x, z } = p
    g.move('p0', { x: x + 12, z, yaw: 0, pitch: 0, crouch: false, run: true })
    expect(p.x).toBe(x)
    g.move('p0', { x: NaN, z, yaw: 0, pitch: 0, crouch: false, run: true })
    expect(p.x).toBe(x)
    expect(g.drain().some(o => o.event.type === 'fix')).toBe(true)
  })
})

describe('the remnant', () => {
  const duel = (difficulty: 'afraid' | 'nightmare' = 'afraid', n = 1) => {
    const g = new Game({ seats: Array.from({ length: n }, (_, i) => seat(i)), difficulty, seed: 11 })
    g.monster.mode = 'wandering'
    g.monster.x = toWorld(18)
    g.monster.z = toWorld(21)
    g.monster.yaw = Math.PI
    g.players.get('p0')!.x = toWorld(18)
    g.players.get('p0')!.z = toWorld(27)
    g.world.open.fill(true)
    return g
  }

  it('chases what it can see and hurts it', () => {
    const g = duel()
    for (let i = 0; i < 400 && g.players.get('p0')!.hp === 100; i++) g.tick(0.05)
    expect(g.players.get('p0')!.hp).toBeLessThan(100)
    expect(g.monster.mode).toBe('retreating')
  })

  it('cannot see through closed doors', () => {
    const g = duel()
    g.world.open.fill(false)
    g.world.locked.fill(true)
    for (let i = 0; i < 20; i++) g.tick(0.05)
    expect(g.monster.mode).not.toBe('chasing')
  })

  it('downs, allows a revive, and ends the match when everyone is lost', () => {
    const g = duel('nightmare', 2)
    const a = g.players.get('p0')!, b = g.players.get('p1')!
    b.x = toWorld(16)
    b.z = toWorld(27)
    b.safeUntil = 1e9
    for (let i = 0; i < 400 && a.status === 'ok'; i++) g.tick(0.05)
    expect(a.status).toBe('down')
    b.x = a.x + 1
    b.z = a.z
    g.act('p1', { kind: 'revive', id: 'p0' })
    for (let i = 0; i < 90; i++) g.tick(0.05)
    expect(a.status).toBe('ok')
    a.status = b.status = 'down'
    a.downFor = b.downFor = 30
    g.tick(0.05)
    expect(g.over?.ending).toBe('lost')
  })

  it('stays inside the building and never gets stuck over 20 minutes', () => {
    const g = new Game({ seats: [seat(0)], difficulty: 'afraid', seed: 21 })
    const visited = new Set<number>()
    for (let i = 0; i < 24000; i++) {
      g.players.get('p0')!.safeUntil = 1e9
      g.tick(0.05)
      g.drain()
      expect(isFloor(toCell(g.monster.x), toCell(g.monster.z))).toBe(true)
      visited.add(roomAt(g.monster.x, g.monster.z))
    }
    expect(visited.size).toBeGreaterThan(6)
  })

  it('can be controlled by a player', () => {
    const g = new Game({ seats: [seat(0), seat(1)], difficulty: 'nightmare', hunter: 'p1', seed: 4 })
    for (let i = 0; i < 400; i++) g.tick(0.05)
    const m = g.players.get('p1')!, v = g.players.get('p0')!
    v.secondWinds = 0
    m.x = v.x
    m.z = v.z - 1.2
    g.act('p1', { kind: 'attack' })
    expect(v.status).toBe('down')
    g.tick(0.05)
    expect(g.over).toMatchObject({ ending: 'lost', hunter: 'Player1' })
  })
})

describe('saving', () => {
  it('restores a solo match exactly and lets it be finished', () => {
    const g = new Game({ seats: [seat(0)], difficulty: 'uneasy', seed: 6 })
    g.act('p0', { kind: 'light' })
    g.world.power = true
    g.time = 140
    const again = Game.load(g.save(), { seats: [seat(0)], difficulty: 'uneasy' })!
    expect(again.world).toEqual(g.world)
    expect(again.answers).toEqual(g.answers)
    expect(again.snap()).toEqual(g.snap())
    const p = again.players.get('p0')!
    p.x = FIXTURES.keypad.x
    p.z = FIXTURES.keypad.z - 0.8
    again.act('p0', { kind: 'keypad', values: g.answers.code })
    expect(again.world.exit).toBe(true)
    expect(Game.load('{broken', { seats: [seat(0)], difficulty: 'uneasy' })).toBeNull()
  })
})

describe('scares', () => {
  it('offers eighteen kinds and fires a varied set over time', () => {
    const g = new Game({ seats: [seat(0), seat(1)], difficulty: 'uneasy', seed: 8 })
    const seen = new Set<string>()
    for (let i = 0; i < 72000; i++) {
      g.monster.mode = 'dormant'
      g.world.power = true
      if (i % 900 === 0) g.world.open.forEach((_, d) => { g.world.open[d] = i % 1800 === 0 })
      for (const p of g.players.values()) p.safeUntil = 1e9
      g.tick(0.05)
      for (const { event } of g.drain()) if (event.type === 'scare') seen.add(event.kind)
      if (i % 200 === 0) for (const p of g.players.values()) p.yaw += 1
    }
    expect(seen.size).toBeGreaterThanOrEqual(15)
  })

  it('does not keep a fixed rhythm and never repeats an event straight away', () => {
    const g = new Game({ seats: [seat(0), seat(1)], difficulty: 'uneasy', seed: 31 })
    const at: number[] = [], kinds: string[] = []
    for (let i = 0; i < 72000; i++) {
      g.monster.mode = 'dormant'
      g.world.power = true
      for (const p of g.players.values()) p.safeUntil = 1e9
      g.tick(0.05)
      for (const { event } of g.drain()) if (event.type === 'scare') {
        at.push(g.time)
        kinds.push(event.kind)
      }
    }
    const gaps = at.slice(1).map((t, i) => t - at[i])
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
    const spread = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length)
    expect(gaps.length).toBeGreaterThan(40)
    expect(spread / mean).toBeGreaterThan(0.35)
    expect(kinds.some((k, i) => i > 0 && k === kinds[i - 1])).toBe(false)
  })
})
