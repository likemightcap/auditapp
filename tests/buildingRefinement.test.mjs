import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { IDBFactory } from 'fake-indexeddb'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { createAuditJob, AUDIT_SCHEMA_VERSION } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'
import { extractMapMeasurements } from '../src/measurements/MapDataAdapter.ts'
import { resolveBuildingMeasurements, effectiveFoundation } from '../src/measurements/BuildingBridge.ts'
import { conditionedRectangleCells, calculateProjectMetrics } from '../src/utils/calculations.ts'
import { applyEdits, fieldById, cellFrom } from '../src/audit-shell/job-info/fields.ts'
import { buildingFields } from '../src/audit-shell/building/fields.ts'
import { checkPercentages } from '../src/domain/validation/validateAudit.ts'

const rect = (id, x, y, width, height, label = '', metadata = {}) => ({
  id, type: 'rectangle', x, y, width, height, rotation: 0, label,
  metadata: { ceilingType: 'standard', standardHeightFt: 8, ...metadata },
})
const floor = (id, preset, entities, extra = {}) => ({
  id, name: id, floorPreset: preset, unconditioned: false, entities, wallPoints: [], wallSegments: [], ...extra,
})
const project = floors => ({
  projectId: 'refinement-project', projectName: 'Synthetic refinement', address: '', orientation: 'NE',
  averageCeilingHeightFt: 8, activeFloorId: floors[0]?.id ?? '', metadata: {}, floors,
})
const layout = (floors, revision = 1) => ({
  schemaVersion: 1, id: 'refinement-layout', jobId: 'refinement-job', revision,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', project: project(floors),
})
const extract = floors => extractMapMeasurements(layout(floors))
const cell = input => ({ state: 'answered', input, reason: '' })
const foundationScene = (basement = [rect('basement', 0, 0, 10, 10, 'BASEMENT'),
  rect('crawl', 10, 0, 5, 10, 'CRAWLSPACE', { unconditioned: true }),
  rect('slab', 15, 0, 5, 10, 'SLAB', { unconditioned: true, ceilingType: 'none' })]) => [
    floor('foundation', 'BASEMENT_CRAWLSPACE', basement),
    floor('first', 'FIRST_FLOOR', [rect('house', 0, 0, 20, 10)]),
  ]

test('footprint dimensions use conditioned cell unions, preserve floors, and keep compass axes stable', () => {
  const floors = [
    floor('first', 'FIRST_FLOOR', [rect('home', 0, 0, 20, 10), rect('garage', 20, 0, 100, 90, 'GARAGE', { unconditioned: true })]),
    floor('second', 'SECOND_FLOOR', [rect('upper', 0, 0, 15, 30)]),
    floor('attic', 'ATTIC', [rect('attic', 0, 0, 200, 200)], { unconditioned: true }),
  ]
  const source = layout(floors), before = structuredClone(source), map = extractMapMeasurements(source)
  assert.equal(map.building.values.houseWidth.value, 20)
  assert.equal(map.building.values.houseLength.value, 30)
  assert.deepEqual(map.building.floors.map(f => f.area), [200, 450, 0])
  assert.equal(map.conditionedArea.value, calculateProjectMetrics(source.project).conditionedAreaFt2)
  assert.equal(map.building.values.orientation.value, 'ne')
  source.project.orientation = 'W'
  assert.equal(extractMapMeasurements(source).building.values.houseWidth.value, 20)
  source.project.orientation = 'NE'
  assert.deepEqual(source, before)
})

test('irregular bounds retain geometry; U shapes and disconnected footprints stay suggestions, rotated geometry needs review', () => {
  const l = [rect('base', 0, 0, 20, 10), rect('arm', 0, 10, 5, 10)]
  const u = [...l, rect('other-arm', 15, 10, 5, 10)]
  const lMap = extract([floor('first', 'FIRST_FLOOR', l)])
  assert.equal(lMap.building.values.houseWidth.status, 'suggested')
  assert.equal(lMap.building.values.houseLength.value, 20)
  const uMap = extract([floor('first', 'FIRST_FLOOR', u)])
  // Length and width keep populating for U-shaped and separated outlines; they are flagged as suggestions only.
  assert.equal(uMap.building.values.houseLength.status, 'suggested')
  assert.equal(uMap.building.floors[0].geometry.length, 3)
  const resolved = resolveBuildingMeasurements(uMap, createAuditJob())
  assert.deepEqual([resolved.houseLength.effective.value.value, resolved.houseWidth.effective.value.value], [20, 20])
  const separate = extract([floor('first', 'FIRST_FLOOR', [rect('a', 0, 0, 5, 5), rect('b', 10, 0, 5, 5)])])
  assert.equal(separate.building.values.houseWidth.status, 'suggested')
  assert.equal(separate.building.values.houseWidth.value, 15)
  const rotated = extract([floor('first', 'FIRST_FLOOR', [{ ...rect('turned', 0, 0, 20, 10), rotation: 45 }])])
  assert.equal(rotated.building.values.houseWidth.status, 'review_required')
})

test('fractional and bumpout footprints reuse the existing cell helper exactly', () => {
  const f = floor('first', 'FIRST_FLOOR', [rect('shape', 0.4, 1.6, 12.2, 8.6, '', {
    shapeType: 'bumpout', bumpOutFlats: 5, bumpOutHostEdge: 'bottom', bumpOutRise: 5,
  })])
  const map = extract([f]), cells = conditionedRectangleCells(f)
  assert.equal(map.building.floors[0].area, cells.size)
  assert.equal(map.conditionedArea.value, cells.size)
})

test('wall height is the calculated average ceiling height, not a preset, even for unusual ceilings', () => {
  const scene = [floor('first', 'FIRST_FLOOR', [rect('a', 0, 0, 10, 10, '', { standardHeightFt: 9 })])]
  let map = extract(scene)
  assert.equal(map.building.values.averageWallHeight.value, map.averageCeilingHeight.value)
  assert.equal(map.building.values.averageWallHeight.status, 'suggested')
  assert.equal(resolveBuildingMeasurements(map, createAuditJob()).averageWallHeight.effective.value.value, 9)
  scene[0].entities[0].metadata.ceilingType = 'cathedral'
  map = extract(scene)
  assert.equal(map.building.values.averageWallHeight.status, 'suggested')
  assert.match(map.building.values.averageWallHeight.note, /may differ from the exterior wall height/)
  assert.equal(resolveBuildingMeasurements(map, createAuditJob()).averageWallHeight.effective.state, 'answered')
  // A fractional mean such as 8.2 ft is carried exactly instead of snapping to the 8 / 9 presets.
  const mixed = extract([floor('first', 'FIRST_FLOOR', [rect('a', 0, 0, 10, 10, '', { standardHeightFt: 8 })]),
    floor('second', 'SECOND_FLOOR', [rect('b', 0, 0, 10, 10, '', { standardHeightFt: 8.4 })])])
  assert.ok(Math.abs(resolveBuildingMeasurements(mixed, createAuditJob()).averageWallHeight.effective.value.value - 8.2) < 1e-9)
})

test('floors above grade count conditioned first, second and third floors only', () => {
  const scene = [...foundationScene(), floor('second', 'SECOND_FLOOR', [rect('upper', 0, 0, 20, 10)]),
    floor('attic', 'ATTIC', [rect('flat', 0, 0, 20, 10, 'FLAT')], { unconditioned: true })]
  const map = extract(scene)
  assert.equal(map.building.values.floorsAboveGrade.value, 2)
  const job = createAuditJob()
  assert.equal(resolveBuildingMeasurements(map, job).floorsAboveGrade.effective.value, 2)
  job.building.floorsAboveGrade = answered(1.5)
  const manual = resolveBuildingMeasurements(map, job).floorsAboveGrade
  assert.equal(manual.effective.value, 1.5)
  assert.equal(manual.discrepancy.difference, 0.5)
  assert.equal(extract([floor('foundation', 'BASEMENT_CRAWLSPACE', [rect('b', 0, 0, 10, 10, 'BASEMENT')])]).building.values.floorsAboveGrade.value, null)
})

test('conditioned area includes a conditioned basement level', () => {
  const map = extract(foundationScene())
  assert.equal(map.conditionedArea.value, 300)
  assert.equal(map.building.values.includesBasement.value, true)
  assert.equal(extract(foundationScene([rect('basement', 0, 0, 10, 10, 'BASEMENT', { unconditioned: true })])).conditionedArea.value, 200)
})

test('basement inclusion requires positive conditioned Basement evidence, not Crawlspace or absence', () => {
  assert.equal(extract(foundationScene()).building.values.includesBasement.value, true)
  for (const entities of [
    [rect('crawl', 0, 0, 20, 10, 'CRAWLSPACE')],
    [rect('base', 0, 0, 20, 10, 'BASEMENT', { unconditioned: true })],
    [rect('slab', 0, 0, 20, 10, 'SLAB', { unconditioned: true })],
  ]) assert.equal(extract(foundationScene(entities)).building.values.includesBasement.value, null)
  assert.equal(extract([floor('first', 'FIRST_FLOOR', [rect('a', 0, 0, 20, 10)])]).building.values.includesBasement.value, null)
})

test('multiple overlapping garages use unions and only conditioned upper overlap, not entire footprints', () => {
  const map = extract([
    floor('first', 'FIRST_FLOOR', [rect('g1', 0, 0, 10, 10, 'GARAGE', { unconditioned: true }),
      rect('g2', 5, 0, 10, 10, 'GARAGE', { unconditioned: true })]),
    floor('second', 'SECOND_FLOOR', [rect('upper', 0, 0, 8, 10),
      rect('excluded', 8, 0, 7, 10, 'PORCH', { unconditioned: true })]),
  ])
  assert.equal(map.building.values.garageArea.value, 150)
  assert.equal(map.building.values.floorAboveGarageArea.value, 80)
  assert.equal(map.building.garageRelationships[0].objects.length, 3)
  assert.equal(map.building.garageRelationships[0].upperFloorId, 'second')
})

test('garage adjacency never skips a level or guesses duplicated/split levels; verified nonoverlap is zero', () => {
  const garage = floor('first', 'FIRST_FLOOR', [rect('g', 0, 0, 10, 10, 'GARAGE', { unconditioned: true })])
  for (const others of [
    [], [floor('third', 'THIRD_FLOOR', [rect('upper', 0, 0, 10, 10)])],
    [floor('second-a', 'SECOND_FLOOR', [rect('u1', 0, 0, 10, 10)]), floor('second-b', 'SECOND_FLOOR', [rect('u2', 0, 0, 10, 10)])],
  ]) assert.equal(extract([garage, ...others]).building.values.floorAboveGarageArea.status, 'review_required')
  const map = extract([garage, floor('second', 'SECOND_FLOOR', [rect('upper', 20, 0, 10, 10)])])
  assert.equal(map.building.values.floorAboveGarageArea.value, 0)
  assert.equal(map.building.values.floorAboveGarageArea.status, 'valid')
})

test('foundation distribution uses one footprint, counts unconditioned foundation types, and deduplicates like types', () => {
  const scene = foundationScene()
  scene[0].entities.push(rect('duplicate-basement', 0, 0, 10, 10, 'BASEMENT'))
  scene.push(floor('second', 'SECOND_FLOOR', [rect('upper', 0, 0, 20, 10)]))
  const map = extract(scene)
  assert.equal(map.building.foundation.footprintArea, 200)
  assert.equal(map.building.foundation.completeCoverage, true)
  assert.deepEqual(map.building.foundation.areas, { basement: 100, crawlspace: 50, slab: 50, frame_floor: 0, other: 0 })
  assert.equal(map.building.values['foundation.basement'].value, 50)
  assert.equal(map.building.values['foundation.crawlspace'].value, 25)
  assert.equal(map.building.values['foundation.slab'].value, 25)
})

test('incomplete/conflicting foundation coverage is review-only; slab is never inferred from missing classifications', () => {
  for (const entities of [
    [rect('unclassified', 0, 0, 20, 10)],
    [rect('b', 0, 0, 20, 10, 'BASEMENT'), rect('c', 0, 0, 20, 10, 'CRAWLSPACE')],
    [rect('b', 0, 0, 20, 10, 'BASEMENT'), rect('unknown-overlay', 0, 0, 5, 5)],
  ]) {
    const map = extract(foundationScene(entities))
    assert.equal(map.building.foundation.completeCoverage, false)
    assert.equal(resolveBuildingMeasurements(map, createAuditJob()).foundation.slab.effective.state, 'unanswered')
  }
  // Only the drawn foundation counts. Floor beyond it, such as a bay, is a cantilever and not a missing share.
  const bay = extract(foundationScene([rect('partial', 0, 0, 18, 10, 'BASEMENT')]))
  assert.deepEqual([bay.building.values['foundation.basement'].value, bay.building.values['foundation.basement'].status], [100, 'valid'])
  assert.deepEqual([bay.building.foundation.unsupportedArea, bay.building.values.cantileverArea.value], [20, 20])
  const conflict = extract(foundationScene([rect('b', 0, 0, 20, 10, 'BASEMENT'), rect('c', 0, 0, 5, 10, 'CRAWLSPACE')]))
  assert.equal(conflict.building.values.includesBasement.status, 'review_required')
  const slab = extract(foundationScene([rect('slab', 0, 0, 20, 10, 'SLAB', { unconditioned: true })]))
  assert.equal(slab.building.values['foundation.slab'].value, 100)
  assert.equal(slab.building.values['foundation.slab'].status, 'valid')
  const none = extract([floor('first', 'FIRST_FLOOR', [rect('h', 0, 0, 20, 10)])])
  assert.equal(none.building.values['foundation.slab'].value, null)
})

test('new overrides preserve explicit zero, false, Unknown and units across map revisions; restoration is non-destructive', () => {
  const scene = foundationScene(), job = createAuditJob()
  const map = extract(scene)
  job.building.averageWallHeight = answered({ kind: 'exact', value: 108, unit: 'in' })
  job.building.houseWidth = answered({ kind: 'exact', value: 0, unit: 'ft' })
  job.building.includesBasement = answered(false)
  job.building.orientation = { state: 'unknown', reason: 'Unconfirmed' }
  const result = resolveBuildingMeasurements(map, job)
  assert.equal(result.averageWallHeight.discrepancy.difference, 1)
  assert.equal(result.houseWidth.effective.value.value, 0)
  assert.equal(result.includesBasement.effective.value, false)
  assert.equal(result.includesBasement.discrepancy.severity, 'information')
  assert.equal(result.orientation.effective.state, 'unknown')
  scene[1].entities[0].width = 30
  const revised = extractMapMeasurements(layout(scene, 2))
  assert.equal(resolveBuildingMeasurements(revised, job).houseWidth.effective.value.value, 0)
  job.building.houseWidth = { state: 'unanswered' }
  assert.equal(resolveBuildingMeasurements(revised, job).houseWidth.effective.value.value, 30)
})

test('effective foundation totals validate internal consistency, not differences from the map', () => {
  const map = extract(foundationScene()), job = createAuditJob()
  const invalid = applyEdits(job, { '/building/foundation/basement': cell('60') }, () => 'unused', null, map)
  assert.ok(invalid.errors['/building/foundation/complete'])
  const valid = applyEdits(job, { '/building/foundation/basement': cell('60'), '/building/foundation/crawlspace': cell('15') },
    () => 'unused', null, map)
  assert.deepEqual(valid.errors, {})
  const f = effectiveFoundation(valid.job, map)
  assert.equal(checkPercentages([f.basement, f.crawlspace, f.slab, f.frame_floor, f.other], false).total, 100)
  assert.equal(valid.job.building.foundation.slab.state, 'unanswered', 'Automatic shares were duplicated into storage')
})

test('v2 migration preserves garage footprint meaning and initializes a separate unanswered upper-floor area', () => {
  const old = createAuditJob()
  old.schemaVersion = 2
  delete old.building.floorAboveGarageArea
  old.building.garageArea = answered({ kind: 'exact', value: 400, unit: 'sq_ft' })
  old.building.garagePresent = answered(true)
  old.building.foundation.complete = answered(true)
  const original = structuredClone(old), migrated = decodeAuditRecord(old)
  assert.equal(migrated.schemaVersion, AUDIT_SCHEMA_VERSION)
  assert.deepEqual(migrated.building.floorAboveGarageArea, { state: 'unanswered' })
  assert.deepEqual(migrated.building.garageArea, old.building.garageArea)
  assert.deepEqual(migrated.building.foundation.complete, old.building.foundation.complete)
  assert.deepEqual(old, original)
})

test('raw v2 IndexedDB records are not rewritten on read and migrate transactionally on save', async t => {
  const factory = new IDBFactory(), name = `audit-app-audit-records-test-refinement-${crypto.randomUUID()}`
  const repo = new IndexedDbAuditRepository({ indexedDB: factory, databaseName: name })
  t.after(() => repo.close())
  const old = await repo.create(createAuditJob())
  old.schemaVersion = 2; delete old.building.floorAboveGarageArea
  old.building.garageArea = answered({ kind: 'exact', value: 400, unit: 'sq_ft' })
  old.building.conditionedArea = answered({ kind: 'exact', value: 1245, unit: 'sq_ft' })
  const db = await new Promise((resolve, reject) => {
    const request = factory.open(name)
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
  })
  t.after(() => db.close())
  await new Promise((resolve, reject) => {
    const tx = db.transaction('jobs', 'readwrite'); tx.objectStore('jobs').put(old)
    tx.oncomplete = resolve; tx.onabort = () => reject(tx.error)
  })
  const loaded = await repo.get(old.id)
  const raw = await new Promise((resolve, reject) => {
    const request = db.transaction('jobs').objectStore('jobs').get(old.id)
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
  })
  assert.deepEqual(raw, old)
  assert.equal(loaded.building.floorAboveGarageArea.state, 'unanswered')
  const saved = await repo.save(loaded)
  assert.equal(saved.revision, old.revision + 1)
  assert.deepEqual(saved.building.garageArea, old.building.garageArea)
  assert.deepEqual(saved.building.conditionedArea, old.building.conditionedArea)
})

test('invalid/rotated geometry never supplies automatic dimensions or garage-floor values', () => {
  for (const changes of [{ rotation: 45 }, { width: 0 }, { width: -5 }]) {
    const bad = { ...rect('bad', 0, 0, 10, 10), ...changes }
    const map = extract([floor('first', 'FIRST_FLOOR', [bad])])
    assert.equal(map.building.values.houseWidth.status, 'review_required')
    assert.equal(resolveBuildingMeasurements(map, createAuditJob()).houseWidth.effective.state, 'unanswered')
  }
  const conflict = extract([floor('first', 'FIRST_FLOOR', [
    rect('conditioned', 0, 0, 20, 20), rect('garage', 0, 0, 10, 10, 'GARAGE', { unconditioned: true }),
  ]), floor('second', 'SECOND_FLOOR', [rect('upper', 0, 0, 20, 20)])])
  assert.equal(conflict.building.values.floorAboveGarageArea.status, 'review_required')
  assert.equal(conflict.building.values.houseWidth.status, 'review_required')
})

test('Building controls remove state dropdowns, keep observations, and use buttons/year picker without changing Job defaults', async () => {
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true, hmr: false, watch: null } })
  try {
    const { AuditFieldInput } = await server.ssrLoadModule('/src/audit-shell/fields/AuditFieldInput.tsx')
    const props = { access: { editable: true, sourceLabel: null, caption: null }, onChange() {}, onFocus() {}, onBlur() {}, onCustomMode() {} }
    for (const field of buildingFields) {
      const html = renderToStaticMarkup(createElement(AuditFieldInput, { ...props, field, cell: cellFrom(field.get(createAuditJob()), field) }))
      assert.doesNotMatch(html, /Enter a value|audit-field-observation/)
    }
    for (const id of ['/building/averageWallHeight', '/building/floorsAboveGrade', '/building/orientation', '/building/garageCapacity', '/building/includesBasement']) {
      const html = renderToStaticMarkup(createElement(AuditFieldInput, { ...props, field: fieldById(id), cell: cell('8') }))
      assert.doesNotMatch(html, /<select/)
      assert.match(html, /aria-pressed=/)
    }
    const year = renderToStaticMarkup(createElement(AuditFieldInput, { ...props, field: fieldById('/building/yearBuilt'), cell: cell('1765') }))
    assert.match(year, />1765<\/button>/); assert.doesNotMatch(year, /<input/)
    const unknown = renderToStaticMarkup(createElement(AuditFieldInput, { ...props, field: fieldById('/building/houseWidth'),
      cell: { state: 'unknown', input: '', reason: 'Not accessible' } }))
    assert.match(unknown, /Not accessible/)
  } finally { await server.close() }
})
