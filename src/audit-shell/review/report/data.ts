import { valueOf, type Field } from '../../../domain/audit/fields.ts'
import type { Fact } from './cards.ts'
import type { Tone } from './theme.ts'

export const units: Record<string, string> = {
  sq_ft: 'sq ft', cu_ft: 'cu ft', btu_per_hour: 'Btu/h', btu_per_wh: '', deg_f: '°F', deg_c: '°C', pa: 'Pa', percent: '%', kw: 'kW', kwh: 'kWh',
  usd: '', cfm: 'CFM', us_gallons: 'gal', ppm: 'ppm', r_value: 'R', air_changes_per_hour: 'ACH', ft: 'ft', in: 'in', tons: 'tons', ratio: '',
  rise_per_12: ':12', degrees: '°', therms: 'therms', ccf: 'CCF', mcf: 'MCF', cords: 'cords', pounds: 'lb', watts: 'W', hours: 'h', seconds: 's',
}
export const group = (value: number, digits = 1) => value.toLocaleString('en-US', { maximumFractionDigits: digits })
export const money = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`
const states: Record<string, string> = { unknown: 'Unknown', not_observed: 'Not observed', not_applicable: 'N/A' }

type Measured = { kind: 'exact' | 'estimate'; value: number; unit: string } | { kind: 'range'; lower: number; upper: number; unit: string }
const isMeasured = (value: unknown): value is Measured => Boolean(value) && typeof value === 'object' && 'kind' in (value as object) && 'unit' in (value as object)

export function measureNumber(field: Field<unknown>): number | null {
  const value = valueOf(field)
  if (isMeasured(value)) return value.kind === 'range' ? (value.lower + value.upper) / 2 : value.value
  return typeof value === 'number' ? value : null
}
export function measureText(field: Field<unknown>, digits = 1): string | null {
  const value = valueOf(field)
  if (!isMeasured(value)) return null
  const unit = units[value.unit] ?? value.unit.replaceAll('_', ' ')
  if (value.unit === 'usd') return value.kind === 'range' ? `${money(value.lower)}–${money(value.upper)}` : money(value.value)
  const quantity = value.kind === 'range' ? `${group(value.lower, digits)}–${group(value.upper, digits)}` : `${value.kind === 'estimate' ? '~' : ''}${group(value.value, digits)}`
  return `${quantity}${unit ? (unit === '%' || unit === '°F' || unit === '°C' ? '' : ' ') + unit : ''}`
}
// Display text for any answered observation; explicit Unknown / Not observed answers are kept.
export function textOf(field: Field<unknown>, catalog?: readonly { code: string; label: string }[]): string | null {
  if (field.state === 'unanswered') return null
  if (field.state !== 'answered') return field.reason.trim() ? `${states[field.state]} — ${field.reason.trim()}` : states[field.state]
  const value = field.value
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return group(value, 2)
  if (typeof value === 'string') return (catalog?.find(item => item.code === value)?.label ?? value).trim() || null
  if (Array.isArray(value)) return value.map(item => catalog?.find(option => option.code === item)?.label ?? String(item)).join(', ') || null
  return measureText(field)
}
export function fact(label: string, field: Field<unknown>, catalog?: readonly { code: string; label: string }[], tone?: Tone): Fact | null {
  const value = textOf(field, catalog)
  return value === null ? null : { label, value, tone: tone && field.state === 'answered' ? tone : undefined }
}
export const present = <T>(list: readonly (T | null | false | undefined)[]): T[] => list.filter((item): item is T => Boolean(item))
export const label = (catalog: readonly { code: string; label: string }[], code: string | undefined) => code === undefined ? undefined : catalog.find(item => item.code === code)?.label
export const yearsOld = (year: number, modelYear: number | undefined, approx: number | undefined) =>
  modelYear !== undefined ? year - modelYear : approx
