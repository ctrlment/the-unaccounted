import * as THREE from 'three'

export type Surface = 'metal' | 'wood' | 'cloth' | 'skin'
export interface Materials {
  wall: THREE.MeshStandardMaterial; floor: THREE.MeshStandardMaterial; ceiling: THREE.MeshStandardMaterial
  metal: THREE.MeshStandardMaterial; wood: THREE.MeshStandardMaterial; cloth: THREE.MeshStandardMaterial; skin: THREE.MeshStandardMaterial
  plain: THREE.MeshStandardMaterial; gloss: THREE.MeshStandardMaterial; decal: THREE.MeshStandardMaterial; shade: THREE.MeshBasicMaterial
  torch: THREE.Texture
}

const SETS = ['wall', 'floor', 'ceiling', 'metal', 'wood', 'cloth', 'skin'] as const

export async function loadMaterials(progress: (done: number) => void): Promise<Materials> {
  const base = new URL('tex/', document.baseURI).href
  let done = 0
  const total = SETS.length * 3 + 2
  const load = async (file: string, color: boolean, repeat = true) => {
    const fetchOnce = async () => {
      const r = await fetch(base + file)
      if (!r.ok) throw new Error(`${file}: ${r.status}`)
      return createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    }
    const image = await fetchOnce().catch(() => new Promise(r => setTimeout(r, 900)).then(fetchOnce))
    const t = new THREE.Texture(image as unknown as HTMLImageElement)
    t.flipY = false
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    t.needsUpdate = true
    progress(++done / total)
    return t
  }
  const made = await Promise.all(SETS.map(async name => {
    const [map, normalMap, orm] = await Promise.all([load(`${name}-color.webp`, true), load(`${name}-normal.webp`, false), load(`${name}-orm.webp`, false)])
    return new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, vertexColors: name !== 'skin' })
  }))
  const [wall, floor, ceiling, metal, wood, cloth, skin] = made
  wall.normalScale.set(1.1, 1.1)
  skin.color.set(0x8d857c)
  const atlas = await load('decals.webp', true, false)
  const torch = await load('torch.webp', true, false)
  return {
    wall, floor, ceiling, metal, wood, cloth, skin, torch,
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
    gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.1 }),
    decal: new THREE.MeshStandardMaterial({ map: atlas, transparent: true, roughness: 0.82, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexColors: true }),
    shade: new THREE.MeshBasicMaterial({ map: atlas, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, toneMapped: false })
  }
}
