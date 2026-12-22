import * as THREE from 'three'
import { light } from './lighting'

export class Mirror {
  private readonly target = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  private readonly camera = new THREE.PerspectiveCamera()
  private readonly blank = new THREE.DataTexture(new Uint8Array(4), 1, 1)
  private readonly from = new THREE.Vector3()
  private readonly to = new THREE.Vector3()
  private readonly up = new THREE.Vector3()

  constructor() {
    this.blank.needsUpdate = true
    light.uMirror.value = this.blank
  }

  size(w: number, h: number) { this.target.setSize(Math.max(8, Math.round(w)), Math.max(8, Math.round(h))) }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.PerspectiveCamera, hide: THREE.Object3D[]) {
    const { camera, from, to, up } = this
    eye.updateMatrixWorld()
    from.setFromMatrixPosition(eye.matrixWorld)
    eye.getWorldDirection(to)
    up.set(0, 1, 0).transformDirection(eye.matrixWorld)
    camera.position.set(from.x, -from.y, from.z)
    camera.up.set(up.x, -up.y, up.z)
    camera.lookAt(from.x + to.x, -(from.y + to.y), from.z + to.z)
    camera.near = eye.near
    camera.far = eye.far
    camera.projectionMatrix.copy(eye.projectionMatrix)
    camera.projectionMatrixInverse.copy(eye.projectionMatrixInverse)
    camera.updateMatrixWorld()
    light.uMirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse)
    const seen = hide.map(o => o.visible)
    hide.forEach(o => { o.visible = false })
    light.uMirror.value = this.blank
    light.uMirrorOn.value = 0
    renderer.setRenderTarget(this.target)
    renderer.clear()
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    hide.forEach((o, i) => { o.visible = seen[i] })
    light.uMirror.value = this.target.texture
    light.uMirrorOn.value = 1
  }

  dispose() {
    light.uMirrorOn.value = 0
    light.uMirror.value = this.blank
    this.target.dispose()
  }
}
