import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { createAuditJob, ceilingSchema, insulationSchema } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { calculateProjectMetrics } from '../src/utils/calculations.ts'
import { extractMapMeasurements, measureSelectedMapArea } from '../src/measurements/MapDataAdapter.ts'
import { readJobMeasurements, resolveArea, restoreLayoutValue, withConditionedAreaOverride } from '../src/measurements/MeasurementBridge.ts'
import { areaOverrideSchema, atticCategorySchema, createMeasurementSettings, decodeMeasurementSettings,
  getKneeWallSubtype, measurementSettingsSchema } from '../src/measurements/model.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { AUDIT_DATABASE_VERSION } from '../src/repositories/auditMigrations.ts'

const now = '2026-01-01T00:00:00.000Z'
const area = value => answered({ kind: 'exact', value, unit: 'sq_ft' })
const rect = (id, label, width = 10, height = 10, x = 0, y = 0, metadata = {}) => ({
  id, type: 'rectangle', label, width, height, x, y, rotation: 0,
  metadata: { ceilingType: 'standard', standardHeightFt: 8, ...metadata },
})
const floor = (entities, id = 'attic', floorPreset = 'ATTIC') => ({
  id, name: id, floorPreset, unconditioned: floorPreset === 'ATTIC',
  entities, wallPoints: [], wallSegments: [],
})
const project = floors => ({
  projectId: 'original-project', projectName: 'Untrusted display name', address: '',
  orientation: 'S', averageCeilingHeightFt: 9, floors, activeFloorId: floors[0]?.id ?? '', metadata: {},
})
const layout = floors => ({
  schemaVersion: 1, id: 'layout', jobId: 'job', revision: 1,
  createdAt: now, updatedAt: now, project: project(floors),
})
const extract = entities => extractMapMeasurements(layout([floor(entities)]))
const sample = () => [
  rect('flat-1', 'FLAT', 20, 30),
  rect('flat-2', 'FLAT', 20, 20, 40),
  rect('slope', 'SLOPE', 10, 25, 100),
  rect('vault', 'VAULT', 7, 25, 150),
  rect('storage', 'STORAGE SPACE', 10, 10, 2, 2),
]
function setup(t, factory = new IDBFactory(), name = `audit-app-audit-records-test-measurements-${crypto.randomUUID()}`) {
  const repo = new IndexedDbAuditRepository({ indexedDB: factory, databaseName: name })
  t.after(() => repo.close())
  return { repo, factory, name }
}

test('conditioned area reuses the authoritative function including wall precedence, exclusions and overlap', () => {
  const first = floor([rect('a', '', 20, 20), rect('b', '', 20, 20, 10),
    rect('excluded', '', 20, 20, 100, 0, { unconditioned: true })], 'first', 'FIRST_FLOOR')
  const wall = floor([rect('large-rect', '', 50, 50)], 'wall', 'SECOND_FLOOR')
  wall.wallPoints = [{ id: 'p1', x: 0, y: 0 }, { id: 'p2', x: 10, y: 0 },
    { id: 'p3', x: 10, y: 10 }, { id: 'p4', x: 0, y: 10 }]
  wall.wallSegments = wall.wallPoints.map((point, i, points) => ({
    id: `wall-${i}`, startPointId: point.id, endPointId: points[(i + 1) % points.length].id,
  }))
  const doc = layout([first, wall, floor(sample())])
  const before = structuredClone(doc)
  const measured = extractMapMeasurements(doc)
  assert.equal(measured.conditionedArea.value, calculateProjectMetrics(doc.project).conditionedAreaFt2)
  assert.equal(measured.conditionedArea.value, 700)
  assert.equal(measured.conditionedVolume.value, calculateProjectMetrics(doc.project).volumeFt3)
  assert.equal(measured.averageCeilingHeight.value, calculateProjectMetrics(doc.project).averageCeilingHeightFt)
  assert.deepEqual(doc, before)
})

test('canonical attic sample produces Flat 900, Slope 250, Vault 175 and keeps per-object provenance', () => {
  const result = extract(sample()), attic = result.attic
  assert.equal(attic.grossFlatArea.value, 1000)
  assert.equal(attic.storageArea.value, 100)
  assert.equal(attic.deductedStorageArea.value, 100)
  assert.equal(attic.netFlatArea.value, 900)
  assert.equal(attic.slopeArea.value, 250)
  assert.equal(attic.vaultArea.value, 175)
  assert.equal(attic.netFlatArea.status, 'valid')
  assert.equal(attic.objects.length, 5)
  assert.equal(attic.storageRelationships[0].status, 'contained')
  assert.deepEqual(attic.storageRelationships[0].flats, [{ floorId: 'attic', objectId: 'flat-1' }])
  assert.deepEqual(result.source, {
    jobId: 'job', layoutId: 'layout', layoutRevision: 1, layoutUpdatedAt: now,
    projectId: 'original-project', adapterVersion: 1, calculationMethod: 'home-layout-metrics-and-footprint-unions-v1',
  })
  for (const value of Object.values(attic).filter(value => value && 'unit' in value)) assert.equal(value.unit, 'sq_ft')
  assert.equal(result.conditionedVolume.unit, 'cu_ft')
  assert.equal(result.averageCeilingHeight.unit, 'ft')
})

  test('saved Kneewall presets are found on every floor without interpreting floor depth or ceiling height as vertical surface', () => {
    const first = rect('knee', 'Kneewall', 14, 2, 0, 0, { unconditioned: true, standardHeightFt: 8 })
    const other = rect('knee', ' Knee Wall ', 9, 1)
    const doc = layout([floor([first], 'first', 'FIRST_FLOOR'),
      floor([other], 'second', 'SECOND_FLOOR'), floor([rect('flat', 'FLAT')])])
    const before = structuredClone(doc)
    const map = extractMapMeasurements(doc)
    assert.deepEqual(map.kneeWall.objects.map(object => object.reference),
      [{ floorId: 'first', objectId: 'knee' }, { floorId: 'second', objectId: 'knee' }])
    assert.deepEqual(map.kneeWall.objects.map(object => object.subtype), ['UNCLASSIFIED', 'UNCLASSIFIED'])
    assert.deepEqual(map.kneeWall.objects.map(object => object.geometry), [first, other])
    assert.equal(map.kneeWall.surfaceArea.value, 0)
    assert.equal(map.kneeWall.surfaceArea.status, 'review_required')
    assert.equal(map.kneeWall.surfaceArea.unit, 'sq_ft')
    assert.equal(map.issues.filter(issue => issue.code === 'knee_wall_surface_unknown').length, 2)
    assert.equal(measureSelectedMapArea(doc, 'KNEE WALL', 'ALL').status, 'review_required')
    assert.equal(measureSelectedMapArea(doc, 'KNEE WALL', [{ floorId: 'second', objectId: 'knee' }]).value, 0)
    assert.deepEqual(doc, before)
    assert.equal(atticCategorySchema.parse('KNEE WALL'), 'KNEE WALL')
    assert.deepEqual(Object.keys(createMeasurementSettings().overrides), ['FLAT', 'SLOPE', 'VAULT', 'KNEE WALL'])
    const saved = { schemaVersion: 3, jobId: 'job', revision: 1, updatedAt: now, ...createMeasurementSettings() }
    assert.deepEqual(measurementSettingsSchema.parse(saved), saved)
    saved.assemblyLinks.push({ ceilingId: 'ceiling', category: 'KNEE WALL', layoutId: doc.id,
      layoutRevision: doc.revision, objects: [{ floorId: 'first', objectId: 'knee' }] })
    assert.deepEqual(measurementSettingsSchema.parse(saved), saved)
    assert.equal(getKneeWallSubtype({ ...first, type: 'line' }), null)
  })

test('measurement settings v1 decoder adds the missing Knee Wall override and envelope links without losing data', () => {
  const legacy = { schemaVersion: 1, jobId: 'job', revision: 7, updatedAt: now,
    overrides: { FLAT: area(60), SLOPE: { state: 'unknown', reason: 'Unmeasured' },
      VAULT: { state: 'unanswered' } },
    assemblyLinks: [{ ceilingId: 'ceiling', category: 'KNEE WALL', layoutId: 'layout', layoutRevision: 3,
      objects: [{ floorId: 'first', objectId: 'knee' }] }] }
  const original = structuredClone(legacy)
  const current = decodeMeasurementSettings(legacy)
  assert.equal(current.schemaVersion, 3)
  assert.equal(current.revision, 7)
  assert.equal(current.updatedAt, now)
  assert.deepEqual(current.overrides.FLAT, legacy.overrides.FLAT)
  assert.deepEqual(current.overrides.SLOPE, legacy.overrides.SLOPE)
  assert.deepEqual(current.overrides['KNEE WALL'], { state: 'unanswered' })
  assert.deepEqual(current.assemblyLinks, legacy.assemblyLinks)
  assert.deepEqual(current.envelopeLinks, [])
  assert.deepEqual(legacy, original)
  assert.deepEqual(decodeMeasurementSettings(current), current)
  current.overrides['KNEE WALL'] = area(40)
  assert.deepEqual(decodeMeasurementSettings(current).overrides['KNEE WALL'], area(40))
  assert.throws(() => measurementSettingsSchema.parse(legacy))
  assert.throws(() => decodeMeasurementSettings({ ...legacy, schemaVersion: 3 }))
  assert.throws(() => decodeMeasurementSettings({ ...legacy, overrides: { ...legacy.overrides, FLAT: area(-1) } }))
  assert.throws(() => decodeMeasurementSettings({ ...current, overrides: { ...current.overrides, 'KNEE WALL': area(-1) } }))
})

  test('explicit flat Knee Wall surfaces union per floor, while vertical height remains unavailable', () => {
    const doc = layout([floor([rect('a', 'Kneewall Flat'), rect('b', 'Knee Wall Flat', 10, 10, 5),
      rect('v', 'Kneewall Vertical', 10, 1, 25)], 'ground', 'FIRST_FLOOR'),
      floor([rect('a', 'Kneewall Flat', 5, 5)], 'upper', 'SECOND_FLOOR')])
    const map = extractMapMeasurements(doc)
    assert.equal(map.kneeWall.surfaceArea.value, 175)
    assert.equal(map.kneeWall.surfaceArea.status, 'review_required')
    assert.deepEqual(map.kneeWall.objects.map(object => object.subtype), ['FLAT', 'FLAT', 'VERTICAL', 'FLAT'])
    const refs = [{ floorId: 'ground', objectId: 'a' }, { floorId: 'ground', objectId: 'b' },
      { floorId: 'ground', objectId: 'a' }, { floorId: 'upper', objectId: 'a' }]
    const selected = measureSelectedMapArea(doc, 'KNEE WALL', refs)
    assert.equal(selected.value, 175)
    assert.equal(selected.status, 'valid')
    assert.equal(selected.objects.length, 3)
    assert.equal(measureSelectedMapArea(doc, 'KNEE WALL', [{ floorId: 'ground', objectId: 'v' }]).status, 'review_required')
    assert.equal(measureSelectedMapArea(doc, 'KNEE WALL', [{ floorId: 'upper', objectId: 'missing' }]).status, 'review_required')
  })

  test('selected attic rectangles union with contained Flat storage deduction and all-category shortcut', () => {
    const doc = layout([floor([rect('flat', 'FLAT', 20, 20), rect('overlap', 'FLAT', 20, 20, 10),
      rect('storage', 'STORAGE SPACE', 5, 5, 2, 2), rect('slope', 'SLOPE', 10, 10, 100)]),
      floor([rect('flat', 'FLAT', 10, 10)], 'attic-two')])
    assert.equal(measureSelectedMapArea(doc, 'FLAT', [{ floorId: 'attic', objectId: 'flat' }]).value, 375)
    assert.equal(measureSelectedMapArea(doc, 'FLAT', [{ floorId: 'attic', objectId: 'flat' },
      { floorId: 'attic', objectId: 'overlap' }, { floorId: 'attic-two', objectId: 'flat' }]).value, 675)
    assert.equal(measureSelectedMapArea(doc, 'FLAT', 'ALL').value, extractMapMeasurements(doc).attic.netFlatArea.value)
    assert.equal(measureSelectedMapArea(doc, 'SLOPE', 'ALL').value, 100)
    assert.equal(measureSelectedMapArea(doc, 'VAULT', 'ALL').status, 'valid')
    assert.equal(measureSelectedMapArea(doc, 'SLOPE', []).status, 'unanswered')
    assert.equal(measureSelectedMapArea(doc, 'FLAT', [{ floorId: 'attic', objectId: 'storage' }]).status, 'review_required')
  })

  test('Knee Wall on attic preset does not turn other attic categories into unclassified review', () => {
    const map = extract([rect('knee', 'Kneewall'), rect('flat', 'FLAT')])
    assert.equal(map.attic.objects.length, 1)
    assert.equal(map.attic.netFlatArea.status, 'valid')
    assert.equal(map.kneeWall.objects.length, 1)
    assert.equal(map.kneeWall.surfaceArea.status, 'review_required')
  })

  test('selected Flat area refuses speculative partial-storage deduction and reports missing or rotated references', () => {
    const partial = layout([floor([rect('flat', 'FLAT'), rect('storage', 'STORAGE SPACE', 10, 10, 5)])])
    const ref = [{ floorId: 'attic', objectId: 'flat' }]
    const measured = measureSelectedMapArea(partial, 'FLAT', ref)
    assert.equal(measured.value, 100)
    assert.equal(measured.status, 'review_required')
    assert.equal(measureSelectedMapArea(partial, 'FLAT', [{ floorId: 'other', objectId: 'flat' }]).status, 'review_required')
    const rotated = layout([floor([{ ...rect('flat', 'FLAT'), rotation: 30 }])])
    assert.equal(measureSelectedMapArea(rotated, 'FLAT', ref).status, 'review_required')
  })

  test('bridge exposes Knee Wall review and resolves floor-scoped assembly links without persisted area override', async () => {
    const job = createAuditJob(), ceiling = ceilingSchema.create()
    job.envelope.ceilings.push(ceiling)
    const doc = layout([floor([rect('knee', 'Kneewall')], 'first', 'FIRST_FLOOR')])
    const settings = createMeasurementSettings()
    settings.assemblyLinks = [{ ceilingId: ceiling.id, category: 'KNEE WALL', layoutId: doc.id,
      layoutRevision: doc.revision, objects: [{ floorId: 'first', objectId: 'knee' }] }]
    const result = await readJobMeasurements({ getMeasurementContext: async () => ({ job, layout: doc,
      settings: { ...settings, revision: 1 } }) }, job.id)
    assert.equal(result.assemblies[0].status, 'current')
    assert.equal(result.assemblies[0].objects[0].subtype, 'UNCLASSIFIED')
    assert.equal(result.kneeWall.surfaceArea.mapCalculated.status, 'review_required')
    assert.equal(result.kneeWall.surfaceArea.effective.state, 'unanswered')
    assert.deepEqual(result.settings.overrides, settings.overrides)
    settings.overrides['KNEE WALL'] = area(42)
    const manual = await readJobMeasurements({ getMeasurementContext: async () => ({ job, layout: doc,
      settings: { ...settings, revision: 2 } }) }, job.id)
    assert.equal(manual.kneeWall.surfaceArea.effective.value.value, 42)
    assert.equal(manual.kneeWall.surfaceArea.mapCalculated.status, 'review_required')
  })

for (const [label, key] of [['FLAT', 'grossFlatArea'], ['SLOPE', 'slopeArea'], ['VAULT', 'vaultArea']]) {
  test(`multiple ${label} objects use a union, never double-counting overlap`, () => {
    const result = extract([rect('one', label), rect('two', label, 10, 10, 5), rect('three', label, 5, 5, 30)])
    assert.equal(result.attic[key].value, 175)
    assert.equal(result.attic[key].status, 'valid')
    assert.equal(result.attic.objects.length, 3)
    assert.equal(result.attic.objects.reduce((sum, object) => sum + object.area.value, 0), 225)
  })
}

test('overlapping storage is deducted once and can be contained across adjacent Flat objects', () => {
  const result = extract([
    rect('flat-a', 'FLAT', 10, 20), rect('flat-b', 'FLAT', 10, 20, 10),
    rect('s1', 'STORAGE SPACE', 10, 10, 5), rect('s2', 'STORAGE SPACE', 10, 10, 8),
  ])
  assert.equal(result.attic.storageArea.value, 130)
  assert.equal(result.attic.deductedStorageArea.value, 130)
  assert.equal(result.attic.netFlatArea.value, 270)
  assert.ok(result.attic.storageRelationships.every(item => item.status === 'contained'))
})

test('storage outside Flat, on another floor or in an existing hole is not deducted', () => {
  const doc = layout([
    floor([rect('flat', 'FLAT'), rect('outside', 'STORAGE SPACE', 5, 5, 20)]),
    floor([rect('other-level', 'STORAGE SPACE')], 'attic-two'),
  ])
  const result = extractMapMeasurements(doc)
  assert.equal(result.attic.grossFlatArea.value, 100)
  assert.equal(result.attic.storageArea.value, 125)
  assert.equal(result.attic.deductedStorageArea.value, 0)
  assert.equal(result.attic.netFlatArea.value, 100)
  assert.ok(result.attic.storageRelationships.every(item => item.status === 'outside'))
  const hole = extract([rect('left', 'FLAT', 5, 20), rect('right', 'FLAT', 5, 20, 15),
    rect('bottom', 'FLAT', 10, 5, 5), rect('top', 'FLAT', 10, 5, 5, 15),
    rect('hole', 'STORAGE SPACE', 10, 10, 5, 5)])
  assert.equal(hole.attic.netFlatArea.value, 300)
  assert.equal(hole.attic.deductedStorageArea.value, 0)
})

test('partial storage overlap preserves measured intersection without guessing an allocation', () => {
  const result = extract([rect('flat', 'FLAT'), rect('partial', 'STORAGE SPACE', 10, 10, 5)])
  assert.equal(result.attic.grossFlatArea.value, 100)
  assert.equal(result.attic.storageArea.value, 100)
  assert.equal(result.attic.storageRelationships[0].overlapWithFlatArea, 50)
  assert.equal(result.attic.storageRelationships[0].status, 'ambiguous')
  assert.equal(result.attic.netFlatArea.status, 'review_required')
  assert.equal(resolveArea(result.attic.netFlatArea, restoreLayoutValue(), result.source).effective.state, 'unanswered')
  assert.equal(resolveArea(result.attic.netFlatArea, area(80), result.source).effective.value.value, 80)
})

test('excluded Flat objects are not counted and excluded Storage does not cause a second deduction', () => {
  const result = extract([rect('flat', 'FLAT'), rect('excluded-flat', 'FLAT', 10, 10, 20, 0, { unconditioned: true }),
    rect('storage', 'STORAGE SPACE', 5, 5, 0, 0, { unconditioned: true }),
    rect('already-outside', 'STORAGE SPACE', 5, 5, 20)])
  assert.equal(result.attic.grossFlatArea.value, 100)
  assert.equal(result.attic.deductedStorageArea.value, 25)
  assert.equal(result.attic.netFlatArea.value, 75)
  assert.equal(result.attic.objects.find(object => object.reference.objectId === 'excluded-flat').excludedFromMapAtticArea, true)
})

test('cross-category overlap, unclassified objects and rotation are explicit review issues', () => {
  const overlap = extract([rect('flat', 'FLAT'), rect('slope', 'SLOPE', 10, 10, 5)])
  assert.equal(overlap.attic.grossFlatArea.status, 'review_required')
  assert.equal(overlap.attic.slopeArea.status, 'review_required')
  assert.ok(overlap.issues.some(issue => issue.code === 'category_overlap'))
  const unknown = extract([rect('unknown', 'Custom attic area')])
  assert.equal(unknown.attic.objects[0].classification, 'UNCLASSIFIED')
  assert.equal(unknown.attic.netFlatArea.status, 'review_required')
  const rotated = extract([{ ...rect('rotated', 'FLAT'), rotation: 45 }])
  assert.equal(rotated.attic.grossFlatArea.status, 'review_required')
})

test('empty/no-attic layouts stay unanswered rather than fabricating a measured zero', () => {
  for (const doc of [layout([]), layout([floor([])]), layout([floor([rect('room', '')], 'first', 'FIRST_FLOOR')])]) {
    const result = extractMapMeasurements(doc)
    assert.equal(result.attic.netFlatArea.status, 'unanswered')
    assert.deepEqual(result.attic.objects, [])
    assert.equal(resolveArea(result.attic.netFlatArea, restoreLayoutValue(), result.source).effective.state, 'unanswered')
  }
})

test('zero/negative dimensions retain exact legacy calculation output but require review', () => {
  for (const width of [0, -5]) {
    const doc = layout([floor([rect('invalid', 'FLAT', width)], 'attic')])
    doc.project.floors[0].unconditioned = false
    const result = extractMapMeasurements(doc)
    assert.equal(result.conditionedArea.value, calculateProjectMetrics(doc.project).conditionedAreaFt2)
    assert.equal(result.conditionedArea.status, 'review_required')
    assert.equal(result.attic.grossFlatArea.status, 'review_required')
    assert.ok(result.issues.some(issue => issue.code === 'invalid_dimensions'))
  }
})

test('malformed/nonfinite geometry, unsafe cell coordinates, and unsaved revisions fail explicitly', () => {
  for (const width of [NaN, Infinity, '10']) assert.throws(() => extract([rect('invalid', 'FLAT', width)]), /finite number/)
  assert.throws(() => extract([rect('invalid', 'FLAT', 10, 10, 1e100)]), /numeric precision/)
  const doc = layout([floor(sample())])
  assert.throws(() => extractMapMeasurements({ ...doc, revision: 0 }), /saved layout revision/)
})

test('footprint extraction reuses map rounding and bumpout geometry without modifying the source', () => {
  const entity = rect('bumpout', 'FLAT', 10, 8, 0.3, 0.7, { shapeType: 'bumpout', bumpOutFlats: 5, hostEdge: 'top' })
  const doc = layout([floor([entity])]), result = extractMapMeasurements(doc)
  assert.equal(result.attic.grossFlatArea.value, calculateProjectMetrics(doc.project).activeFloor.rectangleAreaFt2)
  assert.deepEqual(result.attic.objects[0].geometry, entity)
})

test('overrides preserve zero and field states, never coerce blank text, and discrepancies are informational only', () => {
  const result = extract(sample())
  const resolved = resolveArea(result.attic.netFlatArea, area(925), result.source)
  assert.equal(resolved.mapCalculated.value, 900)
  assert.equal(resolved.effective.value.value, 925)
  assert.deepEqual(resolved.discrepancy, { severity: 'information', difference: 25, unit: 'sq_ft',
    message: 'Your entered area differs from the Home Layout calculation by 25 sq ft.' })
  assert.equal(resolveArea(result.attic.netFlatArea, area(0), result.source).effective.value.value, 0)
  assert.equal(resolveArea(result.attic.netFlatArea, area(900), result.source).discrepancy, null)
  for (const state of ['unknown', 'not_observed', 'not_applicable']) {
    assert.equal(resolveArea(result.attic.netFlatArea, { state, reason: 'Auditor selection' }, result.source).effective.state, state)
  }
  for (const value of ['', -1, false, NaN]) assert.throws(() => areaOverrideSchema.parse(area(value)))
  assert.throws(() => areaOverrideSchema.parse(answered({ kind: 'exact', value: 10, unit: 'sq_m' })))
  const range = answered({ kind: 'range', lower: 800, upper: 1000, unit: 'sq_ft' })
  assert.deepEqual(resolveArea(result.attic.netFlatArea, range, result.source).effective, range)
  assert.equal(resolveArea(result.attic.netFlatArea, range, result.source).discrepancy, null)
  assert.equal(resolveArea(result.attic.netFlatArea,
    answered({ kind: 'range', lower: 1000, upper: 1100, unit: 'sq_ft' }), result.source).discrepancy.difference, 100)
  assert.equal(resolveArea(result.attic.netFlatArea, restoreLayoutValue(), result.source).effective.value.value, 900)
  assert.equal(resolveArea(null, restoreLayoutValue(), null).effective.state, 'unanswered')
})

test('saved revisions update measurements without overwriting canonical building or attic overrides', async t => {
  const { repo, factory, name } = setup(t)
  let job = await repo.create(withConditionedAreaOverride(createAuditJob(), area(1500)))
  let doc = await repo.saveLayout(job.id, null, project([floor([rect('home', '', 30, 40)], 'first', 'FIRST_FLOOR'), floor(sample())]))
  const settings = createMeasurementSettings()
  settings.overrides.FLAT = area(925)
  await repo.saveMeasurementSettings(job.id, null, settings)
  doc.project.floors[0].entities[0].width = 40
  doc.project.floors[1].entities[0].height = 40
  doc = await repo.saveLayout(job.id, doc, doc.project)
  const reopened = setup(t, factory, name).repo
  const current = await readJobMeasurements(reopened, job.id)
  assert.equal(current.map.source.layoutRevision, doc.revision)
  assert.equal(current.conditionedArea.mapCalculated.value, 1600)
  assert.equal(current.conditionedArea.effective.value.value, 1500)
  assert.equal(current.attic.FLAT.mapCalculated.value, 1100)
  assert.equal(current.attic.FLAT.effective.value.value, 925)
  job = await repo.get(job.id)
  await repo.save(withConditionedAreaOverride(job, restoreLayoutValue()))
  settings.overrides.FLAT = restoreLayoutValue()
  await repo.saveMeasurementSettings(job.id, current.settingsRevision, settings)
  const automatic = await readJobMeasurements(repo, job.id)
  assert.equal(automatic.conditionedArea.effective.value.value, 1600)
  assert.equal(automatic.attic.FLAT.effective.value.value, 1100)
  assert.equal((await repo.get(job.id)).building.conditionedArea.state, 'unanswered')
})

test('jobs are isolated, measurement settings use revision conflicts and audit fields are unchanged', async t => {
  const { repo } = setup(t)
  const a = await repo.create(createAuditJob()), b = await repo.create(createAuditJob())
  await repo.saveLayout(a.id, null, project([floor(sample())]))
  const before = await repo.get(a.id), settings = createMeasurementSettings()
  settings.overrides.FLAT = area(800)
  const first = await repo.saveMeasurementSettings(a.id, null, settings)
  assert.deepEqual(await repo.get(a.id), before)
  assert.equal((await readJobMeasurements(repo, b.id)).map, null)
  assert.equal((await readJobMeasurements(repo, b.id)).attic.FLAT.effective.state, 'unanswered')
  const attempts = await Promise.allSettled([
    repo.saveMeasurementSettings(a.id, first.revision, settings),
    repo.saveMeasurementSettings(a.id, first.revision, settings),
  ])
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(attempts.find(result => result.status === 'rejected').reason.code, 'conflict')
  await assert.rejects(repo.saveMeasurementSettings(a.id, null, settings), { code: 'conflict' })
  await assert.rejects(readJobMeasurements(repo, 'missing'), { code: 'not_found' })
})

test('failed override transactions retain persisted values and permit explicit retry', async t => {
  const { repo } = setup(t), job = await repo.create(createAuditJob())
  const settings = createMeasurementSettings()
  settings.overrides.VAULT = area(0)
  const put = IDBObjectStore.prototype.put
  const mock = t.mock.method(IDBObjectStore.prototype, 'put', function (...args) {
    if (this.name === 'measurementSettings') throw new DOMException('Full', 'QuotaExceededError')
    return put.apply(this, args)
  })
  await assert.rejects(repo.saveMeasurementSettings(job.id, null, settings), { code: 'quota_exceeded' })
  assert.equal((await repo.getMeasurementContext(job.id)).settings, null)
  mock.mock.restore()
  const saved = await repo.saveMeasurementSettings(job.id, null, settings)
  assert.equal(saved.overrides.VAULT.value.value, 0)
  const invalid = structuredClone(settings)
  invalid.overrides.FLAT = area(-1)
  await assert.rejects(repo.saveMeasurementSettings(job.id, saved.revision, invalid), { code: 'invalid_data' })
  assert.deepEqual((await repo.getMeasurementContext(job.id)).settings, saved)
})

test('multiple insulation assemblies reference the same Flat geometry without conflating observations', async t => {
  const { repo } = setup(t), draft = createAuditJob()
  const one = ceilingSchema.create(), two = ceilingSchema.create()
  const insulation = insulationSchema.create()
  insulation.thickness = answered({ kind: 'exact', value: 6, unit: 'in' })
  insulation.rValue = answered({ kind: 'exact', value: 19, unit: 'r_value' })
  one.insulation = [insulation]
  two.insulation = [insulationSchema.create()]
  two.insulation[0].rValue = answered({ kind: 'exact', value: 38, unit: 'r_value' })
  one.area = area(300); two.area = area(600)
  draft.envelope.ceilings.push(one, two)
  const job = await repo.create(draft)
  let doc = await repo.saveLayout(job.id, null, project([floor(sample())]))
  const settings = createMeasurementSettings()
  settings.assemblyLinks = [one, two].map(assembly => ({
    ceilingId: assembly.id, category: 'FLAT', layoutId: doc.id, layoutRevision: doc.revision,
    objects: [{ floorId: 'attic', objectId: 'flat-1' }],
  }))
  await repo.saveMeasurementSettings(job.id, null, settings)
  let result = await readJobMeasurements(repo, job.id)
  assert.equal(result.assemblies.length, 2)
  assert.deepEqual(result.assemblies.map(item => item.assembly.insulation[0].rValue.value.value), [19, 38])
  assert.ok(result.assemblies.every(item => item.status === 'current'))
  assert.deepEqual(result.assemblies.map(item => item.assembly.area.value.value), [300, 600])
  doc = await repo.saveLayout(job.id, doc, doc.project)
  result = await readJobMeasurements(repo, job.id)
  assert.ok(result.assemblies.every(item => item.status === 'layout_changed'))
  doc.project.floors[0].entities = doc.project.floors[0].entities.filter(entity => entity.id !== 'flat-1')
  await repo.saveLayout(job.id, doc, doc.project)
  result = await readJobMeasurements(repo, job.id)
  assert.ok(result.assemblies.every(item => item.status === 'reference_missing_or_changed'))
  assert.deepEqual((await repo.get(job.id)).envelope.ceilings, [one, two])
  settings.overrides.FLAT = area(999)
  await repo.saveMeasurementSettings(job.id, result.settingsRevision, settings)
  assert.equal((await readJobMeasurements(repo, job.id)).attic.FLAT.effective.value.value, 999)
  const wrongJob = await repo.create(createAuditJob())
  await assert.rejects(repo.saveMeasurementSettings(wrongJob.id, null, settings), { code: 'invalid_data' })
})

test('fully deducted Flat is a valid zero, and floor-scoped IDs prevent accidental cross-floor unions', () => {
  const zero = extract([rect('flat', 'FLAT'), rect('storage', 'STORAGE SPACE')])
  assert.equal(zero.attic.netFlatArea.status, 'valid')
  assert.equal(resolveArea(zero.attic.netFlatArea, restoreLayoutValue(), zero.source).effective.value.value, 0)
  const result = extractMapMeasurements(layout([
    floor([rect('same-id', 'FLAT')], 'attic-one'),
    floor([rect('same-id', 'FLAT')], 'attic-two'),
  ]))
  assert.equal(result.attic.grossFlatArea.value, 200)
  assert.deepEqual(result.attic.grossFlatArea.objects, [
    { floorId: 'attic-one', objectId: 'same-id' }, { floorId: 'attic-two', objectId: 'same-id' },
  ])
})

test('database v2 -> v3 migration preserves saved jobs/layouts, and deletion removes settings atomically', async t => {
  const factory = new IDBFactory(), name = 'audit-app-audit-records-test-measurement-migration'
  const job = createAuditJob(), doc = { ...layout([floor(sample())]), jobId: job.id }
  job.layoutReference = { state: 'associated', snapshotId: doc.id, originalProjectId: doc.project.projectId }
  const legacy = await new Promise((resolve, reject) => {
    const request = factory.open(name, 2)
    request.onupgradeneeded = () => {
      const jobs = request.result.createObjectStore('jobs', { keyPath: 'id' })
      jobs.createIndex('updatedAt', 'updatedAt'); jobs.createIndex('status', 'status')
      const layouts = request.result.createObjectStore('layouts', { keyPath: 'id' })
      layouts.createIndex('jobId', 'jobId', { unique: true })
      jobs.put(job); layouts.put(doc)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  legacy.close()
  const { repo } = setup(t, factory, name)
  assert.deepEqual(await repo.get(job.id), job)
  assert.deepEqual(await repo.getLayout(job.id), doc)
  assert.equal((await repo.getMeasurementContext(job.id)).settings, null)
  await repo.saveMeasurementSettings(job.id, null, createMeasurementSettings())
  const remove = IDBObjectStore.prototype.delete
  const mock = t.mock.method(IDBObjectStore.prototype, 'delete', function (...args) {
    if (this.name === 'measurementSettings') throw new DOMException('Failed deletion', 'UnknownError')
    return remove.apply(this, args)
  })
  await assert.rejects(repo.delete(job.id, job.revision), { code: 'storage_failure' })
  assert.deepEqual(await repo.get(job.id), job)
  assert.deepEqual(await repo.getLayout(job.id), doc)
  mock.mock.restore()
  await repo.delete(job.id, job.revision)
  const raw = await new Promise((resolve, reject) => {
    const request = factory.open(name, AUDIT_DATABASE_VERSION)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  t.after(() => raw.close())
  const count = await new Promise((resolve, reject) => {
    const request = raw.transaction('measurementSettings').objectStore('measurementSettings').count()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  assert.equal(count, 0)
})
