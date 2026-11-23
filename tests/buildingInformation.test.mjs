import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { AUDIT_SCHEMA_VERSION, createAuditJob } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { collectObservations } from '../src/domain/validation/applicability.ts'
import { validateAudit } from '../src/domain/validation/validateAudit.ts'
import { decodeAuditRecord, AUDIT_DATABASE_VERSION } from '../src/repositories/auditMigrations.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { applyEdits, cellFrom, fieldById, jobFieldPresentation } from '../src/audit-shell/job-info/fields.ts'
import { JobSession } from '../src/audit-shell/job-info/JobSession.ts'
import { buildingFields, buildingSections, sharedHouseholdIds } from '../src/audit-shell/building/fields.ts'
import { convertPitchUnit, enterText } from '../src/audit-shell/fields/fieldInput.ts'
import { parseLayoutReturn, returnHref } from '../src/layout/navigation.ts'
import { readJobMeasurements } from '../src/measurements/MeasurementBridge.ts'
import { extractMapMeasurements } from '../src/measurements/MapDataAdapter.ts'

const cell = input => ({ state: 'answered', input, reason: '' })
const blank = { state: 'unanswered', input: '', reason: '' }
const area = value => answered({ kind: 'exact', value, unit: 'sq_ft' })
const initialProject = (width = 30) => ({
  projectId: 'building-project', projectName: 'Synthetic Building', address: '', orientation: 'S',
  averageCeilingHeightFt: 8, activeFloorId: 'first', metadata: {},
  floors: [{ id: 'first', name: '1ST FLOOR', floorPreset: 'FIRST_FLOOR', unconditioned: false,
    entities: [{ id: 'house', type: 'rectangle', x: 0, y: 0, width, height: 40, rotation: 0, label: '',
      metadata: { ceilingType: 'standard', standardHeightFt: 8 } }], wallPoints: [], wallSegments: [] }],
})
async function setup(t, job = createAuditJob(), resolver) {
  const factory = new IDBFactory(), name = `audit-app-audit-records-test-building-${crypto.randomUUID()}`
  const repository = new IndexedDbAuditRepository({ indexedDB: factory, databaseName: name })
  const saved = await repository.create(job)
  const session = new JobSession(job.id, repository, () => {}, () => {}, resolver)
  await session.load()
  t.after(() => { session.pause(); repository.close() })
  return { repository, session, job: saved, factory, name }
}
let server, BuildingInformation, ConditionedArea, AuditFieldInput
test.before(async () => {
  server = await createServer({ configFile: false, plugins: [react()],
    server: { middlewareMode: true, hmr: false, watch: null } })
  ;({ BuildingInformation } = await server.ssrLoadModule('/src/audit-shell/building/BuildingInformation.tsx'))
  ;({ ConditionedArea } = await server.ssrLoadModule('/src/audit-shell/building/ConditionedArea.tsx'))
  ;({ AuditFieldInput } = await server.ssrLoadModule('/src/audit-shell/fields/AuditFieldInput.tsx'))
})
test.after(async () => { await server?.close() })
const render = (session, repository) => renderToStaticMarkup(createElement(BuildingInformation, {
  session, repository, snapshot: session.getSnapshot(),
}))
function managed(job) {
  return { version: 1, jobId: job.id, revision: job.revision, mode: 'simulation',
    fields: ['/building/conditionedArea', '/building/yearBuilt', '/household/occupants'].map(fieldKey => ({
      fieldKey, source: 'servicetitan', authoritative: true, editability: 'read_only',
      externalRecord: null, lastSyncedAt: null, lastChangedByUserId: null, syncStatus: 'not_connected',
    })) }
}

test('four Building subsections reuse icon tabs, canonical fields and separate previous/next actions', async t => {
  const { session, repository } = await setup(t)
  assert.deepEqual(buildingSections.map(section => section.id), ['general', 'configuration', 'foundation', 'systems'])
  assert.equal(new Set(buildingFields.map(field => field.id)).size, buildingFields.length)
  for (const section of buildingSections) {
    session.selectBuildingSection(section.id)
    const html = render(session, repository)
    assert.equal((html.match(/role="tab"/g) ?? []).length, 4)
    assert.equal((html.match(/aria-selected="true"/g) ?? []).length, 1)
    assert.match(html, /Building information subsections/)
    assert.match(html, /Building information subsections: previous and next/)
    assert.match(html, /Previous subsection/); assert.match(html, /Next subsection/)
    assert.doesNotMatch(html, /audit-subsection-step/)
  }
})

test('Building systems no longer renders fuel-leak field in this module', () => {
  assert.equal(buildingFields.some((field) => field.id === '/building/cooking/suspectedFuelLeak'), false)
  const job = createAuditJob()
  job.building.cooking.suspectedFuelLeak = answered(true)
  const result = applyEdits(job, { '/building/cooking/fuel': cell('natural_gas') }, () => 'unused').job
  assert.equal(result.building.cooking.suspectedFuelLeak.value, true)
})

test('every Building field binds to the canonical record with explicit units and manual provenance', () => {
  for (const field of buildingFields) {
    const input = /[Yy]ear/.test(field.id) || field.id.endsWith('yearBuilt') ? '1980' : field.kind === 'number' ? '2' :
      field.kind === 'boolean' ? 'false' : field.kind === 'option' ? field.options[0].code : 'Other foundation'
    const base = createAuditJob(), before = structuredClone(base)
    const result = applyEdits(base, { [field.id]: cell(input) }, () => 'unused')
    assert.deepEqual(result.errors, {}, field.id)
    const value = field.get(result.job)
    assert.equal(value.state, 'answered', field.id)
    assert.equal(value.provenance.source, 'manual')
    if (field.measurementUnit) {
      assert.equal(value.value.unit, field.measurementUnit)
      assert.equal(value.value.value, 2)
    }
    assert.deepEqual(base, before)
    assert.deepEqual(result.job.layoutReference, base.layoutReference)
    assert.deepEqual(result.job.envelope, base.envelope)
  }
})

test('wall-height/floor presets permit Other/Exact without duplicating values; legacy inches and ranges remain explicit', () => {
  const job = createAuditJob()
  job.building.averageWallHeight = answered({ kind: 'estimate', value: 108, unit: 'in' })
  const field = fieldById('/building/averageWallHeight')
  const converted = cellFrom(field.get(job), field)
  assert.equal(converted.input, '9'); assert.equal(converted.unit, 'ft'); assert.equal(converted.measurementKind, 'estimate')
  const html = renderToStaticMarkup(createElement(AuditFieldInput, {
    field, cell: converted, access: { editable: true, sourceLabel: null, caption: null },
    onChange() {}, onFocus() {}, onBlur() {}, onCustomMode() {},
  }))
  assert.match(html, /Other \/ Exact/); assert.match(html, /Not observed/); assert.match(html, /Not applicable/)
  const updated = applyEdits(job, { [field.id]: enterText(converted, '9.25'), '/building/floorsAboveGrade': cell('2.5') }, () => 'unused')
  assert.deepEqual(updated.errors, {})
  assert.equal(updated.job.building.averageWallHeight.value.value, 9.25)
  assert.equal(updated.job.building.averageWallHeight.value.unit, 'ft')
  assert.equal(updated.job.building.floorsAboveGrade.value, 2.5)
  job.building.houseWidth = answered({ kind: 'range', lower: 20, upper: 30, unit: 'ft' })
  assert.equal(cellFrom(job.building.houseWidth, fieldById('/building/houseWidth')).input, '20 to 30')
  assert.deepEqual(applyEdits(job, { '/building/yearBuilt': cell('1980') }, () => 'unused').job.building.houseWidth, job.building.houseWidth)
})

test('solar pitch units are preserved or explicitly converted, never relabeled', () => {
  const rise = { ...cell('12'), unit: 'rise_per_12' }
  const degrees = convertPitchUnit(rise, 'degrees')
  assert.equal(degrees.input, '45')
  assert.equal(convertPitchUnit(degrees, 'rise_per_12').input, '12')
  assert.equal(convertPitchUnit({ ...cell('90'), unit: 'degrees' }, 'rise_per_12').inputIssue, 'unit_conversion')
  assert.equal(convertPitchUnit({ ...blank, unit: 'degrees' }, 'rise_per_12').state, 'unanswered')
  const result = applyEdits(createAuditJob(), { '/building/solar/pitch': degrees }, () => 'unused')
  assert.equal(result.job.building.solar.pitch.value.unit, 'degrees')
  assert.equal(result.job.building.solar.pitch.value.value, 45)
})

test('shared household values use the same session and persist across both modules, reload and jobs', async t => {
  const { repository, session, job, factory, name } = await setup(t)
  const other = await repository.create(createAuditJob())
  for (const id of sharedHouseholdIds) session.edit(id, cell(id.endsWith('bathrooms') ? '1.5' : '3'))
  session.selectBuildingSection('general')
  await session.save()
  session.selectSection('household')
  assert.equal(session.cell('/household/occupants').input, '3')
  session.edit('/household/occupants', cell('4'))
  await session.save()
  session.selectBuildingSection('general')
  assert.equal(session.cell('/household/occupants').input, '4')
  const reopened = new IndexedDbAuditRepository({ indexedDB: factory, databaseName: name })
  t.after(() => reopened.close())
  assert.equal((await reopened.get(job.id)).household.occupants.value, 4)
  assert.equal((await reopened.get(other.id)).household.occupants.state, 'unanswered')
  assert.equal('occupants' in (await reopened.get(job.id)).building, false)
})

test('pool, solar, shared-wall, and independent garage gates preserve temporarily hidden observations', async t => {
  const { session, repository, job } = await setup(t)
  for (const [id, input] of Object.entries({
    '/building/homeType': 'attached', '/building/sharedWalls/left': '50',
    '/building/garagePresent': 'true', '/building/garageCapacity': '2', '/building/garageArea': '500',
    '/building/floorAboveUnconditioned': 'none', '/building/pool/present': 'true', '/building/pool/heated': 'true',
    '/building/pool/fuel': 'natural_gas', '/building/solar/present': 'true', '/building/solar/size': '5',
  })) session.edit(id, cell(input))
  await session.save()
  assert.deepEqual(session.getSnapshot().errors, {})
  const before = await repository.get(job.id)
  for (const [id, input] of Object.entries({
    '/building/homeType': 'detached', '/building/garagePresent': 'false',
    '/building/pool/present': 'false', '/building/solar/present': 'false',
  })) session.edit(id, cell(input))
  const applicability = new Map(collectObservations(session.preview().job).map(item => [item.path, item.applicability]))
  for (const id of ['/building/sharedWalls/left', '/building/garageCapacity', '/building/garageArea',
    '/building/pool/heated', '/building/pool/fuel', '/building/solar/size']) assert.equal(applicability.get(id), 'inapplicable', id)
  await session.save()
  const after = await repository.get(job.id)
  for (const [path, a, b] of [
    ['sharedWalls', after.building.sharedWalls, before.building.sharedWalls],
    ['garageArea', after.building.garageArea, before.building.garageArea],
    ['solarSize', after.building.solar.size, before.building.solar.size],
    ['poolFuel', after.building.pool.fuel, before.building.pool.fuel],
  ]) assert.deepEqual(a, b, path)
  session.edit('/building/garagePresent', cell('true'))
  assert.equal(session.preview().job.building.garageArea.value.value, 500)
})

test('foundation distribution requires explicit known shares totaling 100 only when marked complete', () => {
  const base = createAuditJob()
  const partial = applyEdits(base, { '/building/foundation/basement': cell('60') }, () => 'unused')
  assert.deepEqual(partial.errors, {})
  assert.equal(partial.job.building.foundation.slab.state, 'unanswered')
  assert.ok(applyEdits(partial.job, { '/building/foundation/complete': cell('true') }, () => 'unused').errors['/building/foundation/complete'])
  const changes = Object.fromEntries(['crawlspace', 'slab', 'frame_floor', 'other'].map(key => [`/building/foundation/${key}`, cell(key === 'slab' ? '40' : '0')]))
  changes['/building/foundation/complete'] = cell('true')
  const complete = applyEdits(partial.job, changes, () => 'unused')
  assert.deepEqual(complete.errors, {})
  assert.ok(applyEdits(complete.job, { '/building/foundation/slab': cell('41') }, () => 'unused').errors['/building/foundation/complete'])
  assert.ok(applyEdits(base, { '/building/foundation/slab': cell('101') }, () => 'unused').errors['/building/foundation/slab'])
})

test('Building validation rejects future/fractional years, negative measurements, percentages and solar bounds without required guesses', () => {
  for (const [id, input] of [
    ['/building/yearBuilt', String(new Date().getFullYear() + 1)], ['/building/yearBuilt', '1950.5'],
    ['/building/houseWidth', '-1'], ['/building/floorsAboveGrade', '-1'], ['/building/sharedWalls/front', '101'],
    ['/building/solar/panelCount', '1.5'], ['/building/solar/size', '-1'], ['/building/solar/pitch', '91'],
  ]) {
    const job = createAuditJob()
    job.building.homeType = answered('attached'); job.building.solar.present = answered(true)
    assert.ok(applyEdits(job, { [id]: cell(input) }, () => 'unused').errors[id], id)
  }
  for (const state of ['unanswered', 'unknown', 'not_observed', 'not_applicable']) {
    assert.deepEqual(applyEdits(createAuditJob(), { '/building/yearBuilt': { state, input: '', reason: 'Unconfirmed' } }, () => 'unused').errors, {})
  }
  assert.deepEqual(applyEdits(createAuditJob(), { '/building/houseWidth': cell('0') }, () => 'unused').errors, {})
  assert.ok(applyEdits(createAuditJob(), { '/building/houseWidth': cell('Infinity') }, () => 'unused').errors['/building/houseWidth'])
})

test('saved layout supplies area; intentional overrides survive geometry revisions and Use Layout Value clears only the override', async t => {
  const { repository, session, job } = await setup(t)
  let doc = await repository.saveLayout(job.id, null, initialProject())
  await session.load()
  const baseline = await readJobMeasurements(repository, job.id)
  assert.equal(baseline.conditionedArea.effective.value.value, 1200)
  assert.equal((await repository.get(job.id)).building.conditionedArea.state, 'unanswered')
  session.edit('/building/conditionedArea', cell('1245'))
  await session.save()
  doc = await repository.saveLayout(job.id, doc, initialProject(40))
  const overridden = await readJobMeasurements(repository, job.id)
  assert.equal(overridden.map.source.layoutRevision, doc.revision)
  assert.equal(overridden.conditionedArea.mapCalculated.value, 1600)
  assert.equal(overridden.conditionedArea.effective.value.value, 1245)
  assert.equal(overridden.conditionedArea.discrepancy.severity, 'information')
  assert.equal(validateAudit(await repository.get(job.id)).filter(issue => issue.severity === 'error').length, 0)
  session.edit('/building/conditionedArea', blank)
  await session.save()
  assert.equal((await readJobMeasurements(repository, job.id)).conditionedArea.effective.value.value, 1600)
  assert.deepEqual(await repository.getLayout(job.id), doc)
})

test('conditioned-area UI separates loading/error/missing/review/valid-zero states and retains invalid text without crashing', async t => {
  const { repository, session, job } = await setup(t)
  const doc = await repository.saveLayout(job.id, null, initialProject())
  await session.load()
  const map = extractMapMeasurements(doc), field = fieldById('/building/conditionedArea')
  const show = layout => {
    const draft = session.preview()
    return renderToStaticMarkup(createElement(ConditionedArea, { session, field, snapshot: session.getSnapshot(),
      draft: draft.job, draftError: draft.errors[field.id], layout, refresh: async () => {} }))
  }
  assert.match(show({ status: 'ready', map }), /value="1200"/)
  assert.match(show({ status: 'ready', map: null }), /No saved layout/)
  assert.match(show({ status: 'loading' }), /Reading saved Home Layout/)
  const empty = { ...map, conditionedArea: { ...map.conditionedArea, status: 'unanswered', value: 0 } }
  assert.match(show({ status: 'ready', map: empty }), /No usable conditioned area/)
  assert.doesNotMatch(show({ status: 'ready', map: empty }), /value="0"/)
  const zero = { ...map, conditionedArea: { ...map.conditionedArea, value: 0 } }
  assert.match(show({ status: 'ready', map: zero }), /value="0"/)
  session.edit(field.id, cell('1245'))
  assert.match(show({ status: 'ready', map }), /Manual value differs by 45 sq ft/)
  assert.match(show({ status: 'ready', map }), /data-severity="information"/)
  assert.match(show({ status: 'error', error: new Error('Storage unavailable') }), /value="1245"/)
  assert.match(show({ status: 'error', error: new Error('Storage unavailable') }), /could not be read/)
  session.edit(field.id, cell('-1'))
  assert.match(show({ status: 'ready', map }), /value="-1"/)
  assert.doesNotMatch(show({ status: 'ready', map }), /Manual value differs/)
})

test('managed Building/household fields remain read-only in renderer and save guards', async t => {
  const base = createAuditJob()
  base.building.conditionedArea = area(1400)
  base.building.yearBuilt = answered(1980)
  const { session, repository, job } = await setup(t, base, managed)
  assert.equal(jobFieldPresentation(job, fieldById('/building/conditionedArea'), session.getSnapshot().ownership).editable, false)
  const html = render(session, repository)
  assert.match(html, /ServiceTitan/); assert.match(html, /readOnly=""/)
  for (const id of ['/building/conditionedArea', '/building/yearBuilt', '/household/occupants']) {
    session.edit(id, cell('2000'))
    assert.match(session.getSnapshot().errors[id], /read-only/)
  }
  assert.equal(session.getSnapshot().dirty.length, 0)
  assert.deepEqual(await repository.get(job.id), job)
  assert.doesNotMatch(html, /Use Layout Value/)
})

test('Building save errors retain drafts; retry, reload and revision-conflict recovery use the shared session', async t => {
  const { repository, session, job } = await setup(t)
  session.edit('/building/yearBuilt', cell('1980'))
  const original = IDBObjectStore.prototype.put
  const mock = t.mock.method(IDBObjectStore.prototype, 'put', function (...args) {
    if (this.name === 'jobs') throw new DOMException('Full', 'QuotaExceededError')
    return original.apply(this, args)
  })
  await session.save()
  assert.equal(session.getSnapshot().error.code, 'quota_exceeded')
  assert.equal(session.cell('/building/yearBuilt').input, '1980')
  assert.equal((await repository.get(job.id)).building.yearBuilt.state, 'unanswered')
  mock.mock.restore()
  await session.retry()
  assert.equal((await repository.get(job.id)).building.yearBuilt.value, 1980)
  const other = await repository.get(job.id)
  other.building.houseWidth = answered({ kind: 'exact', value: 30, unit: 'ft' })
  await repository.save(other)
  session.edit('/building/yearBuilt', cell('1990'))
  await session.save()
  assert.equal(session.getSnapshot().error.code, 'conflict')
  await session.reviewLatest()
  await session.applyReviewed()
  assert.equal((await repository.get(job.id)).building.yearBuilt.value, 1990)
  assert.equal((await repository.get(job.id)).building.houseWidth.value.value, 30)
})

test('legacy v1 audit records migrate garage presence to unanswered without rewriting or losing prior data', async t => {
  const { repository, job, factory, name } = await setup(t)
  const legacy = structuredClone(job)
  legacy.schemaVersion = 1
  delete legacy.building.garagePresent
  delete legacy.building.floorAboveGarageArea
  legacy.building.garageCapacity = answered(2)
  legacy.building.garageArea = area(400)
  legacy.household.occupants = answered(0)
  legacy.household.hoa = answered(false)
  legacy.building.yearBuilt = { state: 'unknown', reason: 'Historic records unavailable' }
  const raw = await new Promise((resolve, reject) => {
    const request = factory.open(name, AUDIT_DATABASE_VERSION)
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
  })
  t.after(() => raw.close())
  await new Promise((resolve, reject) => {
    const tx = raw.transaction('jobs', 'readwrite'); tx.objectStore('jobs').put(legacy)
    tx.oncomplete = resolve; tx.onabort = () => reject(tx.error)
  })
  const before = structuredClone(legacy), migrated = await repository.get(job.id)
  assert.equal(migrated.schemaVersion, AUDIT_SCHEMA_VERSION)
  assert.equal(migrated.revision, legacy.revision)
  assert.deepEqual(migrated.building.garagePresent, { state: 'unanswered' })
  assert.equal(migrated.building.garageArea.value.value, 400)
  assert.equal(migrated.household.occupants.value, 0); assert.equal(migrated.household.hoa.value, false)
  const stored = await new Promise(resolve => { const request = raw.transaction('jobs').objectStore('jobs').get(job.id); request.onsuccess = () => resolve(request.result) })
  assert.deepEqual(stored, before, 'Read migration rewrote the original record')
  assert.deepEqual(decodeAuditRecord(legacy), migrated)
  assert.deepEqual(legacy, before)
  assert.equal((await repository.save(migrated)).schemaVersion, AUDIT_SCHEMA_VERSION)
})

test('Building return context preserves subsection while rejecting external or mismatched destinations', () => {
  for (const section of buildingSections) {
    const context = parseLayoutReturn({ jobId: 'job / opaque', section: 'building', buildingSubsection: section.id, scrollTop: 140 })
    assert.equal(context.buildingSubsection, section.id)
    assert.equal(returnHref('job / opaque', context), './audit.html#/jobs/job%20%2F%20opaque/building')
  }
  assert.throws(() => parseLayoutReturn({ jobId: 'job', section: 'building', buildingSubsection: 'external', scrollTop: 0 }))
  assert.throws(() => parseLayoutReturn({ jobId: 'job', section: 'job', buildingSubsection: 'general', scrollTop: 0 }))
  assert.throws(() => parseLayoutReturn({ jobId: 'job', section: 'https://example.test', scrollTop: 0 }))
})
