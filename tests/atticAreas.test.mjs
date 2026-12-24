import test from 'node:test'
import assert from 'node:assert/strict'
import { buildModel } from '../src/model3d/model.ts'
import { readPlan } from '../src/model3d/plan.ts'
import { ceilingConflicts, resolveConflict } from '../src/map-labels/ceilingConflicts.ts'
import { createInitialEditorState, editorReducer } from '../src/state/editorReducer.ts'
import { calculateProjectDetailsReport, calculateProjectMetrics } from '../src/utils/calculations.ts'
import { extractMapMeasurements, measureSelectedMapArea } from '../src/measurements/MapDataAdapter.ts'
import { parseLayoutProject } from '../src/layout/layoutDocument.ts'
import { layoutSpaces } from '../src/domain/hvac/zones.ts'

const rect = (id, x, y, width, height, label = '', metadata = {}) => ({ id, type: 'rectangle', x, y, width, height, rotation: 0, label,
  metadata: { unconditioned: false, ceilingType: 'standard', standardHeightFt: 8, lowHeightFt: 8, highHeightFt: 12, ...metadata } })
const floor = (id, floorPreset, entities, unconditioned = false) => ({ id, name: id, floorPreset, unconditioned, entities, wallPoints: [], wallSegments: [] })
const project = (...floors) => ({ projectId: 'p', projectName: 'Synthetic', address: '', orientation: 'N', averageCeilingHeightFt: 8,
  activeFloorId: floors[0].id, floors, metadata: {} })
const saved = value => ({ schemaVersion: 1, id: 'layout', jobId: 'job', revision: 1, createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z', project: value })
const measure = value => extractMapMeasurements(saved(value))
// A 9 ft main house with a one-story sloped wing that only shares an edge with the floor above.
const wing = (lowHeightFt, highHeightFt) => rect('wing', 5, -12, 17, 12, '', { ceilingType: 'sloped', lowHeightFt, highHeightFt })
const house = (low = 13, high = 9, upper = [rect('up', 0, 0, 30, 20)]) => project(
  floor('first', 'FIRST_FLOOR', [rect('main', 0, 0, 30, 20, '', { standardHeightFt: 9 }), wing(low, high)]),
  floor('second', 'SECOND_FLOOR', upper))
const base = (value, id) => readPlan(value, new Set()).parts.find(cell => cell.source.id === id)
const select = (value, id) => value.floors.find(item => item.id === id)

test('the upper story rests on the rooms beneath it, whichever way the slope ends were saved', () => {
  for (const [low, high] of [[13, 9], [9, 13], [13, 11]]) {
    const value = house(low, high)
    assert.deepEqual([base(value, 'up').bottom, base(value, 'up').base], [9, 10])
    const slope = base(value, 'wing')
    assert.deepEqual([slope.height(10, -12), slope.height(10, 0)], [high, low], 'Slope direction changed')
    assert.equal(buildModel(value).data.exposed, '0 ft²')
  }
  // A tall flat room beside the stack does not lift it; one underneath still does.
  const tall = house(); tall.floors[0].entities[1] = rect('wing', 5, -12, 17, 12, '', { standardHeightFt: 14 })
  assert.equal(base(tall, 'up').base, 10)
  tall.floors[1].entities[0] = rect('up', 0, -12, 30, 32)
  assert.equal(base(tall, 'up').base, 15)
})

test('a new floor defaults to Vault only over raised ceilings, and copying the mixed level adds no second attic', () => {
  let state = { ...createInitialEditorState(), project: { ...house(), floors: [house().floors[0]] } }
  state = editorReducer(state, { type: 'ADD_LEVEL', floorName: '2ND FLOOR', floorPreset: 'SECOND_FLOOR', unconditioned: false, copyFromFloorId: 'first' })
  const second = state.project.floors.find(item => item.floorPreset === 'SECOND_FLOOR')
  assert.deepEqual(second.entities.map(e => [e.label, e.metadata.atticArea, e.metadata.unconditioned]), [['', undefined, false], ['VAULT', true, true]])
  for (const floorPreset of ['THIRD_FLOOR', 'ATTIC']) {
    const next = editorReducer(state, { type: 'ADD_LEVEL', floorName: floorPreset, floorPreset, unconditioned: false, copyFromFloorId: second.id })
    const added = next.project.floors.find(item => item.floorPreset === floorPreset)
    assert.equal(added.entities.length, 1)
    const map = measure(next.project)
    assert.equal(map.attic.vaultArea.value, 204)
    assert.equal(map.attic.netFlatArea.value, floorPreset === 'ATTIC' ? 600 : 0)
  }
  // Copying a level that is not directly below keeps ordinary rooms.
  const third = editorReducer({ ...state, project: { ...state.project, floors: [state.project.floors[0], { ...second, entities: [rect('x', 0, 0, 5, 5)] }] } },
    { type: 'ADD_LEVEL', floorName: '3RD', floorPreset: 'THIRD_FLOOR', unconditioned: false, copyFromFloorId: 'first' })
  assert.ok(third.project.floors.find(item => item.floorPreset === 'THIRD_FLOOR').entities.every(e => !e.metadata.atticArea))
})

test('a marked attic area leaves floor area, volume and zones, and is measured once in its own category', () => {
  const attic = rect('attic', 20, 0, 10, 20, 'SLOPE', { atticArea: true, unconditioned: true })
  const value = house(13, 9, [rect('up', 0, 0, 30, 20), attic])
  value.floors.push(floor('top', 'ATTIC', [rect('flat', 0, 0, 20, 20, 'FLAT')], true))
  const metrics = calculateProjectMetrics(value)
  assert.deepEqual([metrics.conditionedAreaFt2, metrics.totalAtticAreaFt2], [600 + 204 + 400, 600])
  assert.equal(metrics.volumeFt3, 600 * 9 + 204 * 11 + 400 * 8)
  const map = measure(value)
  assert.deepEqual([map.attic.netFlatArea.value, map.attic.slopeArea.value, map.attic.slopeArea.status], [400, 200, 'valid'])
  assert.deepEqual(map.attic.slopeArea.objects, [{ floorId: 'second', objectId: 'attic' }])
  assert.equal(measureSelectedMapArea(saved(value), 'SLOPE', [{ floorId: 'second', objectId: 'attic' }]).value, 200)
  const spaces = layoutSpaces(value).floors.find(item => item.id === 'second').spaces
  assert.deepEqual(spaces.map(space => [space.objectId, space.areaFt2]), [['up', 400]])
  const breakdown = calculateProjectDetailsReport(value).floorBreakdown.find(item => item.floorId === 'second')
  assert.deepEqual([breakdown.totalAreaFt2, breakdown.conditionedAreaFt2], [600, 400])
  const model = buildModel(value).data
  assert.deepEqual(model.layers.filter(layer => layer.name.startsWith('Attic')).map(layer => [layer.name, layer.size]),
    [['Attic', '400'], ['Attic beside second', '200']])
  assert.deepEqual(parseLayoutProject(JSON.parse(JSON.stringify(value))), value, 'Export and import changed the marked area')
  // The same label without the marker keeps its earlier meaning.
  attic.metadata = { ...attic.metadata, atticArea: undefined }
  assert.equal(measure(value).attic.slopeArea.value, 0)
})

test('a room through a raised ceiling is flagged for its overlap only and resolved only by choice', () => {
  const edge = house()
  assert.deepEqual(ceilingConflicts(edge, select(edge, 'second')), [], 'A shared edge is not an overlap')
  const value = house(9, 13, [rect('up', 0, -6, 30, 26)])
  const [conflict, ...rest] = ceilingConflicts(value, select(value, 'second'))
  assert.equal(rest.length, 0)
  assert.deepEqual([conflict.room.id, conflict.areaFt2, conflict.peakFt], ['up', 17 * 6, 13])
  const apply = (choice, source = value) => {
    const entities = resolveConflict(ceilingConflicts(source, select(source, 'second'))[0], choice, () => 'added')
    const list = select(source, 'second').entities.filter(e => !entities.some(next => next.id === e.id)).concat(entities)
    return { ...source, floors: source.floors.map(item => item.id === 'second' ? { ...item, entities: list } : item) }
  }
  const attic = apply('attic')
  assert.deepEqual(ceilingConflicts(attic, select(attic, 'second')), [])
  assert.deepEqual([measure(attic).attic.vaultArea.value, layoutSpaces(attic).floors.find(item => item.id === 'second').areaFt2], [102, 780 - 102])
  const open = apply('open')
  assert.deepEqual([measure(open).attic.vaultArea.value, select(open, 'second').entities.at(-1).label], [0, 'OPEN SPACE'])
  const kept = apply('keep')
  assert.deepEqual([ceilingConflicts(kept, select(kept, 'second')), calculateProjectMetrics(kept).conditionedAreaFt2], [[], calculateProjectMetrics(value).conditionedAreaFt2])
  select(kept, 'second').entities[0].y = -7
  assert.equal(ceilingConflicts(kept, select(kept, 'second')).length, 1, 'Moving the room must ask again')
  // A room entirely over the raised ceiling is converted in place and keeps its ID.
  const whole = apply('attic', house(9, 13, [rect('up', 0, 0, 30, 20), rect('loft', 5, -12, 17, 12)]))
  assert.deepEqual(select(whole, 'second').entities.filter(e => e.metadata.atticArea).map(e => [e.id, e.label]), [['loft', 'VAULT']])
})

test('levels saved under the old foundation name read as Foundation; names an auditor typed stay', () => {
  const value = project(floor('b', 'BASEMENT_CRAWLSPACE', []), floor('c', 'FIRST_FLOOR', []))
  value.floors[0].name = 'BASEMENT/CRAWLSPACE'; value.floors[1].name = 'Basement / Crawlspace den'
  assert.deepEqual(parseLayoutProject(value).floors.map(item => [item.name, item.floorPreset]), [['FOUNDATION', 'BASEMENT_CRAWLSPACE'], ['Basement / Crawlspace den', 'FIRST_FLOOR']])
  assert.deepEqual(editorReducer(createInitialEditorState(), { type: 'LOAD_PROJECT', project: value }).project.floors[0].name, 'FOUNDATION')
})
