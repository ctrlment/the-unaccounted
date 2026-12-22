import { ChildProcess, spawn } from 'node:child_process'
import { Server, Socket as Tcp, connect, createServer } from 'node:net'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Socket, io } from 'socket.io-client'
import { Game } from '../shared/game'
import { Lobby, PlayerSnap, Result, ServerMsg, Snap, World } from '../shared/types'
import { Bot } from './bot'

const PORT = 3921, ROUGH = 3922
let server: ChildProcess, proxy: Server
const wires = new Set<Tcp>()
const chaos = { delay: 90, jitter: 60, stall: 0.02, stallFor: 260, stalls: 0, chunks: 0 }

const relay = (from: Tcp, to: Tcp) => {
  let free = 0
  const line: (string | Uint8Array)[] = []
  from.on('data', data => {
    chaos.chunks++
    const lost = Math.random() < chaos.stall
    if (lost) chaos.stalls++
    const due = Math.max(free, Date.now() + chaos.delay + Math.random() * chaos.jitter + (lost ? chaos.stallFor : 0))
    free = due
    line.push(data)
    setTimeout(() => {
      const next = line.shift()!
      if (!to.destroyed) to.write(next)
    }, due - Date.now())
  })
  from.on('close', () => to.destroy())
  from.on('error', () => to.destroy())
}

class Client {
  socket: Socket
  id = ''
  token = ''
  code = ''
  lobby: Lobby | null = null
  world: World | null = null
  snap: Snap | null = null
  result: Result | null = null
  history = new Map<number, string>()
  arrivals: number[] = []
  bot: Bot | null = null
  timer: ReturnType<typeof setInterval> | null = null
  constructor(readonly name: string, readonly rough: boolean) {
    this.socket = io(`http://127.0.0.1:${rough ? ROUGH : PORT}`, { transports: ['websocket'], forceNew: true, reconnection: false })
    this.socket.on('m', (m: ServerMsg) => {
      if (m.type === 'joined') Object.assign(this, { id: m.id, token: m.token, code: m.code })
      if (m.type === 'lobby') this.lobby = m.lobby
      if (m.type === 'world') this.world = m.world
      if (m.type === 'snap') {
        this.snap = m.snap
        this.history.set(m.snap.t, JSON.stringify(m.snap))
        this.arrivals.push(performance.now())
      }
      if (m.type === 'event' && m.event.type === 'fix') this.bot?.fix(m.event.x, m.event.z)
      if (m.type === 'event' && m.event.type === 'end') this.result = m.event.result
    })
  }
  send(type: string, data?: unknown) { this.socket.emit('c', type, data) }
  get me() { return this.snap?.players.find(p => p.id === this.id) as PlayerSnap }
  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}

const until = async (check: () => unknown, ms = 8000) => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out: ' + check)
    await new Promise(r => setTimeout(r, 15))
  }
}

beforeAll(async () => {
  server = spawn('npx', ['tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', GAME_SEED: '7' }, stdio: 'pipe', detached: true })
  server.stderr!.on('data', d => console.log('server says', String(d)))
  server.on('exit', (code, signal) => console.log('server left', code, signal))
  proxy = createServer(client => {
    const up = connect(PORT, '127.0.0.1')
    wires.add(client)
    client.on('close', () => wires.delete(client))
    relay(client, up)
    relay(up, client)
  }).listen(ROUGH, '127.0.0.1')
  let up = false
  const probe = setInterval(() => { fetch(`http://127.0.0.1:${PORT}/healthz`).then(r => { up = r.ok }).catch(() => {}) }, 200)
  await until(() => up, 15000)
  clearInterval(probe)
})
afterAll(() => {
  proxy.close()
  for (const w of wires) w.destroy()
  process.kill(-server.pid!)
})

it('keeps six players in step on a bad connection through races, departures, deaths and a finished match', async () => {
  const report: Record<string, unknown> = {}
  const host = new Client('Host', true)
  host.send('create', { name: 'Host' })
  await until(() => host.lobby)
  const others = ['Ada', 'Bo', 'Cy', 'Di', 'Ed'].map((n, i) => new Client(n, i % 2 === 0))
  for (const c of others) c.send('join', { code: host.code, name: c.name })
  await until(() => host.lobby!.members.length === 6)
  expect(new Set(host.lobby!.members.map(m => m.id)).size).toBe(6)
  expect(new Set(host.lobby!.members.map(m => m.color)).size).toBe(6)
  for (const c of others) c.send('ready', true)
  host.send('configure', { difficulty: 'uneasy' })
  await until(() => host.lobby!.members.slice(1).every(m => m.ready) && host.lobby!.difficulty === 'uneasy')
  let all = [host, ...others]
  host.send('start')
  await until(() => all.every(c => c.snap && c.world))

  const answers = new Game({ seats: [{ id: 'x', name: 'x', color: 0 }], difficulty: 'uneasy', seed: 7 }).answers
  const equip = (c: Client, lever: number, helper: boolean) => {
    c.bot = new Bot({ move: m => c.send('move', m), act: m => c.send('act', m) }, answers, 4.3, lever, helper, 0.5)
    c.bot.fix(c.me.x, c.me.z)
  }
  all.forEach((c, i) => equip(c, i % 2, i > 1))

  const prize = host.world!.items.filter(i => i.kind === 'fuse').sort((a, b) => Math.hypot(a.x - host.me.x, a.z - host.me.z) - Math.hypot(b.x - host.me.x, b.z - host.me.z))[0]
  const near = () => all.filter(c => Math.hypot(c.bot!.x - prize.x, c.bot!.z - prize.z) < 1.8)
  const crowd = setInterval(() => {
    for (const c of all) if (c.me.status === 'ok' && !near().includes(c)) (c.bot as any).wait -= 0.06, (c.bot as any).walk(0.06, prize.x, prize.z, c.world)
  }, 60)
  await until(() => near().length >= 4, 60000)
  await new Promise(r => setTimeout(r, 1200))
  clearInterval(crowd)
  const rivals = near()
  const asked = performance.now()
  for (const c of rivals) for (let k = 0; k < 3; k++) c.send('act', { kind: 'item', id: prize.id })
  await until(() => all.every(c => !c.world!.items.some(i => i.id === prize.id)))
  report.pickupSeenByAllMs = Math.round(performance.now() - asked)
  await new Promise(r => setTimeout(r, 600))
  expect(host.snap!.players.reduce((n, p) => n + p.inv.filter(i => i === 'fuse').length, 0)).toBe(1)
  report.playersGrabbingOneItem = rivals.length

  const leaver = others[4]
  leaver.send('leave')
  await until(() => host.snap!.players.length === 5)
  leaver.socket.close()
  all = all.filter(c => c !== leaver)

  const oldHost = host.id, token = host.token
  host.socket.disconnect()
  await until(() => others[0].lobby!.host !== oldHost)
  await until(() => !others[0].snap!.players.find(p => p.id === oldHost)!.online)
  report.newHostAfterDeparture = others[0].lobby!.members.find(m => m.id === others[0].lobby!.host)!.name
  await new Promise(r => setTimeout(r, 2500))
  const back = new Client('Host', true)
  back.send('join', { code: others[0].code, name: 'Host', token })
  await until(() => back.snap && back.world)
  expect(back.id).toBe(oldHost)
  equip(back, 0, false)
  all = [back, ...others.slice(0, 4)]

  let downs = 0, revives = 0
  const was = new Map<string, string>()
  const bait = others[3]
  let caught = false
  for (const c of all) c.timer = setInterval(() => {
    if (!c.snap || !c.world || c.result || !c.me) return
    if (c === others[0]) for (const p of c.snap.players) {
      const old = was.get(p.id)
      if (old && old !== p.status) {
        if (p.status === 'down') downs++
        if (old === 'down' && p.status === 'ok') revives++
      }
      was.set(p.id, p.status)
    }
    if (c === bait && !caught && c.world.power) {
      if (c.me.status !== 'ok') caught = true
      else {
        ;(c.bot as any).wait -= 0.06
        return (c.bot as any).walk(0.06, c.snap.monster.x, c.snap.monster.z, c.world)
      }
    }
    c.bot!.step(0.06, { me: c.me, world: c.world, time: c.snap.t, team: c === others[1] || c === others[2] ? c.snap.players : undefined })
  }, 60)
  const watch = process.env.STRESS_LOG ? setInterval(() => {
    const w = back.world!
    console.log(back.snap!.t.toFixed(0), JSON.stringify({ fuses: w.fuses, power: w.power, twin: w.twin, breaker: w.breaker, safe: w.safe, exit: w.exit, left: w.items.map(i => i.kind[0]).join('') }), back.snap!.monster.mode,
      back.snap!.players.map((p, i) => `${p.name}:${p.status}:${Math.round(p.hp)}@${p.x.toFixed(0)},${p.z.toFixed(0)}[${p.inv.map(k => k[0]).join('')}]`).join(' '), all.map(c => c.bot && `${c.bot.x.toFixed(0)},${c.bot.z.toFixed(0)}`).join(' '))
  }, 15000) : null
  await until(() => all.every(c => c.result), 540000)
  if (watch) clearInterval(watch)
  all.forEach(c => c.stop())
  for (const c of all) expect(c.result).toEqual(all[0].result)
  await new Promise(r => setTimeout(r, 800))
  for (const c of all) expect(c.world).toEqual(all[0].world)

  let compared = 0
  for (const [t, body] of others[0].history) for (const c of all.slice(2)) {
    const same = c.history.get(t)
    if (same === undefined) continue
    compared++
    expect(same).toBe(body)
  }
  expect(compared).toBeGreaterThan(1000)
  const gaps = others[0].arrivals.slice(1).map((v, i) => v - others[0].arrivals[i]).sort((a, b) => a - b)
  Object.assign(report, {
    downs, revives, outcome: all[0].result, snapshotsCompared: compared, chunks: chaos.chunks, stalledChunks: chaos.stalls,
    roughSnapshotGapMs: { median: Math.round(gaps[gaps.length >> 1]), p99: Math.round(gaps[Math.floor(gaps.length * 0.99)]), worst: Math.round(gaps[gaps.length - 1]) }
  })
  console.log(JSON.stringify(report, null, 1))
  expect(downs).toBeGreaterThan(0)
  for (const c of all) c.socket.close()
}, 600000)
