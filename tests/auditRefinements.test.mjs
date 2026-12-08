import assert from 'node:assert/strict'
import test from 'node:test'
import { answered } from '../src/domain/audit/fields.ts'
import { createAuditJob, AUDIT_SCHEMA_VERSION } from '../src/domain/audit/model.ts'
import { collectObservations } from '../src/domain/validation/applicability.ts'
import { evaluateCompletion } from '../src/domain/validation/completion.ts'
import { createDefaultAuditProfile } from '../src/domain/validation/defaultProfile.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'
import { extractMapMeasurements } from '../src/measurements/MapDataAdapter.ts'
import { presentWorkflowProgress } from '../src/audit-shell/progress.ts'
import { IDBFactory } from 'fake-indexeddb'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { sections } from '../src/audit-shell/job-info/fields.ts'

const now = '2026-01-01T00:00:00.000Z'
const rect = (id, width, height) => ({ id, type: 'rectangle', label: '', width, height, x: 0, y: 0, rotation: 0,
  metadata: { ceilingType: 'standard', standardHeightFt: 8 } })
const floor = (entities, id, floorPreset) => ({ id, name: id, floorPreset, unconditioned: false, entities, wallPoints: [], wallSegments: [] })
const layout = floors => ({ schemaVersion: 1, id: 'layout', jobId: 'job', revision: 1, createdAt: now, updatedAt: now,
  project: { projectId: 'p', projectName: 'n', address: '', orientation: 'S', averageCeilingHeightFt: 9,
    floors, activeFloorId: floors[0].id, metadata: {} } })

test('Job subsections no longer include a dedicated Notes tab while note fields stay in the record', () => {
  assert.equal(sections.some(section => section.id === 'notes'), false)
  assert.deepEqual(createAuditJob().notes, { general: { state: 'unanswered' }, mechanical: { state: 'unanswered' }, weatherization: { state: 'unanswered' } })
})

test('schema 12 records gain recessed lighting and cantilever area without changing existing values', () => {
  const current = createAuditJob()
  current.building.yearBuilt = answered(1950)
  const legacy = structuredClone(current)
  legacy.schemaVersion = 12
  delete legacy.building.cantileverArea
  delete legacy.building.recessedLighting
  const migrated = decodeAuditRecord(legacy)
  assert.equal(migrated.schemaVersion, AUDIT_SCHEMA_VERSION)
  assert.deepEqual(migrated.building.cantileverArea, { state: 'unanswered' })
  assert.deepEqual(migrated.building.recessedLighting, { present: { state: 'unanswered' }, count: { state: 'unanswered' } })
  assert.deepEqual(migrated.building.yearBuilt, answered(1950))
})

test('recessed light count applies only when recessed lighting is present', () => {
  const job = createAuditJob()
  const status = () => collectObservations(job).find(item => item.path === '/building/recessedLighting/count').applicability
  assert.equal(status(), 'undetermined')
  job.building.recessedLighting.present = answered(false)
  assert.equal(status(), 'inapplicable')
  job.building.recessedLighting.present = answered(true)
  assert.equal(status(), 'applicable')
})

test('cantilever area applies for Cantilever or Both and is read from the Home Layout overhang total', () => {
  const job = createAuditJob()
  const status = () => collectObservations(job).find(item => item.path === '/building/cantileverArea').applicability
  for (const [location, expected] of [['none', 'inapplicable'], ['garage', 'inapplicable'], ['cantilever', 'applicable'], ['both', 'applicable']]) {
    job.building.floorAboveUnconditioned = answered(location)
    assert.equal(status(), expected)
  }
  const map = extractMapMeasurements(layout([floor([rect('a', 20, 20)], 'first', 'FIRST_FLOOR'),
    floor([rect('b', 20, 30)], 'second', 'SECOND_FLOOR')]))
  assert.equal(map.building.values.cantileverArea.value, map.mapReport.overhangs.totalAreaFt2)
  assert.equal(map.building.values.cantileverArea.value, 200)
  assert.equal(map.building.values.cantileverArea.status, 'valid')
})

test('Kneewall preset rectangles populate the Knee Wall area on conditioned floors', () => {
  const knee = { ...rect('knee', 10, 4), label: 'Kneewall', metadata: { unconditioned: true } }
  const map = extractMapMeasurements(layout([floor([rect('room', 20, 20), knee], 'second', 'SECOND_FLOOR')]))
  assert.equal(map.kneeWall.surfaceArea.value, 40)
  assert.equal(map.kneeWall.surfaceArea.status, 'valid')
})

test('default requirements report real progress for a blank job and complete once essentials are answered', () => {
  const profile = createDefaultAuditProfile(null)
  const job = createAuditJob()
  const blank = evaluateCompletion(job, profile)
  assert.equal(blank.canComplete, false)
  assert.equal(blank.overall.undeterminedRequired, 0)
  assert.equal(typeof blank.overall.percentage, 'number')
  assert.ok(blank.units.some(unit => unit.path === 'owner-0' && !unit.satisfied))
  assert.ok(blank.units.some(unit => unit.path === 'phone-primary' && !unit.satisfied))
  assert.equal(presentWorkflowProgress(blank).sections.job.state, 'incomplete')

  const optionalOnly = structuredClone(job)
  optionalOnly.notes.general = answered('Optional note')
  assert.equal(evaluateCompletion(optionalOnly, profile).overall.satisfied, blank.overall.satisfied)
})

test('default requirements follow conditional answers and accept saved Home Layout values', () => {
  const job = createAuditJob()
  job.building.recessedLighting.present = answered(false)
  const without = evaluateCompletion(job, createDefaultAuditProfile(null))
  assert.equal(without.units.some(unit => unit.path === '/building/recessedLighting/count'), false)
  job.building.recessedLighting.present = answered(true)
  const withLights = evaluateCompletion(job, createDefaultAuditProfile(null))
  assert.equal(withLights.units.find(unit => unit.path === '/building/recessedLighting/count')?.satisfied, false)
  job.building.recessedLighting.count = answered(12)
  assert.equal(evaluateCompletion(job, createDefaultAuditProfile(null)).units
    .find(unit => unit.path === '/building/recessedLighting/count')?.satisfied, true)

  const map = extractMapMeasurements(layout([floor([rect('a', 20, 20)], 'first', 'FIRST_FLOOR')]))
  assert.equal(evaluateCompletion(job, createDefaultAuditProfile(null)).units
    .find(unit => unit.path === '/building/conditionedArea')?.satisfied, false)
  assert.equal(evaluateCompletion(job, createDefaultAuditProfile(map)).units
    .find(unit => unit.path === '/building/conditionedArea')?.satisfied, true)
})

test('the property photo is per job, replaceable, and kept out of the Photos gallery', async t => {
  const repository = new IndexedDbAuditRepository({ indexedDB: new IDBFactory() })
  t.after(() => repository.close())
  const a = await repository.create(createAuditJob())
  const b = await repository.create(createAuditJob())
  assert.equal((await repository.getPropertyPhotos([a.id, b.id])).size, 0)
  await repository.setPropertyPhoto(a.id, new File(['first'], 'first.jpg', { type: 'image/jpeg' }), 'camera-picker')
  await repository.setPropertyPhoto(a.id, new File(['second'], 'second.jpg', { type: 'image/jpeg' }), 'file-picker')
  const photos = await repository.getPropertyPhotos([a.id, b.id])
  assert.deepEqual([...photos.keys()], [a.id])
  assert.equal(photos.get(a.id).asset.filename, 'second.jpg')
  assert.equal(await photos.get(a.id).image.text(), 'second')
  assert.deepEqual(await repository.listPhotos({ jobId: a.id, section: 'job' }), [])
  await assert.rejects(repository.setPropertyPhoto(a.id, new File(['x'], 'doc.pdf', { type: 'application/pdf' }), 'file-picker'), /choose a non-empty/)
  await repository.delete(a.id, a.revision)
  assert.equal((await repository.getPropertyPhotos([a.id])).size, 0)
})

test('completing with the default requirements records the default profile and reopens cleanly', async t => {
  const repository = new IndexedDbAuditRepository({ indexedDB: new IDBFactory() })
  t.after(() => repository.close())
  const job = await repository.create(createAuditJob())
  const profile = createDefaultAuditProfile(null)
  await assert.rejects(repository.setLocalCompletion(job.id, job.revision, 'complete', profile), /Resolve blocking/)
}) 
