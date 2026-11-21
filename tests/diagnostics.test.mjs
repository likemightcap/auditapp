import assert from 'node:assert/strict'
import test from 'node:test'
import { blowerResult } from '../src/audit-shell/diagnostics/blowerMath.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { blowerTestSchema, createAuditJob, ductTestSchema, parseAuditJob, safetySchema, ventilationSchema } from '../src/domain/audit/model.ts'
import { safetyCategories } from '../src/domain/audit/safetyCatalog.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'
import { parseAuditRoute, routeTitle } from '../src/audit-shell/routes.ts'
import { IDBFactory } from 'fake-indexeddb'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { AtticSession } from '../src/audit-shell/envelope/AtticSession.ts'

const exact = (value, unit) => answered({ kind: 'exact', value, unit })

test('the original testing route is retained with the Diagnostics & Safety title', () => {
  assert.equal(routeTitle(parseAuditRoute('#/jobs/example/testing')), 'Diagnostics & Safety')
})

test('measured CFM50 requires 50 Pa and valid positive airflow; ACH50 requires compatible nonzero volume', () => {
  const record = blowerTestSchema.create()
  record.status = 'performed'
  record.pressure = exact(-50, 'pa')
  record.airflow = exact(1234.567, 'cfm')
  record.volume = exact(14321, 'cu_ft')
  assert.deepEqual(blowerResult(record), { cfm50: 1234.567, source: 'measured', ach50: 1234.567 / 14321 * 60 })
  record.volume = exact(0, 'cu_ft')
  assert.equal(blowerResult(record).ach50, null)
  record.pressure = exact(-45, 'pa')
  assert.equal(blowerResult(record), null)
  record.normalizedCfm50 = answered({ kind: 'estimate', value: 1400, unit: 'cfm' })
  assert.equal(blowerResult(record), null)
  record.normalizationReference = answered('External instrument result')
  assert.deepEqual(blowerResult(record), { cfm50: 1400, source: 'estimated', ach50: null })
  for (const status of ['deferred', 'not_performed', 'not_applicable', 'unable']) {
    record.status = status
    assert.equal(blowerResult(record), null)
  }
})

test('schema 7 migration preserves canonical IDs, comments, volume precision and existing ventilation airflow', () => {
  const original = createAuditJob()
  const concern = safetySchema.create()
  concern.observation = answered('mold_like')
  concern.notes = answered('Growth-like material near the sill; not confirmed.')
  const fan = ventilationSchema.create()
  fan.airflow = exact(56.125, 'cfm')
  original.testing.safety.push(concern)
  original.testing.ventilation.push(fan)
  original.building.conditionedVolume = exact(14282.123, 'cu_ft')
  const legacy = structuredClone(original)
  legacy.schemaVersion = 7
  for (const key of ['safetyReviews', 'smokeAlarm', 'coAlarm', 'radonMitigation', 'blowerTests', 'pressures', 'screening',
    'zoneAssessments', 'combustionAppliances', 'combustionTests', 'ductTests']) delete legacy.testing[key]
  delete legacy.testing.safety[0].details
  for (const key of ['category', 'location', 'operational', 'rated', 'termination', 'scheduleNotes', 'concernId'])
    delete legacy.testing.ventilation[0][key]
  assert.deepEqual(decodeAuditRecord(legacy), original)
})

test('catalog concern IDs are unique and canonical; duct readings are not merged', () => {
  const entries = safetyCategories.flatMap(category => [...category.concerns])
  assert.equal(safetyCategories.length, 8)
  assert.equal(entries.length, 43)
  assert.equal(new Set(entries.map(([id]) => id)).size, entries.length)
  const job = createAuditJob()
  job.testing.safety = entries.map(([id]) => ({ ...safetySchema.create(), observation: answered(id) }))
  const duct = ductTestSchema.create()
  duct.total = exact(112, 'cfm')
  duct.outside = exact(43, 'cfm')
  duct.pressure = exact(-25, 'pa')
  job.testing.ductTests.push(duct)
  assert.deepEqual(parseAuditJob(job), job)
})

test('autosave conflict recovery preserves unrelated remote changes and will not overwrite competing diagnostics', async t => {
  const repository = new IndexedDbAuditRepository({ indexedDB: new IDBFactory() })
  t.after(() => repository.close())
  const job = await repository.create(createAuditJob())
  const session = new AtticSession(job.id, repository, () => {})
  t.after(() => session.dispose())
  await session.load()
  session.edit(draft => { draft.testing.smokeAlarm = answered('Not inspected') })
  const remote = await repository.get(job.id)
  remote.envelope.ceilings.push((await import('../src/domain/audit/model.ts')).ceilingSchema.create())
  await repository.save(remote)
  await assert.rejects(session.flush(), /revision|changed/i)
  await session.retry()
  session.applyReviewed()
  await session.flush()
  const merged = await repository.get(job.id)
  assert.equal(merged.envelope.ceilings.length, 1)
  assert.equal(merged.testing.smokeAlarm.value, 'Not inspected')

  session.edit(draft => { draft.testing.smokeAlarm = answered('Missing') })
  merged.testing.coAlarm = answered('Present, operation not tested')
  await repository.save(merged)
  await assert.rejects(session.flush(), /revision|changed/i)
  await session.retry()
  assert.throws(() => session.applyReviewed(), /Diagnostics also changed/)
  assert.equal(session.getSnapshot().draft.testing.smokeAlarm.value, 'Missing')
  assert.equal((await repository.get(job.id)).testing.smokeAlarm.value, 'Not inspected')
})
