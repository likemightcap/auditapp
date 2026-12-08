import { valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import type { DistributionSystem, HvacSystem, WaterHeater } from '../../domain/audit/model'
import { catalogs } from '../../domain/options/catalogs'
import { formatMeasurement } from '../fields/measurementFormatting'
import { equipmentIdentity } from './mechanicalModel'

const label = <T extends { code: string; label: string }>(options: readonly T[], code: string | undefined) =>
  code === undefined ? undefined : options.find(item => item.code === code)?.label

export function valueSummary(field: Field<Measurement>, suffix: string, kind: 'capacity' | 'decimal' | 'percentage' = 'decimal') {
  const value = valueOf(field)
  return value && value.kind !== 'range' ? `${formatMeasurement(value.value, kind)} ${suffix}` : null
}
export const percentText = (value: number) => `${formatMeasurement(value, 'percentage')}%`
export const areaText = (value: number) => `${formatMeasurement(Math.round(value), 'decimal')} sq ft`

export function equipmentTitle(system: HvacSystem) {
  const fuel = valueOf(system.heating.fuel)
  return [fuel && valueOf(system.category) !== 'cooling_only' ? label(catalogs.fuels, fuel) : null,
    label(catalogs.equipmentTypes, valueOf(system.type)) ?? 'Equipment'].filter(Boolean).join(' ')
}
export function capacityText(field: Field<Measurement>) {
  const measured = valueOf(field)
  return measured && measured.kind !== 'range'
    ? `${formatMeasurement(measured.value, measured.unit === 'tons' ? 'decimal' : 'capacity')} ${measured.unit === 'tons' ? 'tons' : 'Btu/h'}` : null
}
export function efficiencyText(system: HvacSystem, mode: 'heating' | 'cooling') {
  return (mode === 'heating' ?
    [valueSummary(system.heating.afue, 'AFUE', 'percentage'), valueSummary(system.heating.hspf2, 'HSPF2'),
      valueSummary(system.heating.hspf, 'HSPF'), valueSummary(system.heating.cop, 'COP')] :
    [valueSummary(system.cooling.seer2, 'SEER2'), valueSummary(system.cooling.seer, 'SEER'),
      valueSummary(system.cooling.eer2, 'EER2'), valueSummary(system.cooling.eer, 'EER'),
      valueSummary(system.cooling.ceer, 'CEER')]).find(Boolean) ?? null
}
export function ageText(system: HvacSystem, mode: 'heating' | 'cooling') {
  const identity = equipmentIdentity(system, mode)
  const year = valueOf(identity.modelYear)
  const age = valueOf(identity.approximateAgeYears)
  return year !== undefined ? `Installed ${year}` : age !== undefined ? `About ${age} years old` : null
}
export function equipmentSummary(system: HvacSystem, mode: 'heating' | 'cooling') {
  const identity = equipmentIdentity(system, mode)
  return [[valueOf(identity.manufacturer), valueOf(identity.model)].filter(Boolean).join(' '),
    capacityText(mode === 'heating' ? system.heating.outputCapacity : system.cooling.capacity),
    efficiencyText(system, mode), label(catalogs.mechanicalLocations, valueOf(system.equipmentLocation))]
    .filter(Boolean).join(' · ')
}
export const primaryMode = (system: HvacSystem): 'heating' | 'cooling' =>
  valueOf(system.category) === 'cooling_only' ? 'cooling' : 'heating'

export const distributionTitle = (item: DistributionSystem) =>
  label(catalogs.distributionTypes, valueOf(item.type)) ?? 'Distribution system'
export function distributionSummary(item: DistributionSystem) {
  const ducted = valueOf(item.type) === 'ducted' || item.type.state === 'unanswered'
  return [ducted && (item.supplyLocations.length || item.returnLocations.length)
    ? `${item.supplyLocations.length} supply · ${item.returnLocations.length} return locations` : null,
  label(catalogs.ductMaterials, valueOf(item.material)),
  label(catalogs.ductInsulationTypes, valueOf(item.insulationType)),
  label(catalogs.leakageMethods, valueOf(item.leakage.method))].filter(Boolean).join(' · ')
}
export const waterTitle = (item: WaterHeater) => [label(catalogs.fuels, valueOf(item.fuel)),
  label(catalogs.waterHeaterTypes, valueOf(item.type)) ?? 'Water heater'].filter(Boolean).join(' ')
export const waterSummary = (item: WaterHeater) => [valueSummary(item.tankCapacity, 'gallons'), valueSummary(item.uef, 'UEF'),
  label(catalogs.mechanicalLocations, valueOf(item.equipmentLocation))].filter(Boolean).join(' · ')
export const hvacRecordPath = (id: string) => `/hvacSystems/${encodeURIComponent(id)}`
export const distributionRecordPath = (id: string) => `/distributionSystems/${encodeURIComponent(id)}`
