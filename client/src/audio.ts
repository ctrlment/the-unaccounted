import { caption, state } from './store'

let ctx: AudioContext | null = null
let master: GainNode
let wet: ConvolverNode
let hiss: AudioBuffer
let dread: GainNode
let chase: GainNode
let rain: GainNode
let beat = 0
let hum: GainNode
let hushed = 0
let blocked: (x: number, z: number) => boolean = () => false
export const occlude = (f: typeof blocked) => { blocked = f }

const noiseBuffer = (c: AudioContext, seconds: number, decay = 0) => {
  const b = c.createBuffer(decay ? 2 : 1, c.sampleRate * seconds, c.sampleRate)
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (decay ? (1 - i / d.length) ** decay : 1)
  }
  return b
}

export const unlock = () => {
  if (ctx) return void (ctx.state === 'suspended' && ctx.resume())
  try { ctx = new AudioContext() } catch { return }
  master = ctx.createGain()
  const limit = ctx.createDynamicsCompressor()
  master.connect(limit).connect(ctx.destination)
  hiss = noiseBuffer(ctx, 2)
  wet = ctx.createConvolver()
  wet.buffer = noiseBuffer(ctx, 2.4, 3)
  const back = ctx.createGain()
  back.gain.value = 0.35
  wet.connect(back).connect(master)
  dread = ctx.createGain()
  dread.gain.value = 0.1
  for (const f of [41, 43.4, 61.7]) {
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.value = f
    const lp = ctx.createBiquadFilter()
    lp.frequency.value = 130
    o.connect(lp).connect(dread)
    o.start()
  }
  dread.connect(master)
  chase = ctx.createGain()
  chase.gain.value = 0
  for (const f of [98, 104, 147.5]) {
    const o = ctx.createOscillator()
    o.type = 'square'
    o.frequency.value = f
    const lp = ctx.createBiquadFilter()
    lp.frequency.value = 420
    const trem = ctx.createGain()
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 5.2
    lfo.connect(trem.gain)
    lfo.start()
    o.connect(lp).connect(trem).connect(chase)
    o.start()
  }
  chase.connect(master)
  rain = ctx.createGain()
  rain.gain.value = 0
  const r = ctx.createBufferSource()
  r.buffer = hiss
  r.loop = true
  const rp = ctx.createBiquadFilter()
  rp.type = 'bandpass'
  rp.frequency.value = 1800
  rp.Q.value = 0.4
  r.connect(rp).connect(rain).connect(master)
  r.start()
  hum = ctx.createGain()
  hum.gain.value = 0
  for (const [f, g] of [[100, 0.5], [200, 0.3], [400, 0.08]]) {
    const o = ctx.createOscillator(), a = ctx.createGain()
    o.frequency.value = f + 0.3
    a.gain.value = g
    o.connect(a).connect(hum)
    o.start()
  }
  hum.connect(master)
  volume()
}

export const hush = (seconds: number) => {
  if (!ctx) return
  hushed = performance.now() + seconds * 1000
  dread.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.5)
  hum.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2)
}

export const volume = () => { if (ctx) master.gain.value = state.settings.volume }

export const ambience = (opts: { rain?: boolean; chase?: number; hum?: number; dread?: number }) => {
  if (!ctx) return
  const t = ctx.currentTime
  if (opts.rain !== undefined) rain.gain.setTargetAtTime(opts.rain ? 0.14 : 0, t, 0.8)
  if (performance.now() > hushed) {
    if (opts.dread !== undefined) dread.gain.setTargetAtTime(0.05 + opts.dread * 0.11, t, 1.5)
    if (opts.hum !== undefined) hum.gain.setTargetAtTime(opts.hum * 0.022, t, 0.4)
  }
  if (opts.chase !== undefined) chase.gain.setTargetAtTime(opts.chase * 0.07, t, 0.35)
}

export const listen = (x: number, z: number, yaw: number) => {
  if (!ctx) return
  const l = ctx.listener
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw)
  if (l.positionX) {
    l.positionX.value = x
    l.positionY.value = 1.6
    l.positionZ.value = z
    l.forwardX.value = fx
    l.forwardY.value = 0
    l.forwardZ.value = fz
  } else {
    l.setPosition(x, 1.6, z)
    l.setOrientation(fx, 0, fz, 0, 1, 0)
  }
}

interface Voice { at?: { x: number; z: number }; gain: number; delay?: number }

const outlet = (v: Voice) => {
  const g = ctx!.createGain()
  g.gain.value = v.gain
  if (v.at) {
    const p = ctx!.createPanner()
    p.panningModel = state.settings.quality === 'low' ? 'equalpower' : 'HRTF'
    p.refDistance = 2
    p.rolloffFactor = 1.5
    p.positionX.value = v.at.x
    p.positionY.value = 1.4
    p.positionZ.value = v.at.z
    if (blocked(v.at.x, v.at.z)) {
      const wall = ctx!.createBiquadFilter()
      wall.frequency.value = 460
      g.gain.value *= 0.8
      g.connect(wall).connect(p)
    } else g.connect(p)
    p.connect(master)
    p.connect(wet)
  } else g.connect(master)
  return g
}

const burst = (v: Voice, freq: number, q: number, length: number, type: BiquadFilterType = 'bandpass', end = freq) => {
  if (!ctx) return
  const t = ctx.currentTime + (v.delay ?? 0)
  const s = ctx.createBufferSource()
  s.buffer = hiss
  const f = ctx.createBiquadFilter()
  f.type = type
  f.Q.value = q
  f.frequency.setValueAtTime(freq, t)
  f.frequency.exponentialRampToValueAtTime(end, t + length)
  const e = ctx.createGain()
  e.gain.setValueAtTime(0.0001, t)
  e.gain.exponentialRampToValueAtTime(1, t + 0.008)
  e.gain.exponentialRampToValueAtTime(0.0001, t + length)
  s.connect(f).connect(e).connect(outlet(v))
  s.start(t, Math.random())
  s.stop(t + length + 0.05)
}

const tone = (v: Voice, from: number, to: number, length: number, type: OscillatorType = 'sine') => {
  if (!ctx) return
  const t = ctx.currentTime + (v.delay ?? 0)
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(from, t)
  o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + length)
  const e = ctx.createGain()
  e.gain.setValueAtTime(0.0001, t)
  e.gain.exponentialRampToValueAtTime(1, t + 0.012)
  e.gain.exponentialRampToValueAtTime(0.0001, t + length)
  o.connect(e).connect(outlet(v))
  o.start(t)
  o.stop(t + length + 0.05)
}

export type Ground = 'tile' | 'wet' | 'metal'
export const step = (at: { x: number; z: number } | undefined, run: boolean, ground: Ground = 'tile') => {
  const gain = (run ? 0.42 : 0.18) * (0.8 + Math.random() * 0.4), k = 0.85 + Math.random() * 0.35
  burst({ at, gain }, 250 * k, 1.2, 0.1, 'lowpass', 70)
  burst({ at, gain: gain * 0.35, delay: 0.035 }, 1500 * k, 1.6, 0.045)
  if (ground === 'wet') burst({ at, gain: gain * 0.7, delay: 0.02 }, 2600 * k, 0.9, 0.16, 'bandpass', 900)
  if (ground === 'metal') tone({ at, gain: gain * 0.6 }, 190 * k, 150 * k, 0.25, 'triangle')
}

const words: Record<string, string> = {
  open: 'Door opens', close: 'Door closes', burst: 'A door is forced open', locked: 'Locked', scream: 'It has seen someone', wake: 'Something wakes',
  alarm: 'Alarm', attack: 'It strikes', locker: 'A locker is torn open', power: 'The generator catches', purge: 'Purge sirens',
  phone: 'A telephone is ringing', knock: 'Knocking inside the wall', steps: 'Footsteps behind you', shake: 'A locker is shaking', slam: 'A door slams', creak: 'A door opens by itself', clang: 'Something metal falls, far off', groan: 'The building settles'
}

export const play = (kind: string, at?: { x: number; z: number }, near = true) => {
  if (words[kind] && near) caption(words[kind])
  if (!ctx) return
  const soft = state.settings.scares === 'reduced' ? 0.4 : 1
  switch (kind) {
    case 'open':
    case 'close':
      tone({ at, gain: 0.12 }, 320, 190, 0.5, 'sawtooth')
      burst({ at, gain: 0.7, delay: 0.35 }, 300, 1, 0.16, 'lowpass', 60)
      break
    case 'burst':
    case 'slam':
      burst({ at, gain: 1.6 * soft }, 900, 0.6, 0.5, 'lowpass', 50)
      tone({ at, gain: 1 * soft }, 90, 32, 0.5)
      break
    case 'locked': burst({ at, gain: 0.5 }, 1500, 4, 0.06); burst({ at, gain: 0.5, delay: 0.12 }, 1200, 4, 0.06); break
    case 'hide': burst({ at, gain: 0.5 }, 700, 2, 0.25, 'bandpass', 300); break
    case 'pickup': burst({ at, gain: 0.35 }, 2600, 1, 0.12); break
    case 'drop': burst({ at, gain: 0.6 }, 500, 1, 0.12, 'lowpass', 90); break
    case 'fuse': tone({ at, gain: 0.3 }, 1200, 200, 0.2, 'square'); break
    case 'lever': burst({ at, gain: 1 }, 700, 3, 0.2, 'bandpass', 160); break
    case 'solved': tone({ at, gain: 0.4 }, 330, 330, 0.5, 'triangle'); tone({ at, gain: 0.4, delay: 0.2 }, 495, 495, 0.9, 'triangle'); break
    case 'alarm': for (let i = 0; i < 4; i++) tone({ at, gain: 0.5, delay: i * 0.4 }, 620, 480, 0.35, 'square'); break
    case 'power': tone({ at, gain: 0.9 }, 28, 110, 2.6, 'sawtooth'); break
    case 'purge': for (let i = 0; i < 6; i++) tone({ gain: 0.18, delay: i * 1.1 }, 210, 420, 1, 'sawtooth'); break
    case 'tread': tone({ at, gain: 1.1 }, 74, 34, 0.24); burst({ at, gain: 0.4 }, 380, 1, 0.12, 'lowpass', 80); break
    case 'wake': tone({ gain: 0.3 }, 46, 30, 3.5, 'sawtooth'); break
    case 'scream':
      tone({ at, gain: 1.4 * soft }, 420, 1250, 0.9, 'sawtooth')
      tone({ at, gain: 1.2 * soft }, 437, 1180, 1.1, 'sawtooth')
      burst({ at, gain: 1.4 * soft }, 2400, 0.8, 1.2, 'bandpass', 700)
      break
    case 'swipe': burst({ at, gain: 0.8 }, 1800, 1, 0.25, 'bandpass', 300); break
    case 'attack': burst({ at, gain: 1.6 * soft }, 1200, 0.5, 0.35, 'lowpass', 70); tone({ at, gain: 1 * soft }, 150, 40, 0.4, 'sawtooth'); break
    case 'locker':
    case 'shake': for (let i = 0; i < 7; i++) burst({ at, gain: 1 * soft, delay: i * 0.11 + Math.random() * 0.04 }, 900, 2.5, 0.09); break
    case 'gasp': burst({ at, gain: 0.5 }, 900, 1.4, 0.7, 'bandpass', 2100); break
    case 'phone': for (let r = 0; r < 3; r++) for (let i = 0; i < 12; i++) tone({ at, gain: 0.35, delay: r * 2.4 + i * 0.07 }, i % 2 ? 1180 : 940, i % 2 ? 1180 : 940, 0.07, 'triangle'); break
    case 'knock': for (const d of [0, 0.32, 0.64, 1.7]) burst({ at, gain: 1.4, delay: d }, 260, 2, 0.12, 'lowpass', 70); break
    case 'steps': for (let i = 0; i < 6; i++) burst({ at, gain: 0.9, delay: i * 0.42 }, 260, 1.2, 0.12, 'lowpass', 70); break
    case 'whisper': for (let i = 0; i < 9; i++) burst({ at, gain: 0.35, delay: i * 0.16 }, 2200 + Math.random() * 1800, 5, 0.14); break
    case 'sting':
      tone({ gain: 0.5 * soft }, 233, 220, 1.4, 'sawtooth')
      tone({ gain: 0.5 * soft }, 247, 262, 1.4, 'sawtooth')
      burst({ gain: 0.7 * soft }, 3000, 0.6, 0.7, 'bandpass', 500)
      break
    case 'thunder': burst({ gain: 0.7 }, 420, 0.4, 3.2, 'lowpass', 40); break
    case 'creak': {
      let f = 210 + Math.random() * 90
      for (let i = 0; i < 9; i++) {
        const g = f * (1 + (Math.random() - 0.35) * 0.22)
        tone({ at, gain: 0.16, delay: i * 0.17 }, f, g, 0.2, 'sawtooth')
        f = g
      }
      break
    }
    case 'drip': tone({ at, gain: 0.3 }, 1500 + Math.random() * 500, 700, 0.07); tone({ at, gain: 0.12, delay: 0.09 }, 900, 1500, 0.06); break
    case 'clang': tone({ at, gain: 0.5 }, 210, 196, 1.6, 'triangle'); tone({ at, gain: 0.3 }, 563, 540, 1.1, 'triangle'); burst({ at, gain: 0.5 }, 900, 1, 0.08); break
    case 'groan': tone({ at, gain: 0.35 }, 58, 41, 3.2, 'sawtooth'); break
    case 'wind': burst({ at, gain: 0.4 }, 300, 3, 4.5, 'bandpass', 620); break
    case 'static': for (let i = 0; i < 5; i++) burst({ gain: 0.09, delay: i * 0.13 }, 1900 + Math.random() * 1500, 2, 0.2); break
    case 'lift': tone({ gain: 0.22 }, 46, 39, 8, 'sawtooth'); burst({ gain: 0.16 }, 160, 1, 8, 'lowpass', 120); for (let i = 0; i < 7; i++) burst({ gain: 0.35, delay: 0.8 + i * 1.05 }, 420, 2, 0.09); break
    case 'ping': tone({ gain: 0.12 }, 880, 880, 0.12, 'triangle'); break
    case 'click': burst({ gain: 0.25 }, 2400, 6, 0.04); break
  }
}

export const heartbeat = (dt: number, distance: number) => {
  beat -= dt
  if (distance > 15 || beat > 0) return
  beat = 0.42 + distance * 0.05
  const gain = 0.9 * (1 - distance / 16)
  tone({ gain }, 62, 38, 0.13)
  tone({ gain: gain * 0.7, delay: 0.16 }, 54, 34, 0.13)
}
