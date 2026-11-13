import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { IDBFactory } from 'fake-indexeddb'
import { answered } from '../src/domain/audit/fields.ts'
import { createAuditJob, parseAuditJob } from '../src/domain/audit/model.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { AtticSession } from '../src/audit-shell/envelope/AtticSession.ts'
import { floorCategories, foundationCategories, garageCoverage, garageOverlap,
  floorTitle, foundationTitle, foundationAssemblyTitle, newFloor, newFoundation, newFoundationAssembly,
  newInsulation, newUnclassifiedFoundation } from '../src/audit-shell/envelope/floorFoundationModel.ts'

const area = value => answered({ kind: 'exact', value, unit: 'sq_ft' })
test('floor and foundation records use canonical arrays, stable IDs and exact units', () => {
  const job = createAuditJob()
  const floor = newFloor('over_garage')
  assert.equal(floor.area.state, 'unanswered')
  floor.area = area(121.5)
  floor.insulation[0].thickness = answered({ kind: 'exact', value: 3.75, unit: 'in' })
  const foundation = newFoundation('crawlspace')
  assert.equal(foundation.area.state, 'unanswered')
  assert.equal(foundation.wallLength.state, 'unanswered')
  foundation.crawlCondition = answered('vented_summer')
  const rim = newFoundationAssembly('rim_joist')
  assert.equal(rim.floorArea.state, 'unanswered')
  assert.equal(rim.linearLength.state, 'unanswered')
  rim.linearLength = answered({ kind: 'exact', value: 33.25, unit: 'ft' })
  foundation.assemblies.push(rim, newFoundationAssembly('floor_over'))
  job.envelope.floors.push(floor)
  job.envelope.foundations.push(foundation)
  const saved = parseAuditJob(job)
  assert.equal(saved.envelope.floors[0].id, floor.id)
  assert.equal(saved.envelope.floors[0].insulation[0].thickness.value.value, 3.75)
  assert.equal(saved.envelope.foundations[0].assemblies[0].id, rim.id)
  assert.equal(saved.envelope.foundations[0].assemblies[0].linearLength.value.unit, 'ft')
  assert.notEqual(newFloor('over_garage').id, floor.id)
  assert.deepEqual(floorCategories.map(item => item.code), ['over_garage', 'cantilever', 'over_crawlspace', 'other'])
  assert.deepEqual(foundationCategories.map(item => item.code), ['basement', 'crawlspace', 'rim_joist', 'slab'])
})

test('garage floor area uses verified conditioned overlap only, never garage footprint', () => {
  const layout = { id: crypto.randomUUID(), revision: 3 }
  const snapshot = { layout, map: { source: { layoutId: layout.id, layoutRevision: 3 },
    building: { values: { floorAboveGarageArea: { value: 80, status: 'valid' },
      garageArea: { value: 200, status: 'valid' } } } } }
  assert.equal(garageOverlap(snapshot), 80)
  const one = newFloor('over_garage'), two = newFloor('over_garage')
  one.area = area(30); two.area = area(65)
  assert.deepEqual(garageCoverage([one, two], 80), { assigned: 95, incomplete: false, difference: 15 })
  snapshot.map.building.values.floorAboveGarageArea.status = 'review_required'
  assert.equal(garageOverlap(snapshot), null)
  snapshot.map.building.values.floorAboveGarageArea.status = 'valid'
  snapshot.layout.revision = 4
  assert.equal(garageOverlap(snapshot), null)
})

test('floor and foundation modal saves commit atomically, keep IDs and preserve other envelope data', async t => {
  const repo = new IndexedDbAuditRepository({ indexedDB: new IDBFactory(),
    databaseName: `audit-app-audit-records-test-floor-foundation-${crypto.randomUUID()}` })
  t.after(() => repo.close())
  const job = createAuditJob()
  await repo.create(job)
  const session = new AtticSession(job.id, repo, () => {})
  t.after(() => session.dispose())
  await session.load()
  const floor = newFloor('cantilever')
  const foundation = newUnclassifiedFoundation()
  const rim = newFoundationAssembly('rim_joist')
  foundation.assemblies.push(rim)
  await session.saveModal(next => { next.envelope.floors.push(floor); next.envelope.foundations.push(foundation) })
  assert.equal((await repo.getMeasurementContext(job.id)).job.envelope.floors[0].id, floor.id)
  assert.equal(session.getSnapshot().draft.envelope.foundations[0].assemblies[0].id, rim.id)
  await session.saveModal(next => { next.envelope.floors[0].area = area(19.25) })
  await session.saveModal(next => {
    next.envelope.foundations[0].assemblies.push(newFoundationAssembly('wall'))
  })
  const updated = (await repo.getMeasurementContext(job.id)).job
  assert.equal(updated.envelope.floors[0].area.value.value, 19.25)
  assert.equal(updated.envelope.foundations[0].assemblies[0].id, rim.id)
  assert.equal(updated.envelope.foundations[0].assemblies.length, 2)
  await session.saveModal(next => { next.envelope.floors.splice(0, 1) })
  assert.equal((await repo.getMeasurementContext(job.id)).job.envelope.floors.length, 0)
  assert.equal((await repo.getMeasurementContext(job.id)).job.envelope.foundations.length, 1)
  assert.equal((await repo.getMeasurementContext(job.id)).job.envelope.foundations[0].assemblies.length, 2)
})

test('floor and foundation workspaces render their focused categories without mutating snapshot', async t => {
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true },
    appType: 'custom' })
  t.after(() => server.close())
  const { FloorsWorkspace, FloorModal } = await server.ssrLoadModule('/src/audit-shell/envelope/FloorsWorkspace.tsx')
  const { FoundationsWorkspace } = await server.ssrLoadModule('/src/audit-shell/envelope/FoundationsWorkspace.tsx')
  const { FoundationModal } = await server.ssrLoadModule('/src/audit-shell/envelope/FoundationsWorkspace.tsx')
  const { OptionalField, InsulationLayers } = await server.ssrLoadModule('/src/audit-shell/envelope/FloorFoundationFields.tsx')
  const job = createAuditJob()
  job.envelope.floors.push(newFloor('over_garage'))
  job.envelope.foundations.push(newFoundation('basement'))
  const snapshot = { draft: job, map: null, layout: null }
  job.envelope.floors[0].locationDescription = answered('Legacy floor label')
  job.envelope.foundations[0].location = answered('Legacy foundation label')
  const floors = renderToStaticMarkup(createElement(FloorsWorkspace, { session: {}, snapshot }))
  const foundations = renderToStaticMarkup(createElement(FoundationsWorkspace, { session: {}, snapshot }))
  assert.match(floors, /Floor Above Garage/)
  assert.match(floors, /Floor Above Unconditioned Crawlspace/)
  assert.match(foundations, /Rim Joists/)
  assert.match(foundations, /Foundation distribution percentages/)
  assert.doesNotMatch(floors + foundations, /Legacy floor label|Legacy foundation label/)
  const floorModal = renderToStaticMarkup(createElement(FloorModal, {
    initial: job.envelope.floors[0], isNew: false, snapshot, mapped: null, session: {}, onClose: () => {},
  }))
  assert.match(floorModal, /Effective area|Framing depth|Framing spacing/)
  assert.match(floorModal, /Floor Above Garage/)
  assert.doesNotMatch(floorModal, /Location \/ identifier|Legacy floor label|Add insulation layer/)
  assert.equal((floorModal.match(/aria-label="Effective area observation"/g) ?? []).length, 1)
  const legacyFloor = structuredClone(job.envelope.floors[0])
  legacyFloor.insulation.push(newInsulation())
  const legacyModal = renderToStaticMarkup(createElement(FloorModal, {
    initial: legacyFloor, isNew: false, snapshot, mapped: null, session: {}, onClose: () => {},
  }))
  assert.match(legacyModal, /Existing multiple insulation layers are retained separately/)
  assert.match(legacyModal, /Insulation layer 1/)
  assert.match(legacyModal, /Insulation layer 2/)
  assert.doesNotMatch(legacyModal, /Add insulation layer/)
  assert.equal(job.envelope.floors[0].area.state, 'unanswered')
  const modal = renderToStaticMarkup(createElement(FoundationModal, {
    editor: { kind: 'foundation', record: newFoundation('basement'), isNew: true },
    session: {}, onClose: () => {},
  }))
  assert.match(modal, /Add basement wall insulation/)
  assert.match(modal, /Add rim joist insulation/)
  assert.doesNotMatch(modal, /Location \/ identifier|Legacy foundation label/)
  assert.match(modal, /Basement Assessment/)
  assert.doesNotMatch(modal, /Foundation notes observation/)
  const text = renderToStaticMarkup(createElement(OptionalField, {
    label: 'Location', value: answered('North'), onChange: () => {},
  }))
  assert.equal((text.match(/<select/g) ?? []).length, 0)
  const choice = renderToStaticMarkup(createElement(OptionalField, {
    label: 'Conditioning', value: { state: 'unknown', reason: '' }, observations: true,
    options: [{ code: 'conditioned', label: 'Conditioned' }], onChange: () => {},
  }))
  assert.equal((choice.match(/<select/g) ?? []).length, 0)
  assert.match(choice, /role="group" aria-label="Conditioning"/)
  assert.match(choice, /Unknown/)
  const layers = renderToStaticMarkup(createElement(InsulationLayers, {
    layers: [newFoundationAssembly('wall').insulation[0]], onChange: () => {}, onInvalid: () => {},
  }))
  assert.doesNotMatch(layers, /Condition observation observation/)
  assert.match(layers, /Other observations/)
  assert.doesNotMatch(layers, /Thickness observation.*<select/s)
})

test('type-derived titles and legacy multi-layer records survive canonical reload without duplicate names', () => {
  const floor = newFloor('cantilever')
  const basement = newFoundation('basement')
  const wall = newFoundationAssembly('wall')
  floor.locationDescription = answered('Original floor identifier')
  basement.location = answered('Original foundation identifier')
  floor.insulation.push(newInsulation())
  wall.insulation.push(newInsulation())
  basement.assemblies.push(wall)
  const job = createAuditJob()
  job.envelope.floors.push(floor)
  job.envelope.foundations.push(basement)
  const restored = parseAuditJob(JSON.parse(JSON.stringify(job)))
  assert.equal(floorTitle(restored.envelope.floors[0]), 'Cantilever / Overhang')
  assert.equal(foundationTitle(restored.envelope.foundations[0]), 'Basement Assessment')
  assert.equal(foundationAssemblyTitle(restored.envelope.foundations[0].assemblies[0],
    restored.envelope.foundations[0]), 'Basement Wall Insulation')
  assert.equal(restored.envelope.floors[0].locationDescription.value, 'Original floor identifier')
  assert.equal(restored.envelope.foundations[0].location.value, 'Original foundation identifier')
  assert.deepEqual(restored.envelope.floors[0].insulation.map(layer => layer.id), floor.insulation.map(layer => layer.id))
  assert.deepEqual(restored.envelope.foundations[0].assemblies[0].insulation.map(layer => layer.id),
    wall.insulation.map(layer => layer.id))
})
