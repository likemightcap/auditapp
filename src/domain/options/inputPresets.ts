import type { Option } from './catalogs.ts'

function numericPresets(values: readonly number[]): readonly Option[] {
  return Object.freeze(values.map((value) => Object.freeze({
    code: String(value), label: String(value), source: 'application' as const,
  })))
}

// Entry shortcuts, not enumerations or inferred defaults; the stored answers remain numbers.
export const buildingInputPresets = Object.freeze({
  wallHeight: numericPresets([8, 9]),
  floorsAboveGrade: numericPresets([1, 1.5, 2, 2.5, 3]),
  garageCapacity: [{ code: '1', label: '1 Car', source: 'application' },
    { code: '2', label: '2 Cars', source: 'application' }],
})
