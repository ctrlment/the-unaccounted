import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const [dir, out, quality = 'high', ...only] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const PORT = 3950 + Math.floor(Math.random() * 40)
const server = spawn('node', ['dist/server.js'], { cwd: dir, env: { ...process.env, PORT, HOST: '127.0.0.1', GAME_SEED: '7' }, stdio: 'ignore' })
await new Promise(r => setTimeout(r, 900))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
page.on('pageerror', e => console.log('page error:', e.message.slice(0, 400)))
page.on('console', m => m.type() === 'error' && console.log('console:', m.text().slice(0, 600)))
await page.addInitScript(q => localStorage.setItem('unaccounted.settings', JSON.stringify({ quality: q, flashes: false })), quality)
await page.goto(`http://127.0.0.1:${PORT}/`)
const opened = Date.now()
await page.waitForSelector('.menu', { timeout: 90000 })
console.log('loaded in', Date.now() - opened, 'ms')
const want = n => !only.length || only.includes(n)
const shoot = n => page.screenshot({ path: `${out}/${n}.png`, timeout: 60000 })
await page.waitForTimeout(3000)
if (want('01-menu')) await shoot('01-menu')
await page.click('#solo')
const began = Date.now()
await page.evaluate(() => document.querySelector('#solo-uneasy').click())
await page.waitForFunction(() => window.game().state.me, null, { timeout: 120000 })
console.log('first game frame after', Date.now() - began, 'ms')
await page.waitForTimeout(1500)
await page.evaluate(() => {
  const g = window.game(), e = g.engine
  e.skip()
  e.event = () => {}
  e.settle = -1e9
  e.adaptive = 1
  const old = e.sample.bind(e)
  window.fake = {}
  e.sample = () => {
    const r = old()
    if (!r) return r
    const f = window.fake
    if (f.monster) {
      r.snap = { ...r.snap, monster: { ...r.snap.monster, mode: f.monster.mode } }
      r.mx = f.monster.x
      r.mz = f.monster.z
      r.myaw = f.monster.yaw
    } else r.snap = { ...r.snap, monster: { ...r.snap.monster, mode: 'dormant' } }
    if (f.friend) {
      const p = { ...r.snap.players[0], ...f.friend, id: 'friend', name: 'Friend', color: 0x6fa3b5, light: true, hide: -1, status: 'ok', online: true, monster: false }
      r.snap = { ...r.snap, players: [...r.snap.players, p] }
      const at = r.at
      r.at = id => id === 'friend' ? p : at(id)
    }
    return r
  }
})
const C = 1.6
const power = () => page.evaluate(() => {
  const g = window.game(), w = structuredClone(g.state.world)
  w.power = true
  g.set({ world: w })
})
const shot = async (n, x, z, yaw, pitch = 0, fake = {}) => {
  if (!want(n)) return
  await page.evaluate(([x, z, yaw, pitch, fake]) => {
    const g = window.game(), e = g.engine
    Object.assign(e.debug.pos, { x, z })
    e.debug.view(yaw, pitch)
    window.fake = fake
    e.adaptive = 1
    e.dark = 0
    e.exposure = 1.3
    g.set({ says: [], caption: '' })
  }, [x, z, yaw, pitch, fake])
  await page.waitForTimeout(3500)
  await shoot(n)
}
const profile = {}
const measure = async (n, x, z, yaw) => {
  profile[n] = await page.evaluate(async ([x, z, yaw]) => {
    const e = window.game().engine, info = e.renderer.info
    Object.assign(e.debug.pos, { x, z })
    e.debug.view(yaw, 0)
    await new Promise(r => setTimeout(r, 1200))
    info.autoReset = false
    const post = e.present.bind(e)
    let submit = 0, frames = 0, total = 0, calls = 0, tris = 0
    e.present = (...a) => {
      const t = performance.now()
      info.reset()
      post(...a)
      submit += performance.now() - t
      calls = info.render.calls
      tris = info.render.triangles
      frames++
    }
    const loop = e.play.bind(e)
    e.play = (...a) => { const t = performance.now(); loop(...a); total += performance.now() - t }
    await new Promise(r => setTimeout(r, 9000))
    e.present = post
    e.play = loop
    info.autoReset = true
    return { framesPerSecond: +(frames / 9).toFixed(2), calls, triangles: tris, submitMs: +(submit / frames).toFixed(2), logicMs: +((total - submit) / frames).toFixed(2), frames, geometries: info.memory.geometries, textures: info.memory.textures }
  }, [x, z, yaw])
}
await shot('02-start', 18.5 * C, 28 * C, 0.35)
await shot('03-hallway', 3 * C, 10.2 * C, -Math.PI / 2)
await shot('05-flashlight-wall', 16.2 * C, 25.5 * C, Math.PI / 2 + 0.25, 0.02)
await shot('07-remnant', 18.5 * C, 28 * C, 0, 0.08, { monster: { mode: 'observing', x: 18.5 * C, z: 28 * C - 3.2, yaw: Math.PI } })
await shot('07b-remnant-chase', 18.5 * C, 28 * C, 0, 0.12, { monster: { mode: 'chasing', x: 18.5 * C + 0.2, z: 28 * C - 2, yaw: Math.PI } })
await shot('08-player', 18.5 * C, 28 * C, 0.1, -0.08, { friend: { x: 18.5 * C - 0.4, z: 28 * C - 2.1, yaw: 2.5, pitch: 0, crouch: false, run: false } })
if (!only.length || only.includes('profile')) await measure('hall, emergency light', 18.5 * C, 28 * C, 0)
await power()
await shot('04-ward', 27.6 * C, 6.5 * C, -0.75)
await shot('04b-hall-lit', 15 * C, 29 * C, -0.9)
await shot('04c-observation', 21.5 * C, 6 * C, 0.8)
await shot('04d-maintenance', 6.5 * C, 28.5 * C, 0.9)
await shot('04e-morgue', 28.5 * C, 28.3 * C, -0.6)
await shot('06-furniture', 17.6 * C, 5.3 * C, 0.75, -0.42)
if (!only.length || only.includes('profile')) {
  await measure('ward, power on', 27.6 * C, 6.5 * C, -0.75)
  await measure('corridor, power on', 3 * C, 10.2 * C, -Math.PI / 2)
  await measure('hall, power on', 15 * C, 29 * C, -0.9)
}
if (want('09-inventory')) {
  await page.evaluate(() => {
    const g = window.game(), old = g.engine.hud.bind(g.engine)
    g.engine.hud = (me, s) => old({ ...me, inv: ['fuse', 'medkit', 'battery'] }, s)
    g.set({ panel: { kind: 'casebook' } })
  })
  await page.waitForTimeout(1500)
  await shoot('09-inventory')
  await page.evaluate(() => window.game().set({ panel: null }))
}
await shot('10-puzzle', 2.2 * C, 26.5 * C, Math.PI / 2)
if (Object.keys(profile).length) {
  writeFileSync(`${out}/profile.json`, JSON.stringify(profile, null, 2))
  console.log(profile)
}
await browser.close()
server.kill()
