import { useRef, useState } from 'react'
import type { AuditJob } from '../../domain/audit/model'
import { resolveBuildingValue } from '../../measurements/BuildingBridge'
import { usableBuildingValue } from '../../measurements/BuildingMeasurements'
import { FieldEditor } from '../fields/SessionControls'
import { cellFrom, jobFieldPresentation } from '../job-info/fields'
import type { JobSession, JobSnapshot } from '../job-info/JobSession'
import type { BuildingField } from './fields'
import type { BuildingLayoutState } from './useBuildingLayout'
import { formatMeasurement } from '../fields/measurementFormatting'
import { formatNumericInput } from '../fields/fieldInput'
import { LayoutSourceNote } from '../fields/LayoutSourceNote'

export function DerivedBuildingField({ field, session, snapshot, draft, draftError, layout }: {
  field: BuildingField; session: JobSession; snapshot: JobSnapshot; draft: AuditJob; draftError?: string; layout: BuildingLayoutState
}) {
  const [editing, setEditing] = useState(false)
  const [changed, setChanged] = useState(false)
  const focused = useRef(session.cell(field.id))
  const cell = session.cell(field.id)
  const map = layout.status === 'ready' ? layout.map : null
  const derived = field.derivedKey ? map?.building.values[field.derivedKey] ?? null : null
  const resolved = resolveBuildingValue(derived, field.get(draft), map?.source ?? null)
  const automatic = cell.state === 'unanswered' && derived && usableBuildingValue(derived)
  const automaticCell = cellFrom(resolved.effective, field)
  if (typeof automaticCell.input === 'string' && field.measurementFormat) {
    automaticCell.input = formatNumericInput(automaticCell.input, field.measurementFormat)
  }
  const displayed = automatic && !(editing && changed)
    ? editing ? focused.current : automaticCell : cell
  const editable = jobFieldPresentation(draft, field, snapshot.ownership).editable
  if (typeof derived?.value === 'number' && !field.measurementFormat) throw new Error('Numeric Layout fields require a measurement display format.')
  const formatted = derived?.value === null || derived?.value === undefined ? null :
    typeof derived.value === 'boolean' ? derived.value ? 'Yes' : 'No' :
      typeof derived.value === 'number' && field.measurementFormat ? formatMeasurement(derived.value, field.measurementFormat) :
        String(derived.value).toUpperCase()
  const ceilingSuggestion = field.derivedKey === 'averageWallHeight'
  return <div className="audit-derived-field" data-derived-field={field.id}>
    <FieldEditor field={{ ...field, clearSelected: !automatic }} session={session} snapshot={snapshot} cell={displayed}
      onFocus={() => { focused.current = displayed; setEditing(true); setChanged(false) }}
      onEdit={() => setChanged(true)} onBlur={() => { setEditing(false); setChanged(false) }} />
    {derived && <div className="audit-derived-source">
      {usableBuildingValue(derived) && formatted !== null ? <LayoutSourceNote value={formatted} unit={field.unit} format={field.measurementFormat}
        label={ceilingSuggestion ? 'Home Layout average ceiling height' : field.derivedKey === 'orientation'
          ? 'Home Layout front-door direction (confirm)' : derived.status === 'suggested' ? 'Home Layout (suggested)' : 'From Home Layout'}
        difference={!ceilingSuggestion && !draftError ? resolved.discrepancy?.difference : undefined}
        onReset={cell.state !== 'unanswered' && editable ? () => {
          session.edit(field.id, cellFrom({ state: 'unanswered' }, field)); session.queue(); setChanged(false)
        } : undefined} /> : derived.status === 'review_required' && <p>Layout measurement needs review; enter a manual value.</p>}
    </div>}
  </div>
}
