import * as THREE from 'three'

export type Mode = 'surface' | 'vertex' | 'probe' | 'body' | 'held' | 'glove'

export const light = {
  uWhite: { value: new THREE.Color(0, 0, 0) },
  uRed: { value: new THREE.Color(0, 0, 0) },
  uRooms: { value: new Float32Array(20) },
  uLight: { value: null as THREE.Texture | null },
  uProbe: { value: null as THREE.Texture | null },
  uGrid: { value: new THREE.Vector2(1, 1) },
  uLamps: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
  uMacro: { value: null as THREE.Texture | null },
  uShine: { value: 1 },
  uTint: { value: [[1, 0.86, 0.66], [0.9, 1, 0.96], [0.86, 1, 0.9], [0.8, 0.98, 1], [0.72, 1, 0.9], [1, 0.83, 0.62], [1, 0.9, 0.62], [0.98, 1, 0.86], [0.78, 0.95, 1], [0.94, 1, 0.84]].map(([r, g, b]) => new THREE.Vector3(r, g, b)) },
  uBounce: { value: new THREE.Color(0, 0, 0) },
  uDetail: { value: null as THREE.Texture | null },
  uFine: { value: 0 },
  uMirror: { value: null as THREE.Texture | null },
  uMirrorAt: { value: new THREE.Matrix4() },
  uMirrorOn: { value: 0 }
}

const vertexHead = `
#ifdef BAKED
attribute vec4 bake;
attribute float room;
varying vec3 vBake;
#endif
#ifdef SURFACE
attribute vec2 lm;
varying vec2 vLm;
#endif
#ifdef BODY
attribute vec4 mask;
varying vec3 vBind;
varying vec3 vBindN;
varying vec4 vMask;
#endif
flat out float vRoom;
varying vec3 vWorld;
`
const vertexTail = `
vec4 worldAt = vec4(transformed, 1.);
#ifdef USE_INSTANCING
worldAt = instanceMatrix * worldAt;
#endif
vWorld = (modelMatrix * worldAt).xyz;
vRoom = 9.;
#ifdef BAKED
vRoom = room;
#ifdef SURFACE
vLm = lm;
#else
vBake = bake.xyz;
#endif
#endif
#ifdef BODY
vBind = position;
vBindN = normal;
vMask = mask;
#endif
`
const fragmentHead = `
uniform vec3 uWhite, uRed, uBounce;
uniform float uRooms[20];
uniform vec3 uTint[10];
uniform sampler2D uLight, uProbe, uMacro;
uniform vec2 uGrid;
uniform vec4 uLamps[3];
uniform float uShine;
#ifdef BAKED
uniform sampler2D uDetail;
uniform float uFine;
#endif
#ifdef SURFACE
uniform sampler2D uMirror;
uniform mat4 uMirrorAt;
uniform float uMirrorOn;
#endif
flat in float vRoom;
varying vec3 vWorld;
#ifdef BAKED
varying vec3 vBake;
#endif
#ifdef SURFACE
varying vec2 vLm;
#endif
#ifdef BODY
uniform sampler2D uSkin, uCloth;
uniform vec3 uSuit;
uniform float uGrain, uKind;
varying vec3 vBind;
varying vec3 vBindN;
varying vec4 vMask;
float relief;
#endif
vec3 baked;
float bakedRoom;
`
const begin = `
{
#if defined(SURFACE)
  baked = texture2D(uLight, vLm).rgb;
  bakedRoom = vRoom;
#elif defined(BAKED)
  baked = vBake;
  bakedRoom = vRoom;
#else
  vec2 g = vWorld.xz / uGrid;
  baked = texture2D(uProbe, g).rgb;
  bakedRoom = floor(texelFetch(uProbe, ivec2(clamp(g, 0., .9999) * vec2(textureSize(uProbe, 0))), 0).a * 255. + .5);
  baked.b = 1.;
#endif
  baked.rg *= baked.rg;
#ifdef BODY
  baked.b = vMask.b;
#endif
}
#ifdef BAKED
{
  float dirt = 1. - smoothstep(.12, .62, baked.b);
  float patchy = texture2D(uMacro, vWorld.xz * .071 + vWorld.y * .093).g;
  diffuseColor.rgb *= mix(vec3(1.), vec3(.4, .34, .25), dirt * .75);
  diffuseColor.rgb *= .82 + patchy * .42;
}
#endif
`
const irradiate = `
{
  int k = int(bakedRoom + .5);
  float white = baked.r * uRooms[k], red = baked.g * uRooms[10 + k];
  vec3 worldN = inverseTransformDirection(normal, viewMatrix);
#ifdef BAKED
  irradiance *= baked.b;
#else
  float from = .62 + .5 * worldN.y;
  white *= from;
  red *= from;
  irradiance *= mix(.35, 1., baked.b);
  white *= mix(.3, 1., baked.b);
#endif
  vec3 lampLight = uWhite * uTint[min(k, 9)];
#if defined(BAKED) && defined(USE_NORMALMAP)
  if (uShine > 0. && white > .002) {
    vec3 sum = vec3(0.);
    for (int i = 0; i < 3; i++) {
      vec3 to = (viewMatrix * vec4(uLamps[i].xyz, 1.)).xyz - geometryPosition;
      sum += to / pow(max(dot(to, to), .3), 1.6);
    }
    sum = normalize(sum + nonPerturbedNormal * 1e-4);
    float face = dot(nonPerturbedNormal, sum), bump = dot(normal, sum);
    white *= clamp((bump + .42) / (max(face, 0.) + .42), .3, 2.1);
  }
#endif
  irradiance += lampLight * white + uRed * red;
#ifdef RE_IndirectSpecular
  radiance *= baked.b;
#ifdef SURFACE
  if (uMirrorOn > .5 && vWorld.y < .03 && worldN.y > .5) {
    vec4 at = uMirrorAt * vec4(vWorld.x, 0., vWorld.z, 1.);
    float rough = material.roughness;
    vec3 seen = textureLod(uMirror, at.xy / at.w + worldN.xz * .07, rough * 6.5).rgb;
    radiance = mix(radiance, min(seen, vec3(6.)) * 1.7, 1. - smoothstep(.5, .85, rough));
  }
#endif
  float cover = min(1., white * 9.) * uShine;
  if (cover > .02 && material.roughness < .8) for (int i = 0; i < 3; i++) {
    vec3 to = (viewMatrix * vec4(uLamps[i].xyz, 1.)).xyz - geometryPosition;
    float d2 = dot(to, to);
    vec3 l = to / sqrt(d2);
    float c = saturate(dot(geometryNormal, l));
    reflectedLight.directSpecular += lampLight * uLamps[i].w * cover * c / max(d2, .4) * BRDF_GGX(l, geometryViewDir, geometryNormal, material);
  }
#endif
#ifdef HELD
  reflectedLight.directDiffuse = vec3(0.);
  reflectedLight.directSpecular *= 0.;
  vec3 toFront = normalize(vec3(-.35, .3, -1.));
  irradiance += uBounce * (.16 + pow(saturate(dot(normal, toFront) * .6 + .4), 2.));
  reflectedLight.directSpecular += uBounce * .35 * saturate(dot(normal, toFront)) * BRDF_GGX(toFront, geometryViewDir, geometryNormal, material);
#endif
  reflectedLight.directDiffuse *= mix(.55, 1., baked.b);
}
`
const bodyColor = `
{
  vec3 w = pow(abs(normalize(vBindN)), vec3(5.));
  w /= w.x + w.y + w.z;
  vec3 q = vBind * uGrain;
  vec3 s = texture2D(uSkin, q.zy).rgb * w.x + texture2D(uSkin, q.xz).rgb * w.y + texture2D(uSkin, q.xy).rgb * w.z;
  relief = dot(s, vec3(.333));
  if (uKind < .5) {
    diffuseColor.rgb = s * uSuit;
    diffuseColor.rgb = mix(diffuseColor.rgb, s * vec3(.16, .12, .12), vMask.g * .78);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .006, .006), smoothstep(.35, .7, vMask.r));
    if (vMask.a > .5) {
      float weave = texture2D(uCloth, q.xy * 4.).g * w.z + texture2D(uCloth, q.zy * 4.).g * w.x + texture2D(uCloth, q.xz * 4.).g * w.y;
      relief = weave * .35;
      diffuseColor.rgb = mix(vec3(.17, .185, .165), vec3(.062, .044, .026), smoothstep(.2, .95, vMask.g * .7 + (texture2D(uMacro, vBind.xy * vec2(1.7, .5) + vBind.z).g - .3) * .9)) * (.45 + weave * .85);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.09, .012, .01), smoothstep(.6, .7, texture2D(uMacro, vBind.xy * .9 + vBind.z * .7 + .37).g * .75 + vMask.g * .3) * .7);
    }
    diffuseColor.rgb *= mix(vec3(.3, .2, .19), vec3(1.), smoothstep(.1, .8, vMask.b));
  } else {
    float m = vMask.r * 4.;
    vec3 c = vMask.a > .5 ? uSuit * (.5 + s * .4) : m < .5 ? mix(uSuit, vec3(.07, .068, .055), .82) * (.45 + s * .9) : m < 1.5 ? vec3(.055, .046, .033) * (.45 + s) : m < 2.5 ? vec3(.026, .027, .026) : m < 3.5 ? vec3(.24, .145, .105) * (.75 + s * .35) : vec3(.4, .39, .36);
    float soil = texture2D(uMacro, vBind.xy * 1.3 + vBind.z).g;
    diffuseColor.rgb = mix(c, c * vec3(.36, .29, .2), clamp(vMask.g * .8 + smoothstep(.45, .75, soil) * .55, 0., 1.)) * mix(.35, 1., smoothstep(.1, .8, vMask.b));
  }
}
`
const bodyNormal = `
{
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  float m = uKind < .5 ? .011 : vMask.a > .5 ? .0008 : vMask.r * 4. < 1.5 ? .006 : .0008;
  vec2 dh = vec2(dFdx(relief), dFdy(relief)) * m;
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
  roughnessFactor = uKind < .5 && vMask.a > .5 ? .92 : uKind < .5 ? mix(.36, .62, relief) + smoothstep(.35, .7, vMask.r) * .3 : vMask.r * 4. > 1.5 && vMask.r * 4. < 2.5 ? .42 : vMask.r * 4. > 2.5 && vMask.r < .95 ? .6 : vMask.r > .95 ? .12 : vMask.a > .5 ? .38 : .88;
}
`

const fine = `
#ifdef SURFACE
if (uMirrorOn > .5 && vWorld.y < .03 && abs(inverseTransformDirection(nonPerturbedNormal, viewMatrix).y) > .9) {
  float pool = texture2D(uDetail, vWorld.xz * .043).b * .6 + texture2D(uDetail, vWorld.zx * .11 + .37).b * .4;
  float wet = smoothstep(.52, .6, pool + (1. - diffuseColor.g) * .03);
  roughnessFactor = mix(roughnessFactor * .85, .05, wet);
  diffuseColor.rgb *= 1. - wet * .45;
  normal = normalize(mix(normal, nonPerturbedNormal, wet * .93));
}
#endif
#ifdef BAKED
if (uFine > 0.) {
  float close_ = (1. - smoothstep(1.6, 6., length(vViewPosition))) * uFine * smoothstep(.12, .5, roughnessFactor);
  if (close_ > 0.) {
    vec3 flat_ = abs(inverseTransformDirection(nonPerturbedNormal, viewMatrix));
    bool lies = flat_.y > .6, across = !lies && flat_.x > .6;
    vec2 at = (lies ? vWorld.xz : across ? vWorld.zy : vWorld.xy) * 2.3;
    vec3 d = texture2D(uDetail, at).rgb;
    vec2 tilt = (d.rg * 2. - 1.) * close_ * .8;
    vec3 push = lies ? vec3(tilt.x, 0., tilt.y) : across ? vec3(0., tilt.y, tilt.x) : vec3(tilt, 0.);
    normal = normalize(normal + (viewMatrix * vec4(push, 0.)).xyz);
    diffuseColor.rgb *= 1. + (d.b - .5) * close_ * 1.1;
  }
}
#endif
`

export function lit<T extends THREE.MeshStandardMaterial>(material: T, mode: Mode, extra: Record<string, { value: unknown }> = {}): T {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, light, extra)
    const defines = `${mode === 'surface' || mode === 'vertex' ? '#define BAKED\n' : ''}${mode === 'surface' ? '#define SURFACE\n' : ''}${mode === 'body' || mode === 'glove' ? '#define BODY\n' : ''}${mode === 'held' || mode === 'glove' ? '#define HELD\n' : ''}`
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${defines}${vertexHead}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${vertexTail}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${defines}${fragmentHead}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${mode === 'body' || mode === 'glove' ? bodyColor : ''}${begin}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${mode === 'body' || mode === 'glove' ? bodyNormal : ''}${fine}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${irradiate}`)
  }
  material.customProgramCacheKey = () => mode
  return material
}
