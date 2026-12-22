import { base } from './materials'
import sounds from './sounds.json'
import { caption, state } from './store'

type Point = { x: number; z: number }
export type Ground = 'tile' | 'wet' | 'metal'
type Bus = 'effects' | 'ambience' | 'music'
interface Voice { at?: Point; gain: number; delay?: number; bus?: Bus; rate?: number; dry?: boolean }
type Sample = keyof typeof sounds

const FIRST_PEAK = 0.0232
const LOOPS = ['air', 'fan', 'motor', 'drips'] as const

const impulse = (c: BaseAudioContext, seconds: number, decay: number, dull: number) => {
  const b = c.createBuffer(2, Math.ceil(c.sampleRate * seconds), c.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch)
    let low = 0
    for (let i = 0; i < d.length; i++) {
      const t = i / d.length
      const n = (Math.random() * 2 - 1) * (1 - t) ** decay
      low += (n - low) * (1 - t * dull)
      d[i] = low
    }
    for (let e = 1; e < 7; e++) d[Math.floor(c.sampleRate * (0.007 + e * 0.0083 + ch * 0.0017 * e))] += 0.5 / e
  }
  return b
}

export class AudioEngine {
  readonly limit: AudioNode
  readonly buses: Record<Bus | 'master', GainNode>
  private readonly small: ConvolverNode
  private readonly large: ConvolverNode
  private readonly smallGain: GainNode
  private readonly largeGain: GainNode
  private readonly hiss: AudioBuffer
  private readonly layers: Record<'dread' | 'pulse' | 'chase' | 'hum' | 'rain' | 'breath' | 'air' | 'fan' | 'drips', GainNode>
  private readonly loops = new Map<string, AudioBuffer>()
  private readonly breathFilter: BiquadFilterNode
  private effects: AudioBuffer | null = null
  private readonly last = new Map<string, number>()
  private hushed = 0
  private far = false
  private beat = 0
  private lung = 0
  hrtf = true
  blocked: (x: number, z: number) => boolean = () => false
  started = 0
  lead = 0

  constructor(readonly ctx: BaseAudioContext) {
    const c = ctx, gain = (v: number, to: AudioNode) => {
      const g = c.createGain()
      g.gain.value = v
      g.connect(to)
      return g
    }
    const shape = (f: (x: number) => number) => {
      const w = c.createWaveShaper(), curve = new Float32Array(2049)
      for (let i = 0; i < curve.length; i++) curve[i] = f((i / 1024 - 1) * 1)
      w.curve = curve
      return w
    }
    const filter = (type: BiquadFilterType, freq: number, amount: number, q = 0.7) => {
      const f = c.createBiquadFilter()
      f.type = type
      f.frequency.value = freq
      f.gain.value = amount
      f.Q.value = q
      return f
    }
    const squash = (threshold: number, ratio: number, attack: number, release: number, knee: number) => {
      const d = c.createDynamicsCompressor()
      Object.entries({ threshold, ratio, attack, release, knee }).forEach(([k, v]) => { (d[k as 'ratio'] as AudioParam).value = v })
      return d
    }
    const ceiling = this.limit = shape(x => Math.abs(x) < 0.7 ? x : Math.sign(x) * (0.7 + 0.19 * Math.tanh((Math.abs(x) - 0.7) / 0.19)))
    ceiling.connect(c.destination)
    const chain: AudioNode[] = [filter('highpass', 38, 0), filter('lowshelf', 135, -6), filter('peaking', 2300, 3.5, 0.5), filter('highshelf', 6500, 4), squash(-13, 1.6, 0.012, 0.25, 12), squash(-7, 20, 0.001, 0.09, 2), gain(0.74, ceiling)]
    chain.slice(0, -1).forEach((n, i) => n.connect(chain[i + 1]))
    const master = gain(1, chain[0])
    this.buses = { master, effects: gain(1, master), ambience: gain(1, master), music: gain(1, master) }
    this.hiss = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const h = this.hiss.getChannelData(0)
    for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1
    this.smallGain = gain(0.3, this.buses.effects)
    this.largeGain = gain(0.1, this.buses.effects)
    this.small = c.createConvolver()
    this.small.buffer = impulse(c, 1.1, 3.4, 0.6)
    this.small.connect(this.smallGain)
    this.large = c.createConvolver()
    this.large.buffer = impulse(c, 3.4, 2.6, 0.82)
    this.large.connect(this.largeGain)
    const m = this.buses.music, a = this.buses.ambience
    this.layers = { dread: gain(0, m), pulse: gain(0, m), chase: gain(0, m), hum: gain(0, a), rain: gain(0, a), breath: gain(0, this.buses.effects), air: gain(0, a), fan: gain(0, a), drips: gain(0, a) }
    const drone = (freq: number[], type: OscillatorType, cut: number, to: AudioNode, wobble = 0) => freq.forEach((f, i) => {
      const o = c.createOscillator(), lp = c.createBiquadFilter()
      o.type = type
      o.frequency.value = f
      lp.frequency.value = cut
      lp.Q.value = 2
      o.connect(lp)
      if (wobble) {
        const lfo = c.createOscillator(), depth = c.createGain()
        lfo.frequency.value = 0.05 + i * 0.031
        depth.gain.value = cut * wobble
        lfo.connect(depth).connect(lp.frequency)
        lfo.start()
      }
      lp.connect(to)
      o.start()
    })
    const grit = shape(x => Math.tanh(x * 2.4) * 0.6)
    grit.connect(this.layers.dread)
    drone([41.2, 43.7, 61.7, 65.1], 'sawtooth', 210, grit, 0.5)
    const gate = c.createGain(), beat = c.createOscillator()
    gate.gain.value = 0.5
    beat.type = 'triangle'
    beat.frequency.value = 1.6
    beat.connect(gate.gain)
    beat.start()
    gate.connect(this.layers.pulse)
    drone([55, 55.6, 82.4], 'sawtooth', 210, gate)
    const tremble = c.createGain(), fast = c.createOscillator()
    fast.frequency.value = 5.6
    fast.connect(tremble.gain)
    fast.start()
    tremble.connect(this.layers.chase)
    drone([98, 103.8, 146.8, 155.6], 'sawtooth', 640, tremble, 0.4)
    drone([100.3, 200.6, 401], 'sine', 900, this.layers.hum)
    const noise = (to: AudioNode, freq: number, q: number) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter()
      s.buffer = this.hiss
      s.loop = true
      f.type = 'bandpass'
      f.frequency.value = freq
      f.Q.value = q
      s.connect(f).connect(to)
      s.start()
      return f
    }
    noise(this.layers.rain, 1900, 0.4)
    const room = gain(0.11, this.layers.air)
    noise(room, 2400, 0.4)
    noise(room, 620, 0.7)
    this.breathFilter = noise(this.layers.breath, 900, 1.4)
  }

  async load(progress?: () => void) {
    const decode = async (name: string) => {
      const r = await fetch(base(`audio/${name}.mp3`))
      if (!r.ok) throw new Error(`${name}: ${r.status}`)
      return this.ctx.decodeAudioData(await r.arrayBuffer())
    }
    const [fx] = await Promise.all([decode('effects'), ...LOOPS.map(async n => { this.loops.set(n, await decode(n)) })])
    const d = fx.getChannelData(0), first = d.findIndex(v => Math.abs(v) > 0.4) / fx.sampleRate
    this.lead = Math.min(0.08, Math.max(0, first - FIRST_PEAK))
    this.effects = fx
    for (const n of ['air', 'fan', 'drips'] as const) {
      const s = this.ctx.createBufferSource()
      s.buffer = this.loops.get(n)!
      s.loop = true
      s.connect(this.layers[n])
      s.start()
    }
    progress?.()
  }

  volumes(v: { master: number; effects: number; ambience: number; music: number }) {
    for (const k of ['master', 'effects', 'ambience', 'music'] as const) this.buses[k].gain.value = v[k]
  }

  private outlet(v: Voice): AudioNode {
    const c = this.ctx, g = c.createGain(), bus = this.buses[v.bus ?? 'effects']
    g.gain.value = v.gain
    if (!v.at) {
      g.connect(bus)
      return g
    }
    const p = c.createPanner()
    p.panningModel = this.hrtf ? 'HRTF' : 'equalpower'
    p.distanceModel = 'inverse'
    p.refDistance = this.far ? 7 : 1.8
    p.rolloffFactor = 1.35
    p.maxDistance = 60
    p.positionX.value = v.at.x
    p.positionY.value = 1.4
    p.positionZ.value = v.at.z
    if (this.blocked(v.at.x, v.at.z)) {
      const wall = c.createBiquadFilter()
      wall.type = 'lowpass'
      wall.frequency.value = this.far ? 1100 : 620
      wall.Q.value = 0.5
      g.gain.value *= 0.62
      g.connect(wall).connect(p)
    } else g.connect(p)
    p.connect(bus)
    if (!v.dry) {
      p.connect(this.small)
      p.connect(this.large)
    }
    return g
  }

  sample(name: Sample, v: Voice) {
    if (!this.effects) return this.burst(v, 700, 1, 0.12, 'lowpass', 120)
    const list = sounds[name]
    let i = Math.floor(Math.random() * list.length)
    if (i === this.last.get(name)) i = (i + 1) % list.length
    this.last.set(name, i)
    const s = this.ctx.createBufferSource()
    s.buffer = this.effects
    s.playbackRate.value = (v.rate ?? 1) * (0.94 + Math.random() * 0.12)
    s.connect(this.outlet(v))
    s.start(this.ctx.currentTime + (v.delay ?? 0), list[i][0] + this.lead, list[i][1])
    this.started++
  }

  burst(v: Voice, freq: number, q: number, length: number, type: BiquadFilterType = 'bandpass', end = freq) {
    const c = this.ctx, t = c.currentTime + (v.delay ?? 0)
    const s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain()
    s.buffer = this.hiss
    f.type = type
    f.Q.value = q
    f.frequency.setValueAtTime(freq, t)
    f.frequency.exponentialRampToValueAtTime(end, t + length)
    e.gain.setValueAtTime(0.0001, t)
    e.gain.exponentialRampToValueAtTime(1, t + 0.008)
    e.gain.exponentialRampToValueAtTime(0.0001, t + length)
    s.connect(f).connect(e).connect(this.outlet(v))
    s.start(t, Math.random())
    s.stop(t + length + 0.05)
    this.started++
  }

  tone(v: Voice, from: number, to: number, length: number, type: OscillatorType = 'sine') {
    const c = this.ctx, t = c.currentTime + (v.delay ?? 0)
    const o = c.createOscillator(), e = c.createGain()
    o.type = type
    o.frequency.setValueAtTime(from, t)
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + length)
    e.gain.setValueAtTime(0.0001, t)
    e.gain.exponentialRampToValueAtTime(1, t + 0.012)
    e.gain.exponentialRampToValueAtTime(0.0001, t + length)
    o.connect(e).connect(this.outlet(v))
    o.start(t)
    o.stop(t + length + 0.05)
    this.started++
  }

  listen(x: number, z: number, yaw: number) {
    const l = this.ctx.listener, fx = -Math.sin(yaw), fz = -Math.cos(yaw)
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

  mix(o: { rain?: number; tension?: number; chase?: number; hum?: number; corridor?: number; inside?: number }, now = performance.now()) {
    const t = this.ctx.currentTime, set = (k: keyof AudioEngine['layers'], v: number, s = 0.6) => this.layers[k].gain.setTargetAtTime(v, t, s)
    if (o.rain !== undefined) set('rain', o.rain * 0.13, 0.8)
    const quiet = now < this.hushed
    if (o.tension !== undefined) {
      set('dread', quiet ? 0.0001 : 0.03 + o.tension * 0.09, 1.4)
      set('pulse', quiet ? 0.0001 : Math.max(0, o.tension - 0.45) * 0.16, 1)
    }
    if (o.chase !== undefined) set('chase', o.chase * 0.085, o.chase ? 0.25 : 1.4)
    if (o.hum !== undefined) set('hum', quiet ? 0.0001 : o.hum * 0.03, 0.3)
    if (o.inside !== undefined) {
      set('air', quiet ? 0.0001 : o.inside * 0.14)
      set('fan', quiet ? 0.0001 : o.inside * 0.09 * (o.hum ?? 0))
      set('drips', quiet ? 0.0001 : o.inside * 0.22)
    }
    if (o.corridor !== undefined) {
      this.smallGain.gain.setTargetAtTime(0.32 * (1 - o.corridor * 0.7), t, 0.4)
      this.largeGain.gain.setTargetAtTime(0.06 + o.corridor * 0.34, t, 0.4)
    }
  }

  hush(seconds: number) {
    this.hushed = performance.now() + seconds * 1000
    for (const k of ['dread', 'pulse', 'hum', 'air', 'fan', 'drips'] as const) this.layers[k].gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.35)
  }

  body(dt: number, effort: number, fear: number, distance: number) {
    this.lung += dt * (0.24 + effort * 0.62 + fear * 0.3)
    const phase = this.lung % 1, inhale = phase < 0.42
    const shape = Math.sin(Math.PI * (inhale ? phase / 0.42 : (phase - 0.42) / 0.58)) ** 1.6
    const t = this.ctx.currentTime
    this.breathFilter.frequency.setTargetAtTime(inhale ? 1500 + effort * 500 : 760 + effort * 200, t, 0.05)
    this.layers.breath.gain.setTargetAtTime(shape * (0.006 + effort * 0.085 + fear * 0.045), t, 0.04)
    this.beat -= dt
    if (distance > 15 || this.beat > 0) return
    this.beat = 0.42 + distance * 0.05
    const gain = 0.8 * (1 - distance / 16)
    this.tone({ gain: gain * 0.22 }, 150, 90, 0.07, 'triangle')
    this.tone({ gain }, 66, 44, 0.13)
    this.tone({ gain: gain * 0.7, delay: 0.16 }, 54, 34, 0.13)
  }

  step(at: Point | undefined, run: boolean, ground: Ground = 'tile') {
    const gain = (run ? 0.66 : 0.38) * (0.8 + Math.random() * 0.4), k = 0.9 + Math.random() * 0.25
    this.burst({ at, gain: gain * 0.8 }, 230 * k, 1.2, 0.1, 'lowpass', 70)
    if (ground === 'metal') {
      this.sample('metalHit', { at, gain: gain * 0.2, rate: 1.5 })
      this.sample('tap', { at, gain: gain * 0.7, rate: 0.9 })
    } else {
      this.sample('tap', { at, gain: gain * 0.8, rate: 0.72 })
      this.burst({ at, gain: gain * 0.2, delay: 0.03 }, 2100 * k, 1.4, 0.05)
    }
    if (ground === 'wet') this.sample('splash', { at, gain: gain * 0.85, rate: 1.25 })
  }

  play(kind: string, at?: Point, far = false) {
    this.far = far
    this.sound(kind, at)
    this.far = false
  }

  private sound(kind: string, at?: Point) {
    const soft = state.settings.scares === 'reduced' ? 0.4 : 1
    const s = (n: Sample, gain: number, delay = 0, rate = 1) => this.sample(n, { at, gain, delay, rate })
    switch (kind) {
      case 'open': s('doorOpen', 1.1); break
      case 'close': s('doorClose', 1.2); break
      case 'burst': s('doorSlam', 1.5 * soft); s('metalHit', 1.1 * soft, 0.03, 0.8); this.tone({ at, gain: 0.8 * soft }, 90, 32, 0.5); break
      case 'slam': s('doorSlam', 1.7 * soft, 0, 0.8); s('doorClose', 1.4 * soft); this.tone({ at, gain: 0.9 * soft }, 90, 32, 0.5); break
      case 'locked': s('locked', 0.9); break
      case 'hide': s('locker', 0.5); s('cloth', 0.6, 0.1); s('lockerShut', 0.4, 0.5); break
      case 'pickup': s('pickup', 0.5); s('cloth', 0.3); break
      case 'paper': s('paper', 0.8); break
      case 'drop': s('clang', 0.4, 0, 1.3); break
      case 'fuse': s('lever', 0.6, 0, 1.3); this.tone({ at, gain: 0.2 }, 1200, 200, 0.2, 'square'); break
      case 'lever': s('lever', 1.2); this.tone({ at, gain: 0.5 }, 110, 55, 0.4); break
      case 'solved': s('lever', 0.7); this.tone({ at, gain: 0.3 }, 330, 330, 0.5, 'triangle'); this.tone({ at, gain: 0.3, delay: 0.2 }, 495, 495, 0.9, 'triangle'); break
      case 'alarm': for (let i = 0; i < 4; i++) this.tone({ at, gain: 0.45, delay: i * 0.4 }, 620, 480, 0.35, 'square'); break
      case 'power': this.tone({ at, gain: 0.9 }, 28, 110, 2.6, 'sawtooth'); s('metalHit', 0.6, 0.2, 0.6); if (this.loops.get('motor')) { const m = this.ctx.createBufferSource(); m.buffer = this.loops.get('motor')!; m.connect(this.outlet({ at, gain: 1.4 })); m.start(this.ctx.currentTime + 0.8) } break
      case 'purge': for (let i = 0; i < 6; i++) this.tone({ gain: 0.16, delay: i * 1.1 }, 210, 420, 1, 'sawtooth'); break
      case 'tread': this.tone({ at, gain: 1 }, 74, 34, 0.24); s('thud', 0.9, 0, 0.7); s('tap', 0.95, 0.02, 0.55); break
      case 'wake': this.tone({ gain: 0.3 }, 46, 30, 3.5, 'sawtooth'); s('drag', 0.8, 0.6, 0.6); break
      case 'scream':
        this.tone({ at, gain: 1.2 * soft }, 420, 1250, 0.9, 'sawtooth')
        this.tone({ at, gain: 1.1 * soft }, 437, 1180, 1.1, 'sawtooth')
        this.tone({ at, gain: 0.9 * soft }, 160, 520, 1.2, 'sawtooth')
        this.burst({ at, gain: 1.4 * soft }, 2400, 0.8, 1.2, 'bandpass', 700)
        break
      case 'swipe': this.burst({ at, gain: 0.8 }, 1800, 1, 0.25, 'bandpass', 300); s('cloth', 0.8); break
      case 'attack': s('flesh', 1.4 * soft); s('fall', 0.9 * soft, 0.12); this.tone({ at, gain: 0.9 * soft }, 150, 40, 0.4, 'sawtooth'); break
      case 'locker': s('locker', 1.5 * soft); s('metalHit', 1 * soft, 0.05); break
      case 'shake': for (let i = 0; i < 6; i++) s('metalHit', 0.9 * soft, i * 0.13 + Math.random() * 0.04, 1.2); break
      case 'gasp': this.burst({ at, gain: 0.5 }, 900, 1.4, 0.7, 'bandpass', 2100); break
      case 'phone': s('phone', 1.2); s('phone', 1.2, 3.4); break
      case 'knock': s('knock', 1.5, 0, 0.85); break
      case 'steps': for (let i = 0; i < 6; i++) { s('tap', 0.9, i * 0.46, 0.62); s('thud', 0.5, i * 0.46, 0.8) } break
      case 'whisper': for (let i = 0; i < 9; i++) this.burst({ at, gain: 0.35, delay: i * 0.16 }, 2200 + Math.random() * 1800, 5, 0.14); break
      case 'breathing': for (let i = 0; i < 3; i++) { this.burst({ at, gain: 0.8, delay: i * 1.5 }, 700, 1.6, 0.6, 'bandpass', 1500); this.burst({ at, gain: 0.9, delay: i * 1.5 + 0.7 }, 1100, 1.4, 0.7, 'bandpass', 420) } break
      case 'sting':
        this.tone({ gain: 0.4 * soft }, 233, 220, 1.4, 'sawtooth')
        this.tone({ gain: 0.4 * soft }, 247, 262, 1.4, 'sawtooth')
        this.sample('metalHit', { gain: 0.8 * soft, rate: 0.5 })
        break
      case 'thunder': this.burst({ gain: 0.7, bus: 'ambience' }, 420, 0.4, 3.2, 'lowpass', 40); break
      case 'creak': s('squeak', 1.3, 0, 0.55); s('squeak', 1.1, 0.7, 0.48); s('squeak', 0.9, 1.5, 0.6); break
      case 'drip': s('splash', 0.35, 0, 1.6); break
      case 'clang': s('clang', 0.8); break
      case 'groan': s('drag', 0.35, 0, 0.42); this.tone({ at, gain: 0.25 }, 58, 41, 3.2, 'sawtooth'); break
      case 'scrape': s('scrape', 0.9, 0, 0.8); break
      case 'wind': this.burst({ at, gain: 0.4 }, 300, 3, 4.5, 'bandpass', 620); break
      case 'static': for (let i = 0; i < 5; i++) this.burst({ gain: 0.09, delay: i * 0.13 }, 1900 + Math.random() * 1500, 2, 0.2); break
      case 'lift': this.tone({ gain: 0.2 }, 46, 39, 9, 'sawtooth'); s('drag', 0.35, 0.2, 0.7); s('chain', 0.4, 2.2, 0.8); s('drag', 0.3, 4.4, 0.6); for (let i = 0; i < 7; i++) s('metalHit', 0.28, 0.8 + i * 1.15, 0.7); s('liftOpen', 1, 9.2); break
      case 'ping': this.tone({ gain: 0.1 }, 880, 880, 0.12, 'triangle'); break
      case 'torch': s('switch', 0.7); break
      case 'click': s('button', 0.45); break
    }
  }
}

const words: Record<string, string> = {
  open: 'Door opens', close: 'Door closes', burst: 'A door is forced open', locked: 'Locked', scream: 'It has seen someone', wake: 'Something wakes',
  alarm: 'Alarm', attack: 'It strikes', locker: 'A locker is torn open', power: 'The generator catches', purge: 'Purge sirens',
  phone: 'A telephone is ringing', knock: 'Knocking inside the wall', steps: 'Footsteps behind you', shake: 'A locker is shaking', slam: 'A door slams',
  creak: 'A door opens by itself', clang: 'Something metal falls, far off', groan: 'The building settles', breathing: 'Breathing, close', scrape: 'Something is dragged'
}

export let engine: AudioEngine | null = null
let wall: AudioEngine['blocked'] = () => false

export const unlock = () => {
  if (engine) {
    const c = engine.ctx as AudioContext
    if (c.state === 'suspended') c.resume().catch(() => {})
    return
  }
  try {
    engine = new AudioEngine(new AudioContext())
  } catch { return }
  engine.blocked = wall
  volume()
  engine.load().catch(error => console.warn('Recordings did not load, using synthesised sound', error))
}
export const occlude = (f: AudioEngine['blocked']) => {
  wall = f
  if (engine) engine.blocked = f
}
export const volume = () => {
  const s = state.settings
  engine?.volumes({ master: s.volume, effects: s.effects, ambience: s.ambience, music: s.music })
  if (engine) engine.hrtf = s.quality !== 'low'
}
export const play = (kind: string, at?: Point, near = true) => {
  if (words[kind] && near) caption(words[kind])
  engine?.play(kind, at, !near)
}
export const step = (at: Point | undefined, run: boolean, ground?: Ground) => engine?.step(at, run, ground)
export const listen = (x: number, z: number, yaw: number) => engine?.listen(x, z, yaw)
export const ambience = (o: Parameters<AudioEngine['mix']>[0]) => engine?.mix(o)
export const hush = (seconds: number) => engine?.hush(seconds)
export const vitals = (dt: number, effort: number, fear: number, distance: number) => engine?.body(dt, effort, fear, distance)
