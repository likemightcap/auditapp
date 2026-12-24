import { answered, valueOf } from '../audit/fields.ts'
import { hvacSchema, type AuditJob, type HvacSystem } from '../audit/model.ts'
import { catalogs } from '../options/catalogs.ts'

export const heatingTypes = catalogs.equipmentTypes.filter(item => [
  'furnace', 'boiler', 'central_heat_pump', 'ductless_heat_pump', 'geothermal',
  'resistance', 'electric_furnace', 'wall_heater', 'wood_stove', 'pellet_stove',
  'fireplace', 'space_heater', 'hydronic', 'packaged_heat_pump', 'furnace_ac',
  'furnace_heat_pump', 'packaged_furnace_ac', 'other',
].includes(item.code))
export const coolingTypes = catalogs.equipmentTypes.filter(item => [
  'central_ac', 'central_heat_pump', 'ductless_heat_pump', 'geothermal', 'ductless_ac',
  'room_ac', 'through_wall_ac', 'portable_ac', 'evaporative', 'packaged_ac',
  'packaged_heat_pump', 'furnace_ac', 'furnace_heat_pump', 'packaged_furnace_ac', 'other',
].includes(item.code))
export const heatPumpTypes = new Set(['central_heat_pump', 'ductless_heat_pump', 'geothermal', 'packaged_heat_pump'])
export const electricOnlyTypes = new Set([...heatPumpTypes, 'resistance', 'electric_furnace'])

export function fuelsForHeating(type: string | undefined) {
  if (type && electricOnlyTypes.has(type)) return catalogs.fuels.filter(item => item.code === 'electricity')
  if (type === 'wood_stove') return catalogs.fuels.filter(item => item.code === 'wood')
  if (type === 'pellet_stove') return catalogs.fuels.filter(item => item.code === 'pellets')
  return catalogs.fuels.filter(item => item.code !== 'none')
}

type Category = typeof catalogs.equipmentCategories[number]['code']
type EquipmentType = typeof catalogs.equipmentTypes[number]['code']
type Location = typeof catalogs.mechanicalLocations[number]['code']
// Which functions an equipment type implies; types that can do either keep the auditor's existing choice.
export function categoryForType(type: string | undefined, current: Category | undefined): Category | undefined {
  if (!type) return current
  if (!coolingTypes.some(option => option.code === type)) return 'heating_only'
  if (!heatingTypes.some(option => option.code === type)) return 'cooling_only'
  if (['furnace_ac', 'furnace_heat_pump', 'packaged_furnace_ac'].includes(type)) return 'heating_cooling'
  if (current === undefined && heatPumpTypes.has(type)) return 'heating_cooling'
  return current
}
// Furnace and AC pairs are two physical units sharing one record, each with its own label.
export const hasSeparateComponents = (system: HvacSystem) =>
  ['furnace_ac', 'furnace_heat_pump', 'packaged_furnace_ac'].includes(valueOf(system.type) ?? '') ||
  (valueOf(system.type) === 'other' && valueOf(system.category) === 'heating_cooling')
type Identity = HvacSystem['identity']
// Moves entered values into empty places only. Anything that would overwrite another entry stays where it is.
function moveIdentity(from: Identity, to: Identity) {
  for (const key of Object.keys(from) as (keyof Identity)[]) {
    if (from[key].state === 'unanswered' || to[key].state !== 'unanswered') continue
    ;(to as Record<string, unknown>)[key] = from[key]
    from[key] = { state: 'unanswered' }
  }
}
// Keeps age, maker, model and serial number with the unit they describe when a record splits or joins.
function reseatIdentity(system: HvacSystem, wasSeparate: boolean, wasCooling: boolean) {
  const separate = hasSeparateComponents(system)
  if (separate === wasSeparate) return
  if (separate) moveIdentity(system.identity, system[wasCooling ? 'cooling' : 'heating'].identity)
  else moveIdentity(system[valueOf(system.category) === 'cooling_only' ? 'cooling' : 'heating'].identity, system.identity)
}
export function setEquipmentCategory(system: HvacSystem, category: HvacSystem['category']) {
  const separate = hasSeparateComponents(system), cooling = valueOf(system.category) === 'cooling_only'
  system.category = category
  reseatIdentity(system, separate, cooling)
}
// Applies a type choice the same way wherever equipment is edited.
export function setEquipmentType(system: HvacSystem, type: string | undefined) {
  const separate = hasSeparateComponents(system), cooling = valueOf(system.category) === 'cooling_only'
  system.type = type ? answered(type as EquipmentType) : { state: 'unanswered' }
  const category = categoryForType(type, valueOf(system.category))
  if (category) system.category = answered(category)
  reseatIdentity(system, separate, cooling)
  const fuel = valueOf(system.heating.fuel)
  if (fuel && !fuelsForHeating(type).some(option => option.code === fuel)) system.heating.fuel = { state: 'unanswered' }
}

// Deletes one system. Distribution that only this system uses is deleted with it; shared distribution stays.
export function deleteHvacSystem(job: AuditJob, systemId: string) {
  const index = job.hvacSystems.findIndex(item => item.id === systemId)
  if (index < 0) throw new Error('This equipment changed elsewhere. Review the latest audit before saving.')
  if (job.waterHeaters.some(item => valueOf(item.boilerId) === systemId))
    throw new Error('Unlink associated water heaters before deleting this boiler.')
  if (job.improvements.some(item => valueOf(item.targetEntityId) === systemId))
    throw new Error('Remove the linked replacement plan before deleting this HVAC system.')
  if (job.testing.caz.some(item => item.equipmentIds.includes(systemId)) ||
    job.testing.combustionTests.some(item => valueOf(item.equipmentId) === systemId) ||
    job.testing.safety.some(item => item.details && valueOf(item.details.relatedRecord) === systemId) ||
    job.thermostats.some(item => item.hvacSystemIds.includes(systemId)))
    throw new Error('Unlink associated diagnostic observations or thermostats before deleting this equipment.')
  const [system] = job.hvacSystems.splice(index, 1)
  const exclusive = new Set(system.distributionIds.filter(id => !job.hvacSystems.some(other => other.distributionIds.includes(id))))
  if (!exclusive.size) return
  job.distributionSystems = job.distributionSystems.filter(item => !exclusive.has(item.id))
  // Measured duct tests are kept; only their link to the removed distribution is cleared.
  for (const test of job.testing.ductTests) {
    const linked = valueOf(test.distributionId)
    if (linked && exclusive.has(linked)) test.distributionId = { state: 'unanswered' }
  }
}

export interface ZoneEquipmentDraft { id: string; zoneId: string; type: string | undefined; location: string | undefined }
// Applies the simple equipment rows from Home Layout onto the shared HVAC records. Rows without a type are skipped.
export function applyZoneEquipment(job: AuditJob, drafts: readonly ZoneEquipmentDraft[]) {
  for (const draft of drafts) {
    if (!job.hvacZones.some(zone => zone.id === draft.zoneId)) throw new Error('A zone was removed in the HVAC section. Cancel and reopen zones to continue.')
    let system = job.hvacSystems.find(item => item.id === draft.id)
    if (!draft.type && !system) continue
    if (!system) {
      system = hvacSchema.create()
      system.id = draft.id
      system.hvacZoneId = answered(draft.zoneId)
      job.hvacSystems.push(system)
    }
    if (draft.type && draft.type !== valueOf(system.type)) {
      if (!catalogs.equipmentTypes.some(item => item.code === draft.type)) throw new Error('Choose a listed equipment type.')
      setEquipmentType(system, draft.type)
    }
    if (draft.location !== valueOf(system.equipmentLocation)) {
      const match = catalogs.mechanicalLocations.find(item => item.code === draft.location)
      system.equipmentLocation = match ? answered(match.code as Location) : { state: 'unanswered' }
    }
  }
}
