import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { answered } from '../src/domain/audit/fields.ts'
import { AUDIT_SCHEMA_VERSION, createAuditJob, doorSchema, parseAuditJob, safetySchema, windowSchema } from '../src/domain/audit/model.ts'
import { collectObservations } from '../src/domain/validation/applicability.ts'
import { syncLayoutOpenings, isLayoutManaged } from '../src/domain/envelope/layoutOpenings.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { applyEdits, cellFrom, fieldById } from '../src/audit-shell/job-info/fields.ts'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { doorGroups, doorGlassCoverage, doorType, windowDefaults, windowGroups } from '../src/shared/openings.ts'

const entity = (id, type, metadata = {}) => ({ id, type, x: 0, y: 0, width: 3, height: 4, rotation: 0, label: '', metadata })
const project = (...entities) => ({ projectId: 'p', projectName: 'n', address: '', orientation: 'S', averageCeilingHeightFt: 8,
  activeFloorId: 'f1', metadata: {}, floors: [{ id: 'f1', name: 'First', floorPreset: 'FIRST_FLOOR', entities, wallPoints: [], wallSegments: [] }] })
const win = (id, glazing, frame) => entity(id, 'window', glazing ? { windowGlazing: glazing, windowFrame: frame } : {})
const cell = input => ({ state: 'answered', input, reason: '' })
const ids = () => 'test-id'
const at = '2026-01-01T00:00:00.000Z'

test('schema 14 records migrate: results date and job type are dropped, openings and home type are carried forward', () => {
  const job = createAuditJob()
  const window = windowSchema.create(), door = doorSchema.create()
  job.envelope.windows.push(window); job.envelope.doors.push(door)
  job.building.homeType = answered('duplex', null)
  const old = structuredClone(job)
  old.schemaVersion = 14
  old.auditMetadata.resultsDate = answered('2026-02-01'); old.auditMetadata.jobType = answered('energy_audit')
  delete old.auditMetadata.jobTemplate
  delete old.building.bathFans; delete old.building.attachedType
  for (const opening of [...old.envelope.windows, ...old.envelope.doors]) delete opening.layoutSource
  old.building.homeType = answered('duplex', null)
  const migrated = decodeAuditRecord(old)
  assert.equal(migrated.schemaVersion, AUDIT_SCHEMA_VERSION)
  assert.deepEqual(Object.keys(migrated.auditMetadata).sort(), ['auditDate', 'auditor', 'jobTemplate', 'stage'])
  assert.equal(migrated.auditMetadata.jobTemplate.state, 'unanswered')
  assert.deepEqual([migrated.building.homeType.value, migrated.building.attachedType.value], ['attached', 'duplex'])
  assert.deepEqual(migrated.building.bathFans, { present: { state: 'unanswered' }, count: { state: 'unanswered' }, improperCount: { state: 'unanswered' } })
  assert.equal(migrated.envelope.windows[0].layoutSource.state, 'unanswered')
  assert.equal(old.auditMetadata.jobType.value, 'energy_audit')
})

test('home type has three primary choices and attached homes add a specific type', () => {
  const job = createAuditJob()
  const gate = path => collectObservations(job).find(item => item.path === path).applicability
  assert.deepEqual(fieldById('/building/homeType').options.map(option => option.label), ['Single Family Detached', 'Single Family Attached'])
  assert.equal(fieldById('/building/homeType').unknownChoice, true)
  assert.equal(gate('/building/attachedType'), 'undetermined')
  job.building.homeType = answered('detached')
  assert.equal(gate('/building/attachedType'), 'inapplicable')
  job.building.homeType = answered('attached')
  assert.equal(gate('/building/attachedType'), 'applicable')
  assert.equal(gate('/building/sharedWalls/left'), 'applicable')
  assert.deepEqual(fieldById('/building/attachedType').options.map(option => option.code), ['duplex', 'townhouse', 'two_to_four_units', 'other'])
})

test('improperly vented bath fans select Improper Exhaust Termination and clearing them clears it again', () => {
  let job = applyEdits(createAuditJob(), { '/building/bathFans/present': cell('true'), '/building/bathFans/count': cell('3'),
    '/building/bathFans/improperCount': cell('2') }, ids).job
  const finding = () => job.testing.safety.filter(record => record.observation.value === 'bath_fans_unvented')
  assert.equal(finding().length, 1)
  assert.deepEqual([finding()[0].present.value, finding()[0].count.value, finding()[0].details.relatedRecord.value], [true, 2, '/building/bathFans'])
  job = applyEdits(job, { '/building/bathFans/improperCount': cell('1') }, ids).job
  assert.equal(finding().length, 1)
  assert.equal(finding()[0].count.value, 1)
  job = applyEdits(job, { '/building/bathFans/improperCount': cell('0') }, ids).job
  assert.equal(finding()[0].present.value, false)
  job = applyEdits(job, { '/building/bathFans/improperCount': cell('1') }, ids).job
  assert.equal(finding().length, 1)
  assert.equal(finding()[0].present.value, true)
  job = applyEdits(job, { '/building/bathFans/present': cell('false') }, ids).job
  assert.equal(finding()[0].present.value, false)
  assert.ok(parseAuditJob(job))
  const tooMany = applyEdits(createAuditJob(), { '/building/bathFans/present': cell('true'), '/building/bathFans/count': cell('1'),
    '/building/bathFans/improperCount': cell('2') }, ids)
  assert.match(tooMany.errors['/building/bathFans/improperCount'], /Cannot exceed/)
})

test('an independently recorded exhaust finding is not cleared by the bath fan fields', () => {
  const job = createAuditJob()
  const record = safetySchema.create()
  record.observation = answered('bath_fans_unvented'); record.present = answered(true)
  job.testing.safety.push(record)
  const edited = applyEdits(job, { '/building/bathFans/present': cell('true'), '/building/bathFans/count': cell('2'),
    '/building/bathFans/improperCount': cell('0') }, ids).job
  assert.equal(edited.testing.safety.length, 1)
  assert.equal(edited.testing.safety[0].present.value, true)
})

test('windows group by glazing and frame with the initial double-pane vinyl default', () => {
  const p = project(...Array.from({ length: 8 }, (_, i) => win(`a${i}`)), win('s1', 'single', 'wood'), win('s2', 'single', 'wood'))
  const groups = windowGroups(p)
  assert.deepEqual(groups.map(group => [group.key, group.count]), [['double/vinyl', 8], ['single/wood', 2]])
  assert.deepEqual(windowDefaults(p), { glazing: 'double', frame: 'vinyl' })
  assert.deepEqual(windowDefaults({ metadata: { windowDefaultGlazing: 'single', windowDefaultFrame: 'wood' } }), { glazing: 'single', frame: 'wood' })
})

test('Window Types follow the layout and keep detail the auditor entered', () => {
  const job = createAuditJob()
  const p = project(...Array.from({ length: 8 }, (_, i) => win(`a${i}`)), win('s1', 'single', 'wood'), win('s2', 'single', 'wood'))
  assert.equal(syncLayoutOpenings(job, p, at), true)
  assert.deepEqual(job.envelope.windows.map(item => [item.glazing.value, item.frame.value, item.count.value, isLayoutManaged(item)]),
    [['double', 'vinyl', 8, true], ['single', 'wood', 2, true]])
  assert.equal(job.envelope.windows[0].count.provenance.source, 'map_geometry')
  assert.equal(syncLayoutOpenings(job, p, '2027-01-01T00:00:00.000Z'), false)
  job.envelope.windows[0].uFactor = answered({ kind: 'exact', value: 0.3, unit: 'btu_per_hour_sq_ft_deg_f' })
  p.floors[0].entities.push(win('extra', 'double', 'vinyl'))
  p.floors[0].entities = p.floors[0].entities.filter(item => !['s1', 's2'].includes(item.id))
  assert.equal(syncLayoutOpenings(job, p, at), true)
  assert.deepEqual(job.envelope.windows.map(item => [item.glazing.value, item.count.value]), [['double', 9]])
  assert.equal(job.envelope.windows[0].uFactor.state, 'answered')
  assert.doesNotThrow(() => parseAuditJob(job))
})

test('a hand-entered window type with the same glazing and frame is adopted, others are untouched', () => {
  const job = createAuditJob()
  const manual = windowSchema.create(), other = windowSchema.create()
  manual.id = 'manual'; manual.glazing = answered('double'); manual.frame = answered('vinyl'); manual.count = answered(99)
  other.id = 'other'; other.glazing = answered('triple'); other.frame = answered('wood'); other.count = answered(1)
  job.envelope.windows.push(manual, other)
  syncLayoutOpenings(job, project(win('a'), win('b')), at)
  assert.deepEqual(job.envelope.windows.map(item => [item.id, item.count.value, isLayoutManaged(item)]), [['manual', 2, true], ['other', 1, false]])
  syncLayoutOpenings(job, project(), at)
  assert.deepEqual(job.envelope.windows.map(item => item.id), ['other'])
})

test('sliding glass doors are always a glass patio door with mostly-glass coverage', () => {
  const sliding = entity('slide', 'door', { doorKind: 'sliding', doorType: 'wood', doorGlassCoverage: 'none' })
  const regular = entity('front', 'door', { doorKind: 'single', doorType: 'insulated_steel', doorGlassCoverage: 'partial' })
  const double = entity('double', 'door', { doorKind: 'double' })
  assert.deepEqual([doorType(sliding), doorGlassCoverage(sliding)], ['glass', 'mostly_glass'])
  assert.deepEqual([doorType(regular), doorGlassCoverage(regular)], ['insulated_steel', 'partial'])
  assert.deepEqual([doorType(double), doorGlassCoverage(double)], [undefined, undefined])
  assert.deepEqual(doorGroups(project(sliding, regular, double, entity('back', 'door', { doorKind: 'single', doorType: 'insulated_steel', doorGlassCoverage: 'partial' })))
    .map(group => [group.key, group.count]), [['glass/mostly_glass', 1], ['insulated_steel/partial', 2], ['unset/unset', 1]])
  const job = createAuditJob()
  syncLayoutOpenings(job, project(sliding, regular, regular), at)
  assert.deepEqual(job.envelope.doors.map(item => [item.type.value, item.glassCoverage.value, item.count.value]),
    [['glass', 'mostly_glass', 1], ['insulated_steel', 'partial', 2]])
})

test('default window glazing and frame apply to windows placed later, not to existing ones', async () => {
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true, hmr: false, watch: null } })
  const { createInitialEditorState, editorReducer } = await server.ssrLoadModule('/src/state/editorReducer.ts').finally(() => server.close())
  let state = createInitialEditorState()
  assert.deepEqual(windowDefaults(state.project), { glazing: 'double', frame: 'vinyl' })
  state = editorReducer(state, { type: 'SET_DEFAULT_WINDOW_SIZE', widthFt: 4, heightFt: 5, glazing: 'single', frame: 'wood' })
  assert.deepEqual([state.project.metadata.windowDefaultWidthFt, state.project.metadata.windowDefaultHeightFt], [4, 5])
  assert.deepEqual(windowDefaults(state.project), { glazing: 'single', frame: 'wood' })
  // Windows without their own properties are still the original double-pane vinyl windows.
  assert.deepEqual(windowGroups(project(win('old'))).map(group => group.key), ['double/vinyl'])
  state = editorReducer(state, { type: 'SET_DEFAULT_WINDOW_SIZE', widthFt: 3, heightFt: 4 })
  assert.deepEqual(windowDefaults(state.project), { glazing: 'single', frame: 'wood' })
})

test('saving a layout updates window and door types in the same transaction and reads catch up older records', async t => {
  const repo = new IndexedDbAuditRepository({ indexedDB: new IDBFactory(), databaseName: `audit-app-audit-records-test-openings-${crypto.randomUUID()}` })
  t.after(() => repo.close())
  const job = await repo.create(createAuditJob())
  const first = await repo.saveLayout(job.id, null, project(win('a'), win('b', 'single', 'wood'), entity('d', 'door', { doorKind: 'sliding' })))
  const saved = await repo.get(job.id)
  assert.deepEqual(saved.envelope.windows.map(item => [item.glazing.value, item.frame.value, item.count.value]), [['double', 'vinyl', 1], ['single', 'wood', 1]])
  assert.equal(saved.envelope.doors[0].type.value, 'glass')
  const revision = saved.revision
  await repo.saveLayout(job.id, { id: first.id, revision: first.revision }, project(win('a'), win('b', 'single', 'wood'), entity('d', 'door', { doorKind: 'sliding' })))
  assert.equal((await repo.get(job.id)).revision, revision, 'an unchanged set of openings does not rewrite the audit')
  const context = await repo.getMeasurementContext(job.id)
  assert.equal(context.job.envelope.windows.length, 2)
})

test('job fields still resolve after the onboarding changes', () => {
  assert.equal(cellFrom(createAuditJob().auditMetadata.stage, fieldById('/auditMetadata/stage')).state, 'unanswered')
})
