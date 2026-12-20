import test from 'node:test'
import assert from 'node:assert/strict'
import { buildModel } from '../src/model3d/model.ts'
import { area } from '../src/model3d/geometry.ts'
import { readPlan } from '../src/model3d/plan.ts'
import { calculateProjectMetrics } from '../src/utils/calculations.ts'

const rect = (id, x, y, width, height, label = '', metadata = {}) => ({
  type: 'rectangle',
  id,
  x,
  y,
  width,
  height,
  label,
  rotation: 0,
  metadata: { standardHeightFt: 8, ...metadata },
})
const floor = (name, entities, unconditioned = false) => ({
  id: name,
  name,
  unconditioned,
  entities,
  wallPoints: [],
  wallSegments: [],
})
const project = (...floors) => ({
  projectName: 'Test model',
  projectId: 'fixture',
  address: '',
  orientation: 'NE',
  averageCeilingHeightFt: 8,
  activeFloorId: floors[0].id,
  floors,
  metadata: {},
})

// Read the actual export, independent of the builder's mesh representation.
function inspect(glb) {
  const header = new Uint32Array(glb, 0, 5)
  assert.equal(header[0], 0x46546c67)
  assert.equal(header[1], 2)
  assert.equal(header[2], glb.byteLength)
  assert.equal(header[4], 0x4e4f534a)
  const scene = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, header[3])))
  assert.equal(scene.asset.version, '2.0')
  assert.equal(scene.buffers[0].byteLength + 28 + header[3], glb.byteLength)
  const surfaces = {}
  let volume = 0
  for (const m of scene.meshes)
    for (const p of m.primitives) {
      const kind = scene.materials[p.material].name
      const attrib = scene.accessors[p.attributes.POSITION]
      const view = scene.bufferViews[attrib.bufferView]
      const xyz = new Float32Array(glb, 28 + header[3] + view.byteOffset, attrib.count * 3)
      assert.equal(xyz.length % 9, 0)
      assert.ok(xyz.every(Number.isFinite))
      if (['Frame', 'Outline'].includes(kind)) continue
      for (let i = 0; i < xyz.length; i += 9) {
        const [x, y, z, a, b, c, d, e, f] = [...xyz.subarray(i, i + 9)].map((n) => n / 0.3048)
        const nx = (b - y) * (f - z) - (c - z) * (e - y),
          ny = (c - z) * (d - x) - (a - x) * (f - z),
          nz = (a - x) * (e - y) - (b - y) * (d - x)
        surfaces[kind] = (surfaces[kind] ?? 0) + Math.hypot(nx, ny, nz) / 2
        volume += (x * nx + y * ny + z * nz) / 6
      }
    }
  return { scene, volume, surfaces }
}
function close(a, b) {
  assert.ok(Math.abs(a - b) < 0.01, `Expected ${b}, received ${a}`)
}

test('the exported model is regenerated from edited plan geometry without changing the document', () => {
  const p = project(floor('1st floor', [rect('a', -18, 40, 18, 12)]))
  const snapshot = structuredClone(p)
  const result = buildModel(p)
  assert.deepEqual(p, snapshot)
  assert.equal(result.data.front, 'Northeast')
  assert.equal(result.data.area, '216 ft²')
  close(inspect(result.thermal).volume, 216 * 8)
  const { scene } = inspect(result.house)
  assert.deepEqual(scene.scenes[0].nodes.map((i) => scene.nodes[i].name).sort(), ['Roof', 'Story0'])
  p.floors[0].entities[0].height = 20
  const next = buildModel(p)
  assert.equal(next.data.area, '360 ft²')
  assert.notDeepEqual(next.house, result.house)
  close(inspect(next.thermal).volume, 360 * 8)
})

test('stacked zones account for shared garage walls, exposed floors, an attic and a crawlspace', () => {
  const p = project(
    floor('ATTIC', [rect('loft', -1, 0, 20, 10, 'Flat')], true),
    floor('1st floor', [
      rect('front', 0, 0, 12, 10),
      rect('parking', 12, 0, 12, 10, 'Garage', { unconditioned: true }),
    ]),
    floor('BASEMENT/CRAWLSPACE', [rect('base', 0, 0, 12, 10, 'Crawlspace', { standardHeightFt: 4 })], true),
    floor('2nd floor', [rect('top', -1, 0, 20, 10)]),
  )
  const { data, thermal } = buildModel(p)
  assert.equal(data.area, '320 ft²')
  assert.equal(data.flat, '200 ft²')
  assert.equal(data.shared, '80 ft²')
  assert.equal(data.overGarage, '70 ft²')
  assert.equal(data.overCrawl, '120 ft²')
  assert.equal(data.exposed, '10 ft²')
  assert.deepEqual(
    data.layers.map((l) => l.id),
    ['roof', 'Attic', 'Story1', 'Garage', 'Story0', 'Crawl'],
  )
  const { surfaces, volume } = inspect(thermal)
  close(surfaces.ToGarage, 150)
  close(surfaces.ToAttic, 200)
  close(surfaces.Cantilever, 10)
  close(surfaces.ToCrawl, 120)
  // The one-foot interstory deck belongs to the shell but not the audit air volume.
  close(volume, 320 * 8 + 200)
})

test('actual window, door and skylight openings replace opaque wall and roof surfaces', () => {
  const p = project(
    floor('1st floor', [
      rect('w', 0, 0, 20, 20, '', { ceilingType: 'cathedral', lowHeightFt: 8, highHeightFt: 16 }),
      { ...rect('door', 3, 20, 3, 7), type: 'door' },
      { ...rect('win', 10, 0, 5, 4), type: 'window' },
      { ...rect('light', 11, 15, 2, 4, '', { hostRectId: 'w' }), type: 'skylight' },
    ]),
  )
  const { thermal, data } = buildModel(p)
  assert.deepEqual(data.counts, [1, 1, 1])
  assert.deepEqual(data.materials.includes('ToAttic'), false)
  const { surfaces, volume } = inspect(thermal)
  close(surfaces.OuterWall, 80 * 8 + 2 * 20 * 4 - 21 - 20)
  close(surfaces.BoundaryGlass, 28)
  close(surfaces.BoundaryDoor, 21)
  close(surfaces.Vault, 40 * Math.hypot(10, 8) - 8)
  close(volume, 4800)
})

test('both Cape Cod directions and shed ceilings follow the editor height profiles', () => {
  for (const ceilingType of ['cape-cod', 'cape-cod-horizontal', 'sloped', 'sloped-horizontal']) {
    const p = project(
      floor('1st floor', [
        rect('zone', 5, -11, 20, 12, '', {
          ceilingType,
          lowHeightFt: 6,
          highHeightFt: 12,
          capeCodCenterRatio: 0.5,
        }),
      ]),
    )
    const { thermal, data } = buildModel(p)
    close(inspect(thermal).volume, calculateProjectMetrics(p).volumeFt3)
    assert.equal(data.sections.length, ceilingType.startsWith('cape') ? 3 : 1)
  }
})

test('irregular outlines use the real bump-out corners and support a closed wall drawing', () => {
  const p = project(
    floor('1st floor', [rect('b', -5, -3, 10, 3, '', { shapeType: 'bumpout', hostEdge: 'top' })]),
  )
  const a = area(readPlan(p, new Set()).shape)
  assert.ok(a < 30 && a > 0)
  close(inspect(buildModel(p).thermal).volume, a * 8)
  const f = floor('1st floor', [])
  f.wallPoints = [
    [1, 1],
    [13, 1],
    [13, 12],
  ].map(([x, y], i) => ({ id: String(i), x, y }))
  f.wallSegments = f.wallPoints.map(({ id }, i) => ({
    id,
    startPointId: id,
    endPointId: String((i + 1) % 3),
  }))
  close(inspect(buildModel(project(f)).thermal).volume, 66 * 8)
})

test('foundation conditioning determines whether the floor or the basement walls are in the boundary', () => {
  const f = floor('BASEMENT/CRAWLSPACE', [rect('f', 1, 1, 20, 16, 'Basement')])
  const p = project(f, floor('1st floor', [rect('m', 1, 1, 20, 16)]))
  const heated = inspect(buildModel(p).thermal)
  close(heated.volume, 320 * 16.63)
  assert.equal(heated.surfaces.ToCrawl, undefined)
  f.unconditioned = true
  close(inspect(buildModel(p).thermal).surfaces.ToCrawl, 320)
  f.entities[0].label = 'Slab'
  close(inspect(buildModel(p).thermal).surfaces.ToGround, 320)
})

test('empty layouts and layouts without conditioned space do not yield fabricated thermal data', () => {
  assert.throws(() => buildModel(project(floor('1st floor', []))), /footprint/)
  const result = buildModel(project(floor('1st floor', [rect('one', 10, 2, 12, 12, 'Garage')], true)))
  assert.equal(result.thermal, null)
  assert.equal(result.data.hasEnvelope, false)
  assert.ok(result.data.warnings.some((note) => note.includes('overhead')))
})
