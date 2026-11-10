import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { createAuditJob } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { createMeasurementSettings } from '../src/measurements/model.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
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
  const repo = new IndexedDbAuditRepository({
    indexedDB: factory, databaseName: `audit-app-audit-records-test-attics-${crypto.randomUUID()}`,
  })
  await repo.create(job)
  t.after(() => repo.close())
  return { repo, factory, job }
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

test('Attics editor renders five wrapping tabs, three categories, compact sources and repeatable cards', async t => {
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true, hmr: false, watch: null } })
  t.after(() => server.close())
  const { EnvelopeInformation } = await server.ssrLoadModule('/src/audit-shell/envelope/EnvelopeInformation.tsx')
  const { repo, job, session } = await createSession(t)
  await repo.saveLayout(job.id, null, project())
  await session.load()
  session.edit(draft => { createAtticAssembly(draft, 'FLAT').area = area(600); createAtticEntrance(draft) })
  const html = renderToStaticMarkup(createElement(EnvelopeInformation, { session, snapshot: session.getSnapshot() }))
  assert.equal((html.match(/role="tab"/g) ?? []).length, 5)
  assert.match(html, /FLAT area|SLOPE|VAULT/)
  assert.match(html, /From Home Layout/)
  assert.match(html, /Storage excluded from Flat: 100 sq ft/)
  assert.match(html, /Remaining 300 sq ft/)
  assert.match(html, /Add insulation area|Attic entrances|Delete insulation area/)
  assert.doesNotMatch(html, /Layout Revision|Revision \d|home-layout-metrics-and/)
})
