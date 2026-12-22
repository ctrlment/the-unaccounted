import { Socket, io } from 'socket.io-client'
import { Room } from '../../shared/room'
import { GameEvent, ServerMsg, Snap } from '../../shared/types'
import { load, pushChat, save, say, set, state } from './store'

export const SOLO_BUILD = import.meta.env.MODE === 'solo'
const SERVER = import.meta.env.VITE_SERVER_URL as string | undefined

type Seat = { code: string; token: string }
export const snaps: { at: number; snap: Snap }[] = []
export const onEvent = new Set<(e: GameEvent) => void>()

let socket: Socket | null = null
let local: Room | null = null
let localId = ''
let timer = 0
let seat: Seat | null = null

const receive = (m: ServerMsg) => {
  switch (m.type) {
    case 'joined':
      set({ id: m.id, error: '' })
      if (!local) {
        seat = { code: m.code, token: m.token }
        save('seat', seat)
        history.replaceState(null, '', `?room=${m.code}`)
      }
      break
    case 'lobby':
      set({ lobby: m.lobby, status: '' })
      if (!m.lobby.playing && !m.lobby.solo) set({ screen: 'lobby', panel: null, world: null })
      break
    case 'started':
      snaps.length = 0
      set({ screen: 'game', panel: null, result: null, prompt: null, says: [], me: null, hurt: 0 })
      break
    case 'world': set({ world: m.world }); break
    case 'snap':
      snaps.push({ at: performance.now(), snap: m.snap })
      if (snaps.length > 12) snaps.shift()
      break
    case 'event':
      if (m.event.type === 'say') say(m.event.text)
      if (m.event.type === 'document') set({ panel: { kind: 'document', title: m.event.title, text: m.event.text, pattern: m.event.pattern } })
      if (m.event.type === 'wrong') set({ wrong: state.wrong + 1 })
      if (m.event.type === 'solved' && state.panel?.kind === (m.event.panel === 'safe' ? 'safe' : m.event.panel)) set({ panel: null })
      if (m.event.type === 'end') {
        const result = m.event.result
        setTimeout(() => state.screen === 'game' && set({ screen: 'results', result, panel: null }), 2200)
      }
      onEvent.forEach(f => f((m as { event: GameEvent }).event))
      break
    case 'chat': pushChat(m.name, m.text); break
    case 'error': set({ error: m.text, status: '' }); break
    case 'left':
      forget()
      set({ screen: 'menu', lobby: null, error: 'The host removed you from the lobby.' })
      break
  }
}

const forget = () => {
  seat = null
  save('seat', null)
  history.replaceState(null, '', location.pathname)
}

const connect = () => {
  if (socket) return socket
  socket = SERVER ? io(SERVER) : io({ path: location.pathname.replace(/[^/]*$/, '') + 'socket.io' })
  socket.on('m', receive)
  socket.on('connect', () => {
    if (state.status.startsWith('Connection lost') && seat) socket!.emit('c', 'join', { ...seat, name: state.name })
  })
  socket.on('disconnect', () => { if (state.lobby) set({ status: 'Connection lost. Reconnecting.' }) })
  socket.on('connect_error', () => { if (!state.lobby) set({ error: 'Cannot reach the game server.', status: '' }) })
  return socket
}

export const send = (type: string, data?: unknown) => {
  if (local) {
    if (type === 'move') local.move(localId, data as never)
    else if (type === 'act') local.act(localId, data as never)
    return
  }
  socket?.emit('c', type, data)
}

export const online = (type: 'create' | 'quick' | 'join', code = '') => {
  stopLocal()
  set({ error: '', status: 'Opening a channel.' })
  const old = load<Seat | null>('seat', null)
  connect().emit('c', type, { name: state.name, code, token: old?.code === code.toUpperCase() ? old.token : undefined })
}

const stopLocal = () => {
  clearInterval(timer)
  local = null
}

type Difficulty = 'uneasy' | 'afraid' | 'nightmare'
interface Saved { difficulty: Difficulty; data: string; time: number }
export const savedGame = () => load<Saved | null>('solo', null)

export const playSolo = (difficulty: Difficulty, saved?: Saved) => {
  stopLocal()
  const room = new Room('SOLO', (id, m) => {
    localId = id
    if (m.type === 'event' && m.event.type === 'end') save('solo', null)
    receive(structuredClone(m))
  }, () => Math.random().toString(36).slice(2, 11), true)
  local = room
  const joined = room.join(state.name || 'You')
  if (!joined.ok) return
  localId = joined.member.id
  room.configure(localId, { difficulty })
  if (!saved || !room.resume(localId, saved.data)) room.start(localId)
  let last = performance.now(), since = 0
  timer = window.setInterval(() => {
    const now = performance.now()
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    if (state.panel?.kind === 'pause' || document.hidden) return
    room.tick(dt)
    since += dt
    if (since > 5) {
      since = 0
      keep()
    }
  }, 50)
}

const keep = () => {
  const g = local?.game
  if (!g || g.over || g.time < 10) return
  save('solo', { difficulty: local!.difficulty, data: g.save(), time: g.time } satisfies Saved)
}

export const isSolo = () => !!local

export const leave = () => {
  if (local) {
    keep()
    stopLocal()
  } else {
    send('leave')
    forget()
  }
  snaps.length = 0
  set({ screen: 'menu', lobby: null, world: null, me: null, panel: null, result: null, status: '', error: '' })
}

export const invite = () => `${location.origin}${location.pathname}?room=${state.lobby?.code ?? ''}`
export const invitedTo = () => (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
export const hasSeat = (code: string) => load<Seat | null>('seat', null)?.code === code
