import { useSyncExternalStore } from 'react'
import type { Stats } from './perf'
import { Lobby, PlayerSnap, Result, World } from '../../shared/types'

export type Panel =
  | null
  | { kind: 'document'; title: string; text: string; pattern?: boolean[] }
  | { kind: 'breaker' } | { kind: 'safe' } | { kind: 'keypad' } | { kind: 'casebook' } | { kind: 'pause' }

export interface Prompt { label: string; kind: string; id?: number | string; hold?: boolean }

export interface Settings {
  sensitivity: number; volume: number; effects: number; ambience: number; music: number; stats: boolean; brightness: number; quality: 'low' | 'medium' | 'high' | 'ultra' | 'extreme'
  fov: number; scale: number; binds: Record<string, string>
  flashes: boolean; scares: 'full' | 'reduced'; sway: boolean; subtitles: boolean
}

export interface BenchResult { average: number; low: number; frame: number; gpu: number | null; calls: number; triangles: number; width: number; height: number; device: string; quality: string; capped: boolean }

export interface State {
  screen: 'loading' | 'menu' | 'join' | 'settings' | 'help' | 'credits' | 'lobby' | 'game' | 'results'
  name: string; id: string; lobby: Lobby | null; world: World | null; me: PlayerSnap | null; team: PlayerSnap[]
  panel: Panel; prompt: Prompt | null; says: { id: number; text: string }[]; caption: string; error: string
  stamina: number; place: string; result: Result | null; wrong: number; hurt: number; status: string
  time: number; settings: Settings; loading: number; intro: number; stats: Stats | null; bench: BenchResult | null; benching: boolean; touch: boolean; watching: string; heard: number | null; chat: { id: number; name: string; text: string }[]
}

export const BINDS: Record<string, [string, string]> = {
  forward: ['Forward', 'KeyW'], back: ['Back', 'KeyS'], left: ['Left', 'KeyA'], right: ['Right', 'KeyD'], run: ['Run', 'ShiftLeft'],
  crouch: ['Crouch', 'KeyC'], leanLeft: ['Lean left', 'KeyQ'], leanRight: ['Lean right', 'KeyR'], use: ['Use', 'KeyE'], light: ['Flashlight', 'KeyF'],
  ping: ['Point out', 'KeyV'], drop: ['Drop last item', 'KeyG'], casebook: ['Casebook', 'Tab']
}
export const keyName = (code: string) => code.replace(/^Key|^Digit/, '').replace(/Left$|Right$/, '').replace('Arrow', '')

const defaults: Settings = {
  fov: 72, scale: 1, binds: Object.fromEntries(Object.entries(BINDS).map(([k, v]) => [k, v[1]])),
  sensitivity: 1, volume: 0.8, effects: 1, ambience: 0.8, music: 0.7, stats: false, brightness: 1, quality: matchMedia('(pointer: coarse)').matches ? 'medium' : 'high',
  flashes: !matchMedia('(prefers-reduced-motion: reduce)').matches, scares: 'full', sway: !matchMedia('(prefers-reduced-motion: reduce)').matches, subtitles: true
}

export const load = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem('unaccounted.' + key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch { return fallback }
}
export const save = (key: string, value: unknown) => {
  try { localStorage.setItem('unaccounted.' + key, JSON.stringify(value)) } catch { return }
}

const merge = (s: Partial<Settings>): Settings => ({ ...defaults, ...s, binds: { ...defaults.binds, ...s.binds } })

export let state: State = {
  screen: 'loading', loading: 0, intro: -1, stats: null, bench: null, benching: false, name: load('name', ''), id: '', lobby: null, world: null, me: null, team: [], panel: null, prompt: null,
  says: [], caption: '', error: '', stamina: 1, place: '', result: null, wrong: 0, hurt: 0, status: '', time: 0,
  settings: merge(load<Partial<Settings>>('settings', {})), touch: matchMedia('(pointer: coarse)').matches, watching: '', heard: null, chat: []
}

const listeners = new Set<() => void>()
export const set = (patch: Partial<State>) => {
  let changed = false
  for (const k in patch) if (!Object.is(state[k as keyof State], patch[k as keyof State])) changed = true
  if (!changed) return
  state = { ...state, ...patch }
  listeners.forEach(f => f())
}
export const useStore = <T,>(pick: (s: State) => T): T =>
  useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, () => pick(state))

let serial = 0
export const say = (text: string) => {
  const id = ++serial
  set({ says: [...state.says.filter(s => s.text !== text).slice(-2), { id, text }] })
  setTimeout(() => set({ says: state.says.filter(s => s.id !== id) }), 6500)
}
export const pushChat = (name: string, text: string) => {
  const id = ++serial
  set({ chat: [...state.chat.slice(-4), { id, name, text }] })
  setTimeout(() => set({ chat: state.chat.filter(s => s.id !== id) }), 12000)
}
let captionTimer = 0
export const caption = (text: string) => {
  if (!state.settings.subtitles) return
  set({ caption: text })
  clearTimeout(captionTimer)
  captionTimer = window.setTimeout(() => set({ caption: '' }), 2600)
}
