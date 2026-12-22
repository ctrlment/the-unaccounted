import { createServer } from 'node:http'
import { randomBytes, randomInt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Server, Socket } from 'socket.io'
import { Room } from '../shared/room'
import { ServerMsg } from '../shared/types'

const PORT = Number(process.env.PORT ?? 3000)
const HOST = process.env.HOST ?? '0.0.0.0'
const ORIGINS = (process.env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean)
const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 60)
const SEED = process.env.GAME_SEED ? Number(process.env.GAME_SEED) : undefined
const PUBLIC = resolve(fileURLToPath(new URL('.', import.meta.url)), process.env.PUBLIC_DIR ?? 'public')

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm', '.bin': 'application/octet-stream'
}

const http = createServer(async (req, res) => {
  const path = decodeURIComponentSafe((req.url ?? '/').split('?')[0])
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (path === '/healthz') {
    res.setHeader('Content-Type', 'application/json')
    return void res.end(JSON.stringify({ ok: true, rooms: rooms.size }))
  }
  const file = normalize(join(PUBLIC, path === '/' ? 'index.html' : path))
  if (!file.startsWith(PUBLIC)) return void res.writeHead(403).end()
  try {
    const body = await readFile(file)
    res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
    res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : /^\/(tex|gpu|level|models|props|audio|basis)\//.test(path) ? 'public, max-age=86400' : 'no-cache')
    res.end(body)
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found')
  }
})

function decodeURIComponentSafe(s: string) {
  try { return decodeURIComponent(s) } catch { return '/' }
}

const io = new Server(http, { maxHttpBufferSize: 8192, cors: ORIGINS.length ? { origin: ORIGINS } : undefined })
const rooms = new Map<string, Room>()
const sockets = new Map<string, Socket>()
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const makeId = () => randomBytes(9).toString('base64url')

function makeRoom(): Room | null {
  if (rooms.size >= MAX_ROOMS) return null
  let code = ''
  do code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
  while (rooms.has(code))
  const send = (id: string, msg: ServerMsg) => { sockets.get(`${code}/${id}`)?.emit('m', msg) }
  const room = new Room(code, send, makeId, false, SEED)
  rooms.set(code, room)
  return room
}

io.on('connection', socket => {
  let room: Room | null = null
  let id = ''
  let budget = 60
  const refill = setInterval(() => { budget = Math.min(90, budget + 45) }, 500)

  const detach = (forget: boolean) => {
    if (!room) return
    const key = `${room.code}/${id}`
    if (sockets.get(key) === socket) {
      sockets.delete(key)
      if (forget) room.leave(id)
      else room.drop(id)
    }
    room = null
    id = ''
  }

  const enter = (target: Room, name: unknown, token?: string) => {
    detach(true)
    const result = target.join(name, token, joined => {
      const key = `${target.code}/${joined}`
      const old = sockets.get(key)
      sockets.set(key, socket)
      if (old && old !== socket) old.disconnect(true)
    })
    if (!result.ok) return void socket.emit('m', { type: 'error', text: result.text } satisfies ServerMsg)
    room = target
    id = result.member.id
  }

  socket.on('c', (type: unknown, data: any) => {
    if (--budget < 0) return
    if (type === 'create' || type === 'quick') {
      const waiting = type === 'quick' ? [...rooms.values()].find(r => r.open && !r.game && r.online.length > 0 && r.members.size < 6) : null
      const target = waiting ?? makeRoom()
      if (!target) return void socket.emit('m', { type: 'error', text: 'The server is full. Try again in a few minutes.' })
      if (type === 'quick') target.open = true
      return enter(target, data?.name)
    }
    if (type === 'join') {
      const target = rooms.get(String(data?.code ?? '').toUpperCase().slice(0, 6))
      if (!target) return void socket.emit('m', { type: 'error', text: 'No lobby has that code.' })
      return enter(target, data?.name, typeof data?.token === 'string' ? data.token : undefined)
    }
    if (!room) return
    if (type === 'move') room.move(id, data)
    else if (type === 'act') room.act(id, data)
    else if (type === 'ready') room.ready(id, data)
    else if (type === 'configure') room.configure(id, data)
    else if (type === 'start') room.start(id)
    else if (type === 'lobby') room.toLobby(id)
    else if (type === 'kick') room.kick(id, data)
    else if (type === 'chat') room.chat(id, data)
    else if (type === 'leave') detach(true)
  })

  socket.on('disconnect', () => {
    clearInterval(refill)
    detach(false)
  })
})

const TICK = 0.05
let last = performance.now()
let owed = 0
setInterval(() => {
  const now = performance.now()
  owed = Math.min(0.5, owed + (now - last) / 1000)
  last = now
  while (owed >= TICK) {
    owed -= TICK
    advance(TICK)
  }
}, 25)

function advance(dt: number) {
  for (const room of [...rooms.values()]) {
    try {
      room.tick(dt)
    } catch (error) {
      console.error('room failed', room.code, error)
      rooms.delete(room.code)
      continue
    }
    room.emptySince = room.online.length ? 0 : room.emptySince + dt
    if (room.emptySince > 90) rooms.delete(room.code)
  }
}

http.listen(PORT, HOST, () => console.log(`The Unaccounted is listening on http://localhost:${PORT}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  io.close()
  http.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1500).unref()
})
