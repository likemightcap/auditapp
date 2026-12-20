import { colors, cross, sub, unit, type Material, type Mesh, type Point, type Vector } from './geometry.ts'

function linearRGB(hex: string) {
  return [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92
  })
}

// Both downloads share this origin. Write flat-shaded triangles directly in the
// geometry worker. No canvas, WebGL context or live editor state is needed.
export function glb(mesh: Mesh, center: Point, title: string): ArrayBuffer {
  const nodes: object[] = [],
    meshes: object[] = [],
    materials: object[] = [],
    accessors: object[] = [],
    bufferViews: object[] = []
  const chunks: Float32Array[] = []
  let bytes = 0
  function attribute(data: Float32Array) {
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < data.length; i++) {
      min[i % 3] = Math.min(min[i % 3], data[i])
      max[i % 3] = Math.max(max[i % 3], data[i])
    }
    const bufferView =
      bufferViews.push({ buffer: 0, byteLength: data.byteLength, byteOffset: bytes, target: 34962 }) - 1
    bytes += data.byteLength
    chunks.push(data)
    return (
      accessors.push({ bufferView, componentType: 5126, count: data.length / 3, type: 'VEC3', min, max }) - 1
    )
  }
  const materialIds = new Map<Material, number>()
  const groups = new Map<string, { index: number; children: number[] }>()
  const componentIds = new Map<string, object[]>()
  const vertex = ([x, y, h]: Vector): Vector => [
    (x - center[0]) * 0.3048,
    h * 0.3048,
    (y - center[1]) * 0.3048,
  ]
  for (const { layer, name, mat, faces } of mesh.batches.values()) {
    const pos: number[] = [],
      normals: number[] = []
    for (const face of faces) {
      const [a, c, b] = face.map(vertex)
      const v = cross(sub(b, a), sub(c, a))
      if (Math.hypot(...v) < 1e-10) continue
      const n = unit(v)
      pos.push(...a, ...b, ...c)
      normals.push(...n, ...n, ...n)
    }
    if (!pos.length) continue
    if (!materialIds.has(mat)) {
      const pbrMetallicRoughness = {
        baseColorFactor: [...linearRGB(colors[mat]), mat === 'Screen' ? 0.28 : 1],
        metallicFactor: 0,
        roughnessFactor: mat === 'Glass' || mat === 'Rooflight' ? 0.25 : 0.84,
      }
      materialIds.set(
        mat,
        materials.push({
          name: mat,
          doubleSided: true,
          ...(mat === 'Screen' ? { alphaMode: 'BLEND' } : {}),
          pbrMetallicRoughness,
        }) - 1,
      )
    }
    let group = groups.get(layer)
    if (!group) {
      const children: number[] = []
      const index = nodes.push({ name: layer, children, extras: { layer } }) - 1
      group = { index, children }
      groups.set(layer, group)
    }
    const key = layer + '|' + name
    let primitives = componentIds.get(key)
    if (!primitives) {
      primitives = []
      componentIds.set(key, primitives)
      group.children.push(
        nodes.push({ name, mesh: meshes.push({ name, primitives }) - 1, extras: { component: name } }) - 1,
      )
    }
    primitives.push({
      material: materialIds.get(mat),
      attributes: {
        POSITION: attribute(new Float32Array(pos)),
        NORMAL: attribute(new Float32Array(normals)),
      },
    })
  }
  const json = {
    asset: { version: '2.0', generator: 'Home Layout' },
    scene: 0,
    scenes: [{ name: title, nodes: [...groups.values()].map((g) => g.index) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: bytes }],
  }
  const data = new TextEncoder().encode(JSON.stringify(json))
  const padded = (data.length + 3) & ~3
  const result = new ArrayBuffer(28 + padded + bytes)
  const raw = new Uint8Array(result)
  new Uint32Array(result, 0, 5).set([0x46546c67, 2, result.byteLength, padded, 0x4e4f534a])
  raw.fill(32, 20, 20 + padded)
  raw.set(data, 20)
  new Uint32Array(result, 20 + padded, 2).set([bytes, 0x004e4942])
  let offset = 28 + padded
  for (const chunk of chunks) {
    raw.set(new Uint8Array(chunk.buffer), offset)
    offset += chunk.byteLength
  }
  return result
}
