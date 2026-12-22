const shader = `
struct Node { lo: vec3f, left: u32, hi: vec3f, count: u32 }
struct Job { start: u32, count: u32, pass_: u32, passes: u32, lamps: u32, direct_: u32, a: u32, b: u32 }
@group(0) @binding(0) var<storage, read> nodes: array<Node>;
@group(0) @binding(1) var<storage, read> tris: array<vec4f>;
@group(0) @binding(2) var<storage, read> lamps: array<f32>;
@group(0) @binding(3) var<storage, read> points: array<f32>;
@group(0) @binding(4) var<storage, read_write> sum: array<vec4f>;
@group(0) @binding(5) var<uniform> job: Job;
var<private> seed: u32;
fn next() -> u32 { seed = seed * 747796405u + 2891336453u; let w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u; return (w >> 22u) ^ w; }
fn rnd() -> f32 { return f32(next() >> 8u) / 16777216.; }
struct Hit { id: i32, t: f32 }
fn box(n: u32, o: vec3f, inv: vec3f, far: f32) -> f32 {
  let a = (nodes[n].lo - o) * inv; let b = (nodes[n].hi - o) * inv;
  let l = min(a, b); let h = max(a, b);
  let t0 = max(max(l.x, l.y), l.z); let t1 = min(min(h.x, h.y), h.z);
  return select(1e9, t0, t1 >= max(t0, 0.) && t0 < far);
}
fn trace(o: vec3f, d0: vec3f, reach: f32, any_: bool) -> Hit {
  let d = select(d0, vec3f(1e-9), abs(d0) < vec3f(1e-9));
  let inv = 1. / d;
  var far = reach; var best = -1; var top = 0; var stack: array<u32, 48>;
  var n = 0u;
  loop {
    let c = nodes[n].count; let left = nodes[n].left;
    var go = false;
    if (c > 0u) {
      for (var i = left; i < left + c; i++) {
        let e1 = tris[i * 3u + 1u].xyz; let e2 = tris[i * 3u + 2u].xyz;
        let p = cross(d, e2); let det = dot(e1, p);
        if (abs(det) < 1e-12) { continue; }
        let k = 1. / det; let s = o - tris[i * 3u].xyz; let u = dot(s, p) * k;
        if (u < 0. || u > 1.) { continue; }
        let q = cross(s, e1); let v = dot(d, q) * k;
        if (v < 0. || u + v > 1.) { continue; }
        let h = dot(e2, q) * k;
        if (h > 1e-4 && h < far) { far = h; best = i32(i); if (any_) { return Hit(best, far); } }
      }
    } else {
      let a = box(left, o, inv, far); let b = box(left + 1u, o, inv, far);
      if (a < 1e8 && b < 1e8) {
        stack[top] = select(left, left + 1u, a < b); top++;
        n = select(left + 1u, left, a < b); go = true;
      } else if (a < 1e8) { n = left; go = true; }
      else if (b < 1e8) { n = left + 1u; go = true; }
    }
    if (go) { continue; }
    if (top == 0) { break; }
    top--; n = stack[top];
  }
  return Hit(best, far);
}
fn direct(p: vec3f, n: vec3f, flip: u32) -> vec2f {
  var e = vec2f(0.);
  for (var i = 0u; i < job.lamps; i++) {
    let at = i * 8u;
    let lp = vec3f(lamps[at], lamps[at + 1u], lamps[at + 2u]); let ln = vec3f(lamps[at + 3u], lamps[at + 4u], lamps[at + 5u]);
    let kind = bitcast<u32>(lamps[at + 7u]);
    let to = lp - p; let reach = select(17., 11., kind == 1u);
    if (dot(to, to) > reach * reach || dot(to, n) < -1.) { continue; }
    var q = lp;
    if (kind == 1u) { q += (vec3f(rnd(), rnd(), rnd()) - .5) * vec3f(.06, .1, .06); }
    else {
      q.x += (rnd() - .5) * 2. * lamps[at + 6u]; q.z += (rnd() - .5) * .05;
      if (p.y > lp.y) { q.z += select(-1., 1., ((flip + i) & 1u) == 1u) * .235; q.y -= .02; }
    }
    var d = q - p; let r2 = dot(d, d); let r = sqrt(r2); d /= r;
    let c = dot(d, n); if (c <= 0.) { continue; }
    var g = -dot(d, ln);
    if (kind == 1u) { g = max(.12, .35 + .65 * g); } else if (p.y > lp.y) { g = .17; } else { g = max(.05, g); }
    if (trace(p, d, r - .06, true).id >= 0) { continue; }
    e[kind] += c * g / max(r2, .03);
  }
  return e;
}
fn around(m: vec3f, u: f32, a: f32) -> vec3f {
  let side = normalize(cross(m, select(vec3f(1., 0., 0.), vec3f(0., 1., 0.), abs(m.x) > .6)));
  let r = sqrt(u);
  return normalize(cross(side, m) * r * cos(a) + side * r * sin(a) + m * sqrt(max(0., 1. - u)));
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= job.count) { return; }
  let i = job.start + id.x;
  seed = (i * 2654435761u) ^ (job.pass_ * 3266489917u) ^ 0x9e3779b9u; next(); next();
  var p = vec3f(points[i * 6u], points[i * 6u + 1u], points[i * 6u + 2u]);
  var n = vec3f(points[i * 6u + 3u], points[i * 6u + 4u], points[i * 6u + 5u]);
  let probe = dot(n, n) == 0.;
  var res = vec2f(0.);
  if (probe) {
    var dirs = array<vec3f, 6>(vec3f(1,0,0), vec3f(-1,0,0), vec3f(0,1,0), vec3f(0,1,0), vec3f(0,0,1), vec3f(0,0,-1));
    res = direct(p, dirs[job.pass_ % 6u], job.pass_ / 6u);
    n = vec3f(0,1,0);
  } else { p += n * .004; res = direct(p, n, job.pass_); }
  let u = (f32(job.pass_) + rnd()) / f32(job.passes); let a = 6.2831853 * rnd();
  var d: vec3f;
  if (probe) { let z = 1. - 2. * u; let r = sqrt(max(0., 1. - z * z)); d = vec3f(r * cos(a), z, r * sin(a)); }
  else { d = around(n, u, a); }
  var x = p; var left = 1.; var open = 0.; var far = vec2f(0.);
  for (var s = 0; s < 4; s++) {
    let h = trace(x, d, 40., false);
    if (s == 0) { open = select(min(h.t / 1.1, 1.), 1., h.id < 0); }
    if (h.id < 0) { break; }
    let k = u32(h.id) * 3u;
    var m = normalize(cross(tris[k + 1u].xyz, tris[k + 2u].xyz));
    if (dot(m, d) > 0.) { m = -m; }
    x += d * h.t + m * .004;
    left *= tris[k].w;
    far += left * min(direct(x, m, next()), vec2f(1.6, .7));
    d = around(m, rnd(), 6.2831853 * rnd());
  }
  sum[i] += vec4f(res + far * 1.25, open, 1.);
}`
globalThis.gbake = { state: 'loading', pass: 0 }
globalThis.gpuBake = async (base, passes, limit) => {
  const g = globalThis.gbake
  const get = n => fetch(base + n).then(r => { if (!r.ok) throw new Error(n + r.status); return r })
  const w = (await WebAssembly.instantiate(await (await get('bake.wasm')).arrayBuffer(), {})).instance.exports
  const raw = await new Response((await get('scene.gz')).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const [tris, lamps, samples] = new Int32Array(raw, 0, 3)
  const t = w.room(tris * 40); new Uint8Array(w.memory.buffer).set(new Uint8Array(raw, 12, tris * 40), t)
  const l = w.room(lamps * 32); new Uint8Array(w.memory.buffer).set(new Uint8Array(raw, 12 + tris * 40, lamps * 32), l)
  w.setup(t, tris, l, lamps, 1, 4)
  const count = w.size(), mem = w.memory.buffer
  const nf = new Float32Array(mem, w.tree(), count * 8), ni = new Uint32Array(mem, w.tree(), count * 8)
  const nodes = new Float32Array(count * 8), nu = new Uint32Array(nodes.buffer)
  for (let i = 0; i < count; i++) {
    const o = i * 8
    nodes[o] = nf[o]; nodes[o + 1] = nf[o + 1]; nodes[o + 2] = nf[o + 2]; nu[o + 3] = ni[o + 6]
    nodes[o + 4] = nf[o + 3]; nodes[o + 5] = nf[o + 4]; nodes[o + 6] = nf[o + 5]; nu[o + 7] = ni[o + 7]
  }
  const order = new Uint32Array(mem, w.list(), tris), src = new Float32Array(raw, 12, tris * 10), tri = new Float32Array(tris * 12)
  for (let i = 0; i < tris; i++) {
    const r = order[i] * 10, o = i * 12
    for (let k = 0; k < 3; k++) { tri[o + k] = src[r + k]; tri[o + 4 + k] = src[r + 3 + k] - src[r + k]; tri[o + 8 + k] = src[r + 6 + k] - src[r + k] }
    tri[o + 3] = src[r + 9]
  }
  const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
  const dev = await ad.requestDevice()
  dev.lost.then(e => { g.error = 'lost ' + e.message })
  dev.onuncapturederror = e => { g.error = e.error.message }
  const make = (data, usage) => { const b = dev.createBuffer({ size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST }); dev.queue.writeBuffer(b, 0, data); return b }
  const S = GPUBufferUsage.STORAGE
  const sum = dev.createBuffer({ size: samples * 16, usage: S | GPUBufferUsage.COPY_SRC })
  const job = dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const pipe = await dev.createComputePipelineAsync({ layout: 'auto', compute: { module: dev.createShaderModule({ code: shader }), entryPoint: 'main' } })
  const bufs = [make(nodes, S), make(tri, S), make(new Float32Array(raw.slice(12 + tris * 40, 12 + tris * 40 + lamps * 32)), S), make(new Float32Array(raw, 12 + tris * 40 + lamps * 32, samples * 6), S), sum, job]
  const bind = dev.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: bufs.map((buffer, binding) => ({ binding, resource: { buffer } })) })
  const total = limit || samples, step = 131072
  Object.assign(g, { state: 'running', passes, total, t0: performance.now() })
  for (let k = 0; k < passes && !g.error; k++) {
    for (let from = 0; from < total; from += step) {
      dev.queue.writeBuffer(job, 0, new Uint32Array([from, Math.min(step, total - from), k, passes, lamps, 0, 0, 0]))
      const enc = dev.createCommandEncoder(), c = enc.beginComputePass()
      c.setPipeline(pipe); c.setBindGroup(0, bind); c.dispatchWorkgroups(Math.ceil(Math.min(step, total - from) / 64)); c.end()
      dev.queue.submit([enc.finish()])
      await dev.queue.onSubmittedWorkDone()
    }
    g.pass = k + 1
  }
  const read = dev.createBuffer({ size: samples * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
  const enc = dev.createCommandEncoder(); enc.copyBufferToBuffer(sum, 0, read, 0, samples * 16); dev.queue.submit([enc.finish()])
  await read.mapAsync(GPUMapMode.READ)
  const f = new Float32Array(read.getMappedRange()), out = new Float32Array(samples * 3)
  for (let i = 0; i < samples; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = f[i * 4 + k] / Math.max(1, f[i * 4 + 3])
  g.out = out; g.t1 = performance.now(); g.state = 'done'
}
