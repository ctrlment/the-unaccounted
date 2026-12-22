import { chromium } from 'playwright'
import { spawn } from 'node:child_process'

const out = process.argv[2] ?? 'shots/motion.png'
const PORT = 3991
const server = spawn('node', ['dist/server.js'], { env: { ...process.env, PORT, HOST: '127.0.0.1' }, stdio: 'ignore' })
await new Promise(r => setTimeout(r, 900))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.on('pageerror', e => console.log('ERR', e.message))
await page.addInitScript(() => localStorage.setItem('unaccounted.settings', JSON.stringify({ quality: 'low' })))
await page.goto(`http://127.0.0.1:${PORT}/`)
await page.waitForSelector('.menu', { timeout: 90000 })
const slips = await page.evaluate(() => {
  const { THREE, Body, rest } = window.game()
  const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1000 })
  c.style.cssText = 'position:fixed;inset:0;z-index:99'
  document.body.append(c)
  const r = new THREE.WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true })
  r.setSize(1600, 1000, false)
  r.setScissorTest(true)
  const s = new THREE.Scene()
  s.background = new THREE.Color(0x39423f)
  s.add(new THREE.HemisphereLight(0xffffff, 0x333333, 2))
  const sun = new THREE.DirectionalLight(0xffffff, 2.5)
  sun.position.set(3, 5, 2)
  s.add(sun, new THREE.GridHelper(80, 160, 0x889988, 0x55605a))
  const rows = [
    ['remnant', 0.85, {}, 0], ['remnant', 1.1, { search: true }, 0], ['remnant', 4.1, { chase: true, reach: 1 }, 0], ['person', 2.7, { torch: true }, 0],
    ['person', 4.7, { torch: true }, 0], ['person', 1.4, { crouch: true, torch: true }, 0], ['person', 2.7, { torch: true }, Math.PI / 2], ['person', 2.2, { torch: true }, Math.PI]
  ]
  const slips = []
  rows.forEach(([kind, speed, pose, way], row) => {
    const b = new Body(kind, new THREE.MeshStandardMaterial({ color: kind === 'person' ? 0x8a8f7a : 0xb0a497, roughness: 0.8 }))
    s.add(b.group)
    let x = 0, z = 0, slip = 0, planted = 0
    const dt = 1 / 60, foot = [new THREE.Vector3(), new THREE.Vector3()]
    for (let i = 0; i < 300; i++) {
      const v = Math.min(1, i / 20) * speed
      x += -Math.sin(way) * v * dt
      z += -Math.cos(way) * v * dt
      b.update(dt, x, z, { ...rest, ...pose, yaw: 0 })
      b.group.updateMatrixWorld(true)
      ;['L', 'R'].forEach((n, k) => {
        const p = b.bones.find(q => q.name === `foot${n}`).getWorldPosition(new THREE.Vector3())
        if (i > 90 && b.held[k] && foot[k].w) { slip += Math.hypot(p.x - foot[k].x, p.z - foot[k].z); planted++ }
        foot[k].copy(p)
        foot[k].w = b.held[k]
      })
      const cell = (i - 180) / (speed > 3 ? 5 : speed < 1.2 ? 14 : 8)
      if (cell >= 0 && cell < 8 && Number.isInteger(cell)) {
        const tall = kind === 'remnant' ? 2.6 : 2
        const cam = new THREE.PerspectiveCamera(24, 200 / 125, 0.1, 50)
        cam.position.set(x + tall * 2.4, tall * 0.62, z - tall * 1.3)
        cam.lookAt(x, tall * 0.44, z)
        r.setViewport(cell * 200, 1000 - (row + 1) * 125, 200, 125)
        r.setScissor(cell * 200, 1000 - (row + 1) * 125, 200, 125)
        r.render(s, cam)
      }
    }
    slips.push([kind, speed, +(slip / Math.max(1, planted) / dt).toFixed(3)])
    s.remove(b.group)
  })
  return slips
})
console.log('planted foot drift, metres a second:', JSON.stringify(slips))
await page.screenshot({ path: out })
await browser.close()
server.kill()
