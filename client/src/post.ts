import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js'

const Grade = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, dread: { value: 0 }, hurt: { value: 0 } },
  vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, dread, hurt; varying vec2 v;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
    void main(){
      vec2 d = v - .5;
      float r = dot(d, d);
      vec2 s = d * r * (.005 + dread * .022);
      vec3 c = vec3(texture2D(tDiffuse, v + s).r, texture2D(tDiffuse, v).g, texture2D(tDiffuse, v - s).b);
      float l = dot(c, vec3(.2126, .7152, .0722));
      c = mix(vec3(l), c, .86 - dread * .2);
      c *= mix(vec3(.9, 1.02, 1.04), vec3(1.05, 1., .93), smoothstep(.05, .6, l));
      c = mix(c, c * c * (3. - 2. * c), .28);
      c *= 1. - smoothstep(.16, .62, r) * (.62 + dread * .25);
      c = mix(c, vec3(l * .5, 0., 0.), hurt * smoothstep(.05, .4, r));
      c += (hash(gl_FragCoord.xy) - .5) * .032;
      gl_FragColor = vec4(c, 1.);
    }`
}

const whole = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }'

class Air extends Pass {
  private readonly target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  private readonly gather: THREE.ShaderMaterial
  private readonly blend = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, tAir: { value: this.target.texture }, near: { value: 0.05 }, far: { value: 70 }, texel: { value: new THREE.Vector2() } },
    vertexShader: whole,
    fragmentShader: `
      uniform sampler2D tDiffuse, tDepth, tAir; uniform vec2 texel; uniform float near, far; varying vec2 v;
      float depth(vec2 p){ float d = texture2D(tDepth, p).x; return near * far / (far - d * (far - near)); }
      void main(){
        float z = depth(v), all = 0.;
        vec4 sum = vec4(0.);
        for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) {
          vec2 p = v + (vec2(x, y) - 1.5) * texel;
          float w = 1. / (.02 + abs(depth(p) - z) / z);
          sum += texture2D(tAir, p) * w;
          all += w;
        }
        sum /= all;
        vec4 c = texture2D(tDiffuse, v);
        gl_FragColor = vec4(c.rgb * sum.a + sum.rgb, c.a);
      }`
  })
  private readonly quad = new FullScreenQuad()

  constructor(private readonly torch: THREE.SpotLight | null, samples: number) {
    super()
    this.gather = new THREE.ShaderMaterial({
      defines: { SAMPLES: samples, ...(torch ? { BEAM: 1 } : {}) },
      uniforms: {
        tDepth: { value: null }, near: { value: 0.05 }, far: { value: 70 }, reach: { value: new THREE.Vector2(1, 1) }, time: { value: 0 },
        view: { value: new THREE.Matrix4() }, tShadow: { value: null }, shadowAt: { value: new THREE.Matrix4() }, from: { value: new THREE.Vector3() }, aim: { value: new THREE.Vector3() },
        glow: { value: new THREE.Color() }, cone: { value: new THREE.Vector2() }
      },
      vertexShader: whole,
      fragmentShader: `
        precision highp sampler2DShadow;
        uniform sampler2D tDepth; uniform vec2 reach, cone; uniform float near, far, time; uniform mat4 view, shadowAt; uniform vec3 from, aim, glow; varying vec2 v;
        uniform sampler2DShadow tShadow;
        vec3 at(vec2 p){
          float d = texture2D(tDepth, p).x;
          float z = near * far / (far - d * (far - near));
          return vec3((p * 2. - 1.) * reach * z, z);
        }
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5); }
        float haze(vec3 p){
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3. - 2. * f);
          return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        void main(){
          vec3 p = at(v);
          vec3 n = normalize(cross(dFdx(p), dFdy(p)));
          if (dot(n, p) > 0.) n = -n;
          vec2 cell = mod(floor(gl_FragCoord.xy), 4.);
          float step_ = mod(cell.x * 5. + cell.y * 7. + cell.x * cell.y * 3., 16.) / 16.;
          float spin = step_ * 6.283, sum = 0.;
          for (int i = 0; i < SAMPLES; i++) {
            float r = (float(i) + step_ + .1) / float(SAMPLES), a = float(i) * 2.4 + spin;
            vec2 o = vec2(cos(a), sin(a)) * r * .5 / (reach * p.z * 2.);
            vec3 q = at(v + o) - p;
            float l = length(q);
            sum += max(0., dot(q, n) / (l + .001) - .08) * (1. - smoothstep(.2, .8, l));
          }
          float open = clamp(1. - sum / float(SAMPLES) * 2.1, .2, 1.);
          vec3 air = vec3(0.);
          #ifdef BEAM
          vec3 dir = (view * vec4(vec3(p.xy, -p.z), 1.)).xyz - view[3].xyz;
          float len = min(length(dir), 13.);
          dir = normalize(dir);
          float seen = 0.;
          for (int i = 0; i < 22; i++) {
            float t = (float(i) + step_) / 22.;
            t = t * t * len;
            float wide = 2. * sqrt(t / len) / 22. * len;
            vec3 w = view[3].xyz + dir * t, l = w - from;
            float d = length(l), c = smoothstep(cone.x, cone.y, dot(l / d, aim));
            if (c <= 0.) continue;
            vec4 s = shadowAt * vec4(w, 1.);
            float lit = texture(tShadow, vec3(s.xy / s.w, s.z / s.w - .0006));
            seen += lit * c * wide * smoothstep(.2, 1.8, t) / (1. + d * d * .09) * (.35 + 1.3 * haze(w * 1.7 + vec3(time * .11, -time * .05, time * .07)) * haze(w * 4.1 - vec3(0., time * .13, time * .04)) * 2.);
          }
          air = glow * seen;
          #endif
          gl_FragColor = vec4(air, open);
        }`
    })
  }

  setSize(w: number, h: number) {
    this.target.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    this.blend.uniforms.texel.value.set(2 / w, 2 / h)
  }

  aim(camera: THREE.PerspectiveCamera, time: number) {
    const u = this.gather.uniforms, t = Math.tan((camera.fov * Math.PI) / 360)
    u.reach.value.set(t * camera.aspect, t)
    for (const m of [this.gather, this.blend]) {
      m.uniforms.near.value = camera.near
      m.uniforms.far.value = camera.far
    }
    u.time.value = time
    u.view.value.copy(camera.matrixWorld)
    const l = this.torch
    if (!l) return
    const ready = l.visible && l.intensity > 0.5 && l.shadow.map?.depthTexture
    u.tShadow.value = ready ? l.shadow.map!.depthTexture : null
    u.shadowAt.value.copy(l.shadow.matrix)
    l.getWorldPosition(u.from.value)
    l.target.getWorldPosition(u.aim.value).sub(u.from.value).normalize()
    u.cone.value.set(Math.cos(l.angle), Math.cos(l.angle * 0.35))
    u.glow.value.copy(l.color).multiplyScalar(ready ? l.intensity * 0.00032 : 0)
  }

  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    this.gather.uniforms.tDepth.value = this.blend.uniforms.tDepth.value = read.depthTexture
    this.blend.uniforms.tDiffuse.value = read.texture
    this.quad.material = this.gather
    renderer.setRenderTarget(this.target)
    this.quad.render(renderer)
    this.quad.material = this.blend
    renderer.setRenderTarget(this.renderToScreen ? null : write)
    this.quad.render(renderer)
  }

  dispose() {
    this.gather.dispose()
    this.blend.dispose()
    this.target.dispose()
    this.quad.dispose()
  }
}

export class Post {
  private readonly composer: EffectComposer
  private readonly pass: RenderPass
  private readonly air: Air | null = null
  private readonly grade: ShaderPass

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, level: number, torch: THREE.SpotLight) {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })
    if (level > 1) target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType)
    this.composer = new EffectComposer(renderer, target)
    this.pass = new RenderPass(scene, camera)
    this.composer.addPass(this.pass)
    if (level > 1) {
      this.air = new Air(level > 2 ? torch : null, level > 2 ? 20 : 12)
      this.composer.addPass(this.air)
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), level > 2 ? 0.22 : 0.15, 0.7, 1.1))
    }
    this.composer.addPass(new OutputPass())
    this.grade = new ShaderPass(Grade)
    this.composer.addPass(this.grade)
  }

  size(w: number, h: number, ratio: number) {
    this.composer.setPixelRatio(ratio)
    this.composer.setSize(w, h)
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number, dread: number, hurt: number) {
    this.pass.scene = scene
    this.pass.camera = camera
    this.air?.aim(camera, time % 600)
    this.grade.uniforms.time.value = time % 61
    this.grade.uniforms.dread.value = dread
    this.grade.uniforms.hurt.value = hurt
    this.composer.render()
  }

  dispose() {
    this.air?.dispose()
    this.composer.dispose()
  }
}
