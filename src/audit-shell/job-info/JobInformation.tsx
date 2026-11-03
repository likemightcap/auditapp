import { useRef } from 'react'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { fieldText, storageMessage } from '../jobs/jobDetails'
import { JobSession, type JobSnapshot } from './JobSession'
import { cellFrom, contactFor, describeCell, fieldById, jobFields, namedContact, sections, type Cell, type JobField } from './fields'
import './job-information.css'

const states = [
  ['unanswered', 'Unanswered'], ['answered', 'Value entered'], ['unknown', 'Unknown'],
  ['not_observed', 'Not observed'], ['not_applicable', 'Not applicable'],
] as const
function StateOptions() {
  return <>{states.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>
}

function FieldEditor({ field, session, snapshot }: { field: JobField; session: JobSession; snapshot: JobSnapshot }) {
  const cell = session.cell(field.id)
  const id = `job-field-${encodeURIComponent(field.id)}`
  const error = snapshot.errors[field.id]
  const update = (next: Cell, queue = false) => { session.edit(field.id, next); if (queue) session.queue() }
  const input = typeof cell.input === 'string' ? cell.input : ''
  const status = <select aria-label={`${field.label}: answer state`} value={cell.state} onChange={(event) => {
    const state = states.find(([value]) => value === event.target.value)?.[0]
    if (!state) throw new Error('Unknown answer state.')
    update({ ...cell, state, ...(state === 'unanswered' ? { input: '' } : {}) }, true)
  }}><StateOptions /></select>
  const textProps = {
    id, value: ['answered', 'unanswered'].includes(cell.state) ? input : '',
    disabled: !['answered', 'unanswered'].includes(cell.state),
    placeholder: cell.state === 'unanswered' ? 'Not entered' : cell.state !== 'answered' ? states.find(([state]) => state === cell.state)?.[1] : undefined,
    'aria-invalid': Boolean(error), 'aria-describedby': error ? `${id}-error` : undefined,
    onFocus: () => session.focus(field.id), onBlur: () => session.blur(field.id),
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      update({ ...cell, state: event.target.value === '' ? 'unanswered' : 'answered', input: event.target.value }),
  }
  const choices = field.kind === 'boolean' ? [{ code: 'true', label: 'Yes' }, { code: 'false', label: 'No' }] : field.options
  return <div className={`audit-info-field${field.kind === 'chips' || field.kind === 'notes' ? ' audit-info-field-wide' : ''}`} data-field-id={field.id}>
    {field.kind === 'chips' ? <span className="audit-info-label">{field.label}</span> : <label htmlFor={id}>{field.label}</label>}
    {field.kind === 'option' || field.kind === 'boolean' ? <select id={id}
      aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
      value={cell.state === 'answered' ? `value:${input}` : cell.state} onChange={(event) => {
        const value = event.target.value
        if (value.startsWith('value:')) update({ state: 'answered', input: value.slice(6), reason: '' }, true)
        else {
          const state = states.find(([state]) => state === value)?.[0]
          if (!state) throw new Error('Unknown answer state.')
          update({ ...cell, state }, true)
        }
      }}>
      {states.filter(([state]) => state !== 'answered').map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      {choices?.map(({ code, label }) => <option key={code} value={`value:${code}`}>{label}</option>)}
    </select> : field.kind === 'chips' ? <>
      <div className="audit-answer-tools">{status}<button type="button" className="audit-button audit-button-secondary"
        onClick={() => update({ state: 'answered', input: [], reason: '' }, true)}>No concerns</button></div>
      <div id={id} className="audit-concern-chips" role="group" aria-label={field.label}>
        {field.options?.map(({ code, label }) => {
          const selected = cell.state === 'answered' && Array.isArray(cell.input) ? cell.input : []
          return <button key={code} type="button" aria-pressed={selected.includes(code)}
            onClick={() => update({ state: 'answered', input: selected.includes(code) ? selected.filter((value) => value !== code) : [...selected, code], reason: '' }, true)}>{label}</button>
        })}
      </div>
    </> : <>
      <div className="audit-answer-tools">{status}</div>
      {field.kind === 'notes' ? <textarea {...textProps} rows={4} /> :
        <input {...textProps} type={field.kind === 'email' || field.kind === 'tel' ? field.kind : 'text'}
          inputMode={field.kind === 'number' ? 'decimal' : undefined}
          placeholder={field.kind === 'date' && ['answered', 'unanswered'].includes(cell.state) ? 'YYYY-MM-DD' : textProps.placeholder} />}
    </>}
    {['unknown', 'not_observed', 'not_applicable'].includes(cell.state) && <input
      aria-label={`${field.label}: reason (optional)`} placeholder="Reason (optional)" value={cell.reason}
      onFocus={() => session.focus(field.id)} onBlur={() => session.blur(field.id)}
      onChange={(event) => update({ ...cell, reason: event.target.value })} />}
    {error && <p className="audit-field-error" id={`${id}-error`}>{error}</p>}
  </div>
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
  return <section className="audit-job-information" aria-label="Job information editor" data-job-id={session.id}>
    <div className="audit-info-toolbar">
      <label htmlFor="job-subsection" className="audit-sr-only">Job information subsection</label>
      <select id="job-subsection" value={section.id} onChange={(event) => {
        const index = sections.findIndex(({ id }) => id === event.target.value)
        if (index < 0) throw new Error('Unknown Job subsection.')
        selectSection(index)
      }}>{sections.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select>
      <button type="button" className="audit-button audit-button-secondary" disabled={sectionIndex === 0}
        onClick={() => selectSection(sectionIndex - 1)}>Previous</button>
      <button type="button" className="audit-button audit-button-secondary" disabled={sectionIndex === sections.length - 1}
        onClick={() => selectSection(sectionIndex + 1)}>Next</button>
    </div>
    <div ref={body} className="audit-info-body audit-scroll-region" role="region" aria-label="Job information fields" tabIndex={0}>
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
