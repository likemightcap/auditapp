export type MeasurementFormat = 'area' | 'length' | 'height' | 'percentage' | 'capacity' | 'temperature' | 'rValue' | 'decimal'

const precision: Record<MeasurementFormat, number> = {
  area: 0, length: 1, height: 1, percentage: 1, capacity: 0, temperature: 1, rValue: 1, decimal: 1,
}
const formats = new Map<string, Intl.NumberFormat>()

export function formatMeasurement(value: number, kind: MeasurementFormat, useGrouping = true): string {
  if (!Number.isFinite(value)) throw new RangeError('Cannot display a nonfinite measurement.')
  const key = `${kind}:${useGrouping}`
  let formatter = formats.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: precision[kind], useGrouping })
    formats.set(key, formatter)
  }
  const text = formatter.format(value)
  return text === '-0' ? '0' : text
}

/** Display tolerance only: never use this to validate or change a stored measurement. */
export function formatMeasurementDifference(difference: number, kind: MeasurementFormat): string | null {
  if (!Number.isFinite(difference) || difference < 0) throw new RangeError('Invalid measurement difference.')
  const halfStep = 0.5 * 10 ** -precision[kind]
  return difference < halfStep || Math.abs(difference - halfStep) <= Number.EPSILON * 32
    ? null : formatMeasurement(difference, kind)
}
