import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { answered } from '../src/domain/audit/fields.ts'
import { AUDIT_SCHEMA_VERSION, createAuditJob, hvacSchema, parseAuditJob } from '../src/domain/audit/model.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { applyZoneSpaces, assignSystemZone, createZone, equipmentLoad, layoutSpaces, removeZone,
  validateZones, zoneAllocation, zoneNumber, zoneStyle } from '../src/domain/hvac/zones.ts'
import { validateMechanical } from '../src/audit-shell/mechanical/mechanicalModel.ts'

const rect = (id, x, y, width, height, metadata = {}) =>
  ({ id, type: 'rectangle', x, y, width, height, rotation: 0, label: id, metadata })
const floor = (id, name, entities, extra = {}) =>
  ({ id, name, entities, wallPoints: [], wallSegments: [], ...extra })
const project = (floors) => ({ projectId: 'zones', projectName: 'House', address: '', orientation: 'N',
  averageCeilingHeightFt: 8, activeFloorId: floors[0]?.id ?? '', metadata: {}, floors })
const twoStory = () => project([
  floor('f1', '1st Floor', [rect('kitchen', 0, 0, 30, 40)], { floorPreset: 'FIRST_FLOOR' }),
  floor('f2', '2nd Floor', [rect('bed', 0, 0, 20, 40)], { floorPreset: 'SECOND_FLOOR' }),
])
const system = (category, type) => {
  const item = hvacSchema.create()
  item.category = answered(category)
  item.type = answered(type)
  return item
}

test('schema 13 records migrate to unzoned equipment without losing legacy load shares', () => {
  const job = createAuditJob()
  const furnace = system('heating_only', 'furnace')
  furnace.heatingLoadPercent = answered(70)
  const legacy = structuredClone({ ...job, schemaVersion: 13, hvacSystems: [furnace] })
  delete legacy.hvacZones
  for (const key of ['hvacZoneId', 'zoneHeatingSharePercent', 'zoneCoolingSharePercent']) delete legacy.hvacSystems[0][key]
  const migrated = decodeAuditRecord(legacy)
  assert.equal(migrated.schemaVersion, AUDIT_SCHEMA_VERSION)
  assert.deepEqual(migrated.hvacZones, [])
  assert.deepEqual(migrated.hvacSystems[0].heatingLoadPercent, answered(70))
  assert.equal(migrated.hvacSystems[0].hvacZoneId.state, 'unanswered')
})

test('zone references are enforced and one space may belong to several zones', () => {
  const job = createAuditJob()
  const one = createZone(job), two = createZone(job)
  one.spaces.push({ floorId: 'f1', objectId: 'kitchen' })
  two.spaces.push({ floorId: 'f1', objectId: 'kitchen' })
  assert.doesNotThrow(() => parseAuditJob(job))
  two.spaces.push({ floorId: 'f1', objectId: 'kitchen' })
  assert.throws(() => parseAuditJob(job), /listed twice in one HVAC zone/)
  two.spaces = []
  const furnace = system('heating_only', 'furnace')
  furnace.hvacZoneId = answered('missing-zone')
  job.hvacSystems.push(furnace)
  assert.throws(() => parseAuditJob(job), /Missing HVAC zone/)
  furnace.hvacZoneId = answered(two.id)
  assert.equal(zoneNumber(parseAuditJob(job), two.id), 2)
  assert.notEqual(zoneStyle(1).color, zoneStyle(2).color)
  assert.equal(zoneStyle(7).color, zoneStyle(1).color)
  assert.equal(zoneStyle(7).dashed, true)
})

test('layout spaces use conditioned rectangles only, with later rectangles owning overlaps', () => {
  const spaces = layoutSpaces(project([
    floor('f1', '1st Floor', [rect('a', 0, 0, 10, 10), rect('b', 5, 0, 10, 10),
      rect('porch', 20, 0, 10, 10, { unconditioned: true })]),
    floor('garage', 'Garage', [rect('g', 0, 0, 10, 10)], { unconditioned: true }),
  ]))
  assert.equal(spaces.totalAreaFt2, 150)
  assert.equal(spaces.byKey.get('f1/a').areaFt2, 50)
  assert.equal(spaces.byKey.get('f1/b').areaFt2, 100)
  assert.equal(spaces.byKey.has('f1/porch'), false)
  assert.equal(spaces.byKey.has('garage/g'), false)
})

test('area-based estimates allocate heating and cooling independently and flag gaps', () => {
  const job = createAuditJob()
  const one = createZone(job), two = createZone(job)
  one.spaces.push({ floorId: 'f1', objectId: 'kitchen' })
  two.spaces.push({ floorId: 'f2', objectId: 'bed' })
  let allocation = zoneAllocation(job, twoStory())
  assert.deepEqual(allocation.zones.map(zone => [zone.areaFt2, zone.heating.estimate, zone.cooling.estimate]),
    [[1200, 60, 60], [800, 40, 40]])
  assert.equal(allocation.heating.status, 'complete')
  assert.equal(allocation.cooling.status, 'complete')

  const furnace = system('heating_only', 'furnace'), ac = system('cooling_only', 'central_ac')
  const baseboard = system('heating_only', 'resistance')
  job.hvacSystems.push(furnace, ac, baseboard)
  assignSystemZone(job, furnace.id, one.id)
  assignSystemZone(job, ac.id, one.id)
  assignSystemZone(job, baseboard.id, two.id)
  allocation = zoneAllocation(job, twoStory())
  assert.deepEqual(allocation.zones.map(zone => [zone.heating.effective, zone.cooling.effective]), [[60, 60], [40, 0]])
  assert.equal(allocation.cooling.status, 'partial')
  assert.equal(allocation.heating.status, 'complete')
  assert.deepEqual(equipmentLoad(job, allocation, furnace, 'heating'), { percent: 60, basis: 'zone' })
  assert.deepEqual(equipmentLoad(job, allocation, ac, 'heating'), { percent: null, basis: 'none' })

  two.heatingLoadPercent = answered(30)
  allocation = zoneAllocation(job, twoStory())
  assert.deepEqual(allocation.zones.map(zone => [zone.heating.manual, zone.heating.estimate, zone.heating.effective]),
    [[null, 70, 70], [30, 40, 30]])
  assert.equal(allocation.heating.status, 'complete')
  ac.category = answered('heating_cooling')
  one.coolingLoadPercent = answered(50)
  allocation = zoneAllocation(job, twoStory())
  assert.equal(allocation.cooling.allocated, 50)
  assert.equal(allocation.cooling.status, 'partial')
  ac.category = answered('cooling_only')
  one.coolingLoadPercent = { state: 'unanswered' }
  two.heatingLoadPercent = answered(10)
  one.heatingLoadPercent = answered(80)
  allocation = zoneAllocation(job, twoStory())
  assert.equal(allocation.heating.allocated, 90)
  assert.ok(allocation.issues.some(issue => /Heating allocation is incomplete/.test(issue.message)))
  one.heatingLoadPercent = answered(95)
  assert.throws(() => validateZones(job), /exceed 100%/)
  assert.throws(() => validateMechanical(job), /exceed 100%/)
})

test('unassigned and stale spaces remain visible instead of being treated as complete', () => {
  const job = createAuditJob()
  const zone = createZone(job)
  zone.spaces.push({ floorId: 'f1', objectId: 'kitchen' }, { floorId: 'f1', objectId: 'deleted-room' })
  const allocation = zoneAllocation(job, twoStory())
  assert.equal(allocation.unassignedAreaFt2, 800)
  assert.deepEqual(allocation.unassignedSpaces.map(space => space.objectId), ['bed'])
  assert.deepEqual(allocation.zones[0].staleSpaces, [{ floorId: 'f1', objectId: 'deleted-room' }])
  assert.equal(allocation.heating.status, 'partial')
  assert.ok(allocation.issues.some(issue => /800 sq ft/.test(issue.message)))
  const unmapped = zoneAllocation(job, null)
  assert.equal(unmapped.mapped, false)
  assert.equal(unmapped.zones[0].heating.estimate, null)
})

test('several systems in a zone split its load; legacy unzoned equipment keeps its own share', () => {
  const job = createAuditJob()
  const zone = createZone(job)
  zone.spaces.push({ floorId: 'f1', objectId: 'kitchen' })
  const pump = system('heating_cooling', 'central_heat_pump'), strip = system('heating_only', 'resistance')
  const legacy = system('heating_only', 'boiler')
  legacy.heatingLoadPercent = answered(25)
  job.hvacSystems.push(pump, strip, legacy)
  assignSystemZone(job, pump.id, zone.id)
  assignSystemZone(job, strip.id, zone.id)
  let allocation = zoneAllocation(job, twoStory())
  assert.equal(allocation.zones[0].heating.effective, 60)
  assert.deepEqual(equipmentLoad(job, allocation, pump, 'heating'), { percent: null, basis: 'none' })
  assert.ok(allocation.issues.some(issue => /split the heating load/.test(issue.message)))
  pump.zoneHeatingSharePercent = answered(75)
  strip.zoneHeatingSharePercent = answered(25)
  allocation = zoneAllocation(job, twoStory())
  assert.deepEqual(equipmentLoad(job, allocation, pump, 'heating'), { percent: 45, basis: 'zone_share' })
  assert.deepEqual(equipmentLoad(job, allocation, pump, 'cooling'), { percent: 60, basis: 'zone' })
  assert.deepEqual(equipmentLoad(job, allocation, legacy, 'heating'), { percent: 25, basis: 'equipment' })
  strip.zoneHeatingSharePercent = answered(50)
  assert.throws(() => validateZones(job), /shares within a zone/)
})

test('removing a zone renumbers later zones with their own spaces and equipment', () => {
  const job = createAuditJob()
  const one = createZone(job), two = createZone(job)
  two.spaces.push({ floorId: 'f2', objectId: 'bed' })
  const furnace = system('heating_only', 'furnace'), boiler = system('heating_only', 'boiler')
  job.hvacSystems.push(furnace, boiler)
  assignSystemZone(job, furnace.id, one.id)
  assignSystemZone(job, boiler.id, two.id)
  removeZone(job, one.id)
  const saved = parseAuditJob(job)
  assert.equal(zoneNumber(saved, two.id), 1)
  assert.deepEqual(saved.hvacZones[0].spaces, [{ floorId: 'f2', objectId: 'bed' }])
  assert.equal(saved.hvacSystems[0].hvacZoneId.state, 'unanswered')
  assert.deepEqual(saved.hvacSystems[1].hvacZoneId, answered(two.id))
})

test('map edits merge onto the latest audit, add spaces to several zones and keep equipment links', async t => {
  const repo = new IndexedDbAuditRepository({ indexedDB: new IDBFactory(),
    databaseName: `audit-app-audit-records-test-zones-${crypto.randomUUID()}` })
  t.after(() => repo.close())
  const created = await repo.create(createAuditJob())
  const zone = createZone(created)
  zone.spaces.push({ floorId: 'f1', objectId: 'kitchen' })
  const furnace = system('heating_only', 'furnace')
  created.hvacSystems.push(furnace)
  assignSystemZone(created, furnace.id, zone.id)
  const saved = await repo.save(created)
  const latest = await repo.get(saved.id)
  applyZoneSpaces(latest, [{ id: 'new-zone', spaces: [{ floorId: 'f1', objectId: 'kitchen' },
    { floorId: 'f2', objectId: 'bed' }, { floorId: 'f2', objectId: 'gone' }] }], twoStory())
  const merged = await repo.save(latest)
  assert.deepEqual(merged.hvacZones.map(item => [item.id, item.spaces.map(space => space.objectId)]),
    [[zone.id, ['kitchen']], ['new-zone', ['kitchen', 'bed']]])
  assert.deepEqual(merged.hvacSystems[0].hvacZoneId, answered(zone.id))
})

test('former Heating, Cooling and Distribution locations and notes resolve to Zones', async () => {
  const { readWorkspacePreference, workspacePreferenceKey } = await import('../src/audit-shell/workspacePreference.ts')
  const { noteBindings } = await import('../src/audit-shell/attachments/noteBindings.ts')
  const stored = new Map([[workspacePreferenceKey('job-1'), JSON.stringify({ section: 'hvac-dhw', subsections: { 'hvac-dhw': 'distribution' } })]])
  assert.equal(readWorkspacePreference({ getItem: key => stored.get(key) ?? null }, 'job-1').subsections['hvac-dhw'], 'zones')
  const job = createAuditJob()
  job.contextualNotes.push({ id: 'legacy-note', section: 'hvac-dhw', subsection: 'cooling', floorId: null,
    text: answered('Condenser fins bent'), createdAt: job.createdAt })
  const zone = createZone(job)
  zone.notes = answered('Upstairs runs warm')
  const bindings = noteBindings(job, 'hvac-dhw', [{ id: 'zones', navLabel: 'Zones' }, { id: 'water', navLabel: 'Water Heating' }])
  assert.deepEqual(bindings.filter(item => item.subsection === 'zones').map(item => [item.label, item.read.value]), [
    ['General Zones notes', undefined], ['Earlier Cooling notes', 'Condenser fins bent'], ['Zone 1 - Zone notes', 'Upstairs runs warm'],
  ])
})

test('reports name zones and summarize assigned spaces without layout identifiers', async () => {
  const { normalizeReport } = await import('../src/audit-shell/review/reportData.ts')
  const job = createAuditJob()
  job.equipmentScope.hvac = answered(true)
  const zone = createZone(job)
  zone.spaces.push({ floorId: 'f1', objectId: 'kitchen' }, { floorId: 'f2', objectId: 'bed' })
  zone.heatingLoadPercent = answered(60)
  const furnace = system('heating_only', 'furnace')
  job.hvacSystems.push(furnace)
  assignSystemZone(job, furnace.id, zone.id)
  const report = normalizeReport(parseAuditJob(job))
  const hvac = report.groups.find(group => group.title === 'HVAC & domestic hot water')
  const text = JSON.stringify(hvac)
  assert.match(text, /"title":"Zone 1"/)
  assert.match(text, /Assigned Home Layout spaces","text":"2"/)
  assert.match(text, /"label":"HVAC zone","text":"Zone 1"/)
  assert.doesNotMatch(text, /kitchen|Object id/)
})

test('touching spaces of a zone weld into one outline with a single label; separate and bump-out shapes stay apart', async () => {
  const { zoneOverlays, zoneOverlayMarkup } = await import('../src/domain/hvac/zones.ts')
  const l = project([floor('f1', '1st Floor', [rect('tall', 0, 0, 10, 20), rect('wide', 10, 8, 20, 12),
    rect('far', 50, 0, 10, 10), rect('ring', 100, 0, 3, 3)])])
  const job = createAuditJob()
  const zone = createZone(job)
  zone.spaces.push({ floorId: 'f1', objectId: 'tall' }, { floorId: 'f1', objectId: 'wide' }, { floorId: 'f1', objectId: 'far' })
  const [overlay] = zoneOverlays(job.hvacZones, l, 'f1')
  assert.equal(overlay.number, 1)
  assert.equal(overlay.shapes.length, 2)
  const [welded, separate] = overlay.shapes.sort((a, b) => b.width - a.width)
  // The L-shaped union has six corners and no internal seam between the two rectangles.
  assert.equal(welded.path, 'M0 0L10 0L10 8L30 8L30 20L0 20Z')
  assert.deepEqual(welded.anchor, { x: 0, y: 0 })
  assert.equal(separate.path, 'M50 0L60 0L60 10L50 10Z')
  assert.equal(zoneOverlays(job.hvacZones, l, 'other').length, 0)
  const markup = zoneOverlayMarkup([overlay], 10, { idPrefix: 't', inset: 4, width: 3, radius: 11 })
  assert.equal(markup.match(/<circle/g).length, 2)
  assert.match(markup, /mask="url\(#t-0-\d\)"/)
  // A courtyard stays a hole in the same region.
  const donut = project([floor('f1', 'F', [rect('n', 0, 0, 30, 10), rect('s', 0, 20, 30, 10),
    rect('w', 0, 10, 10, 10), rect('e', 20, 10, 10, 10)])])
  zone.spaces = ['n', 's', 'w', 'e'].map(objectId => ({ floorId: 'f1', objectId }))
  const [ring] = zoneOverlays(job.hvacZones, donut, 'f1')
  assert.equal(ring.shapes.length, 1)
  assert.equal(ring.shapes[0].path.split('Z').length - 1, 2)
})

test('bump-outs weld with the rectangle they attach to into one outline and one label', async () => {
  const { zoneOverlays } = await import('../src/domain/hvac/zones.ts')
  const bump = { id: 'bay', type: 'rectangle', x: 2, y: -3, width: 6, height: 3, rotation: 0, label: '',
    metadata: { shapeType: 'bumpout', hostEdge: 'bottom', bumpOutFlats: 3 } }
  const l = project([floor('f1', '1st Floor', [rect('host', 0, 0, 10, 10), bump, rect('far', 30, 0, 5, 5)])])
  const job = createAuditJob()
  const zone = createZone(job)
  zone.spaces.push({ floorId: 'f1', objectId: 'host' }, { floorId: 'f1', objectId: 'bay' })
  let [overlay] = zoneOverlays(job.hvacZones, l, 'f1')
  assert.equal(overlay.shapes.length, 1)
  const [shape] = overlay.shapes
  assert.ok(!/M2 0|L2 0L8 0/.test(shape.path), 'the shared base edge is gone')
  assert.ok(shape.path.startsWith('M0 0') || shape.path.includes('L0 0'))
  assert.equal(shape.height, 13)
  assert.equal(shape.anchor.y, -3)
  assert.equal(shape.path.split('Z').length - 1, 1)
  // A bump-out that touches nothing in its zone stays its own region.
  zone.spaces = [{ floorId: 'f1', objectId: 'bay' }, { floorId: 'f1', objectId: 'far' }]
  ;[overlay] = zoneOverlays(job.hvacZones, l, 'f1')
  assert.equal(overlay.shapes.length, 2)
})

test('overlapping zones split shared space once so heating and cooling each total 100%', () => {
  const job = createAuditJob()
  const one = createZone(job), two = createZone(job)
  one.spaces.push({ floorId: 'f1', objectId: 'kitchen' })
  two.spaces.push({ floorId: 'f1', objectId: 'kitchen' }, { floorId: 'f2', objectId: 'bed' })
  const boiler = system('heating_only', 'boiler'), ac = system('cooling_only', 'central_ac')
  job.hvacSystems.push(boiler, ac)
  assignSystemZone(job, boiler.id, one.id)
  assignSystemZone(job, ac.id, two.id)
  let allocation = zoneAllocation(job, twoStory())
  assert.equal(allocation.assignedAreaFt2, 2000)
  assert.equal(allocation.unassignedAreaFt2, 0)
  // Zone 2 has the only cooling system and covers everything; the boiler zone serves only the first floor.
  assert.deepEqual(allocation.zones.map(zone => [zone.areaFt2, zone.heating.effective, zone.cooling.effective]),
    [[1200, 60, 0], [2000, 0, 100]])
  assert.equal(allocation.cooling.status, 'complete')
  assert.equal(allocation.cooling.allocated, 100)
  // The second floor has no heating system yet, so heating stays visibly incomplete instead of being inflated.
  assert.equal(allocation.heating.allocated, 60)
  assert.equal(allocation.heating.status, 'partial')
  const heatPump = system('heating_cooling', 'central_heat_pump')
  job.hvacSystems.push(heatPump)
  assignSystemZone(job, heatPump.id, two.id)
  allocation = zoneAllocation(job, twoStory())
  // Both zones now serve the first floor, which is split between them; the sums never exceed 100%.
  assert.equal(allocation.heating.allocated, 100)
  assert.equal(allocation.cooling.allocated, 100)
  assert.deepEqual(allocation.zones.map(zone => zone.heating.effective), [30, 70])
})

test('overlapping zones outline a shared space one layer further inset and place badges apart', async () => {
  const { zoneOverlays, zoneOverlayMarkup } = await import('../src/domain/hvac/zones.ts')
  const l = twoStory()
  const job = createAuditJob()
  const one = createZone(job), two = createZone(job), three = createZone(job)
  for (const zone of [one, two, three]) zone.spaces.push({ floorId: 'f1', objectId: 'kitchen' })
  const overlays = zoneOverlays(job.hvacZones, l, 'f1')
  assert.deepEqual(overlays.map(overlay => overlay.shapes.map(shape => shape.level)), [[0], [1], [2]])
  const markup = zoneOverlayMarkup(overlays, 4, { idPrefix: 'o', inset: 3, width: 2, radius: 8 })
  const widths = [...markup.matchAll(/stroke="#(?!000|fff)[^"]+" stroke-width="([\d.]+)"/g)].map(match => Number(match[1]))
  assert.equal(widths.length, 3)
  assert.ok(widths[0] < widths[1] && widths[1] < widths[2], 'each extra zone is drawn further inset')
  const centers = [...markup.matchAll(/<g transform="translate\(([-\d.]+) ([-\d.]+)\)/g)].map(match => [Number(match[1]), Number(match[2])])
  assert.equal(centers.length, 3)
  for (let a = 0; a < centers.length; a++) for (let b = a + 1; b < centers.length; b++) {
    assert.ok(Math.hypot(centers[a][0] - centers[b][0], centers[a][1] - centers[b][1]) * 4 >= 16, 'badges do not overlap')
  }
  const alone = zoneOverlayMarkup([overlays[2]], 4, { idPrefix: 'o', inset: 3, width: 2, radius: 8, parts: 'badges', badgeContext: overlays })
  assert.equal(alone.match(/<circle/g).length, 1)
  assert.ok(centers.some(([x, y]) => alone.includes(`translate(${x} ${y})`)), 'a partial draw keeps the shared badge position')
})

test('deleting equipment removes only distribution no other system uses', async () => {
  const { deleteHvacSystem } = await import('../src/domain/hvac/equipment.ts')
  const { distributionSchema } = await import('../src/domain/audit/model.ts')
  const job = createAuditJob()
  const furnace = system('heating_only', 'furnace'), ac = system('cooling_only', 'central_ac')
  const own = distributionSchema.create(), shared = distributionSchema.create()
  furnace.distributionIds = [own.id, shared.id]
  ac.distributionIds = [shared.id]
  job.hvacSystems.push(furnace, ac)
  job.distributionSystems.push(own, shared)
  deleteHvacSystem(job, furnace.id)
  assert.deepEqual(job.distributionSystems.map(item => item.id), [shared.id])
  assert.deepEqual(job.hvacSystems.map(item => item.id), [ac.id])
  assert.doesNotThrow(() => parseAuditJob(job))
  assert.throws(() => deleteHvacSystem(job, furnace.id), /changed elsewhere/)
})

test('Home Layout equipment rows create and update the shared HVAC records', async () => {
  const { applyZoneEquipment } = await import('../src/domain/hvac/equipment.ts')
  const job = createAuditJob()
  const zone = createZone(job)
  applyZoneEquipment(job, [{ id: 'new-1', zoneId: zone.id, type: 'boiler', location: 'basement' },
    { id: 'new-2', zoneId: zone.id, type: undefined, location: 'attic' }])
  assert.equal(job.hvacSystems.length, 1)
  const [boiler] = job.hvacSystems
  assert.deepEqual([boiler.id, boiler.hvacZoneId, boiler.type, boiler.equipmentLocation],
    ['new-1', answered(zone.id), answered('boiler'), answered('basement')])
  assert.deepEqual(boiler.category, answered('heating_only'))
  applyZoneEquipment(job, [{ id: 'new-1', zoneId: zone.id, type: 'central_heat_pump', location: undefined }])
  assert.equal(job.hvacSystems.length, 1)
  assert.deepEqual(boiler.category, answered('heating_only'))
  assert.equal(boiler.equipmentLocation.state, 'unanswered')
  assert.deepEqual(boiler.type, answered('central_heat_pump'))
  assert.doesNotThrow(() => parseAuditJob(job))
  assert.throws(() => applyZoneEquipment(job, [{ id: 'x', zoneId: 'gone', type: 'boiler', location: undefined }]), /removed in the HVAC section/)
})
