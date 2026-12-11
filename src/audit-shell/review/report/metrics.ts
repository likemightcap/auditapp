import { valueOf, type Field } from '../../../domain/audit/fields.ts'
import type { AuditJob, HvacSystem } from '../../../domain/audit/model.ts'
import { catalogs } from '../../../domain/options/catalogs.ts'
import { zoneAllocation, zoneSystems, type ZoneAllocation } from '../../../domain/hvac/zones.ts'
import type { LayoutDocument } from '../../../layout/layoutDocument.ts'
import { blowerResult } from '../../diagnostics/blowerMath.ts'
import { equipmentIdentity } from '../../mechanical/mechanicalModel.ts'
import { label, measureNumber } from './data.ts'
import type { Tone } from './theme.ts'

export interface ReportContext {
  job: AuditJob
  layout: LayoutDocument | null
  allocation: ZoneAllocation
  year: number
}
export const buildContext = (job: AuditJob, layout: LayoutDocument | null, now: Date): ReportContext =>
  ({ job, layout, allocation: zoneAllocation(job, layout?.project), year: now.getFullYear() })

const lengthFt = (field: Field<unknown>) => {
  const value = valueOf(field)
  const number = measureNumber(field)
  const unit = value && typeof value === 'object' && 'unit' in value ? value.unit : 'ft'
  return number === null ? null : unit === 'in' ? number / 12 : number
}
const total = (values: (number | null)[]) => values.reduce<number>((sum, value) => sum + (value ?? 0), 0)

export interface Slice { key: string; label: string; area: number; count: number; color: string }
export function envelopeMix(job: AuditJob): Slice[] {
  const e = job.envelope
  const openingArea = (items: AuditJob['envelope']['windows']) => total(items.map(item => {
    const area = measureNumber(item.area)
    if (area !== null) return area
    const width = lengthFt(item.width), height = lengthFt(item.height)
    return width !== null && height !== null ? width * height * (valueOf(item.count) ?? 1) : null
  }))
  const slices: Slice[] = [
    { key: 'walls', label: 'Walls', area: total(e.walls.map(item => measureNumber(item.area))), count: e.walls.length, color: '#16a34a' },
    { key: 'ceilings', label: 'Ceilings & attics', area: total(e.ceilings.map(item => measureNumber(item.area))), count: e.ceilings.length, color: '#0d9488' },
    { key: 'floors', label: 'Floors', area: total(e.floors.map(item => measureNumber(item.area))), count: e.floors.length, color: '#65a30d' },
    { key: 'windows', label: 'Windows', area: openingArea(e.windows), count: total(e.windows.map(item => valueOf(item.count) ?? 1)), color: '#0ea5e9' },
    { key: 'doors', label: 'Doors', area: openingArea(e.doors as never), count: total(e.doors.map(item => valueOf(item.count) ?? 1)), color: '#f59e0b' },
  ]
  return slices.filter(slice => slice.area > 0 || slice.count > 0)
}

export interface EquipmentView {
  system: HvacSystem
  title: string
  subtitle: string
  ageYears: number | null
  efficiency: { label: string; value: number; ratio: number } | null
  capacity: string | null
  functions: ('heating' | 'cooling')[]
}
const typeLabel = (system: HvacSystem) => label(catalogs.equipmentTypes, valueOf(system.type)) ?? 'Equipment'
export function equipmentView(system: HvacSystem, year: number): EquipmentView {
  const category = valueOf(system.category)
  const functions = (category === 'cooling_only' ? ['cooling'] : category === 'heating_only' ? ['heating'] : ['heating', 'cooling']) as EquipmentView['functions']
  const identity = equipmentIdentity(system, functions[0])
  const fuel = functions.includes('heating') ? label(catalogs.fuels, valueOf(system.heating.fuel)) : undefined
  const modelYear = valueOf(identity.modelYear)
  const approx = valueOf(identity.approximateAgeYears)
  const heatingCapacity = system.heating.outputCapacity
  const efficiencies = [
    { label: 'AFUE', field: system.heating.afue, low: 60, high: 98 }, { label: 'HSPF2', field: system.heating.hspf2, low: 6, high: 13 },
    { label: 'HSPF', field: system.heating.hspf, low: 6, high: 13 }, { label: 'SEER2', field: system.cooling.seer2, low: 10, high: 26 },
    { label: 'SEER', field: system.cooling.seer, low: 10, high: 26 }, { label: 'COP', field: system.heating.cop, low: 1.5, high: 4.5 },
  ].flatMap(item => { const value = measureNumber(item.field); return value === null ? [] : [{ label: item.label, value, ratio: Math.min(1, Math.max(0, (value - item.low) / (item.high - item.low))) }] })
  const cap = functions.includes('heating') && measureNumber(heatingCapacity) !== null ? heatingCapacity : system.cooling.capacity
  const capValue = valueOf(cap)
  const capacity = capValue && typeof capValue === 'object' && 'unit' in capValue && measureNumber(cap) !== null
    ? capValue.unit === 'tons' ? `${measureNumber(cap)} tons` : `${Math.round(measureNumber(cap)!).toLocaleString('en-US')} Btu/h` : null
  return {
    system, title: [fuel, typeLabel(system)].filter(Boolean).join(' '),
    subtitle: [valueOf(identity.manufacturer), valueOf(identity.model), label(catalogs.mechanicalLocations, valueOf(system.equipmentLocation))].filter(Boolean).join(' · '),
    ageYears: modelYear !== undefined ? year - modelYear : approx ?? null, efficiency: efficiencies[0] ?? null, capacity, functions,
  }
}
export const ageTone = (age: number | null): { tone: Tone; color: string; text: string } =>
  age === null ? { tone: 'neutral', color: '#94a3b8', text: 'Age unknown' } : age >= 16 ? { tone: 'bad', color: '#e11d48', text: `${age} yrs · past typical life` }
    : age >= 10 ? { tone: 'warn', color: '#f59e0b', text: `${age} yrs · mid-life` } : { tone: 'good', color: '#16a34a', text: `${age} yrs · good age` }

export interface ZoneView { number: number; color: string; dashed: boolean; areaFt2: number; floors: string[]; heating: number | null; cooling: number | null
  heatingEstimated: boolean; coolingEstimated: boolean; equipment: EquipmentView[]; notes: string }
export function zoneViews(context: ReportContext): ZoneView[] {
  return context.allocation.zones.map(zone => ({
    number: zone.number, color: zone.color, dashed: zone.dashed, areaFt2: zone.areaFt2, floors: zone.floors,
    heating: zone.heating.effective, cooling: zone.cooling.effective, heatingEstimated: zone.heating.manual === null, coolingEstimated: zone.cooling.manual === null,
    equipment: zoneSystems(context.job, zone.zone.id).map(system => equipmentView(system, context.year)), notes: valueOf(zone.zone.notes) ?? '',
  }))
}
export const unzonedEquipment = (context: ReportContext) =>
  context.job.hvacSystems.filter(system => !valueOf(system.hvacZoneId)).map(system => equipmentView(system, context.year))

export interface AirTightness { ach50: number | null; cfm50: number | null; source: string; performed: boolean }
export function airTightness(job: AuditJob): AirTightness | null {
  const air = job.testing.airLeakage
  const results = job.testing.blowerTests.map(blowerResult).filter((item): item is NonNullable<ReturnType<typeof blowerResult>> => item !== null)
  const last = results[results.length - 1]
  const ach50 = last?.ach50 ?? measureNumber(air.ach50)
  const cfm50 = last?.cfm50 ?? measureNumber(air.cfm50)
  if (ach50 === null && cfm50 === null) return null
  return { ach50, cfm50, source: last ? `${last.source} blower door test` : 'Recorded result', performed: true }
}
export const achBands = [{ to: 3, color: '#16a34a' }, { to: 7, color: '#84cc16' }, { to: 12, color: '#f59e0b' }, { to: 20, color: '#e11d48' }]
export const achRating = (ach: number) => ach < 3 ? { text: 'Very tight', tone: 'good' as Tone } : ach < 7 ? { text: 'Tight', tone: 'good' as Tone }
  : ach < 12 ? { text: 'Average', tone: 'warn' as Tone } : { text: 'Leaky', tone: 'bad' as Tone }

export interface Finding { observation: string; tone: Tone; severity: string; location: string; note: string }
export function safetyFindings(job: AuditJob): Finding[] {
  return job.testing.safety.filter(item => valueOf(item.present) === true).map(item => {
    const disposition = item.details?.disposition
    const tone: Tone = disposition === 'immediate' || disposition === 'testing_stopped' ? 'bad' : disposition === 'follow_up' ? 'warn' : 'info'
    return {
      observation: label(catalogs.safetyObservations, valueOf(item.observation)) ?? 'Safety observation', tone,
      severity: disposition === 'immediate' ? 'Immediate action' : disposition === 'testing_stopped' ? 'Testing stopped' : disposition === 'follow_up' ? 'Follow up' : 'Documented',
      location: item.details ? valueOf(item.details.location) ?? '' : '', note: valueOf(item.notes) ?? '',
    }
  }).sort((a, b) => ['bad', 'warn', 'info'].indexOf(a.tone) - ['bad', 'warn', 'info'].indexOf(b.tone))
}

export interface BillPoint { label: string; cost: number | null; usage: number | null }
export interface FuelSeries { fuel: string; unit: string; color: string; points: BillPoint[]; annualCost: number; annualUsage: number }
const fuelColors: Record<string, string> = { natural_gas: '#f97316', electricity: '#7c3aed', propane: '#0ea5e9', fuel_oil: '#b45309', wood: '#65a30d', pellets: '#a16207' }
export function utilitySeries(job: AuditJob): FuelSeries[] {
  return job.utilities.flatMap(account => {
    const code = valueOf(account.fuel) ?? 'other'
    const periods = account.periods.map(period => ({
      start: valueOf(period.startDate) ?? '', usage: measureNumber(period.usage), cost: measureNumber(period.cost),
      unit: (() => { const usage = valueOf(period.usage); return usage && typeof usage === 'object' && 'unit' in usage ? usage.unit : '' })(),
    })).filter(period => period.start && (period.cost !== null || period.usage !== null)).sort((a, b) => a.start.localeCompare(b.start)).slice(-12)
    if (!periods.length) return []
    const unit = periods.find(period => period.unit)?.unit ?? ''
    return [{
      fuel: label(catalogs.fuels, code) ?? 'Utility', unit, color: fuelColors[code] ?? '#7c3aed',
      points: periods.map(period => ({ label: new Date(`${period.start}T12:00:00`).toLocaleString('en-US', { month: 'short' }), cost: period.cost, usage: period.usage })),
      annualCost: total(periods.map(period => period.cost)), annualUsage: total(periods.map(period => period.usage)),
    }]
  })
}
