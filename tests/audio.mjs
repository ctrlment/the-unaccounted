import { chromium } from 'playwright'
import { spawn } from 'node:child_process'

const PORT = 3990
const server = spawn('node', ['dist/server.js'], { env: { ...process.env, PORT, HOST: '127.0.0.1' }, stdio: 'ignore' })
await new Promise(r => setTimeout(r, 900))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, ignoreDefaultArgs: ['--mute-audio'], args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 900, height: 600 } })
await page.addInitScript(() => localStorage.setItem('unaccounted.settings', JSON.stringify({ quality: 'low' })))
let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}`)
}
await page.goto(`http://127.0.0.1:${PORT}/`)
await page.waitForSelector('.menu', { timeout: 90000 })
check('silent until the player interacts', await page.evaluate(() => window.game().audio() === null))
await page.evaluate(() => window.game().engine.pause?.())
await page.mouse.click(450, 300)
await page.waitForFunction(() => window.game().audio()?.ctx.state === 'running', null, { timeout: 15000 }).catch(() => {})
check('context runs after the first click', await page.evaluate(() => window.game().audio()?.ctx.state === 'running'))
await page.waitForFunction(() => window.game().audio()?.effects, null, { timeout: 30000 })
check('recordings decode', true, JSON.stringify(await page.evaluate(() => {
  const a = window.game().audio()
  return { effectsSeconds: +a.effects.duration.toFixed(1), loops: Object.fromEntries([...a.loops].map(([k, v]) => [k, +v.duration.toFixed(1)])) }
})))

const r = await page.evaluate(async () => {
  const { AudioEngine, sounds, audio } = window.game()
  const live = audio()
  const render = async (fire, setup = () => {}, seconds = 2.5) => {
    const c = new OfflineAudioContext(2, 48000 * seconds, 48000)
    const a = new AudioEngine(c)
    a.effects = live.effects
    a.lead = live.lead
    a.listen(0, 0, 0)
    setup(a)
    fire(a)
    const b = await c.startRendering()
    const d = [b.getChannelData(0), b.getChannelData(1)]
    const rms = (x, from = 0, to = seconds) => Math.sqrt(x.subarray(from * 48000, to * 48000).reduce((s, v) => s + v * v, 0) / ((to - from) * 48000))
    let high = 0, all = 0, last = 0
    for (const v of d[0]) { const e = v - last; last = v; high += e * e; all += v * v }
    return { left: rms(d[0]), right: rms(d[1]), late: rms(d[0], 0.9, 1.6) + rms(d[1], 0.9, 1.6), peak: Math.max(...d.map(x => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0))), bright: high / (all + 1e-12) }
  }
  const noise = at => a => a.burst({ at, gain: 0.5 }, 1500, 0.5, 0.4)
  const dry = a => { a.buses.effects.gain.value = 1 }
  const out = {}
  out.left = await render(noise({ x: -3, z: 0 }), dry)
  out.right = await render(noise({ x: 3, z: 0 }), dry)
  out.near = await render(noise({ x: 0, z: -2 }), dry)
  out.far = await render(noise({ x: 0, z: -14 }), dry)
  out.open = await render(noise({ x: 0, z: -5 }), dry)
  out.wall = await render(noise({ x: 0, z: -5 }), a => { a.blocked = () => true })
  out.room = await render(noise({ x: 0, z: -4 }), a => { a.mix({ corridor: 0 }) })
  out.corridor = await render(noise({ x: 0, z: -4 }), a => { a.mix({ corridor: 1 }) })
  out.muted = await render(noise({ x: 0, z: -2 }), a => a.volumes({ master: 1, effects: 0, ambience: 1, music: 1 }))
  out.flat = await render(noise({ x: -3, z: 0 }), a => { a.hrtf = false })
  const silent = [], loud = [], peaks = {}
  for (const name of Object.keys(sounds)) {
    const s = await render(a => a.sample(name, { gain: 1 }), () => {}, 1.2)
    peaks[name] = +s.peak.toFixed(2)
    if (s.peak < 0.1) silent.push(name)
    if (s.peak > 1.05) loud.push(name)
  }
  const grounds = {}
  for (const g of ['tile', 'wet', 'metal']) grounds[g] = (await render(a => a.step({ x: 0, z: -1 }, true, g), () => {}, 0.8)).bright
  const calm = await render(a => a.mix({ tension: 0, chase: 0 }), () => {}, 4), chase = await render(a => a.mix({ tension: 1, chase: 1 }), () => {}, 4)
  return { out, silent, loud, peaks, lead: live.lead, count: Object.keys(sounds).length, grounds, calm: calm.left, chase: chase.left }
})
const db = (a, b) => `${(20 * Math.log10(a / b)).toFixed(1)} dB`
check('a sound on the left is louder in the left ear', r.out.left.left > r.out.left.right * 1.4, db(r.out.left.left, r.out.left.right))
check('a sound on the right is louder in the right ear', r.out.right.right > r.out.right.left * 1.4, db(r.out.right.right, r.out.right.left))
check('distance makes it quieter', r.out.near.left > r.out.far.left * 2.5, `2 m against 14 m: ${db(r.out.near.left, r.out.far.left)}`)
check('a wall dulls it', r.out.wall.bright < r.out.open.bright * 0.5 && r.out.wall.left < r.out.open.left, `brightness ${r.out.open.bright.toFixed(3)} to ${r.out.wall.bright.toFixed(3)}, level ${db(r.out.wall.left, r.out.open.left)}`)
check('corridors ring longer than rooms', r.out.corridor.late > r.out.room.late * 1.5, `tail ${db(r.out.corridor.late, r.out.room.late)}`)
check('effects slider mutes effects', r.out.muted.left < 1e-5)
check('every recording is audible', r.silent.length === 0, `${r.count} sounds ${r.silent} ${process.env.PEAKS ? JSON.stringify([r.lead, r.peaks]) : ''}`)
check('nothing clips past the limiter', r.loud.length === 0, r.loud.join())
check('floors sound different', new Set(Object.values(r.grounds).map(v => v.toFixed(3))).size === 3, JSON.stringify(r.grounds))
check('music rises with danger', r.chase > r.calm * 1.5, db(r.chase, r.calm))
await browser.close()
server.kill()
process.exit(failed ? 1 : 0)
