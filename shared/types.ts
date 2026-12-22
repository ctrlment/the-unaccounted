export type Difficulty = 'uneasy' | 'afraid' | 'nightmare'
export type ItemKind = 'fuse' | 'medkit' | 'battery' | 'page'
export type PlayerStatus = 'ok' | 'down' | 'dead' | 'out'
export type MonsterMode =
  | 'dormant' | 'wandering' | 'listening' | 'investigating' | 'observing'
  | 'chasing' | 'searching' | 'retreating' | 'possessed'

export interface PlayerSnap {
  id: string; name: string; color: number; x: number; z: number; yaw: number; pitch: number
  light: boolean; crouch: boolean; run: boolean; hp: number; status: PlayerStatus
  hide: number; inv: ItemKind[]; battery: number; downFor: number; revive: number
  online: boolean; monster: boolean
}
export interface MonsterSnap { x: number; z: number; yaw: number; mode: MonsterMode; angry: boolean }
export interface Snap { t: number; players: PlayerSnap[]; monster: MonsterSnap }

export interface Item { id: number; kind: ItemKind; x: number; y: number; z: number; page?: number }
export interface World {
  open: boolean[]; locked: boolean[]; items: Item[]
  fuses: number; power: boolean; breaker: boolean; levers: number[]; twin: boolean
  safe: boolean; pages: (PageData | null)[]; exit: boolean; purge: boolean
  symbols: { spot: number; symbol: number; tally: number }[]
}
export interface PageData { title: string; text: string; digit: number }

export type ScareKind =
  | 'figure' | 'crossing' | 'slam' | 'phone' | 'knock' | 'steps' | 'locker'
  | 'mannequin' | 'blackout' | 'face' | 'television' | 'double'
  | 'creak' | 'chair' | 'outage' | 'glimpse' | 'breath' | 'lull'

export type GameEvent =
  | { type: 'sfx'; kind: string; x: number; z: number }
  | { type: 'say'; text: string }
  | { type: 'document'; title: string; text: string; pattern?: boolean[] }
  | { type: 'fix'; x: number; z: number }
  | { type: 'hurt'; hp: number; down: boolean }
  | { type: 'scare'; kind: ScareKind; x: number; z: number; arg: number; name: string }
  | { type: 'hush'; seconds: number }
  | { type: 'ping'; x: number; y: number; z: number; name: string; color: number }
  | { type: 'wrong'; panel: string }
  | { type: 'solved'; panel: string }
  | { type: 'end'; result: Result }

export interface Result {
  ending: 'sealed' | 'released' | 'lost'
  escaped: string[]; lost: string[]; time: number; pages: number; puzzles: number; revives: number
  hunter: string | null
}

export interface LobbyMember { id: string; name: string; color: number; ready: boolean; online: boolean }
export interface Lobby {
  code: string; host: string; members: LobbyMember[]; difficulty: Difficulty
  hunter: string | null; open: boolean; playing: boolean; solo: boolean
}

export interface MoveMsg { x: number; z: number; yaw: number; pitch: number; crouch: boolean; run: boolean }
export interface ActMsg { kind: string; id?: number | string; values?: (number | boolean)[]; x?: number; y?: number; z?: number }

export type ServerMsg =
  | { type: 'joined'; id: string; token: string; code: string }
  | { type: 'lobby'; lobby: Lobby }
  | { type: 'started' }
  | { type: 'world'; world: World }
  | { type: 'snap'; snap: Snap }
  | { type: 'event'; event: GameEvent }
  | { type: 'chat'; name: string; text: string }
  | { type: 'error'; text: string }
  | { type: 'left' }

export const WALK = 2.7
export const RUN = 4.7
export const CROUCH = 1.4
export const HUNTER_SPEED = 4.4
export const REACH = 2.5
export const COLORS = [0xc9b458, 0x6fa3b5, 0xb5645a, 0x86a86b, 0xa884b8, 0xc98a4b]
export const SYMBOL_COUNT = 8
