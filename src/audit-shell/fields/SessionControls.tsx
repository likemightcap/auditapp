import type { ReactNode } from 'react'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { storageMessage } from '../jobs/jobDetails'
import { JobSession, type JobSnapshot } from '../job-info/JobSession'
import { cellFrom, describeCell, fieldById, jobFieldPresentation, sections, type Cell } from '../job-info/fields'
import { formatNumericInput } from './fieldInput'
import { buildingSections, sharedHouseholdIds } from '../building/fields'
import { workspaceHref } from '../routes'
import { AuditFieldInput } from './AuditFieldInput'
import type { BoundField } from './bindings'

function describeFieldCell(field: BoundField, cell: Cell) {
  return describeCell(field.measurementFormat && cell.state === 'answered' && typeof cell.input === 'string'
    ? { ...cell, input: formatNumericInput(cell.input, field.measurementFormat) } : cell)
}

export function FieldEditor({ field, session, snapshot, cell, onFocus, onBlur, onEdit }: {
  field: BoundField; session: JobSession; snapshot: JobSnapshot; cell?: Cell
  onFocus?: () => void; onBlur?: () => void; onEdit?: () => void
}) {
  if (!snapshot.base) throw new Error('Cannot present an unloaded field.')
  const access = jobFieldPresentation(snapshot.base, field, snapshot.ownership)
  const pendingManaged = !access.editable && snapshot.dirty.includes(field.id)
  return <>
    <AuditFieldInput field={field} cell={access.editable ? cell ?? session.cell(field.id) : cellFrom(field.get(snapshot.base), field)}
      access={access} error={snapshot.errors[field.id]}
      customMode={snapshot.customFields.includes(field.id)} onCustomMode={custom => session.setCustomEntry(field.id, custom)}
      onFocus={() => { session.focus(field.id); onFocus?.() }} onBlur={() => { session.blur(field.id); onBlur?.() }}
      onChange={(value, queue) => { session.edit(field.id, value); onEdit?.(); if (queue) session.queue() }} />
    {pendingManaged && <div className="audit-managed-draft audit-info-field-wide" role="status">
      <p>Unsaved local draft for {field.label}: {describeFieldCell(field, session.cell(field.id))}</p>
      <p>This field is now managed. The draft has not replaced its saved value.</p>
      <button type="button" className="audit-button audit-button-secondary" disabled={snapshot.saving}
        onClick={() => session.acceptManagedValue(field.id)}>Discard this draft and use managed value</button>
    </div>}
  </>
}

export function SessionMessages({ session, snapshot, module }: {
  session: JobSession; snapshot: JobSnapshot; module: 'job' | 'building'
}) {
  const conflict = snapshot.error instanceof AuditRepositoryError && snapshot.error.code === 'conflict'
  const review = snapshot.review
  const locate = (id: string) => {
    const field = fieldById(id)
    const building = field.module === 'building' || module === 'building' && sharedHouseholdIds.some(key => key === id)
    if (building) {
      const section = buildingSections.find(item => item.id === field.section)?.id ?? 'general'
      session.selectBuildingSection(section)
    } else {
      const section = sections.find(item => item.id === field.section)
      if (!section) throw new Error('Unknown field subsection.')
      session.selectSection(section.id)
    }
    window.location.hash = workspaceHref(session.id, building ? 'building' : 'job')
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-field-id="${id}"]`)?.scrollIntoView({ block: 'nearest' }))
  }
  return <>
    {snapshot.read.status === 'error' && <div className="audit-storage-notice" role="alert">
      <p>{storageMessage(snapshot.read.error)} Your draft remains below.</p>
      <button type="button" className="audit-button audit-button-secondary" onClick={() => { void session.load() }}>Retry load</button>
    </div>}
    {snapshot.error !== null && <div className="audit-save-error" role="alert">
      <p>{conflict ? 'Another tab saved a newer version. Your edits are retained. Review differences before applying them.' : storageMessage(snapshot.error)}</p>
      {conflict && <button className="audit-button audit-button-secondary" type="button" disabled={snapshot.reviewing}
        onClick={() => { void session.reviewLatest() }}>{snapshot.reviewing ? 'Loading latest...' : 'Review latest version'}</button>}
    </div>}
    {review && <section className="audit-conflict-review" aria-label="Review newer record">
      <h2>Review changes before saving</h2>
      <p>Applying your edits will replace the fields below in the reviewed version. Other fields remain unchanged.</p>
      <dl>{snapshot.dirty.map(id => <div key={id}>
        <dt>{fieldById(id).label}</dt>
        <dd><strong>Latest:</strong> {describeFieldCell(fieldById(id), cellFrom(fieldById(id).get(review), fieldById(id)))}</dd>
        <dd><strong>Your edit:</strong> {describeFieldCell(fieldById(id), session.cell(id))}</dd>
      </div>)}</dl>
      <button type="button" className="audit-button" disabled={snapshot.saving}
        onClick={() => { void session.applyReviewed() }}>Apply my edits to reviewed version</button>
    </section>}
    {Object.keys(snapshot.errors).length > 0 && <div className="audit-info-validation" role="alert">
      <p>These fields need attention before changes can be saved:</p>
      {Object.keys(snapshot.errors).map(id => <button key={id} type="button" className="audit-button audit-button-secondary"
        onClick={() => locate(id)}>{fieldById(id).label}</button>)}
    </div>}
  </>
}

export function SessionSaveBar({ session, snapshot, children }: { session: JobSession; snapshot: JobSnapshot; children?: ReactNode }) {
  const conflict = snapshot.error instanceof AuditRepositoryError && snapshot.error.code === 'conflict'
  return <div className="audit-info-savebar" data-save-state={snapshot.saving ? 'saving' : snapshot.error ? 'error' : Object.keys(snapshot.errors).length ? 'invalid' : snapshot.dirty.length ? 'dirty' : snapshot.saved ? 'saved' : 'loaded'}>
    <span role="status">{snapshot.saving ? 'Saving...' : snapshot.error ? 'Save failed. Edits retained in this tab.' :
      Object.keys(snapshot.errors).length ? 'Not saved. Correct the highlighted fields.' :
        snapshot.dirty.length ? 'Unsaved changes. Text saves after leaving the field.' : snapshot.saved ? 'Saved locally.' : 'Local record loaded.'}</span>
    {children}
    <button className="audit-button" type="button" disabled={snapshot.saving || conflict}
      onClick={() => { session.leave(); void (snapshot.error ? session.retry() : session.save()) }}>{snapshot.error ? 'Retry save' : 'Save now'}</button>
  </div>
}
