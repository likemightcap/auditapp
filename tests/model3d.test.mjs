import test from 'node:test'
import assert from 'node:assert/strict'
import { buildModel } from '../src/model3d/model.ts'
import { area, contains } from '../src/model3d/geometry.ts'
import { readPlan } from '../src/model3d/plan.ts'
import { calculateProjectMetrics, calculateProjectDetailsReport } from '../src/utils/calculations.ts'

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

test('porches, patios and both spellings of carport have supports and no enclosure', () => {
  for (const label of ['PORCH/PATIO', 'Porch', 'Patio', 'Car Port', 'Carport']) {
    const p = project(floor('1st floor', [rect('one', 0, 0, 16, 10, label, { unconditioned: true })]))
    const { house, thermal, data } = buildModel(p)
    const { scene } = inspect(house)
    const names = scene.meshes.map((m) => m.name)
    assert.ok(names.includes('Support posts') && names.includes('Canopy beams'))
    assert.ok(names.includes('Roof cap'))
    assert.ok(!names.includes('Exterior walls'))
    assert.equal(thermal, null)
    assert.equal(data.area, '0 ft²')
  }
  const p = project(
    floor('1st floor', [
      rect('house', 0, 0, 12, 12),
      rect('patio', 0, 12, 12, 8, 'Porch/Patio', { unconditioned: true }),
      { ...rect('entry', 5, 12, 3, 7), type: 'door' },
    ]),
  )
  const { surfaces, volume } = inspect(buildModel(p).thermal)
  close(surfaces.OuterWall, 48 * 8 - 21)
  close(surfaces.BoundaryDoor, 21)
  close(volume, 12 * 12 * 8)
})

test('a knee wall makes a low eave wedge and a sunroom gets see-through panels', () => {
  const p = project(
    floor('1st floor', [
      rect('main', 0, 0, 14, 12),
      rect('low', 14, 0, 6, 12, 'Knee Wall', { unconditioned: true }),
      rect('glass', -10, 0, 10, 12, 'Sunroom', { unconditioned: true }),
    ]),
  )
  const { house, data, thermal } = buildModel(p)
  const { scene } = inspect(house)
  const knee = data.sections.find((c) => c.role === 'knee')
  const h = (x) => knee.top[0] + knee.top[1] * x
  close(h(14), 4)
  close(h(20), 0.5)
  assert.ok(scene.meshes.some((m) => m.name === 'Glazed enclosure'))
  const panel = scene.materials.find((m) => m.name === 'Screen')
  assert.equal(panel.alphaMode, 'BLEND')
  assert.ok(panel.pbrMetallicRoughness.baseColorFactor[3] < 0.5)
  assert.deepEqual(data.counts, [0, 0, 0])
  close(inspect(thermal).volume, 14 * 12 * 8)
})

test('Open Space leaves a double-height room continuous, with upper glass and no extra deck or floor area', () => {
  for (const copied of [false, true]) {
    const p = project(
      floor('1st floor', [
        rect('great room', 0, 0, 16, 18, '', { standardHeightFt: 17 }),
        rect('main', 16, 0, 14, 18),
      ]),
      floor('2nd floor', [
        copied ? rect('copy', 0, 0, 30, 18) : rect('floor', 16, 0, 14, 18),
        rect('void', 0, 0, 16, 18, 'OPEN SPACE', { unconditioned: true, ceilingType: 'none' }),
        { ...rect('high window', 7, 18, 4, 5, '', { hostRectId: 'void' }), type: 'window' },
      ]),
      floor('Attic', [rect('roof', 0, 0, 30, 18, 'Flat')], true),
    )
    const { data, house, thermal } = buildModel(p)
    assert.equal(data.area, '792 ft²')
    const upper = calculateProjectDetailsReport(p).floorBreakdown[1]
    assert.equal(upper.totalAreaFt2, 252)
    assert.equal(upper.conditionedAreaFt2, 252)
    assert.equal(upper.rectangles.find((r) => r.id === 'void').areaFt2, 0)
    assert.equal(data.volume, '8,928 ft³')
    assert.equal(data.flat, '540 ft²')
    assert.equal(data.exposed, '0 ft²')
    assert.equal(data.layers.find((l) => l.id === 'Story1').size, '252')
    const section = data.sections.find((l) => l.role === 'open')
    assert.equal(section.h, 9)
    assert.equal(section.top[0], 17)
    const { scene } = inspect(house)
    const children = scene.nodes.find((n) => n.name === 'Open').children.map((i) => scene.nodes[i])
    assert.ok(!children.some((n) => n.name === 'Floor structure'))
    const w = children.find((n) => n.name.startsWith('Window'))
    const sill = scene.accessors[scene.meshes[w.mesh].primitives[0].attributes.POSITION].min[1] / 0.3048
    assert.ok(sill > 9)
    const { surfaces, volume } = inspect(thermal)
    close(surfaces.BoundaryGlass, 20)
    close(volume, 30 * 18 * 17)
  }
})

test('a vault follows the measured ceiling in one assembly without a horizontal attic deck', () => {
  for (const [ceilingType, label] of [
    ['sloped', 'Vault'],
    ['sloped-horizontal', 'Vault'],
    ['cathedral', 'Vault'],
    ['cathedral-horizontal', 'Vault'],
    ['cape-cod', 'Vault'],
  ]) {
    const p = project(
      floor('1st floor', [rect('zone', 0, 0, 16, 12, '', { ceilingType, lowHeightFt: 7, highHeightFt: 10 })]),
      floor('ATTIC', [rect('label', 0, 0, 16, 12, label)], true),
    )
    const input = structuredClone(p)
    const { data, house, thermal } = buildModel(p)
    assert.deepEqual(p, input)
    const attics = data.sections.filter((s) => s.role === 'attic')
    assert.ok(attics.length && attics.every((s) => s.followsCeiling))
    const levels = attics.flatMap((s) =>
      s.shape.flat(2).map(([x, y]) => s.top[0] + x * s.top[1] + y * s.top[2] - 0.24),
    )
    close(Math.min(...levels), 7)
    close(Math.max(...levels), 10)
    const { scene } = inspect(house)
    const children = scene.nodes.find((n) => n.name === 'Attic').children.map((i) => scene.nodes[i].name)
    assert.equal(children[0], 'Ceiling-following attic')
    assert.equal(children.includes('Attic floor'), false)
    const { surfaces, volume } = inspect(thermal)
    close(volume, calculateProjectMetrics(p).volumeFt3)
    assert.ok(surfaces.Vault > 0)
    if (ceilingType !== 'cape-cod') assert.equal(surfaces.ToAttic, undefined)
  }
})

test('one attic outline can span flat and sloped rooms, including a rooflight on the slope', () => {
  const p = project(
    floor('1st floor', [
      rect('flat', 0, 0, 15, 11),
      rect('shed', 15, 0, 13, 11, '', { ceilingType: 'sloped', lowHeightFt: 7, highHeightFt: 10 }),
      { ...rect('light', 20, 5, 2, 3), type: 'skylight' },
    ]),
    floor('ATTIC', [rect('cap', 0, 0, 28, 11, 'Flat')], true),
  )
  const { data, thermal } = buildModel(p)
  assert.equal(data.flat, '165 ft²')
  assert.ok(data.warnings.some((w) => w.includes('set that attic area to Vault')))
  const { surfaces, volume } = inspect(thermal)
  close(volume, calculateProjectMetrics(p).volumeFt3)
  close(surfaces.ToAttic, 165 + 13 * Math.hypot(11, 3) - 6)
  assert.ok(surfaces.ToAtticWall > 0)
  assert.equal(surfaces.Vault, undefined)
  close(surfaces.BoundaryGlass, 6)
})

test('an explicit attic-only pitch produces distinct slope and vault sections', () => {
  for (const label of ['Slope', 'Vault']) {
    const { data } = buildModel(
      project(
        floor('1st floor', [rect('room', 0, 0, 12, 16)]),
        floor('Attic', [rect('attic', 0, 0, 12, 16, label)], true),
      ),
    )
    const attic = data.sections.filter((c) => c.role === 'attic')
    assert.equal(attic.length, label === 'Vault' ? 2 : 1)
    assert.ok(attic.every((c) => c.followsCeiling === (label === 'Vault') && Math.hypot(c.top[1], c.top[2]) > 0))
    assert.ok(data.warnings.some((w) => w.includes('estimated')))
  }
})

test('a garage ceiling below the neighboring room still meets the insulated upper deck', () => {
  const p = project(
    floor('1st floor', [
      rect('room', 0, 0, 14, 11, '', { standardHeightFt: 9 }),
      rect('bay', 14, 0, 12, 11, 'Garage', { unconditioned: true }),
    ]),
    floor('2nd floor', [rect('top', 0, 0, 26, 11)]),
  )
  const { data } = buildModel(p)
  assert.equal(data.overGarage, '132 ft²')
  assert.equal(data.exposed, '0 ft²')
})

test('matching attic access on either or both levels produces one thermal patch and one assembly', () => {
  for (const type of ['atticStairs', 'atticHatch']) {
    const marker = { ...rect('opening', 10, 8, 2, 5), type }
    const create = (below, above, attic = true) =>
      buildModel(
        project(
          floor('1st floor', [rect('room', 0, 0, 20, 16), ...(below ? [marker] : [])]),
          floor(
            attic ? 'Attic' : '2nd floor',
            [
              rect('upper', 0, 0, 20, 16, attic ? 'Flat' : ''),
              ...(above ? [{ ...marker, id: 'second' }] : []),
            ],
            attic,
          ),
        ),
      )
    const model = create(true, false)
    const { surfaces, volume } = inspect(model.thermal)
    close(surfaces.Access, 10)
    close(surfaces.ToAttic, 310)
    close(volume, 2560)
    for (const other of [create(false, true), create(true, true)]) {
      assert.deepEqual(other.house, model.house)
      assert.deepEqual(other.thermal, model.thermal)
    }
    const inside = inspect(create(true, false, false).thermal)
    assert.equal(inside.surfaces.Access, undefined)
    close(inside.volume, 320 * (8 + 1 + 8))
  }
})

test('paired doors reflect material and glazing, knee access replaces wall area', () => {
  const entry = (doorKind, doorType, doorGlassCoverage) => {
    const door = { ...rect('d', 10, 16, 6, 7, '', { doorKind, doorType, doorGlassCoverage }), type: 'door' }
    const model = buildModel(project(floor('1st floor', [rect('r', 0, 0, 20, 16), door])))
    return { materials: inspect(model.house).surfaces, boundary: inspect(model.thermal).surfaces }
  }
  const pair = entry('double', 'wood', 'none')
  close(pair.boundary.BoundaryDoor, 42)
  close(pair.materials.Brass, 2 * entry('single', 'wood', 'none').materials.Brass)
  assert.equal(pair.materials.Glass, undefined)
  const partial = entry('double', 'fiberglass', 'partial').materials
  assert.ok(partial.Fiberglass > 0 && partial.Glass > 0)
  assert.ok(entry('double', 'glass', 'none').materials.Glass > partial.Glass)
  assert.ok(entry('double', 'insulated_steel', 'none').materials.Steel > 0)
  const shared = (knee) => {
    const hatch = { ...rect('hatch', 14, 6, 2, 3, '', { doorKind: 'knee' }), type: 'door', rotation: 90 }
    const floorPlan = floor('1st floor', [
      rect('main', 0, 0, 14, 12),
      rect('side', 14, 0, 6, 12, knee ? 'Knee Wall' : '', { unconditioned: knee }),
      hatch,
    ])
    return inspect(buildModel(project(floorPlan)).thermal)
  }
  const access = shared(true)
  close(access.surfaces.Access, 6)
  close(access.surfaces.ToAtticWall, 4 * 12 - 6)
  close(access.volume, 14 * 12 * 8)
  assert.equal(shared(false).surfaces.Access, undefined)
})

test('stairs remove their footprint from the next deck only, preserving conditioned volume', () => {
  const stair = { ...rect('run', 9, 9, 3, 10), type: 'stairs' }
  const build = (items, upper) =>
    buildModel(
      project(
        floor('1st floor', [rect('room', 0, 0, 18, 18), ...items]),
        ...(upper ? [floor('2nd floor', [rect('room2', 0, 0, 18, 18)])] : []),
      ),
    )
  for (const upper of [false, true]) {
    const base = build([], upper)
    const model = build([stair], upper)
    close(inspect(base.house).surfaces.Floor - inspect(model.house).surfaces.Floor, upper ? 30 : 0)
    close(inspect(base.thermal).volume, inspect(model.thermal).volume)
    assert.equal(inspect(model.thermal).surfaces.Access, undefined)
  }
})

test('the attic label above a one-story sloped room sets its roof; the upper story stays on the first floor', () => {
  const home = (label, ceiling) => project(
    floor('1st floor', [rect('main', 0, 9, 35, 19), rect('wing', 12, 0, 15, 9, '', { ceilingType: 'sloped', lowHeightFt: 13, highHeightFt: 8, ...ceiling })]),
    floor('2nd floor', [rect('up', 0, 9, 35, 19), rect('cap', 12, 0, 15, 9, label, { atticArea: true, unconditioned: true })]),
    floor('ATTIC', [rect('top', 0, 9, 35, 19, 'FLAT')], true),
  )
  const clearance = (part) => part.shape.flat(2).map(([x, y]) => part.top[0] - part.ceiling[0] + x * (part.top[1] - part.ceiling[1]) + y * (part.top[2] - part.ceiling[2]))
  for (const label of ['VAULT', 'SLOPE', 'FLAT']) {
    const p = home(label), { data, house, thermal } = buildModel(p)
    const upper = data.sections.find((s) => s.role === 'story' && s.order === 1)
    assert.equal(upper.h, 9, 'The upper floor must rest on the 8 ft first floor')
    assert.equal(data.exposed, '0 ft²')
    const cap = data.sections.filter((s) => s.layer === 'Attic1')
    assert.ok(cap.every((s) => s.followsCeiling === (label === 'VAULT')))
    if (label !== 'VAULT') {
      const heights = clearance(cap[0])
      assert.ok(Math.min(...heights) >= 1 && Math.max(...heights) > 3, 'There must be attic space to enter')
      assert.ok(Math.max(...cap[0].shape.flat(2).map(([x, y]) => cap[0].top[0] + x * cap[0].top[1] + y * cap[0].top[2])) < 17, 'The roof stays below the second-floor eave')
    }
    // A wall, not a hole, separates the second floor from the tall room beside it.
    assert.ok(inspect(house).scene.nodes.some((n) => n.name === 'Interior wall'))
    // The boundary also encloses the one-foot floor between the stories.
    close(inspect(thermal).volume, calculateProjectMetrics(p).volumeFt3 + 35 * 19)
  }
  const gable = buildModel(home('FLAT', { ceilingType: 'cathedral-horizontal', lowHeightFt: 8, highHeightFt: 12 })).data.sections.filter((s) => s.layer === 'Attic1')
  assert.equal(gable.length, 2)
  assert.ok(gable.every((s) => Math.min(...clearance(s)) >= 1))
})

test('a taller roof beside a larger attic runs back and meets that roof below its ridge', () => {
  const { data } = buildModel(project(
    floor('1st floor', [rect('main', 0, 0, 30, 18), rect('shed', 0, 18, 13, 11, '', { ceilingType: 'sloped', lowHeightFt: 7, highHeightFt: 10 }), rect('side', 13, 18, 17, 11)]),
    floor('ATTIC', [rect('a', 0, 0, 30, 18, 'FLAT'), rect('b', 0, 18, 13, 11, 'SLOPE'), rect('c', 13, 18, 17, 11, 'FLAT')], true),
  ))
  const at = (x, y) => data.sections.filter((s) => s.role === 'attic' && contains(s.shape, x, y))
    .map((s) => s.top[0] + x * s.top[1] + y * s.top[2])
  const seam = [...at(6, 17.99), ...at(6, 18.01)]
  assert.equal(seam.length, 2)
  assert.ok(Math.max(...seam) - Math.min(...seam) < 0.05, 'The roof has a step where the two attics meet')
  assert.ok(Math.max(...at(6, 9.01)) <= Math.max(...at(20, 9.01)) + 0.01, 'The new roof rises above the main ridge')
})
