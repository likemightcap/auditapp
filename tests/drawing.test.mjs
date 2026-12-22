import test from 'node:test'
import assert from 'node:assert/strict'
import { pathEntity, usable, worldVertices } from '../src/utils/paths.ts'
import { calculateProjectMetrics } from '../src/utils/calculations.ts'
import { parseLayoutProject } from '../src/layout/layoutDocument.ts'
import { buildModel } from '../src/model3d/model.ts'
import { layoutSpaces, spaceOutline } from '../src/domain/hvac/zones.ts'
const pts = [
  { x: 2, y: 1 },
  { x: 7, y: 1 },
  { x: 2, y: 6 },
]
const line = { id: 'segment', type: 'line', rotation: 0, label: '', metadata: { standardHeightFt: 10 } }
const shape = pathEntity(line, pts, true)
const project = (...entities) =>
  parseLayoutProject({
    projectId: 'audit',
    projectName: 'Study',
    address: '',
    averageCeilingHeightFt: 8,
    orientation: 'N',
    activeFloorId: 'main',
    metadata: {},
    floors: [
      {
        id: 'main',
        name: '1ST FLOOR',
        floorPreset: 'FIRST_FLOOR',
        entities,
        wallPoints: [],
        wallSegments: [],
      },
    ],
  })
test('Connected lines close into grid geometry with exact diagonal area and persistent outline', () => {
  assert.equal(calculateProjectMetrics(project(pathEntity(line, pts))).conditionedAreaFt2, 0)
  const p = project(shape)
  assert.deepEqual(worldVertices(shape), pts)
  assert.deepEqual(spaceOutline(shape), pts)
  assert.equal(layoutSpaces(p).totalAreaFt2, 12.5)
  assert.equal(calculateProjectMetrics(p).conditionedAreaFt2, 12.5)
  assert.equal(calculateProjectMetrics(p).volumeFt3, 125)
  assert.ok(buildModel(p).house.byteLength > 500)
  assert.equal(
    calculateProjectMetrics(project({ ...shape, metadata: { ...shape.metadata, unconditioned: true } }))
      .conditionedAreaFt2,
    0,
  )
  assert.equal(calculateProjectMetrics(project(shape, { ...shape, id: 'second' })).conditionedAreaFt2, 12.5)
  assert.equal(usable([...pts, { x: 7, y: 6 }], true), false)
})

import { bilcoFits } from '../src/utils/paths.ts'
import { configure, changeDoor } from '../src/tools/settings.ts'
const room = { ...shape, id: 'r', x: 0, y: 0, width: 30, height: 20, metadata: { standardHeightFt: 8 } }
const door = {
  ...line,
  type: 'door',
  id: 'd',
  width: 4,
  height: 7,
  x: 12,
  y: 0,
  metadata: { hostRectId: 'r', edge: 'top', doorKind: 'bilco' },
}
test('A walkout must face open ground, and the five door choices keep sliding glass fixed', () => {
  assert.ok(bilcoFits(door, [room]))
  assert.equal(bilcoFits(door, [room, { ...room, id: 'n', y: -20 }]), false)
  assert.equal(bilcoFits({ ...door, x: 1 }, [room]), false)
  const glass = changeDoor(door, 'sliding')
  assert.equal(glass.metadata.doorType, 'glass')
  assert.equal(glass.metadata.doorGlassCoverage, 'mostly_glass')
  assert.equal(changeDoor(glass, 'knee').metadata.doorType, undefined)
  assert.equal(configure(door, glass).metadata.hostRectId, 'r')
})
test('Access elements and ink survive round trips without changing floor area, and access geometry reaches GLB', () => {
  const elements = ['stairs', 'atticStairs', 'atticHatch'].map((type, i) => ({
    ...room,
    type,
    id: type,
    x: 6 + 6 * i,
    y: 10,
    width: 3,
    height: 5,
  }))
  const ink = pathEntity({ ...line, type: 'pencil', metadata: { weight: 0.16 } }, [
    { x: 1.5, y: 1.7 },
    { x: 2.6, y: 2.8 },
  ])
  const p = project(room, ...elements, ink, door)
  assert.deepEqual(parseLayoutProject(JSON.parse(JSON.stringify(p))), p)
  assert.equal(calculateProjectMetrics(p).conditionedAreaFt2, 600)
  const glb = Buffer.from(buildModel(p).house).toString()
  for (const name of ['Stairs', 'Attic Stairs', 'Attic Hatch', 'Cellar door'])
    assert.ok(glb.includes(name), name)
  assert.throws(() => project({ ...shape, x: 0.5 }), /grid/)
  assert.throws(
    () => project({ ...shape, metadata: { shapeType: 'polygon', vertices: '[]' } }),
    /drawing path/,
  )
})

test('stairs must fit a single outline, including concave rooms', async () => {
  const { stairHost } = await import('../src/tools/placement.ts')
  const marker = { ...room, type: 'atticHatch', x: 3, y: 2, width: 2, height: 2 }
  assert.equal(stairHost(marker, [shape]), shape)
  assert.equal(stairHost({ ...marker, x: 6 }, [shape]), undefined)
  const concave = pathEntity(
    line,
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [6, 10],
      [6, 4],
      [4, 4],
      [4, 10],
      [0, 10],
    ].map(([x, y]) => ({ x, y })),
    true,
  )
  assert.equal(stairHost({ ...marker, x: 5, y: 6, width: 6 }, [concave]), undefined)
})

test('a window tracks the connected wall run and changes host at a seam without crossing gaps', async () => {
  const { windowRun, rehostWindow, windowAt } = await import('../src/tools/placement.ts')
  for (const vertical of [false, true]) {
    const wall = (id, pos) => ({
      ...room,
      id,
      x: vertical ? 0 : pos,
      y: vertical ? pos : 0,
      width: 10,
      height: 10,
    })
    const walls = [wall('a', 0), wall('c', 20), wall('b', 10), wall('d', 31)]
    const win = {
      ...room,
      type: 'window',
      x: vertical ? 0 : 15,
      y: vertical ? 15 : 0,
      width: 4,
      rotation: vertical ? 90 : 0,
      metadata: { hostRectId: 'a', edge: vertical ? 'left' : 'top' },
    }
    assert.equal(windowRun(win, walls).end, 30)
    assert.equal(rehostWindow(win, walls).metadata.hostRectId, 'b')
    assert.equal(windowAt({ x: win.x + 0.4, y: win.y + 0.4 }, [win], 0.5), win)
  }
})
