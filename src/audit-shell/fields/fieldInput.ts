import type { Field } from '../../domain/audit/fields.ts'
import { formatMeasurement, type MeasurementFormat } from './measurementFormatting.ts'

export type InputCell = {
  state: Field<unknown>['state']
  input: string | string[]
  reason: string
  inputIssue?: 'incomplete_date' | 'unit_conversion'
  unit?: string
  measurementKind?: 'exact' | 'estimate' | 'range'
}
export const observationStates = [
  ['unanswered', 'Not entered'], ['unknown', 'Unknown'],
  ['not_observed', 'Not observed'], ['not_applicable', 'Not applicable'],
] as const
export const hasObservation = (cell: InputCell) => !['answered', 'unanswered'].includes(cell.state)

export function enterText(cell: InputCell, input: string): InputCell {
  if (input.trim() === '' && hasObservation(cell)) return { ...cell, input }
  return { state: input.trim() === '' ? 'unanswered' : 'answered', input, reason: '', ...(cell.unit ? { unit: cell.unit } : {}) }
}

export function chooseObservation(cell: InputCell, state: string): InputCell {
  const option = observationStates.find(([code]) => code === state)
  if (!option) throw new Error('Unknown observation state.')
  return { state: option[0], input: '', reason: state === cell.state ? cell.reason : '', ...(cell.unit ? { unit: cell.unit } : {}) }
}

export function convertPitchUnit(cell: InputCell, unit: string): InputCell {
  if (!['degrees', 'rise_per_12'].includes(unit)) throw new Error('Unsupported pitch unit.')
  if (cell.state !== 'answered') return { ...cell, unit }
  if (typeof cell.input !== 'string' || !isNumericInput(cell.input) || Number(cell.input) < 0 ||
      cell.measurementKind === 'range' || cell.unit === 'degrees' && Number(cell.input) >= 90) {
    return { ...cell, inputIssue: 'unit_conversion' }
  }
  const value = Number(cell.input)
  const converted = cell.unit === unit ? value : unit === 'degrees' ? Math.atan(value / 12) * 180 / Math.PI : Math.tan(value * Math.PI / 180) * 12
  if (!Number.isFinite(converted)) return { ...cell, inputIssue: 'unit_conversion' }
  return { ...enterText(cell, String(Number(converted.toPrecision(12)))), unit }
}

export function enterDate(cell: InputCell, value: string, badInput: boolean): InputCell {
  if (badInput) return { ...cell, input: '', inputIssue: 'incomplete_date' }
  const next = enterText(cell, value)
  delete next.inputIssue
  return next
}

export function presetCode(cell: InputCell, presets: readonly { code: string }[]): string | undefined {
  if (cell.state !== 'answered' || typeof cell.input !== 'string' || !isNumericInput(cell.input)) return undefined
  return presets.find(({ code }) => Number(code) === Number(cell.input))?.code
}

export function isNumericInput(input: string): boolean {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(input.trim())
}

export function formatNumericInput(input: string, format: MeasurementFormat): string {
  const parts = input.split(' to ')
  if (parts.length > 2 || parts.some(part => !isNumericInput(part) || !Number.isFinite(Number(part)))) return input
  return parts.map(part => formatMeasurement(Number(part), format, false)).join(' to ')
}

export function formatPhoneForDisplay(value: string): string {
  const match = value.trim().match(/^([+\d(). -]+?)(?:\s*(?:ext\.?|x|#)\s*(\d+))?$/i)
  if (!match) return value
  const digits = match[1].replace(/\D/g, '')
  if (digits.length !== 10 && !(digits.length === 11 && digits.startsWith('1'))) return value
  if (match[1].includes('+') && !(digits.length === 11 && digits.startsWith('1'))) return value
  const local = digits.slice(-10)
  return `${digits.length === 11 ? '+1 ' : ''}(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}${match[2] ? ` ext. ${match[2]}` : ''}`
}
