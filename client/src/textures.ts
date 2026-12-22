import * as THREE from 'three'

const draw = (w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, repeat = true) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  paint(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

export const SYMBOLS: string[] = [
  'M50 12 L88 82 L12 82 Z M50 40 L50 66',
  'M50 14 A36 36 0 1 0 50.1 14 M20 50 L80 50',
  'M20 20 L80 80 M80 20 L20 80 M50 8 L50 30',
  'M14 50 Q50 10 86 50 Q50 90 14 50 M50 42 A8 8 0 1 0 50.1 42',
  'M28 12 L28 88 M28 14 L78 34 L28 54',
  'M50 10 L50 90 M22 32 L78 32 M32 64 L68 64',
  'M18 18 L82 18 L50 50 L82 82 L18 82',
  'M50 88 L50 46 M50 46 L18 14 M50 46 L82 14 M34 70 L66 70'
]

export const symbolTexture = (index: number, tally: number) => draw(256, 320, g => {
  g.clearRect(0, 0, 256, 320)
  g.save()
  g.scale(2.4, 2.4)
  g.translate(3, 3)
  g.lineCap = 'round'
  for (let i = 0; i < 5; i++) {
    g.strokeStyle = `rgba(150,22,18,${0.35 + i * 0.1})`
    g.lineWidth = 9 - i * 1.4
    g.setLineDash(i % 2 ? [22, 3] : [])
    g.stroke(new Path2D(SYMBOLS[index]))
  }
  g.restore()
  g.strokeStyle = 'rgba(150,22,18,0.95)'
  g.lineWidth = 9
  g.lineCap = 'round'
  for (let i = 0; i < tally; i++) {
    g.beginPath()
    g.moveTo(70 + i * 32, 262)
    g.lineTo(66 + i * 32, 306)
    g.stroke()
    g.fillStyle = 'rgba(150,22,18,0.6)'
    g.fillRect(65 + i * 32, 300, 3, 10 + Math.random() * 10)
  }
}, false)

export const labelTexture = (text: string, ink = '#d8d4c0', ground = 'rgba(28,32,28,0.92)') => draw(512, 96, g => {
  g.fillStyle = ground
  g.fillRect(0, 0, 512, 96)
  g.fillStyle = ink
  g.font = '600 56px "Barlow Condensed", "Arial Narrow", sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 256, 52, 490)
}, false)

export const screenTexture = (text: string) => draw(256, 192, g => {
  g.fillStyle = '#1b2a22'
  g.fillRect(0, 0, 256, 192)
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(200,230,210,${Math.random() * 0.35})`
    g.fillRect(Math.random() * 256, Math.random() * 192, 3, 1.5)
  }
  g.fillStyle = '#e6fff0'
  g.font = '700 38px "Barlow Condensed", sans-serif'
  g.textAlign = 'center'
  g.fillText(text, 128, 104, 236)
}, false)

export const glowTexture = () => draw(64, 64, g => {
  const s = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  s.addColorStop(0, 'rgba(255,255,255,1)')
  s.addColorStop(0.35, 'rgba(255,255,255,0.28)')
  s.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = s
  g.fillRect(0, 0, 64, 64)
}, false)
