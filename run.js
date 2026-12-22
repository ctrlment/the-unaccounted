globalThis.bake = { state: 'loading', done: 0, total: 0, t0: 0 }
globalThis.startBake = async (base, rays, threads, limit) => {
  const b = globalThis.bake
  const get = n => fetch(base + n).then(r => { if (!r.ok) throw new Error(n + r.status); return r })
  const wasm = await (await get('bake.wasm')).arrayBuffer()
  const code = URL.createObjectURL(new Blob([await (await get('worker.js')).text()], { type: 'text/javascript' }))
  const raw = await new Response((await get('scene.gz')).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const [tris, lamps, samples] = new Int32Array(raw, 0, 3)
  const tri = raw.slice(12, 12 + tris * 40), lamp = raw.slice(12 + tris * 40, 12 + tris * 40 + lamps * 32)
  const points = new Float32Array(raw, 12 + tris * 40 + lamps * 32, samples * 6)
  const total = limit || samples, out = new Float32Array(samples * 3)
  let cursor = 0
  Object.assign(b, { state: 'running', total, t0: performance.now(), out })
  for (let i = 0; i < threads; i++) {
    const w = new Worker(code)
    w.onerror = e => { b.error = e.message }
    const feed = () => {
      if (cursor >= total) return w.terminate()
      const from = cursor, n = Math.min(256, total - from)
      cursor += n
      w.postMessage({ from, points: points.slice(from * 6, (from + n) * 6) })
    }
    w.onmessage = e => {
      if (e.data.light) {
        out.set(e.data.light, e.data.from * 3)
        b.done += e.data.light.length / 3
        if (b.done >= total) { b.state = 'done'; b.t1 = performance.now() }
      }
      feed()
    }
    w.postMessage({ wasm, tri, lamp, tris, lamps, rays })
  }
}
globalThis.saveBake = async name => {
  const z = await new Response(new Blob([globalThis.bake.out]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(z); a.download = name; document.body.append(a); a.click(); a.remove()
  return z.size
}
