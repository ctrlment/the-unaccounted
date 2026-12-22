import * as THREE from 'three'
import { Body, rest } from './rig'
import { ReactNode, useEffect, useRef, useState } from 'react'
import { GH, GW, ROOM_NAMES, ROOM_X, ROOM_Y, doors, grid, toCell } from '../../shared/map'
import { Difficulty, ItemKind, SYMBOL_COUNT } from '../../shared/types'
import { AudioEngine, engine as audio, play, unlock, volume } from './audio'
import sounds from './sounds.json'
import { Engine, INTRO } from './engine'
import { SOLO_BUILD, hasSeat, invite, invitedTo, isSolo, leave, online, playSolo, savedGame, send } from './net'
import { BINDS, Settings, keyName, load, save, set, state, useStore } from './store'
import { SYMBOLS } from './textures'

let engine: Engine | null = null
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const DIFFICULTIES: { id: Difficulty; name: string; note: string }[] = [
  { id: 'uneasy', name: 'Uneasy', note: 'Slower, more forgiving.' },
  { id: 'afraid', name: 'Afraid', note: 'The intended experience.' },
  { id: 'nightmare', name: 'Nightmare', note: 'One touch puts you down.' }
]
const ITEM_NAMES: Record<ItemKind, string> = { fuse: 'Fuse', medkit: 'Medical kit', battery: 'Batteries', page: 'Page' }

const Button = (p: { id?: string; children: ReactNode; onClick: () => void; quiet?: boolean; disabled?: boolean }) =>
  <button id={p.id} className={p.quiet ? 'quiet' : 'action'} disabled={p.disabled} onClick={() => { unlock(); play('click'); p.onClick() }}>{p.children}</button>

const enter = () => {
  const code = invitedTo()
  if (!code || SOLO_BUILD) return set({ screen: 'menu' })
  if (hasSeat(code) && state.name) {
    set({ screen: 'menu' })
    online('join', code)
  } else set({ screen: 'join' })
}

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const screen = useStore(s => s.screen)
  const [fault, setFault] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let gone = false
    setFault('')
    const probe = document.createElement('canvas').getContext('webgl2')
    if (!probe) setFault('This browser cannot draw 3D. Turn on hardware acceleration, or open the link in Safari, Chrome or Firefox.')
    else {
      probe.getExtension('WEBGL_lose_context')?.loseContext()
      Engine.create(canvas.current!, loading => set({ loading })).then(e => {
        if (gone) return e.dispose()
        engine = e
        enter()
      }).catch(error => {
        console.error(error)
        setFault('The facility did not finish loading. Check your connection.')
      })
    }
    return () => { gone = true; engine?.dispose(); engine = null }
  }, [attempt])
  return <main data-screen={screen}>
    <canvas ref={canvas} id="view" />
    <div className="grain" />
    {fault ? <div className="sheet"><p>{fault}</p><Button onClick={() => setAttempt(attempt + 1)}>Try again</Button></div> : screen === 'loading' && <Loading />}
    {screen === 'menu' && <Menu />}
    {screen === 'join' && <Join />}
    {screen === 'settings' && <SettingsSheet back={() => set({ screen: 'menu' })} />}
    {screen === 'help' && <Help />}
    {screen === 'credits' && <Credits />}
    {screen === 'lobby' && <LobbySheet />}
    {screen === 'game' && <Hud />}
    {screen === 'results' && <Results />}
    <Stats />
    <Status />
  </main>
}

const Logo = () => <h1 className="logo" aria-label="The Unaccounted">
  <svg viewBox="0 0 640 176" aria-hidden="true">
    <defs><filter id="worn" x="-2%" y="-5%" width="104%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="0.035 0.09" numOctaves="3" seed="8" result="n" />
      <feDisplacementMap in="SourceGraphic" in2="n" scale="4" result="d" />
      <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="3" />
      <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -7 5.6" />
      <feComposite in="d" operator="in" />
    </filter></defs>
    <g filter="url(#worn)">
      <g stroke="#ddd6bf" strokeWidth="7" strokeLinecap="round">
        <path d="M8 12 L10 56 M27 10 L26 57 M46 13 L47 55 M64 9 L66 57 M83 12 L82 56" />
        <path d="M102 11 L103 57" stroke="#b3261d" />
      </g>
      <text x="128" y="55" fontSize="54" fontWeight="500" letterSpacing="3">THE</text>
      <text x="0" y="166" fontSize="122" fontWeight="600" textLength="634" lengthAdjust="spacingAndGlyphs">UNACCOUNTED</text>
    </g>
  </svg>
</h1>

function Loading() {
  const k = useStore(s => s.loading)
  return <div className="loading"><Logo /><progress max={1} value={k} aria-label="Loading" /></div>
}

function Stats() {
  const s = useStore(x => x.stats), on = useStore(x => x.settings.stats)
  const screen = useStore(x => x.screen)
  if (!on || !s || screen !== 'game') return null
  const n = (v: number, d = 1) => v.toFixed(d)
  return <pre id="perf">{`${n(s.fps, 0)} FPS   ${n(s.frame)} ms   worst 1% ${n(s.worst)} ms
CPU logic ${n(s.logic, 2)} ms   submit ${n(s.submit, 2)} ms   GPU ${s.gpu === null ? 'not exposed' : n(s.gpu, 2) + ' ms'}
${s.calls} draw calls   ${s.triangles.toLocaleString()} triangles
${s.geometries} geometries   ${s.textures} textures   heap ${s.heap === null ? 'not exposed' : n(s.heap, 0) + ' MB'}
${s.width} x ${s.height}   ${s.device}`}</pre>
}

function Status() {
  const error = useStore(s => s.error), status = useStore(s => s.status)
  if (!error && !status) return null
  return <div id="status" role="status" onClick={() => set({ error: '' })}>{error || status}</div>
}

function Name() {
  const name = useStore(s => s.name)
  return <label className="name">Your name
    <input id="name" value={name} maxLength={16} autoComplete="off" placeholder="Shown in the records" onChange={e => { set({ name: e.target.value }); save('name', e.target.value) }} />
  </label>
}

function Menu() {
  const [solo, setSolo] = useState(false)
  const saved = savedGame(), seat = load<{ code: string } | null>('seat', null)
  return <nav className="menu">
    <Logo />
    {solo ? <div className="choices">
      {DIFFICULTIES.map(d => <Button key={d.id} id={`solo-${d.id}`} onClick={() => playSolo(d.id)}>{d.name}<small>{d.note}</small></Button>)}
      <Button onClick={() => setSolo(false)}>Back</Button>
    </div> : <div className="choices">
      {saved && <Button id="continue" onClick={() => playSolo(saved.difficulty, saved)}>Continue<small>Alone, {clock(saved.time)} in</small></Button>}
      {!saved && seat && !SOLO_BUILD && <Button id="rejoin" onClick={() => online('join', seat.code)}>Rejoin {seat.code}</Button>}
      <Button id="solo" onClick={() => setSolo(true)}>New game</Button>
      {!SOLO_BUILD && <>
        <Button id="create" onClick={() => online('create')}>Host game</Button>
        <Button id="join" onClick={() => set({ screen: 'join' })}>Join game</Button>
        <Button id="quick" onClick={() => online('quick')}>Quick match</Button>
      </>}
      <Button id="settings" onClick={() => set({ screen: 'settings' })}>Settings</Button>
      <Button id="help" onClick={() => set({ screen: 'help' })}>How to play</Button>
      <Button id="credits" onClick={() => set({ screen: 'credits' })}>Credits</Button>
    </div>}
    <Name />
    {SOLO_BUILD && <p className="note">Solo preview. Online lobbies need the game server.</p>}
  </nav>
}

const Credits = () => <section className="sheet">
  <h2>Credits</h2>
  <p>Built for Curtis, with Claude.</p>
  <p>The building, characters and documents were made for this game.</p>
  <p>Surfaces are built from photo scans by Poly Haven and ambientCG, both public domain. Walking, creeping and running come from the Carnegie Mellon Graphics Lab motion capture database, mocap.cs.cmu.edu, created with funding from NSF EIA-0196217.</p>
  <p>Antique camera by UX3D and teacup from the Khronos glTF samples, both public domain. Many of the sounds are recordings from the FilmCow Royalty Free Sound Effects Library.</p>
  <p>Drawn with three.js. Lettering is Barlow Condensed by Jeremy Tribby and Special Elite by Astigmatic.</p>
  <Button onClick={() => set({ screen: 'menu' })}>Back</Button>
</section>

function Join() {
  const [code, setCode] = useState(invitedTo())
  return <form className="sheet" onSubmit={e => { e.preventDefault(); unlock(); online('join', code) }}>
    <h2>Join a lobby</h2>
    <Name />
    <label className="name">Room code
      <input id="code" className="code" value={code} maxLength={6} autoComplete="off" autoCapitalize="characters" onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
    </label>
    <div className="pair"><button id="enter" disabled={code.length !== 6}>Enter</button><Button quiet onClick={() => set({ screen: 'menu', error: '' })}>Back</Button></div>
  </form>
}

function LobbySheet() {
  const lobby = useStore(s => s.lobby), id = useStore(s => s.id)
  const [copied, setCopied] = useState(false)
  if (!lobby) return null
  const host = lobby.host === id, me = lobby.members.find(m => m.id === id)
  const waiting = lobby.members.some(m => m.id !== lobby.host && m.online && !m.ready)
  const link = invite()
  return <section className="sheet lobby">
    <h2>Room <span id="lobby-code" className="code">{lobby.code}</span></h2>
    <label className="name">Invite link
      <input id="link" readOnly value={link} onFocus={e => e.target.select()} />
    </label>
    <Button quiet onClick={() => navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) }).catch(() => {})}>{copied ? 'Copied' : 'Copy invite link'}</Button>
    <ul className="members">
      {lobby.members.map(m => <li key={m.id} style={{ opacity: m.online ? 1 : 0.45 }}>
        <i style={{ background: hex(m.color) }} />
        <b>{m.name}</b>
        <span>{!m.online ? 'Disconnected' : m.id === lobby.host ? 'Host' : m.ready ? 'Ready' : 'Not ready'}{lobby.hunter === m.id ? ', hunting' : ''}</span>
        {host && m.id !== id && <button className="quiet kick" onClick={() => send('kick', m.id)}>Remove</button>}
      </li>)}
    </ul>
    <label className="name">Difficulty
      <select id="difficulty" disabled={!host} value={lobby.difficulty} onChange={e => send('configure', { difficulty: e.target.value })}>
        {DIFFICULTIES.map(d => <option key={d.id} value={d.id}>{d.name}. {d.note}</option>)}
      </select>
    </label>
    <label className="name">Who is The Remnant?
      <select id="hunter" disabled={!host} value={lobby.hunter ?? ''} onChange={e => send('configure', { hunter: e.target.value || null })}>
        <option value="">The computer hunts everyone</option>
        {lobby.members.map(m => <option key={m.id} value={m.id}>{m.name} hunts the others</option>)}
      </select>
    </label>
    <label className="check"><input id="public" type="checkbox" disabled={!host} checked={lobby.open} onChange={e => send('configure', { open: e.target.checked })} />Let quick match players in</label>
    <div className="pair">
      {host
        ? <Button id="start" disabled={waiting} onClick={() => send('start')}>{waiting ? 'Waiting for players' : 'Descend'}</Button>
        : <Button id="ready" onClick={() => send('ready', !me?.ready)}>{me?.ready ? 'Not ready' : 'Ready'}</Button>}
      <Button quiet onClick={leave}>Leave</Button>
    </div>
  </section>
}

function SettingsForm() {
  const s = useStore(x => x.settings)
  const change = (patch: Partial<Settings>) => {
    const settings = { ...state.settings, ...patch }
    set({ settings })
    save('settings', settings)
    volume()
  }
  const range = (key: 'sensitivity' | 'volume' | 'effects' | 'ambience' | 'music' | 'brightness' | 'fov' | 'scale', label: string, min: number, max: number, step = 0.05) =>
    <label className="name">{label}<input id={key} type="range" min={min} max={max} step={step} value={s[key]} onChange={e => change({ [key]: Number(e.target.value) })} /></label>
  const check = (key: 'flashes' | 'sway' | 'subtitles' | 'stats', label: string) =>
    <label className="check"><input id={key} type="checkbox" checked={s[key]} onChange={e => change({ [key]: e.target.checked })} />{label}</label>
  const full = document.fullscreenEnabled
  return <>
    {range('brightness', 'Brightness. Raise it until the sixth mark is only just visible', 0.6, 2.4)}
    <div className="calibrate" style={{ filter: `brightness(${s.brightness})` }}>{[60, 46, 34, 24, 16, 9].map(l => <i key={l} style={{ background: `rgb(${l},${l},${l})` }} />)}</div>
    {range('sensitivity', 'Look sensitivity', 0.3, 2.5)}
    {range('fov', `Field of view, ${s.fov} degrees`, 60, 95, 1)}
    {range('volume', 'Master volume', 0, 1)}
    <div className="trio">{range('effects', 'Effects', 0, 1)}{range('ambience', 'Ambience', 0, 1)}{range('music', 'Music', 0, 1)}</div>
    <label className="name">Graphics<select id="quality" value={s.quality} onChange={e => change({ quality: e.target.value as Settings['quality'] })}>
      <option value="low">Low</option><option value="medium">Medium, flashlight shadows</option><option value="high">High, colour grading and smooth edges</option><option value="ultra">Ultra, floor reflections and corner shading</option><option value="extreme">Extreme, for RTX 4070 and up</option>
    </select></label>
    {range('scale', `Resolution scale, ${Math.round(s.scale * 100)}%`, 0.5, 1)}
    <label className="name">Jumpscares<select id="scares" value={s.scares} onChange={e => change({ scares: e.target.value as Settings['scares'] })}>
      <option value="full">Full</option><option value="reduced">Reduced: quieter, no sudden faces</option>
    </select></label>
    {check('flashes', 'Flickering lights')}
    {check('sway', 'Camera movement and shake')}
    {check('subtitles', 'Sound captions')}
    {check('stats', 'Performance display, F3')}
    {full && <Button quiet onClick={() => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {})}>Toggle fullscreen</Button>}
    {!state.touch && <Keys />}
  </>
}

function Keys() {
  const binds = useStore(s => s.settings.binds)
  const [waiting, setWaiting] = useState('')
  useEffect(() => {
    if (!waiting) return
    const grab = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.code !== 'Escape') {
        const next = { ...state.settings.binds }
        const taken = Object.keys(next).find(k => next[k] === e.code)
        if (taken) next[taken] = next[waiting]
        next[waiting] = e.code
        const settings = { ...state.settings, binds: next }
        set({ settings })
        save('settings', settings)
      }
      setWaiting('')
    }
    window.addEventListener('keydown', grab, true)
    return () => window.removeEventListener('keydown', grab, true)
  }, [waiting])
  return <details><summary>Keys</summary><div className="keylist">{Object.entries(BINDS).map(([k, [label]]) =>
    <button key={k} className="quiet" onClick={() => setWaiting(k)}><span>{label}</span><b>{waiting === k ? 'Press a key' : keyName(binds[k])}</b></button>)}</div></details>
}

const SettingsSheet = ({ back }: { back: () => void }) => <section className="sheet"><h2>Settings</h2><SettingsForm /><Bench /><Button onClick={back}>Done</Button></section>

function Bench() {
  const b = useStore(s => s.bench)
  const [copied, setCopied] = useState(false)
  const run = () => {
    playSolo('uneasy')
    const wait = setInterval(() => {
      if (state.screen !== 'game' || !state.world || !state.me) return
      clearInterval(wait)
      engine?.startBench()
    }, 100)
  }
  const text = b && `The Unaccounted benchmark\n${b.device}\n${b.width} x ${b.height}, ${b.quality}\nAverage ${b.average.toFixed(1)} FPS, slowest 1% ${b.low.toFixed(1)} FPS\nFrame ${b.frame.toFixed(2)} ms${b.gpu ? `, GPU ${b.gpu.toFixed(2)} ms` : ''}`
  return <div className="bench">
    <Button id="benchmark" quiet onClick={run}>Run benchmark, 25 seconds</Button>
    {b && <><pre>{text}</pre>{b.capped && <p className="note">Frames were almost all the same length, so your screen's refresh rate was probably the limit.</p>}
      <Button quiet onClick={() => navigator.clipboard?.writeText(text!).then(() => setCopied(true)).catch(() => {})}>{copied ? 'Copied' : 'Copy result'}</Button></>}
  </div>
}

function Controls() {
  const touch = useStore(s => s.touch), k = useStore(s => s.settings.binds)
  const n = (a: string) => keyName(k[a])
  const rows = touch
    ? [['Move', 'Drag on the left side'], ['Run', 'Push the stick past its ring'], ['Look', 'Drag on the right side'], ['Use', 'Tap the words that appear'], ['Items', 'Tap to use, drop from the casebook'], ['Point out', 'Mark a spot for the others']]
    : [['Move', ['forward', 'left', 'back', 'right'].map(n).join(' ')], ['Run', n('run')], ['Crouch', n('crouch')], ['Lean', `${n('leanLeft')} and ${n('leanRight')}`], ['Use', n('use')], ['Flashlight', n('light')], ['Point out', n('ping')], ['Items', `1 to 4 to use, ${n('drop')} to drop`], ['Casebook', n('casebook')], ['Controller', 'A use, B crouch, X light, LT run']]
  return <dl>{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
}

function Help() {
  return <section className="sheet">
    <h2>How to get out</h2>
    <ol>
      <li>Find three fuses and fit them to the generator in Maintenance.</li>
      <li>Read the schematic in the Archive, then set the breakers in Maintenance to match. The Records Vault opens.</li>
      <li>Pull the levers in the Laboratory and the Ward together. A team gets six seconds. Someone alone gets forty-five.</li>
      <li>Find the four signs painted on the walls. The tally under each is its place in the order. Set the Morgue drawer.</li>
      <li>Four journal pages hold the four digits for the lift.</li>
      <li>Containment has a purge console. It answers once the lift is open. Using it is your choice.</li>
    </ol>
    <h3>Staying alive</h3>
    <p>The Remnant sees flashlights from far off, hears running, and opens doors. It cannot see through a closed one. Break its line of sight, then hide. If it watched you climb in, it will pull you out. It checks the hiding places you use most.</p>
    <Controls />
    <Button onClick={() => set({ screen: 'menu' })}>Back</Button>
  </section>
}

const Glyph = ({ index }: { index: number }) => <svg viewBox="0 0 100 100"><path d={SYMBOLS[index]} /></svg>

const TRANSMISSION: [number, string][] = [
  [0.6, 'Blackwood Facility. Service lift. 14 November.'],
  [2.6, 'The radio in your pocket has been talking since the third floor down.'],
  [5, '"Do not come in. Please. Do not come in."'],
  [7.6, 'It is your voice.']
]

function Intro() {
  const t = useStore(s => s.intro)
  const line = [...TRANSMISSION].reverse().find(([at]) => t >= at - 0.6)
  useEffect(() => { if (t === 4) play('static') }, [t])
  return <div className="intro" data-end={t >= INTRO - 1} onPointerDown={() => t > 1 && engine?.skip()}>
    {line && <p key={line[0]}>{line[1]}</p>}
    {t > 1 && <span>{state.touch ? 'Tap' : 'Space'} to skip</span>}
  </div>
}

function useRecent(value: string, seconds: number) {
  const [shown, setShown] = useState(true)
  useEffect(() => {
    setShown(true)
    const t = setTimeout(() => setShown(false), seconds * 1000)
    return () => clearTimeout(t)
  }, [value, seconds])
  return shown
}

function Hud() {
  const s = useStore(x => x)
  const { me, world, prompt, panel, touch } = s
  const goal = me && world ? objective(s) : ''
  const placed = useRecent(s.place, 4), told = useRecent(goal + (panel ? 'p' : ''), 8)
  if (!me || !world) return <div className="black" />
  if (s.benching) return <div className="benching">Measuring</div>
  if (s.intro >= 0) return <Intro />
  const alive = me.status === 'ok', hunter = me.monster
  const low = me.hp <= 45 && !hunter
  return <div className={`hud ${touch ? 'touch' : ''}`}>
    <div className="vignette" data-low={low} />
    {s.hurt > 0 && <div key={s.hurt} className="blood" />}
    {me.hide >= 0 && <div className="slats" />}
    <div className="place"><b data-on={placed}>{s.place}</b><span data-on={told}>{goal}</span></div>
    <div className="corner">
      <button id="casebook" onClick={() => set({ panel: { kind: 'casebook' } })}>Casebook</button>
      <button id="pause" onClick={() => set({ panel: { kind: 'pause' } })}>Menu</button>
    </div>
    <ul className="team">
      {s.team.filter(p => p.id !== me.id).map(p => {
        const note = !p.online ? 'signal lost' : p.monster ? 'hunting' : p.status === 'down' ? `down, ${p.downFor}s` : p.status === 'dead' ? 'unaccounted for' : p.status === 'out' ? 'escaped' : ''
        return <li key={p.id} data-on={!!note || placed}><i style={{ background: hex(p.color) }} />{p.name}<span>{note}</span></li>
      })}
    </ul>
    <div className="says" aria-live="polite">
      {(s.me?.status === 'down' ? s.says.filter(t => !t.text.startsWith('You are down')).slice(-1) : s.says).map(t => <p key={t.id}>{t.text}</p>)}
      {s.chat.map(t => <p key={'c' + t.id} className="chat"><b>{t.name}</b> {t.text}</p>)}
    </div>
    {alive && !panel && <div className="dot" data-on={!!prompt} />}
    {s.caption && <div className="caption">[{s.caption}]</div>}
    {s.heard !== null && <div className="heard" style={{ transform: `rotate(${s.heard}deg)` }}><i /></div>}
    {me.status === 'down' && <div className="fallen"><h2>You are down</h2><p>{me.revive > 0 ? 'Someone is pulling you up.' : s.team.filter(p => !p.monster).length > 1 ? `Bleeding out. ${me.downFor} seconds.` : 'Hold on.'}</p><progress max={1} value={me.revive} /></div>}
    {(me.status === 'dead' || me.status === 'out') && <div className="fallen"><h2>{me.status === 'out' ? 'You reached the lift' : 'Unaccounted for'}</h2><p>{s.watching ? `Watching ${s.watching}` : 'Waiting'}</p>{s.watching && <Button quiet onClick={() => engine?.cycle()}>Next survivor</Button>}</div>}
    {alive && prompt && !panel && <button id="use" className="use" onPointerDown={e => { e.preventDefault(); unlock(); engine?.press() }} onPointerUp={() => engine?.release()} onPointerLeave={() => engine?.release()}>
      {!touch && <kbd>{keyName(s.settings.binds.use)}</kbd>}{prompt.label}</button>}
    {alive && !hunter && <div className="meters">
      <Meter label="Breath" value={s.stamina} on={s.stamina < 0.97} />
      <Meter label="Light" value={me.battery / 100} on={me.battery < 35} />
      <Meter label="Body" value={me.hp / 100} on={me.hp < 100} />
    </div>}
    {alive && !hunter && me.inv.length > 0 && <div className="slots">{me.inv.map((k, i) => <button key={i} aria-label={`Use ${ITEM_NAMES[k]}`} onClick={() => send('act', { kind: 'consume', id: i })}>{!touch && <small>{i + 1}</small>}{ITEM_NAMES[k]}</button>)}</div>}
    {touch && alive && <>
      <div id="stick"><i /></div>
      <div className="thumbs">
        {hunter ? <button id="attack" onPointerDown={() => engine?.attack()}>Strike</button> : <>
          {!isSolo() && <button id="ping" onPointerDown={() => engine?.point()}>Point</button>}
          <button id="light" onPointerDown={() => engine?.light()}>Light</button>
          <button id="crouch" onPointerDown={() => engine?.toggleCrouch()}>Crouch</button></>}
      </div>
    </>}
    {hunter && s.time < 20 && <div className="fallen"><h2>You are The Remnant</h2><p>Hunt by sight and by the sound of running. {touch ? 'Tap Strike' : 'Click'} when they are in reach.</p></div>}
    {panel && <Panels />}
  </div>
}

const Meter = ({ label, value, on }: { label: string; value: number; on: boolean }) => <div data-on={on} data-low={value < 0.25}><span>{label}</span><i><b style={{ width: `${value * 100}%` }} /></i></div>

function objective(s: typeof state) {
  const w = s.world!
  if (s.me?.monster) return 'Let no one reach the lift.'
  if (w.exit) return w.purge ? 'Get to the lift in the Entrance Hall.' : 'The lift is open. Purge Containment, or run.'
  if (!w.power) return w.fuses || s.me?.inv.includes('fuse') ? `Fit fuses to the generator in Maintenance. ${w.fuses} of 3.` : 'Find three fuses for the generator.'
  const pages = w.pages.filter(Boolean).length
  return pages === 4 ? 'Enter the four digits at the lift.' : `Journal pages: ${pages} of 4. The casebook lists what is still locked.`
}

function Panels() {
  const panel = useStore(s => s.panel)!
  const close = () => set({ panel: null })
  return <div className="scrim" onClick={e => e.target === e.currentTarget && close()}>
    {panel.kind === 'document' && <article className="paper">
      <h2>{panel.title}</h2>
      {panel.text.split('\n').map((t, i) => <p key={i}>{t}</p>)}
      {panel.pattern && <div className="switches" id="pattern">{panel.pattern.map((v, i) => <span key={i} data-on={v}><i /></span>)}</div>}
      <Button id="close" onClick={close}>Put it down</Button>
    </article>}
    {panel.kind === 'breaker' && <Breaker close={close} />}
    {panel.kind === 'safe' && <Dials close={close} />}
    {panel.kind === 'keypad' && <Keypad close={close} />}
    {panel.kind === 'casebook' && <Casebook close={close} />}
    {panel.kind === 'pause' && <Pause close={close} />}
  </div>
}

function Breaker({ close }: { close: () => void }) {
  const [v, setV] = useState(Array<boolean>(8).fill(false))
  const wrong = useStore(s => s.wrong)
  return <section className="device" key={wrong}>
    <h2>Breaker panel</h2><p>Match the schematic. It hangs somewhere in the Archive.</p>
    <div className="switches" id="switches">{v.map((on, i) => <button key={i} aria-label={`Switch ${i + 1}`} aria-pressed={on} data-on={on} onClick={() => { play('click'); setV(o => o.map((x, j) => j === i ? !x : x)) }}><i /></button>)}</div>
    <div className="pair"><Button id="submit" onClick={() => send('act', { kind: 'breaker', values: v })}>Throw the main</Button><Button quiet onClick={close}>Step back</Button></div>
  </section>
}

function Dials({ close }: { close: () => void }) {
  const [v, setV] = useState([0, 0, 0, 0])
  const wrong = useStore(s => s.wrong)
  return <section className="device" key={wrong}>
    <h2>Morgue drawer</h2><p>Four dials, first to fourth. The signs are painted on the walls, each with its tally.</p>
    <div className="dials">{v.map((n, i) => <button key={i} aria-label={`Dial ${i + 1}, sign ${n + 1}`} onClick={() => { play('click'); setV(o => o.map((x, j) => j === i ? (x + 1) % SYMBOL_COUNT : x)) }}><Glyph index={n} /></button>)}</div>
    <div className="pair"><Button id="submit" onClick={() => send('act', { kind: 'safe', values: v })}>Pull the handle</Button><Button quiet onClick={close}>Step back</Button></div>
  </section>
}

function Keypad({ close }: { close: () => void }) {
  const [v, setV] = useState<number[]>([])
  const pages = useStore(s => s.world!.pages)
  const typed = useRef<number[]>([])
  const press = (n: number) => {
    play('click')
    if (typed.current.length >= 4) return
    typed.current = [...typed.current, n]
    setV(typed.current)
    if (typed.current.length < 4) return
    send('act', { kind: 'keypad', values: typed.current })
    setTimeout(clear, 350)
  }
  const clear = () => {
    typed.current = []
    setV([])
  }
  useEffect(() => {
    const type = (e: KeyboardEvent) => /^\d$/.test(e.key) && press(Number(e.key))
    window.addEventListener('keydown', type)
    return () => window.removeEventListener('keydown', type)
  }, [])
  return <section className="device narrow">
    <h2>Lift keypad</h2>
    <output>{[0, 1, 2, 3].map(i => v[i] ?? '_').join(' ')}</output>
    <div className="keys">{[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <button key={n} id={`key-${n}`} onClick={() => press(n)}>{n}</button>)}<button onClick={clear}>Clear</button><button id="key-0" onClick={() => press(0)}>0</button><button onClick={close}>Leave</button></div>
    <p>From the journal: {pages.map(p => p ? p.digit : '?').join('  ')}</p>
  </section>
}

function Plan() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!, k = 16, w = state.world!
    c.width = GW * k
    c.height = GH * k
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      if (grid[y][x] === '#') continue
      g.fillStyle = grid[y][x] === '.' ? '#cbbf9a' : '#ab9f7c'
      g.fillRect(x * k, y * k, k, k)
    }
    for (const d of doors) {
      g.fillStyle = w.locked[d.id] ? '#a02018' : '#5c6b4a'
      g.fillRect(d.x * k, d.y * k, k, k)
    }
    g.fillStyle = '#241c12'
    g.font = '600 21px "Barlow Condensed", sans-serif'
    g.textAlign = 'center'
    ROOM_NAMES.forEach((n, i) => {
      const x = (ROOM_X[i % 3] + 4.5) * k, y = (ROOM_Y[(i / 3) | 0] + 3.9) * k
      g.fillStyle = 'rgba(224,213,178,0.88)'
      const width = g.measureText(n).width + 10
      g.fillRect(x - width / 2, y - 18, width, 25)
      g.fillStyle = '#241c12'
      g.fillText(n, x, y)
    })
    g.fillText('Lift', 18.5 * k, 33 * k)
    const me = state.me
    if (me) {
      g.fillStyle = '#b3211a'
      g.beginPath()
      g.arc((toCell(me.x) + 0.5) * k, (toCell(me.z) + 0.5) * k, 9, 0, 7)
      g.fill()
    }
  }, [])
  return <canvas ref={ref} className="plan" role="img" aria-label="Floor plan with your position" />
}

function Casebook({ close }: { close: () => void }) {
  const w = useStore(s => s.world)!, me = useStore(s => s.me)!
  const [text, setText] = useState('')
  const leads: [string, boolean][] = [
    [`Generator: ${w.fuses} of 3 fuses`, w.power],
    ['Breakers in Maintenance, schematic in the Archive. Opens the Records Vault', w.breaker],
    ['Levers in the Laboratory and the Ward, together. Opens Containment', w.twin],
    ['Four painted signs. Opens the Morgue drawer', w.safe],
    ['Lift keypad: four digits, one on each journal page', w.exit]
  ]
  return <article className="paper wide">
    <h2>Casebook</h2>
    <div className="columns">
      <div><Plan /></div>
      <div>
        <ul className="leads">{leads.map(([t, done]) => <li key={t} data-done={done}>{t}</li>)}</ul>
        <p className="digits">Lift code <b>{w.pages.map(p => p ? p.digit : '?').join(' ')}</b></p>
        {me.inv.length > 0 && <div className="drops">{me.inv.map((k, i) => <Button key={i} quiet onClick={() => send('act', { kind: 'drop', id: i })}>Drop {ITEM_NAMES[k].toLowerCase()}</Button>)}</div>}
        {!isSolo() && <form className="radio" onSubmit={e => { e.preventDefault(); if (text.trim()) send('chat', text); setText('') }}>
          <input id="chat" value={text} maxLength={140} placeholder="Radio the others" onChange={e => setText(e.target.value)} /><button>Send</button></form>}
      </div>
    </div>
    {w.pages.map((p, i) => p && <details key={i}><summary>{p.title}</summary>{p.text.split('\n').map((t, j) => <p key={j}>{t}</p>)}<p>Written in the margin: {p.digit}</p></details>)}
    <Button id="close" onClick={close}>Close</Button>
  </article>
}

const Pause = ({ close }: { close: () => void }) => <section className="sheet inner">
  <h2>{isSolo() ? 'Paused' : 'Menu'}</h2>
  {!isSolo() && <p>The others are still down there. The match keeps running.</p>}
  <Button id="resume" onClick={close}>Return</Button>
  <SettingsForm />
  <h3>Controls</h3><Controls />

  <Button quiet onClick={leave}>Leave the match</Button>
</section>

const ENDINGS = {
  sealed: ['Accounted for', 'The tank burned white, and the voices on the radio stopped mid-word. The lift opens on morning. The file on your desk has your name crossed out.'],
  released: ['One more passenger', 'The lift was rated for fewer people than it carried. Nobody mentions it. The doors open on the surface and something steps out in time with you.'],
  lost: ['Unaccounted for', 'The facility closes its file. Somewhere above, a radio wakes, and your voice begs a stranger not to come down.']
}

function Results() {
  const r = useStore(s => s.result), lobby = useStore(s => s.lobby), id = useStore(s => s.id)
  if (!r) return null
  const [title, text] = ENDINGS[r.ending]
  const solo = isSolo(), host = lobby?.host === id
  const facts: [string, string | number][] = [['Time survived', clock(r.time)], ['Pages found', `${r.pages} of 4`], ['Puzzles solved', `${r.puzzles} of 5`], ['Revives', r.revives]]
  return <section className="sheet results">
    <h2 id="ending">{title}</h2><p>{text}</p>
    <dl>
      {facts.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}
      <div><dt>Escaped</dt><dd>{r.escaped.join(', ') || 'No one'}</dd></div>
      <div><dt>Lost</dt><dd>{r.lost.join(', ') || 'No one'}</dd></div>
      {r.hunter && <div><dt>The Remnant</dt><dd>{r.hunter}</dd></div>}
    </dl>
    <div className="pair">
      {solo ? <Button id="again" onClick={() => playSolo(lobby?.difficulty ?? 'afraid')}>Go back down</Button>
        : host ? <Button id="again" onClick={() => send('lobby')}>Return everyone to the lobby</Button> : <p>Waiting for the host.</p>}
      <Button quiet onClick={leave}>Main menu</Button>
    </div>
  </section>
}

export const testHandle = () => ({ engine, state, set, send, audio: () => audio, AudioEngine, sounds, THREE, Body, rest })
if (import.meta.env.VITE_TEST === '1') (window as unknown as { game: typeof testHandle }).game = testHandle
