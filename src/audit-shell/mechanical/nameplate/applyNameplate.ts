import { answered, valueOf, type Field, type Measurement } from '../../../domain/audit/fields.ts'
import type { HvacSystem, WaterHeater } from '../../../domain/audit/model.ts'
import type { NameplateKey } from '../../../domain/nameplate/parse.ts'
import { catalogs } from '../../../domain/options/catalogs.ts'
import { equipmentIdentity, exact, fuelsForHeating, fuelsForWater, hasSeparateComponents, hasTank } from '../mechanicalModel.ts'

export type NameplateTarget = 'heating' | 'cooling'
export type NameplateRecord = { kind: 'hvac'; record: HvacSystem; target: NameplateTarget } | { kind: 'water'; record: WaterHeater }
export interface NameplateField {
  key: NameplateKey
  label: string
  unit?: string
  options?: readonly { code: string; label: string }[]
  // What the record already holds, including an observation such as "Not observed". Null when nothing is entered.
  recorded: string | null
}
type AnyField = Field<string> | Field<number> | Field<Measurement>

const thisYear = () => new Date().getFullYear()
const labels: Record<NameplateKey, { label: string; unit?: string }> = {
  manufacturer: { label: 'Manufacturer' }, model: { label: 'Model number' }, serialNumber: { label: 'Serial number' },
  manufacturedYear: { label: 'Year made' }, fuel: { label: 'Fuel' },
  inputCapacity: { label: 'Input capacity', unit: 'Btu/h' }, outputCapacity: { label: 'Output capacity', unit: 'Btu/h' },
  coolingCapacity: { label: 'Cooling capacity', unit: 'Btu/h' }, afue: { label: 'AFUE', unit: '%' },
  seer: { label: 'SEER' }, seer2: { label: 'SEER2' }, eer: { label: 'EER' }, eer2: { label: 'EER2' }, hspf: { label: 'HSPF' }, hspf2: { label: 'HSPF2' },
  tankCapacity: { label: 'Tank capacity', unit: 'gallons' }, uef: { label: 'UEF' }, ef: { label: 'Energy factor' },
}
const units: Partial<Record<NameplateKey, string>> = {
  inputCapacity: 'btu_per_hour', outputCapacity: 'btu_per_hour', coolingCapacity: 'btu_per_hour', afue: 'percent',
  seer: 'btu_per_wh', seer2: 'btu_per_wh', eer: 'btu_per_wh', eer2: 'btu_per_wh', hspf: 'btu_per_wh', hspf2: 'btu_per_wh',
  tankCapacity: 'us_gallons', uef: 'ratio', ef: 'ratio',
}

function slot(item: NameplateRecord, key: NameplateKey): { read: () => AnyField; write: (value: string | number) => void } | null {
  const identity = item.kind === 'hvac' ? equipmentIdentity(item.record, item.target) : item.record.identity
  if (key === 'manufacturer' || key === 'model' || key === 'serialNumber')
    return { read: () => identity[key], write: value => { identity[key] = answered(String(value)) } }
  // The audit's year field is the installation year, which a label cannot show. The year made only supports an age.
  if (key === 'manufacturedYear')
    return { read: () => identity.approximateAgeYears, write: value => { identity.approximateAgeYears = answered(Math.max(0, thisYear() - Number(value))) } }
  const measured = <T extends object>(owner: T, name: keyof T) => ({
    read: () => owner[name] as AnyField,
    write: (value: string | number) => { owner[name] = exact(Number(value), units[key]!) as T[keyof T] },
  })
  if (item.kind === 'water') {
    const heater = item.record
    if (key === 'fuel') return { read: () => heater.fuel, write: value => { heater.fuel = answered(value) as typeof heater.fuel } }
    if (key === 'tankCapacity') return hasTank(heater) ? measured(heater, key) : null
    if (key === 'inputCapacity') return valueOf(heater.type) === 'indirect' ? null : measured(heater, key)
    return key === 'uef' || key === 'ef' ? measured(heater, key) : null
  }
  const { record, target } = item
  const category = valueOf(record.category), split = hasSeparateComponents(record)
  if (category !== 'cooling_only' && (!split || target === 'heating')) {
    if (key === 'fuel') return { read: () => record.heating.fuel, write: value => { record.heating.fuel = answered(value) as typeof record.heating.fuel } }
    if (key === 'inputCapacity' || key === 'outputCapacity' || key === 'afue' || key === 'hspf' || key === 'hspf2') return measured(record.heating, key)
  }
  if (category !== 'heating_only' && (!split || target === 'cooling')) {
    if (key === 'coolingCapacity') return measured(record.cooling, 'capacity')
    if (key === 'seer' || key === 'seer2' || key === 'eer' || key === 'eer2') return measured(record.cooling, key)
  }
  return null
}

function describe(field: AnyField, key: NameplateKey): string | null {
  if (field.state === 'unanswered') return null
  if (field.state !== 'answered') return field.state.replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase())
  const { value } = field
  if (typeof value === 'object') {
    const unit = value.unit === 'tons' ? ' tons' : labels[key].unit ? ` ${labels[key].unit}` : ''
    return (value.kind === 'range' ? `${value.lower}–${value.upper}` : value.value.toLocaleString('en-US')) + unit
  }
  if (key === 'manufacturedYear') return `${value} years old`
  return key === 'fuel' ? catalogs.fuels.find(item => item.code === value)?.label ?? String(value) : String(value)
}

/** The nameplate values this record can hold, with whatever it already holds. */
export function nameplateFields(item: NameplateRecord): NameplateField[] {
  return (Object.keys(labels) as NameplateKey[]).flatMap(key => {
    const target = slot(item, key)
    if (!target) return []
    const options = key !== 'fuel' ? undefined : item.kind === 'water' ? fuelsForWater(valueOf(item.record.type)) : fuelsForHeating(valueOf(item.record.type))
    return [{ key, ...labels[key], options, recorded: describe(target.read(), key) }]
  })
}

/** Checks a value the auditor confirmed. Returns the value to store, or null when it cannot be used. */
export function confirmedValue(field: NameplateField, input: string): string | number | null {
  const text = input.trim()
  if (!text) return null
  if (field.options) return field.options.some(option => option.code === text) ? text : null
  if (['manufacturer', 'model', 'serialNumber'].includes(field.key)) return text
  const value = Number(text.replaceAll(',', ''))
  if (!Number.isFinite(value) || value <= 0) return null
  if (field.key === 'manufacturedYear') return Number.isInteger(value) && value >= 1900 && value <= thisYear() ? value : null
  return field.key === 'afue' && value > 100 ? null : value
}

/** Writes only the confirmed values. Everything else on the record is left as it was. */
export function applyNameplate(item: NameplateRecord, values: ReadonlyMap<NameplateKey, string | number>) {
  for (const [key, value] of values) slot(item, key)?.write(value)
}
