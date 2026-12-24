import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { AUDIT_SCHEMA_VERSION, createAuditJob, hvacSchema, wallSchema } from '../src/domain/audit/model.ts'
import { newFloor, newFoundation, newFoundationAssembly } from '../src/audit-shell/envelope/floorFoundationModel.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { createMeasurementSettings } from '../src/measurements/model.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'
import { atticArea, atticCoverage, ceilingCategory, createAtticAssembly, createAtticEntrance,
  thicknessPresets, rValuePresets, spacingPresets, insulationOptions } from '../src/audit-shell/envelope/atticModel.ts'
import { AtticSession } from '../src/audit-shell/envelope/AtticSession.ts'
import { extractMapMeasurements } from '../src/measurements/MapDataAdapter.ts'

const area = value => answered({ kind: 'exact', value, unit: 'sq_ft' })
const rect = (id, label, width, height, x = 0, y = 0) => ({
  id, type: 'rectangle', label, width, height, x, y, rotation: 0,
  metadata: { ceilingType: 'standard', standardHeightFt: 8 },
})
const project = () => ({
  projectId: 'attic-project', projectName: 'Synthetic attic', address: '', orientation: 'S',
  activeFloorId: 'attic', averageCeilingHeightFt: 8, metadata: {},
  floors: [{ id: 'attic', name: 'ATTIC', floorPreset: 'ATTIC', unconditioned: true,
    entities: [rect('flat-one', 'FLAT', 20, 30), rect('flat-two', 'FLAT', 20, 20, 40),
      rect('slope-one', 'SLOPE', 10, 10, 100), rect('slope-two', 'SLOPE', 10, 15, 120),
      rect('vault', 'VAULT', 7, 25, 150), rect('storage', 'STORAGE SPACE', 10, 10, 2, 2)],
    wallPoints: [], wallSegments: [] }],
})
async function setup(t, job = createAuditJob()) {
  const factory = new IDBFactory()
  const name = `audit-app-audit-records-test-attics-${crypto.randomUUID()}`
  const repo = new IndexedDbAuditRepository({
    indexedDB: factory, databaseName: name,
  })
  await repo.create(job)
  t.after(() => repo.close())
  return { repo, factory, name, job }
}
async function createSession(t, job = createAuditJob()) {
  const data = await setup(t, job)
  const session = new AtticSession(job.id, data.repo, () => {})
  t.after(() => session.dispose())
  await session.load()
  return { ...data, session }
}

test('existing attic bridge supplies net Flat with storage, multiple Slope objects, and Vault', async t => {
  const { repo, job } = await setup(t)
  const layout = await repo.saveLayout(job.id, null, project())
  const map = extractMapMeasurements(layout)
  assert.equal(atticArea(map, null, 'FLAT').effective.value.value, 900)
  assert.equal(atticArea(map, null, 'SLOPE').effective.value.value, 250)
  assert.equal(atticArea(map, null, 'VAULT').effective.value.value, 175)
  assert.equal(map.attic.deductedStorageArea.value, 100)
  assert.equal(map.attic.objects.length, 6)
  assert.equal(atticArea(null, null, 'FLAT').effective.state, 'unanswered')
})

test('new records never invent an attic or silently select the first of several', () => {
  const job = createAuditJob()
  const ceiling = createAtticAssembly(job, 'FLAT')
  const entrance = createAtticEntrance(job)
  assert.equal(job.envelope.attics.length, 0)
  assert.equal(ceiling.atticId.state, 'unanswered')
  assert.equal(entrance.atticId.state, 'unanswered')
  job.envelope.attics = [
    { id: crypto.randomUUID(), name: answered('North'), access: { state: 'unanswered' }, notes: { state: 'unanswered' } },
    { id: crypto.randomUUID(), name: answered('South'), access: { state: 'unanswered' }, notes: { state: 'unanswered' } },
  ]
  assert.equal(createAtticAssembly(job, 'SLOPE').atticId.state, 'unanswered')
  assert.equal(createAtticEntrance(job).atticId.state, 'unanswered')
  job.envelope.attics.pop()
  assert.equal(createAtticAssembly(job, 'VAULT').atticId.value, job.envelope.attics[0].id)
  assert.equal(createAtticEntrance(job).atticId.value, job.envelope.attics[0].id)
})

test('version 3 ceilings migrate without changing stable IDs, observations or attic links', () => {
  const job = createAuditJob()
  const ceiling = createAtticAssembly(job, 'FLAT')
  ceiling.area = area(82.25)
  ceiling.locationDescription = answered('Existing ceiling')
  const legacy = structuredClone(job)
  legacy.schemaVersion = 3
  for (const ceiling of legacy.envelope.ceilings) delete ceiling.framing.type
  for (const item of legacy.envelope.ceilings) delete item.kneeWallSubtype
  const migrated = decodeAuditRecord(legacy)
  assert.equal(migrated.envelope.ceilings[0].id, ceiling.id)
  assert.equal(migrated.envelope.ceilings[0].area.value.value, 82.25)
  assert.equal(migrated.envelope.ceilings[0].locationDescription.value, 'Existing ceiling')
  assert.equal(migrated.envelope.ceilings[0].kneeWallSubtype.state, 'unanswered')
  assert.equal(Object.hasOwn(legacy.envelope.ceilings[0], 'kneeWallSubtype'), false)
})

test('repository reads version 1 measurement settings and writes version 3 without losing overrides', async t => {
  const { repo, factory, name, job } = await setup(t)
  const initial = createMeasurementSettings()
  initial.overrides.FLAT = area(825.25)
  const saved = await repo.saveMeasurementSettings(job.id, null, initial)
  const { 'KNEE WALL': _unused, ...oldOverrides } = saved.overrides
  const { envelopeLinks: _links, ...v2Fields } = saved
  const legacy = { ...v2Fields, schemaVersion: 1, overrides: oldOverrides }
  const raw = await new Promise((resolve, reject) => {
    const request = factory.open(name)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  t.after(() => raw.close())
  await new Promise((resolve, reject) => {
    const tx = raw.transaction('measurementSettings', 'readwrite')
    tx.objectStore('measurementSettings').put(legacy)
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
  })
  const migrated = (await repo.getMeasurementContext(job.id)).settings
  assert.equal(migrated.overrides.FLAT.value.value, 825.25)
  assert.equal(migrated.overrides['KNEE WALL'].state, 'unanswered')
  assert.equal(migrated.revision, saved.revision)
  migrated.overrides['KNEE WALL'] = area(44.5)
  const updated = await repo.saveMeasurementSettings(job.id, migrated.revision, migrated)
  assert.equal(updated.schemaVersion, 3)
  assert.deepEqual(updated.envelopeLinks, [])
  assert.equal(updated.overrides.FLAT.value.value, 825.25)
  assert.equal(updated.overrides['KNEE WALL'].value.value, 44.5)
})

test('modal save is atomic, retryable after failure and rejects stale revisions without duplicate records', async t => {
  const { repo, session, job } = await createSession(t)
  const local = structuredClone(job)
  const ceiling = createAtticAssembly(local, 'KNEE WALL')
  ceiling.kneeWallSubtype = answered('vertical')
  ceiling.area = area(21.75)
  const put = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (value, key) {
    if (this.name === 'measurementSettings') throw new DOMException('Synthetic quota failure', 'QuotaExceededError')
    return key === undefined ? put.call(this, value) : put.call(this, value, key)
  }
  try {
    await assert.rejects(session.saveModal(draft => { draft.envelope.ceilings.push(ceiling) }),
      error => error.code === 'quota_exceeded')
    assert.equal((await repo.get(job.id)).envelope.ceilings.length, 0)
    assert.equal(session.getSnapshot().draft.envelope.ceilings.length, 0)
  } finally { IDBObjectStore.prototype.put = put }
  await session.saveModal(draft => { draft.envelope.ceilings.push(ceiling) })
  assert.equal((await repo.get(job.id)).envelope.ceilings[0].kneeWallSubtype.value, 'vertical')
  const other = await repo.get(job.id)
  other.building.yearBuilt = answered(1986)
  await repo.save(other)
  await assert.rejects(session.saveModal(draft => {
    draft.envelope.ceilings[0].locationDescription = answered('Stale edit')
  }), error => error.code === 'conflict')
  assert.equal((await repo.get(job.id)).envelope.ceilings.length, 1)
  assert.equal((await repo.get(job.id)).building.yearBuilt.value, 1986)
  await session.load()
  await session.saveModal(draft => { draft.envelope.ceilings[0].locationDescription = answered('Reviewed edit') })
  assert.equal((await repo.get(job.id)).envelope.ceilings[0].locationDescription.value, 'Reviewed edit')
})

test('category overrides remain independent, survive layout revisions, and reset without changing geometry', async t => {
  const { repo, job, session } = await createSession(t)
  await repo.saveLayout(job.id, null, project())
  await session.load()
  session.edit((_draft, settings) => { settings.overrides.FLAT = area(920.123456) })
  await session.flush()
  assert.equal(atticArea(session.getSnapshot().map, session.getSnapshot().preferences, 'FLAT').effective.value.value, 920.123456)
  assert.equal(atticArea(session.getSnapshot().map, session.getSnapshot().preferences, 'SLOPE').effective.value.value, 250)
  const saved = await repo.getMeasurementContext(job.id)
  assert.equal(saved.settings.overrides.FLAT.value.value, 920.123456)
  const updated = structuredClone(saved.layout.project)
  updated.floors[0].entities[0].width = 30
  await repo.saveLayout(job.id, saved.layout, updated)
  await session.load()
  assert.equal(session.getSnapshot().preferences.overrides.FLAT.value.value, 920.123456)
  session.edit((_draft, settings) => { settings.overrides.FLAT = { state: 'unanswered' } })
  await session.flush()
  assert.equal(atticArea(session.getSnapshot().map, session.getSnapshot().preferences, 'FLAT').effective.value.value, 1200)
  assert.equal((await repo.getMeasurementContext(job.id)).settings.overrides.FLAT.state, 'unanswered')
})

test('version 15 framing gains an unanswered type without touching recorded depth, spacing or insulation', () => {
  const job = createAuditJob()
  const { ceilings, floors, foundations, walls } = job.envelope
  createAtticAssembly(job, 'FLAT')
  ceilings[0].framing.nominalSize = answered('two_by_eight')
  ceilings[0].framing.spacing = answered({ kind: 'exact', value: 16, unit: 'in' })
  walls.push({ ...wallSchema.create(), id: 'wall' })
  floors.push(newFloor('over_garage'))
  foundations.push({ ...newFoundation('basement'), assemblies: [newFoundationAssembly('rim_joist')] })
  const old = structuredClone({ ...job, schemaVersion: 15 })
  const assemblies = value => [...value.envelope.ceilings, ...value.envelope.walls, ...value.envelope.floors, ...value.envelope.foundations[0].assemblies]
  for (const assembly of assemblies(old)) delete assembly.framing.type
  const migrated = decodeAuditRecord(old)
  assert.equal(migrated.schemaVersion, AUDIT_SCHEMA_VERSION)
  assert.equal(assemblies(migrated).length, 4)
  for (const [index, assembly] of assemblies(migrated).entries()) {
    const { type, ...framing } = assembly.framing
    assert.deepEqual(type, { state: 'unanswered' })
    assert.deepEqual({ ...assembly, framing }, assemblies(old)[index])
  }
})

test('repeatable assemblies preserve IDs, material, layers, framing, entrances, and honest coverage', async t => {
  const { session, repo, job } = await createSession(t)
  session.edit(draft => {
    const first = createAtticAssembly(draft, 'FLAT'), second = createAtticAssembly(draft, 'FLAT')
    first.locationDescription = answered('Main attic')
    first.area = area(600)
    first.insulation[0].material = answered('fiberglass_batt')
    first.insulation[0].thickness = answered({ kind: 'exact', value: 5.5, unit: 'in' })
    first.insulation[0].rValue = answered({ kind: 'exact', value: 19, unit: 'r_value' })
    first.framing.nominalSize = answered('two_by_six')
    first.framing.spacing = answered({ kind: 'exact', value: 16, unit: 'in' })
    second.area = area(300)
    second.insulation[0].material = answered('cellulose')
    second.insulation[0].rValue = answered({ kind: 'exact', value: 38, unit: 'r_value' })
    const entrance = createAtticEntrance(draft)
    entrance.type = answered('hatch')
    entrance.insulated = { state: 'unknown', reason: '' }
    entrance.width = answered({ kind: 'exact', value: 22, unit: 'in' })
  })
  await session.flush()
  const persisted = await repo.get(job.id)
  assert.equal(persisted.envelope.ceilings.length, 2)
  assert.equal(new Set(persisted.envelope.ceilings.map(item => item.id)).size, 2)
  assert.equal(persisted.envelope.ceilings[0].insulation[0].rValue.value.value, 19)
  assert.equal(persisted.envelope.ceilings[1].insulation[0].rValue.value.value, 38)
  assert.equal(persisted.envelope.entrances[0].insulated.state, 'unknown')
  assert.equal(ceilingCategory(persisted.envelope.ceilings[0].type), 'FLAT')
  assert.equal(atticCoverage(persisted, 'FLAT', 900, null).remaining, 0)
  session.edit(draft => { draft.envelope.ceilings[0].area = area(750) })
  await session.flush()
  assert.equal(atticCoverage((await repo.get(job.id)), 'FLAT', 900, null).exceeds, true)
  session.edit(draft => { draft.envelope.ceilings.splice(0, 1) })
  await session.flush()
  assert.equal((await repo.get(job.id)).envelope.ceilings.length, 1)
  assert.equal(atticCoverage((await repo.get(job.id)), 'FLAT', 900, null).remaining, 600)
})

test('mapped object links and audit assemblies commit or delete atomically', async t => {
  const { repo, job, session } = await createSession(t)
  const layout = await repo.saveLayout(job.id, null, project())
  await session.load()
  session.edit((draft, settings) => {
    const ceiling = createAtticAssembly(draft, 'FLAT')
    ceiling.area = area(600)
    settings.assemblyLinks.push({ ceilingId: ceiling.id, category: 'FLAT', layoutId: layout.id,
      layoutRevision: layout.revision, objects: [{ floorId: 'attic', objectId: 'flat-one' }] })
  })
  await session.flush()
  assert.equal((await repo.getMeasurementContext(job.id)).settings.assemblyLinks.length, 1)
  const snapshot = session.getSnapshot()
  assert.equal(atticCoverage(snapshot.draft, 'FLAT', 900, snapshot.preferences).remaining, 300)
  session.edit((draft, settings) => {
    draft.envelope.ceilings = []
    settings.assemblyLinks = []
  })
  await session.flush()
  const state = await repo.getMeasurementContext(job.id)
  assert.equal(state.job.envelope.ceilings.length, 0)
  assert.equal(state.settings.assemblyLinks.length, 0)
})

test('shared map references trigger an overlap warning instead of invented allocation', () => {
  const job = createAuditJob()
  const first = createAtticAssembly(job, 'FLAT'), second = createAtticAssembly(job, 'FLAT')
  first.area = area(600); second.area = area(300)
  const settings = createMeasurementSettings()
  settings.assemblyLinks = [first, second].map(ceiling => ({ ceilingId: ceiling.id, category: 'FLAT',
    layoutId: 'layout', layoutRevision: 1, objects: [{ floorId: 'attic', objectId: 'flat-one' }] }))
  const summary = atticCoverage(job, 'FLAT', 900, settings)
  assert.equal(summary.overlap, true)
  assert.equal(summary.remaining, null)
  assert.equal(summary.assigned, 900)
  second.area = { state: 'unanswered' }
  assert.equal(atticCoverage(job, 'FLAT', 900, settings).incomplete, true)
  assert.equal(atticCoverage(job, 'FLAT', null, settings).remaining, null)
})

test('revision conflicts retain local edits and allow explicit review, preserving other audit fields', async t => {
  const { repo, job, session } = await createSession(t)
  session.edit(draft => { createAtticAssembly(draft, 'SLOPE').area = area(250) })
  const other = await repo.get(job.id)
  other.building.yearBuilt = answered(1985)
  await repo.save(other)
  await session.flush().catch(() => {})
  assert.equal(session.getSnapshot().dirty, true)
  assert.equal(session.getSnapshot().error.code, 'conflict')
  assert.equal((await repo.get(job.id)).envelope.ceilings.length, 0)
  await session.reviewLatest()
  session.applyReviewed()
  await session.flush()
  const saved = await repo.get(job.id)
  assert.equal(saved.building.yearBuilt.value, 1985)
  assert.equal(saved.envelope.ceilings.length, 1)
})

test('storage failures roll back both stores and remain retryable without losing drafts', async t => {
  const { repo, job, session } = await createSession(t)
  session.edit((draft, settings) => {
    createAtticEntrance(draft).type = answered('pull_down')
    settings.overrides.VAULT = area(175)
  })
  const original = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (value, key) {
    if (this.name === 'measurementSettings') throw new DOMException('Synthetic quota failure', 'QuotaExceededError')
    return key === undefined ? original.call(this, value) : original.call(this, value, key)
  }
  try {
    await session.flush().catch(() => {})
    assert.equal(session.getSnapshot().dirty, true)
    assert.equal((await repo.get(job.id)).envelope.entrances.length, 0)
  } finally { IDBObjectStore.prototype.put = original }
  await session.retry()
  await session.flush()
  assert.equal((await repo.get(job.id)).envelope.entrances.length, 1)
  assert.equal((await repo.getMeasurementContext(job.id)).settings.overrides.VAULT.value.value, 175)
})

test('distinct job IDs isolate stored attic observations and category overrides', async t => {
  const { repo, job, session } = await createSession(t)
  const second = createAuditJob()
  await repo.create(second)
  session.edit((draft, settings) => {
    createAtticAssembly(draft, 'VAULT')
    settings.overrides.VAULT = area(175)
  })
  await session.flush()
  assert.equal((await repo.get(second.id)).envelope.ceilings.length, 0)
  assert.equal((await repo.getMeasurementContext(second.id)).settings, null)
  assert.equal((await repo.get(job.id)).envelope.ceilings.length, 1)
})

test('centralized insulation, thickness, R-value, framing and spacing presets retain PDF aliases without Snugg assumptions', () => {
  assert.deepEqual(insulationOptions.map(item => item.legacyAlias).filter(Boolean), ['N', 'FG', 'BFG', 'RF', 'CE', 'SPF', 'R'])
  assert.equal(insulationOptions.find(item => item.code === 'other').label, 'Other')
  assert.ok(thicknessPresets.includes('3.5') && thicknessPresets.includes('16'))
  assert.ok(rValuePresets.includes('38') && rValuePresets.includes('60'))
  assert.ok(spacingPresets.includes('19.2'))
})

test('Attics overview renders five tabs, four compact categories, sources and summary actions', async t => {
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true, hmr: false, watch: null } })
  t.after(() => server.close())
  const { EnvelopeInformation } = await server.ssrLoadModule('/src/audit-shell/envelope/EnvelopeInformation.tsx')
  const { InsulationAreaCard } = await server.ssrLoadModule('/src/audit-shell/envelope/InsulationAreaCard.tsx')
  const { repo, job, session } = await createSession(t)
  await repo.saveLayout(job.id, null, project())
  await session.load()
  session.edit(draft => { createAtticAssembly(draft, 'FLAT').area = area(600); createAtticEntrance(draft) })
  const html = renderToStaticMarkup(createElement(EnvelopeInformation, { session, snapshot: session.getSnapshot() }))
  assert.equal((html.match(/role="tab"/g) ?? []).length, 5)
  for (const category of ['FLAT', 'SLOPE', 'KNEE WALL', 'VAULT']) assert.match(html, new RegExp(`aria-pressed="${category === 'FLAT'}" data-value="${category}"`))
  assert.match(html, /Flat attic/)
  assert.match(html, /From Home Layout/)
  assert.match(html, /Storage already excluded: 100 ft²/)
  assert.match(html, /300 ft² remaining/)
  assert.match(html, /Add insulation area|Attic entrances/)
  assert.doesNotMatch(html, /audit-attic-modal|Framing depth|Coverage area/)
  assert.doesNotMatch(html, /Layout Revision|Revision \d|home-layout-metrics-and/)
  const ceiling = session.getSnapshot().draft.envelope.ceilings[0]
  assert.match(html, /Missing: insulation type, depth/)
  const card = renderToStaticMarkup(createElement(InsulationAreaCard, { ceiling, category: 'FLAT', title: 'Insulation area 1', open: true,
    session, snapshot: session.getSnapshot(), mappedArea: () => 100, remaining: 300, onOpen: () => {}, onClose: () => {} }))
  for (const text of ['Depth', 'R-value', 'Condition', 'Framing size', 'Framing spacing', 'Area notes']) assert.match(card, new RegExp(text))
  assert.match(card, /FLAT<small>[^<]*100 ft²/)
  assert.doesNotMatch(card, /<dialog|Framing type|Trusses|Level attic|flat-one|flat-two/)
})

test('edits to every audit part made while a save is running survive it', async t => {
  const { repo, job } = await createSession(t)
  let release
  const slow = Object.create(repo)
  slow.getMeasurementContext = id => repo.getMeasurementContext(id)
  slow.saveAtticSnapshot = async (...args) => { const saved = await repo.saveAtticSnapshot(...args); await new Promise(resolve => { release = resolve }); return saved }
  const session = new AtticSession(job.id, slow, () => {})
  await session.load()
  const system = hvacSchema.create(); system.id = 'system'
  session.edit(draft => { draft.hvacSystems.push(system) })
  const saving = session.save()
  while (!release) await new Promise(resolve => setTimeout(resolve, 5))
  session.edit(draft => { draft.hvacSystems[0].heating.identity.model = answered('H-1') })
  slow.saveAtticSnapshot = (...args) => repo.saveAtticSnapshot(...args)
  release(); await saving; await session.flush()
  assert.equal((await repo.get(job.id)).hvacSystems[0].heating.identity.model.value, 'H-1')
  session.guard('card', 'Correct this first')
  await assert.rejects(session.flush(), /Correct this first/)
  session.guard('card', null); await session.flush(); session.dispose()
})
