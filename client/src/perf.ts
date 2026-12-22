import * as THREE from 'three'

export interface Stats {
  fps: number; frame: number; worst: number; logic: number; submit: number; gpu: number | null; calls: number; triangles: number
  geometries: number; textures: number; heap: number | null; width: number; height: number; device: string
}

export class Perf {
  private readonly frames = new Float32Array(240)
  private count = 0
  private readonly gl: WebGL2RenderingContext
  private readonly timer: any
  private query: WebGLQuery | null = null
  private pending: WebGLQuery | null = null
  private gpu: number | null = null
  readonly device: string
  logic = 0
  submit = 0
  calls = 0
  triangles = 0

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext
    this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const info = this.gl.getExtension('WEBGL_debug_renderer_info')
    this.device = String(this.gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : this.gl.RENDERER)).slice(0, 120)
    renderer.info.autoReset = false
  }

  begin() {
    this.renderer.info.reset()
    if (this.timer && !this.pending) {
      this.query = this.gl.createQuery()
      if (this.query) this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, this.query)
    }
  }

  end(logic: number, submit: number) {
    const i = this.renderer.info.render
    this.calls = i.calls
    this.triangles = i.triangles
    this.logic += (logic - this.logic) * 0.08
    this.submit += (submit - this.submit) * 0.08
    if (this.query) {
      this.gl.endQuery(this.timer.TIME_ELAPSED_EXT)
      this.pending = this.query
      this.query = null
    }
    if (this.pending && this.gl.getQueryParameter(this.pending, this.gl.QUERY_RESULT_AVAILABLE)) {
      if (!this.gl.getParameter(this.timer.GPU_DISJOINT_EXT)) {
        const ms = Number(this.gl.getQueryParameter(this.pending, this.gl.QUERY_RESULT)) / 1e6
        this.gpu = this.gpu === null ? ms : this.gpu + (ms - this.gpu) * 0.1
      }
      this.gl.deleteQuery(this.pending)
      this.pending = null
    }
  }

  frame(ms: number) { this.frames[this.count++ % this.frames.length] = ms }

  stats(): Stats {
    const list = [...this.frames.slice(0, Math.min(this.count, this.frames.length))].sort((a, b) => a - b)
    const mean = list.reduce((a, b) => a + b, 0) / (list.length || 1)
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    return {
      fps: 1000 / (mean || 1), frame: mean, worst: list[Math.floor(list.length * 0.99)] ?? 0, logic: this.logic, submit: this.submit, gpu: this.gpu,
      calls: this.calls, triangles: this.triangles, geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures,
      heap: memory ? memory.usedJSHeapSize / 1048576 : null, width: size.x, height: size.y, device: this.device
    }
  }
}
