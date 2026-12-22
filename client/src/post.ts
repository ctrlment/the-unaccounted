import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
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

class Occlusion extends Pass {
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, near: { value: 0.05 }, far: { value: 70 }, reach: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `
      uniform sampler2D tDiffuse, tDepth; uniform vec2 reach; uniform float near, far; varying vec2 v;
      vec3 at(vec2 p){
        float d = texture2D(tDepth, p).x;
        float z = near * far / (far - d * (far - near));
        return vec3((p * 2. - 1.) * reach * z, z);
      }
      void main(){
        vec4 c = texture2D(tDiffuse, v);
        vec3 p = at(v);
        vec3 n = normalize(cross(dFdx(p), dFdy(p)));
        if (dot(n, p) > 0.) n = -n;
        float spin = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5) * 6.283;
        float sum = 0.;
        for (int i = 0; i < 14; i++) {
          float r = (float(i) + .5) / 14., a = float(i) * 2.4 + spin;
          vec2 o = vec2(cos(a), sin(a)) * r * .42 / (reach * p.z * 2.);
          vec3 q = at(v + o) - p;
          float l = length(q);
          sum += max(0., dot(q, n) / (l + .001) - .08) * (1. - smoothstep(.2, .7, l));
        }
        gl_FragColor = vec4(c.rgb * clamp(1. - sum / 14. * 2.1, .2, 1.), c.a);
      }`
  })
  private readonly quad = new FullScreenQuad(this.material)
  aim(camera: THREE.PerspectiveCamera) {
    const t = Math.tan((camera.fov * Math.PI) / 360)
    this.material.uniforms.reach.value.set(t * camera.aspect, t)
    this.material.uniforms.near.value = camera.near
    this.material.uniforms.far.value = camera.far
  }
  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    this.material.uniforms.tDiffuse.value = read.texture
    this.material.uniforms.tDepth.value = read.depthTexture
    renderer.setRenderTarget(this.renderToScreen ? null : write)
    this.quad.render(renderer)
  }
  dispose() {
    this.material.dispose()
    this.quad.dispose()
  }
}

export class Post {
  private readonly composer: EffectComposer
  private readonly pass: RenderPass
  private readonly occlusion: Occlusion | null = null
  private readonly grade: ShaderPass

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, ultra: boolean) {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })
    if (ultra) target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType)
    this.composer = new EffectComposer(renderer, target)
    this.pass = new RenderPass(scene, camera)
    this.composer.addPass(this.pass)
    if (ultra) {
      this.occlusion = new Occlusion()
      this.composer.addPass(this.occlusion)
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
    this.occlusion?.aim(camera)
    this.grade.uniforms.time.value = time % 61
    this.grade.uniforms.dread.value = dread
    this.grade.uniforms.hurt.value = hurt
    this.composer.render()
  }

  dispose() { this.composer.dispose() }
}
