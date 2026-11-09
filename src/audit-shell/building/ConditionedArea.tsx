import { useRef, useState } from 'react'
import type { AuditJob } from '../../domain/audit/model'
import { resolveArea } from '../../measurements/MeasurementBridge'
import { AuditDataError } from '../../domain/audit/schema'
import { FieldEditor } from '../fields/SessionControls'
import { cellFrom, jobFieldPresentation } from '../job-info/fields'
import type { JobSession, JobSnapshot } from '../job-info/JobSession'
import type { BuildingField } from './fields'
import type { BuildingLayoutState } from './useBuildingLayout'

export function ConditionedArea({ session, snapshot, field, draft, draftError, layout, refresh }: {
  session: JobSession; snapshot: JobSnapshot; field: BuildingField; draft: AuditJob
  layout: BuildingLayoutState; refresh: () => Promise<void>
  draftError?: string
}) {
  const [focused, setFocused] = useState(false)
  const [edited, setEdited] = useState(false)
  const focusedValue = useRef('')
  const cell = session.cell(field.id)
  const map = layout.status === 'ready' ? layout.map : null
  const metric = map?.conditionedArea ?? null
  const usable = metric?.status === 'valid'
  const automatic = cell.state === 'unanswered' && usable
  const value = automatic && !(focused && edited)
    ? { ...cell, state: 'answered' as const, input: focused ? focusedValue.current : String(metric.value) } : cell
  const access = jobFieldPresentation(draft, field, snapshot.ownership)
  let overrideIssue = draftError
  let discrepancy: ReturnType<typeof resolveArea>['discrepancy'] = null
  if (!overrideIssue) {
    try { discrepancy = resolveArea(metric, draft.building.conditionedArea, map?.source ?? null).discrepancy }
    catch (error) {
      if (!(error instanceof AuditDataError)) throw error
      overrideIssue = error.message
    }
  }
  return <div className="audit-conditioned-area">
    <FieldEditor field={field} session={session} snapshot={snapshot} cell={value}
      onFocus={() => { focusedValue.current = value.input.toString(); setFocused(true); setEdited(false) }}
      onBlur={() => { setFocused(false); setEdited(false) }} onEdit={() => setEdited(true)} />
    <div className="audit-layout-measurement" role="status">
      {overrideIssue && !snapshot.dirty.includes(field.id) && <p>Saved manual area needs correction: {overrideIssue}</p>}
      {layout.status === 'loading' && <p>Reading saved Home Layout...</p>}
      {layout.status === 'error' && <>
        <p>Home Layout measurements could not be read. Manual values are retained.</p>
        <p>{layout.error instanceof Error ? layout.error.message : 'Local measurement storage is unavailable.'}</p>
        <button type="button" className="audit-button audit-button-secondary" onClick={() => { void refresh() }}>Retry Layout value</button>
      </>}
      {layout.status === 'ready' && !map && <p>No saved layout. Enter a manual area, or open Layout.</p>}
      {map && !usable && <p>{metric?.status === 'review_required'
        ? 'Layout area needs review. Enter a manual value or review the drawing.'
        : 'No usable conditioned area in the saved layout. Manual entry is available.'}</p>}
      {map && usable && <>
        <p><strong>From Home Layout:</strong> <span data-layout-area>{metric.value}</span> sq ft
          <span className="audit-layout-revision">Revision {map.source.layoutRevision}</span></p>
        {discrepancy && !snapshot.errors[field.id] && <p className="audit-area-discrepancy" data-severity="information">
          Your entered conditioned area differs from Home Layout by {Number(discrepancy.difference.toPrecision(12))} sq ft.
        </p>}
        {cell.state !== 'unanswered' && access.editable && <button type="button" className="audit-button audit-button-secondary"
          onClick={() => { session.edit(field.id, cellFrom({ state: 'unanswered' }, field)); session.queue(); setEdited(false) }}>
          Use Layout Value
        </button>}
      </>}
    </div>
  </div>
}
