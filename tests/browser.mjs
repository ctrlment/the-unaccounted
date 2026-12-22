import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { build } from 'esbuild'
import { mkdirSync, writeFileSync } from 'node:fs'

const PORT = 3922, URL = `http://127.0.0.1:${PORT}/`
const wait = ms => new Promise(r => setTimeout(r, ms))
mkdirSync('dist/test', { recursive: true })
writeFileSync('dist/test/entry.ts', `
import { Bot } from '../../tests/bot'
import { Game } from '../../shared/game'
import { SYMBOLS } from '../../client/src/textures'
export { Bot, Game, SYMBOLS }
`)
await build({ entryPoints: ['dist/test/entry.ts'], bundle: true, format: 'iife', globalName: 'kit', outfile: 'dist/test/kit.js', logLevel: 'error' })

const server = spawn('node', ['dist/server.js'], { env: { ...process.env, PORT, HOST: '127.0.0.1', GAME_SEED: '7' }, stdio: 'inherit' })
await wait(800)
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio']
const executablePath = process.env.CHROME_PATH ?? undefined
const browsers = []
const errors = []
const check = (ok, text) => {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${text}`)
  if (!ok) process.exitCode = 1
}

const shoot = (page, name) => page.screenshot({ path: `dist/test/${name}.png`, timeout: 20000 }).catch(() => console.log('      no picture:', name))

async function open(url, phone) {
  const b = await chromium.launch({ executablePath, args })
  browsers.push(b)
  const context = await b.newContext(phone ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } : { viewport: { width: 640, height: 400 } })
  const page = await context.newPage()
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => localStorage.setItem('unaccounted.settings', JSON.stringify({ quality: 'low' })))
  await page.goto(url)
  await page.waitForSelector('nav, form', { timeout: 60000 })
  return page
}

const drive = (page, lever, helper) => page.evaluate(async ([lever, helper]) => {
  await new Promise(done => {
    if (window.kit) return done()
    const s = document.createElement('script')
    s.src = '/kit.js'
    s.onload = done
    document.head.append(s)
  })
  const { Bot, Game, SYMBOLS } = window.kit
  const { engine, send } = window.game()
  const answers = new Game({ seats: [{ id: 'x', name: 'x', color: 0 }], difficulty: 'uneasy', seed: 7 }).answers
  window.log = window.log ?? []
  const tap = s => document.querySelector(s)?.click()
  const solve = kind => {
    if (kind === 'breaker') answers.breaker.forEach((v, i) => v && document.querySelectorAll('#switches button')[i]?.click())
    if (kind === 'safe') answers.symbols.forEach((n, i) => { for (let k = 0; k < n; k++) document.querySelectorAll('.dials button')[i]?.click() })
    if (kind === 'keypad') {
      let i = 0
      const next = () => { tap('#key-' + answers.code[i++]); if (i < 4) setTimeout(next, 120) }
      next()
    } else setTimeout(() => tap('#submit'), 500)
  }
  let busy = 0
  const bot = new Bot({
    move: m => { Object.assign(engine.debug.pos, { x: m.x, z: m.z }); engine.debug.view(m.yaw, -0.1) },
    act: a => {
      if (performance.now() < busy) return
      if (['breaker', 'safe', 'keypad'].includes(a.kind)) {
        busy = performance.now() + 2500
        window.game().set({ panel: null })
        setTimeout(() => window.game().set({ panel: { kind: a.kind } }), 60)
        window.log.push('panel ' + a.kind)
        setTimeout(() => solve(a.kind), 700)
      } else send('act', a)
    }
  }, answers, 3.9, lever, helper, 1.3)
  let last = performance.now()
  clearInterval(window.driver)
  window.driver = setInterval(() => {
    const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000), s = window.game().state
    last = now
    if (s.panel?.kind === 'document') { window.log.push('read ' + s.panel.title); tap('#close') }
    if (!s.me || !s.world || s.screen !== 'game') return
    if (Math.hypot(engine.debug.pos.x - bot.x, engine.debug.pos.z - bot.z) > 0.6) bot.fix(engine.debug.pos.x, engine.debug.pos.z)
    bot.step(dt, { me: s.me, world: s.world, time: s.time, team: s.team })
  }, 60)
}, [lever, helper])

try {
  const a = await open(URL, false)
  await a.fill('#name', 'Curtis')
  await a.click('#create')
  await a.waitForSelector('#lobby-code')
  const link = await a.inputValue('#link')
  check(/\?room=[A-Z0-9]{6}$/.test(link), 'a private lobby gives a shareable link')

  const b = await open(link, true)
  await b.fill('#name', 'Friend')
  await b.click('#enter')
  await a.waitForFunction(() => window.game().state.lobby?.members.length === 2)
  check(true, 'a second browser, phone sized, joins from the link')
  check(await a.isDisabled('#start'), 'the host cannot start before everyone is ready')
  await a.selectOption('#difficulty', 'uneasy')
  await b.click('#ready')
  await a.waitForSelector('#start:not([disabled])')
  await shoot(b, 'lobby-phone')
  await a.click('#start')
  await Promise.all([a, b].map(p => p.waitForSelector('.intro', { timeout: 20000 })))
  await wait(2600)
  await shoot(b, 'intro-phone')
  await Promise.all([a, b].map(p => p.evaluate(() => window.game().engine.skip())))
  await Promise.all([a, b].map(p => p.waitForSelector('.place', { timeout: 20000 })))
  check(true, 'both browsers ride the lift down and enter the match')
  await wait(2500)
  await shoot(b, 'game-phone')
  const same = await Promise.all([a, b].map(p => p.evaluate(() => JSON.stringify(window.game().state.world.symbols))))
  check(same[0] === same[1], 'both browsers have the same puzzles')

  const before = await b.evaluate(() => ({ ...window.game().engine.debug.pos }))
  const touch = await b.context().newCDPSession(b)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 90, y: 620 }] })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 90, y: 560 }] })
  await wait(1500)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const after = await b.evaluate(() => ({ ...window.game().engine.debug.pos }))
  check(Math.hypot(after.x - before.x, after.z - before.z) > 0.4, 'the touch stick walks the player')
  await a.keyboard.down('w')
  const a0 = await a.evaluate(() => ({ ...window.game().engine.debug.pos }))
  await wait(2500)
  await a.keyboard.up('w')
  const a1 = await a.evaluate(() => ({ ...window.game().engine.debug.pos }))
  check(Math.hypot(a1.x - a0.x, a1.z - a0.z) > 0.4, 'the keyboard walks the player')

  await a.evaluate(() => window.game().engine.point())
  await b.waitForFunction(() => window.game().engine.pings.length > 0, null, { timeout: 5000 })
  check(true, 'pointing something out shows up for the other player')

  const id = await b.evaluate(() => window.game().state.id)
  await b.reload()
  await b.waitForSelector('.place', { timeout: 20000 })
  check(await b.evaluate(() => window.game().state.id) === id, 'reloading the page returns the player to the same match')

  for (const p of [a, b]) await p.route('**/kit.js', r => r.fulfill({ path: 'dist/test/kit.js', contentType: 'text/javascript' }))
  await drive(a, 0, false)
  await drive(b, 1, true)
  const started = Date.now()
  let shots = 0
  while (Date.now() - started < 540000) {
    await wait(3000)
    const s = await a.evaluate(() => { const s = window.game().state; return { screen: s.screen, power: s.world?.power, exit: s.world?.exit, place: s.place, status: s.me?.status, friend: s.team.find(p => p.id !== s.id)?.status, twin: s.world?.twin, levers: s.world?.levers, hp: s.me?.hp, t: s.time } })
    if (s.screen === 'results') break
    if (shots++ % 10 === 0) console.log('     ', JSON.stringify(s))
    if (s.power && shots % 9 === 0) await shoot(a, 'powered')
  }
  await Promise.all([a, b].map(p => p.waitForSelector('#ending', { timeout: 15000 })))
  const results = await Promise.all([a, b].map(p => p.evaluate(() => JSON.stringify(window.game().state.result))))
  console.log('      ' + results[0])
  console.log('      ' + (await a.evaluate(() => [...new Set(window.log)].join(', '))))
  check(results[0] === results[1], 'both browsers see the same ending')
  check(JSON.parse(results[0]).puzzles === 5, 'all five puzzles were solved through the real panels')
  check(JSON.parse(results[0]).escaped.length > 0, 'someone escaped')
  await shoot(a, 'results')
  await a.click('#again')
  await Promise.all([a, b].map(p => p.waitForSelector('#lobby-code')))
  check(true, 'the host returns everyone to the lobby for another match')

  await b.click('#ready')
  await a.waitForSelector('#start:not([disabled])')
  await a.selectOption('#hunter', { index: 2 })
  await a.click('#start')
  await b.waitForFunction(() => window.game().state.me?.monster, null, { timeout: 20000 })
  await wait(1500)
  await shoot(b, 'hunter-phone')
  check(await b.isVisible('#attack'), 'a friend can play as The Remnant')

  const c = await open(URL, false)
  await c.click('#solo')
  await c.click('#solo-uneasy')
  await c.waitForSelector('.intro')
  await c.evaluate(() => window.game().engine.skip())
  await c.waitForFunction(() => window.game().state.time >= 16, null, { timeout: 240000 })
  await c.reload()
  await c.waitForSelector('#continue', { timeout: 60000 })
  await c.click('#continue')
  await c.waitForSelector('.place', { timeout: 20000 })
  check(await c.evaluate(() => window.game().state.time) >= 10, 'a solo game continues where it was left')
  check(errors.length === 0, `no script errors ${errors.slice(0, 3).join(' | ')}`)
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await Promise.all(browsers.map(b => b.close().catch(() => {})))
  server.kill()
}
