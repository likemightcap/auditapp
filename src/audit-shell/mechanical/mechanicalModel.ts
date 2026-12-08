import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields.ts'
import { distributionSchema, hvacSchema, waterHeaterSchema, type AuditJob, type HvacSystem, type WaterHeater } from '../../domain/audit/model.ts'
import { catalogs } from '../../domain/options/catalogs.ts'
import type { LayoutDocument } from '../../layout/layoutDocument.ts'
import { validateZones } from '../../domain/hvac/zones.ts'

export type Mode = 'heating' | 'cooling' | 'distribution' | 'water'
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
const heatPumps = new Set(['central_heat_pump', 'ductless_heat_pump', 'geothermal', 'packaged_heat_pump'])
const electricOnly = new Set([...heatPumps, 'resistance', 'electric_furnace'])
export const isHeatPump = (system: HvacSystem) => heatPumps.has(valueOf(system.type) ?? '')
export const hasSeparateComponents = (system: HvacSystem) =>
  ['furnace_ac', 'furnace_heat_pump', 'packaged_furnace_ac'].includes(valueOf(system.type) ?? '') ||
  (valueOf(system.type) === 'other' && valueOf(system.category) === 'heating_cooling')
export function equipmentIdentity(system: HvacSystem, mode: 'heating' | 'cooling') {
  return hasSeparateComponents(system) ? system[mode].identity : system.identity
}
export function setDistributionEquipment(job: AuditJob, distributionId: string, selected: readonly string[]) {
  const ids = new Set(selected)
  if (selected.some(id => !job.hvacSystems.some(system => system.id === id)))
    throw new Error('Associated equipment changed elsewhere. Review the latest audit before saving.')
  for (const system of job.hvacSystems) {
    const hadLink = system.distributionIds.includes(distributionId)
    if (hadLink && !ids.has(system.id)) system.distributionIds = system.distributionIds.filter(id => id !== distributionId)
    if (!hadLink && ids.has(system.id)) system.distributionIds.push(distributionId)
  }
}
export const isCombustion = (system: HvacSystem) => {
  const fuel = valueOf(system.heating.fuel)
  return !electricOnly.has(valueOf(system.type) ?? '') && fuel !== undefined && !['electricity', 'none'].includes(fuel)
}
export function fuelsForHeating(type: string | undefined) {
  if (type && electricOnly.has(type)) return catalogs.fuels.filter(item => item.code === 'electricity')
  if (type === 'wood_stove') return catalogs.fuels.filter(item => item.code === 'wood')
  if (type === 'pellet_stove') return catalogs.fuels.filter(item => item.code === 'pellets')
  return catalogs.fuels.filter(item => item.code !== 'none')
}
export function fuelsForWater(type: string | undefined) {
  if (type === 'heat_pump') return catalogs.fuels.filter(item => item.code === 'electricity')
  if (type === 'indirect' || type === 'boiler_coil')
    return catalogs.fuels.filter(item => ['natural_gas', 'propane', 'fuel_oil', 'other'].includes(item.code))
  return catalogs.fuels.filter(item => ['natural_gas', 'propane', 'fuel_oil', 'electricity', 'other'].includes(item.code))
}
export const hasTank = (heater: WaterHeater) => {
  const type = valueOf(heater.type)
  return type !== undefined && !['tankless', 'boiler_coil'].includes(type)
}
export function newHvac(mode: 'heating' | 'cooling'): HvacSystem {
  const system = hvacSchema.create()
  system.category = answered(mode === 'heating' ? 'heating_only' : 'cooling_only')
  return system
}
export const newDistribution = () => distributionSchema.create()
export const newWaterHeater = () => waterHeaterSchema.create()
export const exact = (value: number, unit: string): Field<Measurement> =>
  answered({ kind: 'exact', value, unit })
export const tonsToBtu = (tons: number) => tons * 12000
// Legacy equipment-level allocation; zoned equipment is allocated through its zone instead.
export function totalLoad(systems: HvacSystem[], mode: 'heating' | 'cooling') {
  return systems.filter(item => !valueOf(item.hvacZoneId) &&
    valueOf(item.category) !== (mode === 'heating' ? 'cooling_only' : 'heating_only'))
    .reduce((sum, item) => sum + (valueOf(mode === 'heating' ? item.heatingLoadPercent : item.coolingLoadPercent) ?? 0), 0)
}
export function validateMechanical(job: AuditJob) {
  for (const system of job.hvacSystems) {
    const type = valueOf(system.type)
    const fuel = valueOf(system.heating.fuel)
    if (fuel && fuel !== 'none' && !fuelsForHeating(type).some(option => option.code === fuel))
      throw new Error('Heating fuel is incompatible with the selected equipment type.')
    if (valueOf(system.category) !== 'cooling_only' && type &&
      !heatingTypes.some(item => item.code === type)) throw new Error('Choose a heating-capable equipment type.')
    if (valueOf(system.category) !== 'heating_only' && type &&
      !coolingTypes.some(item => item.code === type)) throw new Error('Choose a cooling-capable equipment type.')
    for (const field of [system.heatingLoadPercent, system.coolingLoadPercent]) {
      const percent = valueOf(field)
      if (percent !== undefined && (percent < 0 || percent > 100)) throw new Error('Load percent must be between 0 and 100.')
    }
  }
  for (const heater of job.waterHeaters) {
    const fuel = valueOf(heater.fuel)
    if (fuel && !fuelsForWater(valueOf(heater.type)).some(option => option.code === fuel))
      throw new Error('Water heater fuel is incompatible with the selected type.')
  }
  if (totalLoad(job.hvacSystems, 'heating') > 100 || totalLoad(job.hvacSystems, 'cooling') > 100)
    throw new Error('Equipment load allocation exceeds 100%.')
  validateZones(job)
  for (const distribution of job.distributionSystems) {
    for (const locations of [distribution.locations, distribution.supplyLocations, distribution.returnLocations]) {
      if (locations.reduce((sum, item) => sum + (valueOf(item.percent) ?? 0), 0) > 100)
        throw new Error('Duct location percentages cannot exceed 100%.')
    }
  }
}
export function markerOptions(layout: LayoutDocument | null, kind: 'heater' | 'condenser' | 'dhw') {
  return layout?.project.floors.flatMap(floor => floor.entities.filter(entity => entity.type === kind)
    .map(entity => ({ layoutId: layout.id, floorId: floor.id, objectId: entity.id,
      type: kind, label: `${kind === 'dhw' ? 'DHW' : kind === 'heater' ? 'Heater' : 'Condenser'} — ${floor.name}` }))) ?? []
}
