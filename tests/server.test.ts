import { ChildProcess, spawn } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Socket, io } from 'socket.io-client'
import { Game } from '../shared/game'
import { ServerMsg, Snap, World, Lobby, Result } from '../shared/types'
import { Bot } from './bot'

const PORT = 3911
let server: ChildProcess

class Client {
  socket: Socket
  id = ''
  token = ''
  code = ''
  lobby: Lobby | null = null
  world: World | null = null
  snap: Snap | null = null
  result: Result | null = null
  errors: string[] = []
  onFix: (x: number, z: number) => void = () => {}
  constructor() {
    this.socket = io(`http://127.0.0.1:${PORT}`, { transports: ['websocket'], forceNew: true })
    this.socket.on('m', (m: ServerMsg) => {
      if (m.type === 'joined') Object.assign(this, { id: m.id, token: m.token, code: m.code })
      if (m.type === 'lobby') this.lobby = m.lobby
      if (m.type === 'world') this.world = m.world
      if (m.type === 'snap') this.snap = m.snap
      if (m.type === 'error') this.errors.push(m.text)
      if (m.type === 'event' && m.event.type === 'fix') this.onFix(m.event.x, m.event.z)
      if (m.type === 'event' && m.event.type === 'end') this.result = m.event.result
    })
  }
  send(type: string, data?: unknown) { this.socket.emit('c', type, data) }
  get me() { return this.snap!.players.find(p => p.id === this.id)! }
}

const until = async (check: () => unknown, ms = 5000) => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out: ' + check)
    await new Promise(r => setTimeout(r, 20))
  }
}

beforeAll(async () => {
  server = spawn('npx', ['tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', GAME_SEED: '7' }, stdio: 'pipe', detached: true })
  const probe = setInterval(() => { fetch(`http://127.0.0.1:${PORT}/healthz`).then(r => { up = r.ok }).catch(() => {}) }, 200)
  await until(() => up, 15000)
  clearInterval(probe)
})
let up = false
afterAll(() => { process.kill(-server.pid!) })

describe('server', () => {
  it('runs a whole two player match over real sockets, with a disconnect, a reconnect and a new host', async () => {
    const a = new Client(), b = new Client()
    a.send('create', { name: 'Ana <b>' })
    await until(() => a.lobby)
    expect(a.code).toMatch(/^[A-Z2-9]{6}$/)
    b.send('join', { code: a.code.toLowerCase(), name: 'Ben' })
    await until(() => b.lobby?.members.length === 2)
    expect(b.lobby!.members[0].name).toBe('Ana b')
    expect(b.lobby!.host).toBe(a.id)

    b.send('start')
    a.send('configure', { difficulty: 'uneasy' })
    a.send('start')
    await until(() => a.errors.length)
    b.send('ready', true)
    await until(() => a.lobby!.members[1].ready)
    a.send('start')
    await until(() => a.snap && b.snap && a.world && b.world)
    expect(a.world!.symbols).toEqual(b.world!.symbols)
    expect(JSON.stringify([a.world, a.snap, a.lobby])).not.toContain('breaker":[')

    const late = new Client()
    late.send('join', { code: a.code, name: 'Late' })
    await until(() => late.errors.length)
    late.socket.close()

    const token = a.token, oldId = a.id
    a.socket.disconnect()
    await until(() => b.lobby!.host === b.id)
    await until(() => !b.snap!.players.find(p => p.id === oldId)!.online)
    const a2 = new Client()
    a2.send('join', { code: b.code, name: 'Ana', token })
    await until(() => a2.snap && a2.world)
    expect(a2.id).toBe(oldId)

    const answers = new Game({ seats: [{ id: 'x', name: 'x', color: 0 }], difficulty: 'uneasy', seed: 7 }).answers
    const run = (c: Client, lever: number, helper: boolean) => {
      const bot = new Bot({ move: m => c.send('move', m), act: m => c.send('act', m) }, answers, 4.4, lever, helper)
      c.onFix = (x, z) => bot.fix(x, z)
      return setInterval(() => { if (c.snap && c.world && !c.result) bot.step(0.06, { me: c.me, world: c.world, time: c.snap.t }) }, 60)
    }
    const timers = [run(a2, 0, false), run(b, 1, true)]
    await until(() => a2.result && b.result, 400000)
    timers.forEach(clearInterval)
    expect(a2.result).toEqual(b.result)
    console.log(a2.result)
    expect(a2.world!.fuses).toBe(3)

    b.send('lobby')
    await until(() => !b.lobby!.playing && !a2.lobby!.playing)
    a2.send('ready', true)
    await until(() => b.lobby!.members.find(m => m.id === a2.id)!.ready)
    b.snap = null
    b.send('start')
    await until(() => b.snap && (b.snap as Snap).t < 3)
    a2.socket.close()
    b.socket.close()
  }, 420000)

  it('reports bad codes and full lobbies', async () => {
    const host = new Client()
    host.send('create', { name: 'Host' })
    await until(() => host.lobby)
    const guests = Array.from({ length: 6 }, () => new Client())
    for (const g of guests) g.send('join', { code: host.code, name: 'G' })
    await until(() => guests.some(g => g.errors.length) && host.lobby!.members.length === 6)
    const lost = new Client()
    lost.send('join', { code: 'ZZZZZZ' })
    await until(() => lost.errors.length)
    for (const c of [host, lost, ...guests]) c.socket.close()
  })
})
