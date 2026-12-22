import * as THREE from 'three'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { Mode, light, lit } from './lighting'

const KINDS = ['wall', 'floor', 'ceiling', 'metal', 'wood', 'cloth'] as const
type Pbr = (typeof KINDS)[number]
type Set3 = { map: THREE.Texture; normalMap: THREE.Texture; orm: THREE.Texture }

export interface Materials {
  level: Record<Pbr | 'plain' | 'gloss' | 'decal', THREE.MeshStandardMaterial>
  props: Record<'metal' | 'wood' | 'cloth' | 'plain' | 'gloss' | 'wall' | 'floor' | 'ceiling' | 'decal' | 'shade', THREE.MeshStandardMaterial>
  held: THREE.MeshStandardMaterial
  sets: Record<Pbr, Set3>
  skin: THREE.Texture
  torch: THREE.Texture
  compressed: boolean
}

export const base = (path: string) => new URL(path, document.baseURI).href

export async function fetchBytes(path: string): Promise<Blob> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(base(path))
      if (!r.ok) throw new Error(`${path}: ${r.status}`)
      return await r.blob()
    } catch (error) {
      if (attempt >= 2) throw error
      await new Promise(done => setTimeout(done, 700 * (attempt + 1)))
    }
  }
}

export async function loadImage(path: string, color: boolean, repeat = true) {
  const image = await createImageBitmap(await fetchBytes(path), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const t = new THREE.Texture(image as unknown as HTMLImageElement)
  t.flipY = false
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.needsUpdate = true
  return t
}

export async function loadMaterials(renderer: THREE.WebGLRenderer, step: () => void): Promise<Materials> {
  let ktx: KTX2Loader | null = null
  const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info')
  const software = /llvmpipe|swiftshader|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
  try {
    if (software || import.meta.env.MODE === 'solo') throw new Error('compressed textures are off')
    ktx = new KTX2Loader().setTranscoderPath(base('basis/')).detectSupport(renderer)
    await ktx.loadAsync(base('gpu/cloth-orm.ktx2'))
  } catch {
    ktx?.dispose()
    ktx = null
  }
  const load = async (name: string, color: boolean, repeat = true) => {
    let t: THREE.Texture
    try {
      if (!ktx) throw new Error('uncompressed')
      t = await ktx.loadAsync(base(`gpu/${name}.ktx2`))
      t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
    } catch {
      t = await loadImage(`tex/${name}.webp`, color)
    }
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
    t.anisotropy = matchMedia('(pointer: coarse)').matches ? 4 : renderer.capabilities.getMaxAnisotropy()
    t.needsUpdate = true
    step()
    return t
  }
  const loaded = await Promise.all(KINDS.map(async k => {
    const [map, normalMap, orm] = await Promise.all([load(`${k}-color`, true), load(`${k}-normal`, false), load(`${k}-orm`, false)])
    return [k, { map, normalMap, orm }] as const
  }))
  const sets = Object.fromEntries(loaded) as Record<Pbr, Set3>
  const [skin, atlas, torch] = await Promise.all([load('skin-color', true), load('decals', true, false), loadImage('tex/torch.webp', true, false)])
  step()
  ktx?.dispose()
  light.uMacro.value = sets.floor.orm
  light.uDetail.value = await loadImage('tex/detail.webp', false)
  light.uDetail.value.anisotropy = 8

  const pbr = (k: Pbr, mode: Mode) => lit(new THREE.MeshStandardMaterial({
    map: sets[k].map, normalMap: sets[k].normalMap, roughnessMap: sets[k].orm, metalnessMap: sets[k].orm, roughness: 1, metalness: 1, vertexColors: true
  }), mode)
  const simple = (mode: Mode) => ({
    plain: lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, normalMap: sets.metal.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) }), mode),
    gloss: lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 0.05 }), mode),
    decal: lit(new THREE.MeshStandardMaterial({ map: atlas, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexColors: true }), mode)
  })
  const level = { ...Object.fromEntries(KINDS.map(k => [k, pbr(k, k === 'wall' || k === 'floor' || k === 'ceiling' ? 'surface' : 'vertex')])), ...simple('vertex') } as Materials['level']
  level.wall.normalScale.set(1.15, 1.15)
  for (const m of Object.values(level)) m.color.setScalar(1.5)
  const probe = simple('probe')
  const props = { metal: pbr('metal', 'probe'), wood: pbr('wood', 'probe'), cloth: pbr('cloth', 'probe'), wall: level.wall, floor: level.floor, ceiling: level.ceiling, shade: probe.plain, ...probe } as Materials['props']
  return { level, props, held: pbr('metal', 'held'), sets, skin, torch, compressed: !!ktx }
}
