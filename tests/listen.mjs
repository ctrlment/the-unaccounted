import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { build } from 'esbuild'
import { mkdirSync, writeFileSync } from 'node:fs'

const out = process.argv[2] ?? 'shots/listen', SECONDS = +(process.argv[3] ?? 200), PORT = 3993
mkdirSync(out, { recursive: true })
mkdirSync('dist/test', { recursive: true })
writeFileSync('dist/test/walk.ts', `export { Bot } from '../../tests/bot'\nexport { Game } from '../../shared/game'\n`)
await build({ entryPoints: ['dist/test/walk.ts'], bundle: true, format: 'iife', globalName: 'kit', outfile: 'dist/test/walk.js', logLevel: 'error' })
const server = spawn('node', ['dist/server.js'], { env: { ...process.env, PORT, HOST: '127.0.0.1' }, stdio: 'ignore' })
await new Promise(r => setTimeout(r, 900))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, ignoreDefaultArgs: ['--mute-audio'], args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 480, height: 270 } })
page.on('pageerror', e => console.log('ERR', e.message))
page.on('console', m => m.type() === 'error' && console.log('console', m.text().slice(0, 200)))
await page.addInitScript(() => localStorage.setItem('unaccounted.settings', JSON.stringify({ quality: 'low', subtitles: true })))
await page.goto(`http://127.0.0.1:${PORT}/`)
await page.waitForSelector('.menu', { timeout: 90000 })
await page.mouse.click(400, 40)
await page.waitForFunction(() => window.game().audio()?.effects, null, { timeout: 30000 })
await page.addScriptTag({ path: 'dist/test/walk.js' })
await page.evaluate(async () => {
  const a = window.game().audio(), c = a.ctx
  await c.audioWorklet.addModule(URL.createObjectURL(new Blob([`registerProcessor('tape', class extends AudioWorkletProcessor {
    constructor() { super(); this.b = []; }
    process(i) { const l = i[0][0] ?? new Float32Array(128), r = i[0][1] ?? l; this.b.push(l.slice(), r.slice()); if (this.b.length >= 200) { this.port.postMessage(this.b); this.b = [] } return true }
  })`], { type: 'text/javascript' })))
  window.tapes = {}
  const tape = (name, node) => {
    const w = new AudioWorkletNode(c, 'tape', { numberOfInputs: 1, numberOfOutputs: 1 })
    window.tapes[name] = []
    w.port.onmessage = e => window.tapes[name].push(...e.data)
    node.connect(w).connect(c.destination)
  }
  tape('master', a.limit ?? a.buses.master)
  for (const k of ['effects', 'ambience', 'music']) tape(k, a.buses[k])
  window.from = c.currentTime
  window.cues = []
  const sample = a.sample.bind(a)
  a.sample = (name, o = {}, ...rest) => {
    const at = o.at
    window.cues.push([+(c.currentTime - window.from).toFixed(2), name, +(o.gain ?? 1).toFixed(2), at ? +Math.hypot(at.x - window.game().engine.debug.pos.x, at.z - window.game().engine.debug.pos.z).toFixed(1) : null])
    return sample(name, o, ...rest)
  }
})
await page.evaluate(() => document.querySelector('#solo').click())
await page.evaluate(() => document.querySelector('#solo-uneasy').click())
await page.waitForFunction(() => window.game().state.me, null, { timeout: 60000 })
await page.evaluate(() => {
  const { engine, state, send, set } = window.game(), { Bot, Game } = window.kit
  const c = window.game().audio().ctx
  window.trail = []
  let yaw = 0, pace = 0, bot = null
  const start = () => {
    const s = window.game().state
    bot = new Bot({
      move: m => {
        engine.debug.pos.x = m.x
        engine.debug.pos.z = m.z
        const d = Math.atan2(Math.sin(m.yaw - yaw), Math.cos(m.yaw - yaw))
        yaw += d * 0.25
        engine.debug.view(yaw + Math.sin(performance.now() / 900) * 0.25, -0.08 + Math.sin(performance.now() / 1700) * 0.12)
      },
      act: a => ['breaker', 'safe', 'keypad'].includes(a.kind) ? null : send('act', a)
    }, { breaker: [], symbols: [], code: [] }, 2.6, 0, false, 1.2)
  }
  let last = performance.now()
  setInterval(() => {
    const s = window.game().state, now = performance.now(), dt = Math.min(0.25, (now - last) / 1000)
    last = now
    if (!window.free) return
    if (s.panel) set({ panel: null })
    if (!s.me || !s.world || s.screen !== 'game') return
    if (!bot) start()
    if (Math.hypot(engine.debug.pos.x - bot.x, engine.debug.pos.z - bot.z) > 0.6) bot.fix(engine.debug.pos.x, engine.debug.pos.z)
    try { bot.step(dt, { me: s.me, world: s.world, time: s.time, team: s.team }) } catch (e) { console.error(String(e)) }
  }, 50)
  setInterval(() => {
    const s = window.game().state, m = engine.monsterAt
    window.trail.push([+(c.currentTime - window.from).toFixed(1), s.place, s.me?.status, s.me?.hp, m ? +Math.hypot(m.x - engine.debug.pos.x, m.z - engine.debug.pos.z).toFixed(1) : null, s.world?.power])
  }, 1000)
})
await page.evaluate(() => window.game().engine.skip())
await page.waitForSelector('.place', { timeout: 20000 })
await page.keyboard.down('w')
for (let i = 0; i < 9; i++) {
  await page.evaluate(i => window.game().engine.debug.view([0, 1.2, 2.6, -1.6, -0.4, 0.8, 2, 3, -2.4][i], 0), i)
  if (i === 5) await page.keyboard.down('Shift')
  await new Promise(r => setTimeout(r, 1500))
}
await page.keyboard.up('w')
await page.keyboard.up('Shift')
await page.evaluate(() => { window.free = true })
for (let i = 0, end = Date.now() + SECONDS * 1000; Date.now() < end; i++) {
  await new Promise(r => setTimeout(r, SECONDS * 1000 / 24 - 300))
  await page.screenshot({ path: `${out}/${String(i).padStart(2, '0')}.png`, timeout: 20000 }).catch(() => {})
}
const { cues, trail, rate, names } = await page.evaluate(() => ({ cues: window.cues, trail: window.trail, rate: window.game().audio().ctx.sampleRate, names: Object.keys(window.tapes) }))
for (const name of names) {
  const b64 = await page.evaluate(n => {
    const t = window.tapes[n], pcm = new Int16Array(t.length * 128)
    for (let i = 0; i < t.length; i += 2) for (let j = 0; j < 128; j++) for (let k = 0; k < 2; k++) pcm[(i / 2 * 128 + j) * 2 + k] = Math.max(-1, Math.min(1, t[i + k][j])) * 32767
    let s = ''
    const u = new Uint8Array(pcm.buffer)
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768))
    return btoa(s)
  }, name)
  const pcm = Buffer.from(b64, 'base64'), h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22)
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  writeFileSync(`${out}/${name}.wav`, Buffer.concat([h, pcm]))
}
writeFileSync(`${out}/log.json`, JSON.stringify({ cues, trail }))
await browser.close()
server.kill()
