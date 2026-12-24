import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { IDBFactory } from 'fake-indexeddb'
import { answered } from '../src/domain/audit/fields.ts'
import { AUDIT_SCHEMA_VERSION, createAuditJob, parseAuditJob } from '../src/domain/audit/model.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { AtticSession } from '../src/audit-shell/envelope/AtticSession.ts'
import { createMeasurementSettings } from '../src/measurements/model.ts'
import { floorCategories, foundationCategories, garageCoverage, garageOverlap, foundationLayoutArea,
  foundationAssemblyActions, foundationAssemblyApplicable,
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
  assert.deepEqual(foundationCategories.map(item => item.code), ['basement', 'crawlspace', 'slab'])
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

test('only current, conflict-free foundation union areas are offered from Home Layout', () => {
  const layout = { id: 'layout-a', revision: 3 }
  const map = { source: { layoutId: 'layout-a', layoutRevision: 3 },
    building: { foundation: { completeCoverage: true,
      footprintArea: 900, areas: { basement: 420.25, crawlspace: 280.75, slab: 199 } },
    values: { 'foundation.basement': { status: 'valid', value: 46.7 },
      'foundation.crawlspace': { status: 'valid', value: 31.2 } } } }
  const snapshot = { layout, map }
  assert.equal(foundationLayoutArea(snapshot, 'basement'), 420.25)
  assert.equal(foundationLayoutArea(snapshot, 'crawlspace'), 280.75)
  map.building.foundation.completeCoverage = false
  assert.equal(foundationLayoutArea(snapshot, 'basement'), null)
  map.building.foundation.completeCoverage = true
  map.building.values['foundation.crawlspace'].status = 'review_required'
  assert.equal(foundationLayoutArea(snapshot, 'crawlspace'), null)
  map.building.values['foundation.crawlspace'].status = 'valid'
  snapshot.layout = { id: 'layout-a', revision: 4 }
  assert.equal(foundationLayoutArea(snapshot, 'basement'), null)
  snapshot.layout = { id: 'layout-b', revision: 3 }
  assert.equal(foundationLayoutArea(snapshot, 'basement'), null)
})

test('conditional foundation insulation never fabricates records or discards inactive saved observations', () => {
  const basement = newFoundation('basement')
  const wall = newFoundationAssembly('wall'), rim = newFoundationAssembly('rim_joist')
  basement.assemblies.push(wall, rim)
  assert.deepEqual(foundationAssemblyActions(basement).map(item => item.type), ['rim_joist'])
  assert.equal(foundationAssemblyApplicable(basement, wall), false)
  assert.equal(foundationAssemblyApplicable(basement, rim), true)
  basement.wallCondition = answered('finished_insulated')
  assert.deepEqual(foundationAssemblyActions(basement).map(item => item.type), ['wall', 'rim_joist'])
  assert.equal(foundationAssemblyApplicable(basement, wall), true)
  basement.wallCondition = answered('fiberglass_blanket')
  assert.equal(foundationAssemblyApplicable(basement, wall), true)
  basement.wallCondition = answered('unfinished')
  assert.equal(foundationAssemblyApplicable(basement, wall), false)
  assert.equal(basement.assemblies[0].id, wall.id)

  const crawl = newFoundation('crawlspace')
  const crawlWall = newFoundationAssembly('wall'), floor = newFoundationAssembly('floor_over')
  crawl.assemblies.push(crawlWall, floor, newFoundationAssembly('rim_joist'))
  assert.deepEqual(foundationAssemblyActions(crawl).map(item => item.type), ['rim_joist'])
  crawl.crawlInsulationConfiguration = answered('exterior_wall')
  assert.equal(foundationAssemblyApplicable(crawl, crawlWall), true)
  assert.equal(foundationAssemblyApplicable(crawl, floor), false)
  crawl.crawlInsulationConfiguration = answered('living_floor')
  assert.deepEqual(foundationAssemblyActions(crawl).map(item => item.type), ['floor_over', 'rim_joist'])
  assert.equal(foundationAssemblyApplicable(crawl, crawlWall), false)
  assert.equal(foundationAssemblyApplicable(crawl, floor), true)
  crawl.crawlInsulationConfiguration = answered('uninsulated')
  assert.equal(crawl.assemblies.length, 3)
  assert.deepEqual(foundationAssemblyActions(crawl).map(item => item.type), ['rim_joist'])

  const slab = newFoundation('slab'), slabAssembly = newFoundationAssembly('slab')
  slab.assemblies.push(slabAssembly)
  assert.deepEqual(foundationAssemblyActions(slab), [])
  slab.slabInsulation = { state: 'unknown', reason: 'Inaccessible' }
  assert.equal(foundationAssemblyApplicable(slab, slabAssembly), false)
  slab.slabInsulation = answered('insulated')
  assert.equal(foundationAssemblyApplicable(slab, slabAssembly), true)
  slab.slabInsulation = answered('uninsulated')
  assert.equal(foundationAssemblyApplicable(slab, slabAssembly), false)
  assert.equal(slab.assemblies[0].id, slabAssembly.id)
})

test('schema 5 foundation migration retains legacy conditioning, rim joists, exact values and observation reasons', () => {
  const job = createAuditJob()
  const basement = newFoundation('basement')
  basement.id = 'existing-basement'
  basement.conditioning = answered('incidental')
  basement.wallCondition = answered('finished_insulated')
  basement.area = area(412.375)
  const wall = newFoundationAssembly('wall')
  wall.id = 'existing-wall'
  wall.insulation[0].material = { state: 'unknown', reason: 'Covered by finish' }
  basement.assemblies.push(wall)
  const unassigned = newUnclassifiedFoundation()
  const rim = newFoundationAssembly('rim_joist')
  unassigned.assemblies.push(rim)
  job.envelope.foundations.push(basement, unassigned)
  const old = structuredClone(job)
  old.schemaVersion = 5
  for (const foundation of old.envelope.foundations) {
    delete foundation.basementConditioning
    delete foundation.crawlInsulationConfiguration
    delete foundation.slabInsulation
    for (const assembly of foundation.assemblies) {
      delete assembly.framing
      delete assembly.slabInsulationLocation
    }
  }
  const migrated = decodeAuditRecord(old)
  assert.equal(migrated.schemaVersion, AUDIT_SCHEMA_VERSION)
  assert.equal(migrated.envelope.foundations[0].id, 'existing-basement')
  assert.equal(migrated.envelope.foundations[0].conditioning.value, 'incidental')
  assert.equal(migrated.envelope.foundations[0].basementConditioning.state, 'unanswered')
  assert.equal(migrated.envelope.foundations[0].area.value.value, 412.375)
  assert.equal(migrated.envelope.foundations[0].assemblies[0].insulation[0].material.reason, 'Covered by finish')
  assert.equal(migrated.envelope.foundations[0].assemblies[0].framing.spacing.state, 'unanswered')
  assert.equal(migrated.envelope.foundations[1].type.state, 'unanswered')
  assert.equal(migrated.envelope.foundations[1].assemblies[0].id, rim.id)
  assert.equal(old.envelope.foundations[0].basementConditioning, undefined)
  assert.equal(parseAuditJob(migrated).envelope.foundations[1].assemblies[0].id, rim.id)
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

test('floor and foundation cards show their focused entries in place without mutating the snapshot', async t => {
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true },
    appType: 'custom' })
  t.after(() => server.close())
  const { FloorsWorkspace, FloorCard } = await server.ssrLoadModule('/src/audit-shell/envelope/FloorsWorkspace.tsx')
  const { FoundationsWorkspace } = await server.ssrLoadModule('/src/audit-shell/envelope/FoundationsWorkspace.tsx')
  const { FoundationCard } = await server.ssrLoadModule('/src/audit-shell/envelope/FoundationsWorkspace.tsx')
  const { OptionalField, InsulationLayers } = await server.ssrLoadModule('/src/audit-shell/envelope/FloorFoundationFields.tsx')
  const job = createAuditJob()
  job.envelope.floors.push(newFloor('over_garage'))
  job.envelope.foundations.push(newFoundation('basement'))
  const snapshot = { draft: job, map: null, layout: null, preferences: createMeasurementSettings() }
  const shared = { session: {}, snapshot, open: true, isNew: false, onOpen: () => {}, onClose: () => {} }
  const alone = (kind, record) => ({ ...shared, snapshot: { ...snapshot, draft: { ...job, envelope: { ...job.envelope, [kind]: [record] } } } })
  job.envelope.floors[0].locationDescription = answered('Legacy floor label')
  job.envelope.foundations[0].location = answered('Legacy foundation label')
  const floors = renderToStaticMarkup(createElement(FloorsWorkspace, { session: {}, snapshot }))
  const foundations = renderToStaticMarkup(createElement(FoundationsWorkspace, { session: {}, snapshot }))
  assert.match(floors, /Floor Above Garage/)
  assert.match(floors, /Floor Above Unconditioned Crawlspace/)
  assert.doesNotMatch(foundations, /<strong>Rim Joists<\/strong>/)
  assert.match(foundations, /How the home divides between types is set in Building/)
  assert.doesNotMatch(floors + foundations, /Legacy floor label|Legacy foundation label/)
  const floorModal = renderToStaticMarkup(createElement(FloorCard, { ...shared, floor: job.envelope.floors[0], mapped: null }))
  assert.match(floorModal, /Floor area.*Framing size.*Framing spacing/s)
  assert.match(floorModal, /Floor Above Garage/)
  assert.doesNotMatch(floorModal, /Location \/ identifier|Legacy floor label|Add insulation layer/)
  assert.match(floorModal, /Not observed/)
  assert.doesNotMatch(floorModal, /Observation options/)
  assert.match(floorModal, /in o\.c\./)
  assert.doesNotMatch(floorModal, /Framing type|Trusses|<dialog/)
  const legacyFloor = structuredClone(job.envelope.floors[0])
  legacyFloor.insulation.push(newInsulation())
  const legacyModal = renderToStaticMarkup(createElement(FloorCard, { ...alone('floors', legacyFloor), floor: legacyFloor, mapped: null }))
  assert.match(legacyModal, /Existing multiple insulation layers are retained separately/)
  assert.match(legacyModal, /Insulation layer 1/)
  assert.match(legacyModal, /Insulation layer 2/)
  assert.doesNotMatch(legacyModal, /Add insulation layer/)
  assert.equal(job.envelope.floors[0].area.state, 'unanswered')
  const modal = renderToStaticMarkup(createElement(FoundationCard, { ...shared, foundation: newFoundation('basement'), isNew: true }))
  assert.match(modal, /Add rim joist insulation/)
  assert.doesNotMatch(modal, /Add basement wall insulation/)
  assert.match(modal, /Intentional with Continuous Circulation/)
  assert.match(modal, /Add rim joist insulation/)
  assert.doesNotMatch(modal, /Location \/ identifier|Legacy foundation label/)
  assert.match(modal, /Basement Assessment/)
  assert.doesNotMatch(modal, /Insulation assembly location|Observation options/)
  const insulated = newFoundation('basement')
  insulated.wallCondition = answered('fiberglass_blanket')
  const conditioned = renderToStaticMarkup(createElement(FoundationCard, { ...shared, foundation: insulated, isNew: true }))
  assert.match(conditioned, /Add basement wall insulation/)
  const slab = newFoundation('slab')
  const slabModal = renderToStaticMarkup(createElement(FoundationCard, { ...shared, foundation: slab, isNew: true }))
  assert.match(slabModal, /Insulated|Uninsulated|Unknown/)
  assert.doesNotMatch(slabModal, /Add slab insulation|Wall \/ edge linear length/)
  const text = renderToStaticMarkup(createElement(OptionalField, {
    label: 'Location', value: answered('North'), onChange: () => {},
  }))
  assert.equal((text.match(/<select/g) ?? []).length, 0)
  const choice = renderToStaticMarkup(createElement(OptionalField, {
    label: 'Conditioning', value: { state: 'unknown', reason: '' }, observations: true,
    options: [{ code: 'conditioned', label: 'Conditioned' }], onChange: () => {},
  }))
  assert.equal((choice.match(/<select/g) ?? []).length, 1)
  assert.match(choice, /role="group" aria-label="Conditioning"/)
  assert.match(choice, /Unknown/)
  const layers = renderToStaticMarkup(createElement(InsulationLayers, {
    layers: [newFoundationAssembly('wall').insulation[0]], onChange: () => {}, onInvalid: () => {},
  }))
  assert.doesNotMatch(layers, /Condition observation observation/)
  assert.doesNotMatch(layers, /Other observations/)
  assert.match(layers, /Good|Fair|Poor/)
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

test('foundation cards show mapped source, manual discrepancy, conditional controls and legacy records', async t => {
  const server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true },
    appType: 'custom' })
  t.after(() => server.close())
  const { FoundationCard, FoundationsWorkspace } = await server.ssrLoadModule(
    '/src/audit-shell/envelope/FoundationsWorkspace.tsx')
  const job = createAuditJob()
  const basement = newFoundation('basement')
  basement.area = area(450.25)
  basement.assemblies.push(newFoundationAssembly('wall'))
  const crawl = newFoundation('crawlspace')
  crawl.crawlInsulationConfiguration = answered('living_floor')
  const slab = newFoundation('slab')
  slab.slabInsulation = { state: 'unknown', reason: 'Inaccessible finish' }
  const legacy = newUnclassifiedFoundation()
  legacy.assemblies.push(newFoundationAssembly('rim_joist'))
  job.envelope.foundations.push(basement, crawl, slab, legacy)
  const snapshot = { draft: job, preferences: createMeasurementSettings(), layout: { id: 'layout', revision: 2 },
    map: { source: { layoutId: 'layout', layoutRevision: 2 },
      building: { foundation: { completeCoverage: true, areas: { basement: 420.25, crawlspace: 280.5 } },
        values: { 'foundation.basement': { status: 'valid' }, 'foundation.crawlspace': { status: 'valid' } } } } }
  const render = record => renderToStaticMarkup(createElement(FoundationCard, { foundation: record, isNew: false, open: true, snapshot, session: {}, onOpen: () => {}, onClose: () => {} }))
  const basementHtml = render(basement)
  assert.match(basementHtml, /From Home Layout: 420 ft²/)
  assert.match(basementHtml, /Your value differs by 30 ft²/)
  assert.match(basementHtml, /Use Layout Value/)
  assert.match(basementHtml, /Saved · not currently applicable/)
  assert.match(basementHtml, /Add rim joist insulation/)
  assert.doesNotMatch(basementHtml, /Add basement wall insulation/)
  const crawlHtml = render(crawl)
  assert.match(crawlHtml, /Add floor above crawlspace insulation/)
  assert.doesNotMatch(crawlHtml, /Add crawlspace wall insulation/)
  assert.match(crawlHtml, /Crawlspace ventilation \/ conditioning/)
  assert.match(crawlHtml, /Add rim joist insulation/)
  const slabHtml = render(slab)
  assert.match(slabHtml, /Inaccessible finish|Unknown/)
  assert.doesNotMatch(slabHtml, /Add slab insulation|Wall \/ edge linear length/)
  const workspace = renderToStaticMarkup(createElement(FoundationsWorkspace, { session: {}, snapshot }))
  assert.match(workspace, /Unassigned foundation records/)
  assert.match(workspace, /Associate with foundation/)
  assert.match(workspace, /450 ft²/)
  assert.doesNotMatch(workspace, /<strong>Rim Joists<\/strong>/)
  // A basement in the layout is a detected type with an area, not a finished assessment and not a missing one.
  const empty = { ...snapshot, draft: { ...job, envelope: { ...job.envelope, foundations: [] } } }
  const detected = renderToStaticMarkup(createElement(FoundationsWorkspace, { session: {}, snapshot: empty }))
  assert.match(detected, /In Home Layout · not assessed yet/)
  assert.match(detected, /420 ft² of basement<\/b> from Home Layout/)
  assert.doesNotMatch(detected, /Not applicable/)
})
