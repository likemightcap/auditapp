import { useRef } from 'react'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { fieldText, storageMessage } from '../jobs/jobDetails'
import { JobSession, type JobSnapshot } from './JobSession'
import { cellFrom, contactFor, describeCell, fieldById, jobFields, jobFieldPresentation, namedContact, sections, type JobField } from './fields'
import { AuditFieldInput } from '../fields/AuditFieldInput'
import { SubsectionNavigation } from '../SubsectionNavigation'
import './job-information.css'

function FieldEditor({ field, session, snapshot }: { field: JobField; session: JobSession; snapshot: JobSnapshot }) {
  if (!snapshot.base) throw new Error('Cannot present an unloaded field.')
  const access = jobFieldPresentation(snapshot.base, field, snapshot.ownership)
  const pendingManaged = !access.editable && snapshot.dirty.includes(field.id)
  return <>
    <AuditFieldInput field={field} cell={access.editable ? session.cell(field.id) : cellFrom(field.get(snapshot.base))}
    access={access} error={snapshot.errors[field.id]}
    customMode={snapshot.customFields.includes(field.id)} onCustomMode={(custom) => session.setCustomEntry(field.id, custom)}
    onFocus={() => session.focus(field.id)} onBlur={() => session.blur(field.id)}
    onChange={(cell, queue) => { session.edit(field.id, cell); if (queue) session.queue() }} />
    {pendingManaged && <div className="audit-managed-draft audit-info-field-wide" role="status">
      <p>Unsaved local draft for {field.label}: {describeCell(session.cell(field.id))}</p>
      <p>This field is now managed. The draft has not replaced its saved value.</p>
      <button type="button" className="audit-button audit-button-secondary" disabled={snapshot.saving}
        onClick={() => session.acceptManagedValue(field.id)}>Discard this draft and use managed value</button>
    </div>}
  </>
}

export function JobInformation({ session, snapshot }: { session: JobSession; snapshot: JobSnapshot }) {
  const sectionIndex = sections.findIndex(({ id }) => id === snapshot.section)
  const body = useRef<HTMLDivElement>(null)
  const section = sections[sectionIndex]
  const base = snapshot.base
  const review = snapshot.review
  if (!base) throw new Error('Job Information needs a loaded record.')
  const conflict = snapshot.error instanceof AuditRepositoryError && snapshot.error.code === 'conflict'
  const program = session.cell('/program/code')
  const concerns = session.cell('/concerns')
  const otherConcern = concerns.state === 'answered' && Array.isArray(concerns.input) && concerns.input.includes('other')
  const selectSection = (index: number) => {
    session.selectSection(sections[index].id)
    body.current?.scrollTo({ top: 0, behavior: 'instant' })
  }
  const mappedContacts = new Set([
    contactFor(base, 'phone', true)?.id, contactFor(base, 'phone', false)?.id,
    contactFor(base, 'email', true)?.id, contactFor(base, 'email', false)?.id, namedContact(base)?.id,
  ])
  const extraContacts = base.customer.contacts.filter(({ id }) => !mappedContacts.has(id))
  const sourceCaptions = [...new Set(jobFields.filter((field) => field.section === section.id)
    .map((field) => jobFieldPresentation(base, field, snapshot.ownership).caption).filter(Boolean))]
  return <section className="audit-job-information" aria-label="Job information editor" data-job-id={session.id}>
    <SubsectionNavigation items={sections} selected={section.id} panelId="audit-job-subsection"
      onSelect={(id) => selectSection(sections.findIndex((item) => item.id === id))} />
    <div ref={body} id="audit-job-subsection" className="audit-info-body audit-scroll-region" role="tabpanel"
      aria-labelledby={`audit-job-subsection-tab-${section.id}`} tabIndex={0}>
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
        <dl>{snapshot.dirty.map((id) => <div key={id}>
          <dt>{fieldById(id).label}</dt>
          <dd><strong>Latest:</strong> {describeCell(cellFrom(fieldById(id).get(review)))}</dd>
          <dd><strong>Your edit:</strong> {describeCell(session.cell(id))}</dd>
        </div>)}</dl>
        <button type="button" className="audit-button" disabled={snapshot.saving}
          onClick={() => { void session.applyReviewed() }}>Apply my edits to reviewed version</button>
      </section>}
      {Object.keys(snapshot.errors).length > 0 && <div className="audit-info-validation" role="alert">
        <p>These fields need attention before changes can be saved:</p>
        {Object.keys(snapshot.errors).map((id) => <button key={id} type="button" className="audit-button audit-button-secondary"
          onClick={() => selectSection(sections.findIndex((section) => section.id === fieldById(id).section))}>{fieldById(id).label}</button>)}
      </div>}
      <h2>{section.label}</h2>
      {sourceCaptions.length > 0 && <aside className="audit-source-summary" aria-label="Field sources">
        {sourceCaptions.map((caption) => <p key={caption}>{caption}</p>)}
        <p>Shaded values are read-only. Other fields remain editable.</p>
      </aside>}
      {section.id === 'audit' && <p className="audit-info-hint">Audit stage is visit metadata, not the job's internal completion or submission status.</p>}
      {section.id === 'bills' && <p className="audit-info-hint">Retrieval methods describe access only. No utility portal or ServiceTitan connection is made.</p>}
      {section.id === 'customer' && <p className="audit-info-hint">Legal owners and contacts are separate. Phone numbers may include extensions.</p>}
      {section.id === 'notes' ? <div className="audit-optional-notes">
        {jobFields.filter((field) => field.section === 'notes').map((field) =>
          <details key={field.id} open={field.id === '/notes/general' && otherConcern ? true : undefined}>
            <summary>{field.label}{field.id === '/notes/general' && otherConcern ? ' - Other concern selected' : ''}</summary>
            <FieldEditor field={field} session={session} snapshot={snapshot} />
          </details>)}
      </div> : <div className="audit-info-fields">
        {jobFields.filter((field) => field.section === section.id &&
          (field.id !== '/program/otherDescription' || program.state === 'answered' && program.input === 'other'))
          .map((field) => <FieldEditor key={field.id} field={field} session={session} snapshot={snapshot} />)}
      </div>}
      {section.id === 'program' && !(program.state === 'answered' && program.input === 'other') &&
        session.cell('/program/otherDescription').state !== 'unanswered' && <p className="audit-info-hint">The other-program description is retained. Select Other to edit it.</p>}
      {section.id === 'concerns' && otherConcern && <button type="button" className="audit-button audit-button-secondary"
        onClick={() => selectSection(sections.findIndex(({ id }) => id === 'notes'))}>Add detail in customer notes</button>}
      {section.id === 'customer' && (extraContacts.length > 0 || base.customer.owners.length > 2) &&
        <details className="audit-retained-contacts"><summary>Additional saved people (retained unchanged)</summary>
          {base.customer.owners.slice(2).map((owner) => <p key={owner.id}>Owner: {fieldText(owner.name)}</p>)}
          {extraContacts.map((contact) => <p key={contact.id}>{fieldText(contact.name)} - {fieldText(contact.kind)}: {fieldText(contact.value)}</p>)}
        </details>}
    </div>
    <div className="audit-info-savebar" role="status" data-save-state={snapshot.saving ? 'saving' : snapshot.error ? 'error' : Object.keys(snapshot.errors).length ? 'invalid' : snapshot.dirty.length ? 'dirty' : snapshot.saved ? 'saved' : 'loaded'}>
      <span>{snapshot.saving ? 'Saving...' : snapshot.error ? 'Save failed. Edits retained in this tab.' :
        Object.keys(snapshot.errors).length ? 'Not saved. Correct the highlighted fields.' :
          snapshot.dirty.length ? 'Unsaved changes. Text saves after leaving the field.' : snapshot.saved ? 'Saved locally.' : 'Local record loaded.'}</span>
      <button className="audit-button" type="button" disabled={snapshot.saving || conflict}
        onClick={() => { session.leave(); void (snapshot.error ? session.retry() : session.save()) }}>{snapshot.error ? 'Retry save' : 'Save now'}</button>
    </div>
  </section>
}
