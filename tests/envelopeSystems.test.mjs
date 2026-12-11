import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { IDBFactory } from 'fake-indexeddb'
import { answered } from '../src/domain/audit/fields.ts'
import { AUDIT_SCHEMA_VERSION, createAuditJob, wallSchema, windowSchema, doorSchema, insulationSchema } from '../src/domain/audit/model.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'
import { decodeMeasurementSettings } from '../src/measurements/model.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { AtticSession } from '../src/audit-shell/envelope/AtticSession.ts'
import { extractMapMeasurements } from '../src/measurements/MapDataAdapter.ts'
import { measuredOpeningArea } from '../src/audit-shell/envelope/openingArea.ts'
import { mappedOpeningCount, openingCountSummary, openingTitle } from '../src/audit-shell/envelope/openingSystems.ts'

const area = value => answered({ kind: 'exact', value, unit: 'sq_ft' })
const entity = (id, type) => ({
  id, type, x: 2, y: 2, width: 3.25, height: 4.5, rotation: 0, label: type,
  metadata: {},
})
const project = () => ({
  projectId: 'systems', projectName: 'Systems', address: '', orientation: 'S',
  activeFloorId: 'ground', averageCeilingHeightFt: 8, metadata: {},
  floors: [{ id: 'ground', name: 'GROUND FLOOR', floorPreset: 'FIRST_FLOOR', unconditioned: false,
    entities: [entity('opening-1', 'window'), entity('opening-2', 'door'), entity('roof-1', 'skylight')],
    wallPoints: [{ id: 'p1', x: 0, y: 0 }, { id: 'p2', x: 12, y: 0 }],
    wallSegments: [{ id: 'wall-1', startPointId: 'p1', endPointId: 'p2' }] }],
})
async function setup(t) {
  const repo = new IndexedDbAuditRepository({ indexedDB: new IDBFactory(),
    databaseName: `audit-app-audit-records-test-systems-${crypto.randomUUID()}` })
  t.after(() => repo.close())
  const job = await repo.create(createAuditJob())
  const session = new AtticSession(job.id, repo, () => {})
  t.after(() => session.dispose())
  await session.load()
  return { repo, job, session }
}

test('legacy audit schema 4 opening observations migrate to current schema without losing identity or precision', () => {
  const record = createAuditJob()
  const window = windowSchema.create(), skylight = windowSchema.create(), door = doorSchema.create()
  window.id = 'existing-window'; skylight.id = 'existing-skylight'; door.id = 'existing-door'
  window.area = area(19.345); door.area = area(21.33)
  record.envelope.windows.push(window); record.envelope.skylights.push(skylight); record.envelope.doors.push(door)
  const old = structuredClone(record)
  old.schemaVersion = 4
  for (const opening of [...old.envelope.windows, ...old.envelope.skylights, ...old.envelope.doors]) {
    delete opening.width; delete opening.height; delete opening.layoutSource
    if ('glazing' in opening) delete opening.location
  }
  const migrated = decodeAuditRecord(old)
  assert.equal(migrated.schemaVersion, AUDIT_SCHEMA_VERSION)
  assert.equal(migrated.envelope.windows[0].id, 'existing-window')
  assert.equal(migrated.envelope.windows[0].area.value.value, 19.345)
  assert.equal(migrated.envelope.doors[0].area.value.value, 21.33)
  assert.equal(migrated.envelope.skylights[0].location.state, 'unanswered')
  assert.equal(migrated.envelope.doors[0].height.state, 'unanswered')
  assert.equal(old.envelope.windows[0].width, undefined)
})

test('wall and opening systems save atomically with links, preserve separate layers and job isolation', async t => {
  const { repo, job, session } = await setup(t)
  const other = await repo.create(createAuditJob())
  const layout = await repo.saveLayout(job.id, null, project())
  await session.load()
  const wall = wallSchema.create(), window = windowSchema.create(), door = doorSchema.create()
  wall.id = 'system-wall'; wall.area = area(84.125); wall.locationDescription = answered('North')
  const cavity = insulationSchema.create(), continuous = insulationSchema.create()
  cavity.id = 'cavity-1'; continuous.id = 'continuous-1'
  cavity.coveragePercent = answered(75)
  wall.insulation.push(cavity); wall.continuousInsulation.push(continuous)
  window.id = 'system-window'; window.count = answered(2); window.width =
    answered({ kind: 'exact', value: 3.25, unit: 'ft' })
  door.id = 'system-door'
  const wallRef = { floorId: 'ground', objectId: 'wall-1' }
  const windowRef = { floorId: 'ground', objectId: 'opening-1' }
  await session.saveModal((draft, settings) => {
    draft.envelope.walls.push(wall); draft.envelope.windows.push(window); draft.envelope.doors.push(door)
    settings.envelopeLinks.push(
      { kind: 'wall', recordId: wall.id, layoutId: layout.id, layoutRevision: layout.revision, objects: [wallRef] },
      { kind: 'window', recordId: window.id, layoutId: layout.id, layoutRevision: layout.revision, objects: [windowRef] })
  })
  const saved = await repo.getMeasurementContext(job.id)
  assert.equal(saved.job.envelope.walls[0].area.value.value, 84.125)
  assert.equal(saved.job.envelope.walls[0].insulation[0].coveragePercent.value, 75)
  assert.equal(saved.job.envelope.walls[0].continuousInsulation[0].id, 'continuous-1')
  // The layout's single window also created its own layout-managed window type.
  assert.equal(saved.job.envelope.windows.find(item => item.id === 'system-window').width.value.value, 3.25)
  assert.equal(saved.settings.envelopeLinks.length, 2)
  assert.deepEqual((await repo.getMeasurementContext(other.id)).settings, null)
  const reopened = new AtticSession(job.id, repo, () => {})
  t.after(() => reopened.dispose())
  await reopened.load()
  assert.deepEqual(reopened.getSnapshot().preferences.envelopeLinks[1].objects, [windowRef])
  await reopened.saveModal((draft, settings) => {
    draft.envelope.windows.splice(draft.envelope.windows.findIndex(item => item.id === window.id), 1)
    settings.envelopeLinks = settings.envelopeLinks.filter(link => link.recordId !== window.id)
  })
  assert.equal((await repo.getMeasurementContext(job.id)).settings.envelopeLinks.length, 1)
})

test('map links validate current object kind, record ownership and layout revision transactionally', async t => {
  const { repo, job, session } = await setup(t)
  const layout = await repo.saveLayout(job.id, null, project())
  await session.load()
  const window = windowSchema.create(); window.id = 'new-window'
  const invalid = { kind: 'window', recordId: window.id, layoutId: layout.id,
    layoutRevision: layout.revision, objects: [{ floorId: 'ground', objectId: 'wall-1' }] }
  await assert.rejects(session.saveModal((draft, settings) => {
    draft.envelope.windows.push(window); settings.envelopeLinks.push(invalid)
  }), /current mapped objects/)
  const manualWindows = async () => (await repo.get(job.id)).envelope.windows.filter(item => item.layoutSource.state === 'unanswered')
  assert.equal((await manualWindows()).length, 0)
  await assert.rejects(session.saveModal((draft, settings) => {
    draft.envelope.windows.push(window)
    settings.envelopeLinks.push({ ...invalid, layoutRevision: layout.revision + 1,
      objects: [{ floorId: 'ground', objectId: 'opening-1' }] })
  }), /does not belong/)
  assert.equal((await manualWindows()).length, 0)
})

test('measurement settings version 2 migrates with empty association list', () => {
  const value = { schemaVersion: 2, jobId: 'a', revision: 1, updatedAt: new Date().toISOString(),
    overrides: { FLAT: { state: 'unanswered' }, SLOPE: { state: 'unanswered' },
      VAULT: { state: 'unanswered' }, 'KNEE WALL': { state: 'unanswered' } },
    assemblyLinks: [] }
  const upgraded = decodeMeasurementSettings(value)
  assert.equal(upgraded.schemaVersion, 3)
  assert.deepEqual(upgraded.envelopeLinks, [])
})

test('opening area reuses verified Home Layout report and never infers skylight surface', async t => {
  const { repo, job } = await setup(t)
  const layout = await repo.saveLayout(job.id, null, project())
  const map = extractMapMeasurements(layout)
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom',
    plugins: [react()], logLevel: 'silent' })
  t.after(() => vite.close())
  const snapshot = { layout, map }
  const reference = { floorId: 'ground', objectId: 'opening-1' }
  const report = map.mapReport.openingsBySide.flatMap(side => side.openings)
  const opening = report.find(item => item.id === reference.objectId)
  assert.equal(measuredOpeningArea(snapshot, 'windows', [reference]), opening?.areaFt2 ?? null)
  assert.equal(measuredOpeningArea(snapshot, 'skylights', [{ floorId: 'ground', objectId: 'roof-1' }]), null)
  assert.equal(measuredOpeningArea(snapshot, 'windows', [{ floorId: 'ground', objectId: 'opening-2' }]), null)
  const { WallsSection } = await vite.ssrLoadModule('/src/audit-shell/envelope/WallsSection.tsx')
  const session = { getSnapshot: () => ({}) }
  const markup = renderToStaticMarkup(createElement(WallsSection, { session,
    snapshot: { draft: createAuditJob(), preferences: { envelopeLinks: [] } } }))
  assert.match(markup, /Add wall system/)
})

test('opening counts use only the current saved layout and never infer exterior doors', async t => {
  const { repo, job } = await setup(t)
  const layout = await repo.saveLayout(job.id, null, project())
  const map = extractMapMeasurements(layout)
  const snapshot = { layout, map }
  assert.equal(mappedOpeningCount(snapshot, 'windows'), map.mapReport.totals.totalWindowCount)
  assert.equal(mappedOpeningCount(snapshot, 'windows'), 1)
  assert.equal(mappedOpeningCount(snapshot, 'skylights'), 1)
  assert.equal(mappedOpeningCount(snapshot, 'doors'), null)
  assert.equal(mappedOpeningCount({ layout: null, map }, 'windows'), null)
  assert.equal(mappedOpeningCount({ layout, map: null }, 'skylights'), null)
  assert.equal(mappedOpeningCount({ layout, map: { ...map,
    source: { ...map.source, layoutRevision: map.source.layoutRevision + 1 } } }, 'windows'), null)
  const first = windowSchema.create(), second = windowSchema.create()
  first.count = answered(1)
  assert.deepEqual(openingCountSummary([first, second], 1),
    { recorded: 1, complete: false, difference: null })
  second.count = answered(2)
  assert.deepEqual(openingCountSummary([first, second], 1),
    { recorded: 3, complete: true, difference: 2 })
})

test('system titles derive from saved selections without invented properties', () => {
  const window = windowSchema.create(), skylight = windowSchema.create(), door = doorSchema.create()
  window.glazing = answered('double'); window.frame = answered('vinyl'); window.count = answered(14)
  skylight.glazing = answered('triple'); skylight.frame = answered('fiberglass'); skylight.count = answered(2)
  door.type = answered('insulated_steel'); door.glassCoverage = answered('partial'); door.count = answered(2)
  assert.equal(openingTitle('windows', window), 'Double Pane / Vinyl — 14 Windows')
  assert.equal(openingTitle('skylights', skylight), 'Triple Pane / Fiberglass — 2 Skylights')
  assert.equal(openingTitle('doors', door), 'Insulated Steel / Partial — 2 Doors')
  assert.equal(openingTitle('windows', windowSchema.create()), 'Windows')
})
