import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { answered } from '../src/domain/audit/fields.ts'
import { AUDIT_SCHEMA_VERSION, createAuditJob, distributionSchema, hvacSchema, insulationSchema,
  parseAuditJob, waterHeaterSchema } from '../src/domain/audit/model.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { setEquipmentType } from '../src/domain/hvac/equipment.ts'
import { AtticSession } from '../src/audit-shell/envelope/AtticSession.ts'
import { equipmentIdentity, fuelsForHeating, fuelsForWater, hasTank, markerOptions,
  newHvac, setDistributionEquipment, totalLoad, tonsToBtu, validateMechanical } from '../src/audit-shell/mechanical/mechanicalModel.ts'

const exact = (value, unit) => answered({ kind: 'exact', value, unit })
const project = () => ({
  projectId: 'mechanical-map', projectName: 'House', address: '', orientation: 'N',
  activeFloorId: 'basement', averageCeilingHeightFt: 8, metadata: {},
  floors: [{ id: 'basement', name: 'Basement', floorPreset: 'BASEMENT_CRAWLSPACE',
    entities: ['heater', 'condenser', 'dhw'].map(type => ({
      id: `${type}-1`, type, x: 0, y: 0, width: 1, height: 1, rotation: 0, label: '', metadata: {},
    })), wallPoints: [], wallSegments: [] }],
})
async function setup(t) {
  const repo = new IndexedDbAuditRepository({ indexedDB: new IDBFactory(),
    databaseName: `audit-app-audit-records-test-phase8-${crypto.randomUUID()}` })
  t.after(() => repo.close())
  const job = await repo.create(createAuditJob())
  const session = new AtticSession(job.id, repo, () => {})
  t.after(() => session.dispose())
  await session.load()
  return { repo, job, session }
}
test('component identities share only a physical single unit; distribution edits are atomic and independent', async t => {
  const { repo, job, session } = await setup(t)
  const combo = newHvac('heating'), pump = newHvac('cooling')
  const duct = distributionSchema.create(), other = distributionSchema.create()
  combo.type = answered('furnace_ac'); combo.category = answered('heating_cooling')
  pump.type = answered('central_heat_pump'); pump.category = answered('heating_cooling')
  combo.identity.model = answered('Legacy unassigned')
  equipmentIdentity(combo, 'heating').model = answered('Furnace A')
  equipmentIdentity(combo, 'cooling').model = answered('Condenser B')
  assert.equal(equipmentIdentity(pump, 'heating'), equipmentIdentity(pump, 'cooling'))
  pump.distributionIds.push(other.id)
  await session.saveModal(draft => {
    draft.hvacSystems.push(combo, pump)
    draft.distributionSystems.push(duct, other)
    setDistributionEquipment(draft, duct.id, [combo.id, pump.id, combo.id])
  })
  let saved = await repo.get(job.id)
  assert.deepEqual(saved.hvacSystems.map(item => item.distributionIds), [[duct.id], [other.id, duct.id]])
  assert.deepEqual(saved.hvacSystems[0], { ...combo, distributionIds: [duct.id] })
  await session.saveModal(draft => setDistributionEquipment(draft, duct.id, [combo.id]))
  saved = await repo.get(job.id)
  assert.deepEqual(saved.hvacSystems.map(item => item.distributionIds), [[duct.id], [other.id]])
  assert.throws(() => setDistributionEquipment(saved, duct.id, ['missing']), /changed elsewhere/)
})
test('schema 6 mechanical migration preserves observations, independent IDs and legacy fields', () => {
  const job = createAuditJob()
  const system = hvacSchema.create()
  system.category = answered('cooling_only')
  system.cooling.identity.serialNumber = answered('0012A')
  system.cooling.seer = exact(16.5, 'btu_per_wh')
  const heater = waterHeaterSchema.create()
  heater.ef = exact(0.612345, 'ratio')
  const ducts = distributionSchema.create()
  ducts.leakage.context = answered('total')
  job.hvacSystems.push(system); job.waterHeaters.push(heater); job.distributionSystems.push(ducts)
  const old = structuredClone(job)
  old.schemaVersion = 6
  for (const item of old.hvacSystems) {
    delete item.identity; delete item.equipmentLocation; delete item.condition; delete item.marker
    delete item.heating.inputCapacity; delete item.cooling.eer2; delete item.cooling.ceer
  }
  for (const item of old.distributionSystems) {
    for (const key of ['type', 'material', 'supplyLocations', 'returnLocations',
      'insulation', 'supplyWidth', 'supplyHeight']) delete item[key]
  }
  for (const item of old.waterHeaters) {
    for (const key of ['equipmentLocation', 'condition', 'marker', 'boilerId', 'inputCapacity',
      'thermalEfficiency', 'tankInsulation', 'pipeInsulation']) delete item[key]
  }
  const migrated = decodeAuditRecord(old)
  assert.equal(migrated.schemaVersion, AUDIT_SCHEMA_VERSION)
  assert.equal(migrated.hvacSystems[0].id, system.id)
  assert.equal(migrated.hvacSystems[0].identity.serialNumber.value, '0012A')
  assert.deepEqual(migrated.hvacSystems[0].cooling.seer, system.cooling.seer)
  assert.equal(migrated.waterHeaters[0].ef.value.value, 0.612345)
  assert.equal(migrated.distributionSystems[0].leakage.context.value, 'total')
  assert.deepEqual(old.hvacSystems[0].identity, undefined)
})
test('multiple HVAC and water systems share physical identity and ducts without inventing observations', () => {
  const job = createAuditJob()
  const pump = newHvac('heating'), furnace = newHvac('heating'), ac = newHvac('cooling')
  pump.type = answered('central_heat_pump'); pump.category = answered('heating_cooling')
  pump.identity.serialNumber = answered('HP-0001')
  pump.heatingLoadPercent = answered(60); pump.coolingLoadPercent = answered(55)
  furnace.type = answered('furnace'); furnace.heating.fuel = answered('natural_gas')
  furnace.heatingLoadPercent = answered(40)
  ac.type = answered('central_ac'); ac.coolingLoadPercent = answered(20)
  const duct = distributionSchema.create()
  duct.type = answered('ducted')
  pump.distributionIds.push(duct.id); furnace.distributionIds.push(duct.id); ac.distributionIds.push(duct.id)
  job.distributionSystems.push(duct)
  job.hvacSystems.push(pump, furnace, ac, ...Array.from({ length: 10 }, () => newHvac('cooling')))
  job.waterHeaters.push(...Array.from({ length: 5 }, () => waterHeaterSchema.create()))
  validateMechanical(job)
  const saved = parseAuditJob(job)
  assert.equal(saved.hvacSystems.length, 13)
  assert.equal(saved.waterHeaters.length, 5)
  assert.equal(saved.hvacSystems.filter(item => item.identity.serialNumber.state === 'answered').length, 1)
  assert.equal(saved.hvacSystems.filter(item => item.distributionIds.includes(duct.id)).length, 3)
  assert.equal(totalLoad(saved.hvacSystems, 'heating'), 100)
  assert.equal(totalLoad(saved.hvacSystems, 'cooling'), 75)
  ac.coolingLoadPercent = answered(50)
  assert.throws(() => validateMechanical(job), /exceeds 100/)
})
test('fuel compatibility, capacity and efficiency standards remain distinct', () => {
  const job = createAuditJob()
  const pump = newHvac('heating')
  pump.type = answered('central_heat_pump')
  pump.heating.fuel = answered('natural_gas')
  job.hvacSystems.push(pump)
  assert.throws(() => validateMechanical(job), /incompatible/)
  pump.heating.fuel = answered('electricity')
  pump.heating.inputCapacity = exact(80000, 'btu_per_hour')
  pump.heating.outputCapacity = exact(72000, 'btu_per_hour')
  pump.heating.hspf = exact(9, 'btu_per_wh')
  pump.heating.hspf2 = exact(8.1, 'btu_per_wh')
  pump.cooling.seer = exact(16, 'btu_per_wh')
  pump.cooling.seer2 = exact(15.3, 'btu_per_wh')
  pump.cooling.capacity = exact(3.5, 'tons')
  assert.equal(tonsToBtu(3.5), 42000)
  assert.equal(parseAuditJob(job).hvacSystems[0].heating.outputCapacity.value.value, 72000)
  assert.notDeepEqual(pump.heating.hspf, pump.heating.hspf2)
  assert.notDeepEqual(pump.cooling.seer, pump.cooling.seer2)
  assert.deepEqual(fuelsForHeating('resistance').map(item => item.code), ['electricity'])
  assert.deepEqual(fuelsForWater('heat_pump').map(item => item.code), ['electricity'])
  const tankless = waterHeaterSchema.create()
  tankless.type = answered('tankless')
  assert.equal(hasTank(tankless), false)
  assert.equal(hasTank(waterHeaterSchema.create()), false)
  const tank = waterHeaterSchema.create()
  tank.type = answered('tank')
  assert.equal(hasTank(tank), true)
})
test('multiple duct locations and insulation retain measured vs assumed leakage', () => {
  const job = createAuditJob()
  const duct = distributionSchema.create()
  duct.type = answered('ducted')
  duct.material = answered('flex')
  duct.supplyLocations.push(
    { id: crypto.randomUUID(), location: answered('attic'), conditioning: answered('unconditioned'), percent: answered(75) },
    { id: crypto.randomUUID(), location: answered('basement'), conditioning: answered('intentionally_heated'), percent: answered(25) })
  duct.returnLocations.push({ id: crypto.randomUUID(), location: answered('conditioned'),
    conditioning: answered('conditioned'), percent: answered(100) })
  duct.insulation.push(insulationSchema.create())
  duct.insulation[0].rValue = exact(8, 'r_value')
  duct.leakage.method = answered('measured'); duct.leakage.context = answered('total')
  duct.leakage.flow = exact(225, 'cfm'); duct.leakage.pressure = exact(25, 'pa')
  job.distributionSystems.push(duct)
  assert.equal(parseAuditJob(job).distributionSystems[0].leakage.context.value, 'total')
  duct.supplyLocations[1].percent = answered(35)
  assert.throws(() => validateMechanical(job), /exceed 100/)
})
test('mapped markers validate transactionally and manual locations work without a map', async t => {
  const { repo, job, session } = await setup(t)
  const layout = await repo.saveLayout(job.id, null, project())
  await session.load()
  const heaterMarker = markerOptions(layout, 'heater')[0]
  const system = newHvac('heating')
  system.marker = { layoutId: heaterMarker.layoutId, floorId: heaterMarker.floorId,
    objectId: heaterMarker.objectId, type: 'heater' }
  system.equipmentLocation = answered('basement')
  await session.saveModal(draft => { draft.hvacSystems.push(system) })
  assert.deepEqual((await repo.get(job.id)).hvacSystems[0].marker, system.marker)
  const other = await repo.create(createAuditJob())
  const otherSession = new AtticSession(other.id, repo, () => {})
  t.after(() => otherSession.dispose())
  await otherSession.load()
  const manual = newHvac('heating'); manual.equipmentLocation = answered('garage')
  await otherSession.saveModal(draft => { draft.hvacSystems.push(manual) })
  assert.equal((await repo.get(other.id)).hvacSystems[0].marker, null)
  const invalid = newHvac('cooling')
  invalid.marker = { ...system.marker, objectId: 'missing', type: 'condenser' }
  await assert.rejects(session.saveModal(draft => { draft.hvacSystems.push(invalid) }), /marker/)
  assert.equal((await repo.get(job.id)).hvacSystems.length, 1)
})
test('mechanical modal transactions preserve state on revision conflicts and reload isolation', async t => {
  const { repo, job, session } = await setup(t)
  const duplicate = new AtticSession(job.id, repo, () => {})
  t.after(() => duplicate.dispose())
  await duplicate.load()
  const heater = waterHeaterSchema.create()
  heater.type = answered('tank'); heater.fuel = answered('natural_gas')
  heater.tankCapacity = exact(50, 'us_gallons')
  heater.ef = exact(0.58, 'ratio'); heater.uef = exact(0.65, 'ratio')
  await session.saveModal(draft => { draft.waterHeaters.push(heater) })
  await assert.rejects(duplicate.saveModal(draft => {
    draft.waterHeaters.push(waterHeaterSchema.create())
  }), /changed elsewhere/)
  assert.equal((await repo.get(job.id)).waterHeaters.length, 1)
  await duplicate.load()
  const loaded = duplicate.getSnapshot().draft.waterHeaters[0]
  assert.equal(loaded.uef.value.value, 0.65)
  assert.equal(loaded.ef.value.value, 0.58)
  await duplicate.saveModal(draft => { draft.waterHeaters.splice(0, 1) })
  assert.equal((await repo.get(job.id)).waterHeaters.length, 0)
})

test('splitting a furnace into furnace and AC keeps its identity with heating, and joining it again restores it', () => {
  const system = newHvac('heating')
  setEquipmentType(system, 'furnace')
  system.identity.serialNumber = answered('F-77'); system.identity.approximateAgeYears = answered(18)
  system.heating.fuel = answered('natural_gas')
  setEquipmentType(system, 'furnace_ac')
  assert.deepEqual([equipmentIdentity(system, 'heating').serialNumber.value, equipmentIdentity(system, 'heating').approximateAgeYears.value, system.identity.serialNumber.state], ['F-77', 18, 'unanswered'])
  assert.equal(equipmentIdentity(system, 'cooling').serialNumber.state, 'unanswered')
  equipmentIdentity(system, 'cooling').serialNumber = answered('C-12'); system.cooling.capacity = answered({ kind: 'exact', value: 3, unit: 'tons' })
  setEquipmentType(system, 'furnace')
  assert.equal(equipmentIdentity(system, 'heating').serialNumber.value, 'F-77')
  assert.deepEqual([system.cooling.identity.serialNumber.value, system.cooling.capacity.value.value], ['C-12', 3], 'Cooling details were discarded')
  setEquipmentType(system, 'furnace_ac')
  assert.deepEqual([equipmentIdentity(system, 'heating').serialNumber.value, equipmentIdentity(system, 'cooling').serialNumber.value, system.heating.fuel.value], ['F-77', 'C-12', 'natural_gas'])
  // A central AC that gains a furnace keeps its label on the cooling side; nothing entered is overwritten.
  const ac = newHvac('cooling'); setEquipmentType(ac, 'central_ac')
  ac.identity.model = answered('AC-1'); ac.cooling.identity.model = answered('OLDER')
  setEquipmentType(ac, 'furnace_ac')
  assert.deepEqual([ac.cooling.identity.model.value, ac.identity.model.value, ac.heating.identity.model.state], ['OLDER', 'AC-1', 'unanswered'])
})
