let w, inAt, outAt
const N = 256
onmessage = async e => {
  const m = e.data
  if (m.wasm) {
    w = (await WebAssembly.instantiate(m.wasm, {})).instance.exports
    const t = w.room(m.tri.byteLength); new Uint8Array(w.memory.buffer).set(new Uint8Array(m.tri), t)
    const l = w.room(m.lamp.byteLength); new Uint8Array(w.memory.buffer).set(new Uint8Array(m.lamp), l)
    w.setup(t, m.tris, l, m.lamps, m.rays, 4)
    inAt = w.room(N * 24); outAt = w.room(N * 12)
    postMessage({ ready: true })
    return
  }
  new Float32Array(w.memory.buffer, inAt, m.points.length).set(m.points)
  const n = m.points.length / 6
  w.run(m.from, n, inAt, outAt)
  postMessage({ from: m.from, light: new Float32Array(w.memory.buffer, outAt, n * 3).slice() })
}
