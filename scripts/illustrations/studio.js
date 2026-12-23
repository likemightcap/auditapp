// Renders the construction, equipment and test illustrations used by the audit app from simple
// modeled geometry, so they share one visual language with the 3D viewer. Development only:
// run `node scripts/illustrations/render.mjs` and commit the resulting WebP files.
import * as T from 'three'
import { textures, swatches, random } from './textures.js'
import { scenes } from './scenes.js'

const cache = new Map()
export function material(name, options = {}) {
  const key = name + JSON.stringify(options)
  if (cache.has(key)) return cache.get(key)
  const { repeat = 1, repeatY = repeat, ...rest } = options
  const map = textures[name]?.()
  if (map) {
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.repeat.set(repeat, repeatY)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 8
  }
  const result = new T.MeshStandardMaterial({ map, roughness: 0.88, metalness: 0, ...rest })
  cache.set(key, result)
  return result
}

export function kit(root) {
  const add = (geometry, mat, x = 0, y = 0, z = 0, rotation = [0, 0, 0]) => {
    const mesh = new T.Mesh(geometry, typeof mat === 'string' ? material(mat) : mat)
    mesh.position.set(x, y, z)
    mesh.rotation.set(...rotation)
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
    return mesh
  }
  const box = (w, h, d, mat, x, y, z, rotation) => add(new T.BoxGeometry(w, h, d), mat, x, y, z, rotation)
  const cylinder = (r, h, mat, x, y, z, rotation, top = r) => add(new T.CylinderGeometry(top, r, h, 40), mat, x, y, z, rotation)
  // A soft block: rounded shoulders and an uneven face, for batts and loose fill.
  const soft = (w, h, d, mat, x, y, z, rotation, { bulge = 0.12, noise = 0.05, seed = 1 } = {}) => {
    const geometry = new T.BoxGeometry(w, h, d, Math.max(4, Math.round(w * 9)), 5, Math.max(4, Math.round(d * 9)))
    const next = random(seed), phase = [next() * 9, next() * 9, next() * 9]
    const p = geometry.attributes.position
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / w, v = p.getY(i) / h, s = p.getZ(i) / d
      const edge = Math.max(0, Math.min(1, (0.5 - Math.abs(u)) * 5)) * Math.max(0, Math.min(1, (0.5 - Math.abs(s)) * 5))
      const wave = Math.sin(u * w * 5 + phase[0]) * Math.sin(s * d * 4.3 + phase[1]) + Math.sin((u * w + s * d) * 8 + phase[2]) * 0.5
      if (v > 0) p.setY(i, p.getY(i) + (Math.sqrt(edge) - 0.8) * bulge * v * 2 + wave * noise * v * 2)
    }
    geometry.computeVertexNormals()
    return add(geometry, mat, x, y, z, rotation)
  }
  const tube = (points, radius, mat) =>
    add(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)), false, 'catmullrom', 0.2), 60, radius, 14), mat)
  const group = (x = 0, y = 0, z = 0, rotation = [0, 0, 0]) => {
    const child = new T.Group()
    child.position.set(x, y, z)
    child.rotation.set(...rotation)
    root.add(child)
    return kit(child)
  }
  return { root, add, box, cylinder, soft, tube, group, T, material, random }
}

const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFSoftShadowMap
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.12

function draw(name) {
  const spec = scenes[name]
  if (!spec) throw new Error('Unknown illustration: ' + name)
  const [width, height] = spec.size ?? [560, 340]
  const scene = new T.Scene()
  if (spec.background) scene.background = new T.Color(spec.background)
  scene.add(new T.HemisphereLight(0xffffff, spec.bounce ?? 0xe8d9c6, spec.ambient ?? 1.7))
  const sun = new T.DirectionalLight(0xfff3e2, spec.sun ?? 2.6)
  sun.position.set(...(spec.light ?? [-6, 9, 9]))
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  const reach = spec.reach ?? 9
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: 50 })
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.02
  sun.shadow.radius = 5
  scene.add(sun)
  const fill = new T.DirectionalLight(0xdfe9ff, 0.7)
  fill.position.set(8, 4, 5)
  scene.add(fill)
  const camera = spec.ortho
    ? new T.OrthographicCamera(-spec.ortho * width / height, spec.ortho * width / height, spec.ortho, -spec.ortho, 0.1, 100)
    : new T.PerspectiveCamera(spec.fov ?? 30, width / height, 0.1, 100)
  camera.position.set(...spec.camera)
  camera.lookAt(...(spec.target ?? [0, 0, 0]))
  if (spec.floor !== undefined) {
    const ground = new T.Mesh(new T.PlaneGeometry(80, 80), new T.ShadowMaterial({ opacity: 0.2, color: 0x2b2420 }))
    ground.rotation.x = -Math.PI / 2
    ground.position.y = spec.floor
    ground.receiveShadow = true
    scene.add(ground)
  }
  spec.build(kit(scene))
  renderer.setPixelRatio(2)
  renderer.setSize(width, height)
  renderer.render(scene, camera)
  const output = document.createElement('canvas')
  output.width = width; output.height = height
  const context = output.getContext('2d')
  context.imageSmoothingQuality = 'high'
  context.drawImage(renderer.domElement, 0, 0, width, height)
  return output
}

const all = [...Object.keys(scenes), ...Object.keys(swatches).map(name => 'swatch-' + name)]
window.names = all
window.renderIllustration = name => (name.startsWith('swatch-') ? swatches[name.slice(7)]() : draw(name)).toDataURL('image/webp', 0.86)
const only = new URLSearchParams(location.search).get('only')?.split(',')
for (const name of only?.filter(Boolean) ?? all) {
  const figure = document.createElement('figure')
  const image = new Image()
  image.src = window.renderIllustration(name)
  image.width = name.startsWith('swatch') ? 160 : 300
  figure.append(image, name)
  document.body.append(figure)
}
document.body.dataset.ready = 'true'
