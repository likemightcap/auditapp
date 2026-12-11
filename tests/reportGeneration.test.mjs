import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { IDBFactory } from 'fake-indexeddb'
import { answered } from '../src/domain/audit/fields.ts'
import { createAuditJob, blowerTestSchema, hvacSchema, safetySchema } from '../src/domain/audit/model.ts'
import { normalizeReport, reportCoverage } from '../src/audit-shell/review/reportData.ts'
import { buildContext } from '../src/audit-shell/review/report/metrics.ts'
import { renderReport } from '../src/audit-shell/review/reportPdf.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'

const flatten = group => [...group.lines, ...group.children.flatMap(flatten)]
const generatedAt = '2026-11-23T12:00:00.000Z'
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64'))

test('report registry classifies every canonical root and normalizes entered data without unsafe metadata', () => {
  const job = createAuditJob()
  const roots = reportCoverage.flatMap(([, keys]) => keys)
  assert.equal(new Set(roots).size, roots.length)
  assert.deepEqual(Object.keys(job).filter(key => !roots.includes(key)).sort(),
    ['createdAt', 'id', 'integrations', 'layoutReference', 'review', 'revision', 'schemaVersion', 'status', 'updatedAt'])
  assert.deepEqual(normalizeReport(job).groups, [])
  job.household.occupants = answered(0)
  job.household.hoa = answered(false)
  job.building.yearBuilt = { state: 'unknown', reason: 'No records' }
  job.notes.general = answered('First line\nSecond line')
  const system = hvacSchema.create()
  system.category = answered('heating_only')
  system.heating.inputCapacity = answered({ kind: 'range', lower: 40_000, upper: 60_000, unit: 'btu_per_hour' })
  system.cooling.capacity = answered({ kind: 'exact', value: 2, unit: 'tons' })
  job.hvacSystems.push(system)
  const test = blowerTestSchema.create()
  test.status = 'deferred'
  job.testing.blowerTests.push(test)
  const concern = safetySchema.create()
  concern.observation = answered('other')
  concern.present = answered(false)
  concern.notes = answered('Inactive concern must not appear')
  job.testing.safety.push(concern)
  const data = normalizeReport(job)
  const rows = data.groups.flatMap(flatten)
  assert.ok(rows.some(row => row.label === 'Occupants' && row.text === '0'))
  assert.ok(rows.some(row => row.label === 'Homeowners association' && row.text === 'No'))
  assert.ok(rows.some(row => row.text === 'Unknown — No records'))
  assert.ok(rows.some(row => row.text === '40,000–60,000 Btu/h'))
  assert.ok(rows.some(row => row.text === 'Deferred'))
  assert.equal(rows.filter(row => row.text === 'First line\nSecond line').length, 1)
  assert.ok(rows.every(row => !row.path.includes('/cooling/') && !row.text.includes('Inactive concern') && !row.text.includes(system.id)))
})

test('PDF is a landscape Letter dashboard that grows for long text and batches floorplans', async () => {
  const job = createAuditJob()
  job.property.addressLine1 = answered('42 Café Street')
  job.notes.general = answered(`${'Long technical note with 72 °F and 1,400 sq ft.\n'.repeat(160)}${'x'.repeat(1200)}`)
  const image = { label: 'First floor', bytes: png, format: 'png' }
  const file = await PDFDocument.load(await renderReport(normalizeReport(job), {
    generatedAt, context: buildContext(job, null, new Date(generatedAt)), floors: [image, { ...image, label: 'Upper floor' }, { ...image, label: 'Basement' }], photos: [image],
  }))
  const sizes = file.getPages().map(page => page.getSize())
  assert.ok(sizes.length > 7)
  assert.ok(sizes.every(size => size.width === 792 && size.height === 612))
  await assert.rejects(renderReport(normalizeReport(job), { generatedAt, context: buildContext(job, null, new Date(generatedAt)), photos: [{ ...image, bytes: new Uint8Array(1) }] }), /Cannot embed/)
})

test('report source is job-scoped and acknowledgement records and invalidates manual completion', async t => {
  const repo = new IndexedDbAuditRepository({ indexedDB: new IDBFactory() })
  t.after(() => repo.close())
  let job = await repo.create(createAuditJob())
  const other = await repo.create(createAuditJob())
  await repo.importPhotos({ jobId: job.id, section: 'building' }, [new File([png], 'house.png', { type: 'image/png' })], 'file-picker')
  assert.equal((await repo.getReportSource(other.id)).photos.length, 0)
  assert.equal((await repo.getReportSource(job.id)).photos.length, 1)
  await assert.rejects(repo.setLocalCompletion(job.id, job.revision, 'complete', null), { code: 'invalid_data' })
  job = await repo.setLocalCompletion(job.id, job.revision, 'complete', null, true)
  assert.deepEqual(job.review.localCompletion, { at: job.updatedAt, basis: 'manual' })
  job.household.occupants = answered(-1)
  job = await repo.save(job)
  assert.equal(job.status, 'in_progress')
  assert.equal(job.review.localCompletion, null)
  await assert.rejects(repo.setLocalCompletion(job.id, job.revision, 'complete', null, true), { code: 'invalid_data' })
})
