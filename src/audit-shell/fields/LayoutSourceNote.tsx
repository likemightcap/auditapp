import { formatMeasurementDifference, type MeasurementFormat } from './measurementFormatting'

export function LayoutSourceNote({ value, unit, label = 'From Home Layout', difference, format, onReset }: {
  value: string; unit?: string; label?: string; difference?: number | null
  format?: MeasurementFormat; onReset?: () => void
}) {
  const delta = difference !== undefined && difference !== null && format
    ? formatMeasurementDifference(difference, format) : null
  return <div className="audit-layout-source-note" role="status">
    <span className={delta ? 'audit-area-discrepancy' : undefined} data-severity={delta ? 'information' : undefined}>
      {label} · <span data-layout-value>{value}</span>{unit ? ` ${unit}` : ''}
      {delta && <> · Manual value differs by {delta}{format === 'percentage' ? ' percentage points' : unit ? ` ${unit}` : ''}</>}
    </span>
    {onReset && <button type="button" className="audit-layout-reset" onClick={onReset}>Use Layout Value</button>}
  </div>
}
