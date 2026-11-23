import { useRef } from 'react'
import { programs } from '../../domain/options/catalogs'
import { fieldText } from '../jobs/jobDetails'
import { JobSession, type JobSnapshot } from './JobSession'
import { contactFor, jobFields, jobFieldPresentation, namedContact, sections } from './fields'
import { FieldEditor, SessionMessages, SessionSaveBar } from '../fields/SessionControls'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { PanelHeading } from '../DesignSystem'
import './job-information.css'

export function JobInformation({ session, snapshot }: { session: JobSession; snapshot: JobSnapshot }) {
  const sectionIndex = sections.findIndex(({ id }) => id === snapshot.section)
  const body = useRef<HTMLDivElement>(null)
  const section = sections[sectionIndex]
  const base = snapshot.base
  if (!base) throw new Error('Job Information needs a loaded record.')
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
  return <section className="audit-job-information audit-contextual-workspace" aria-label="Job information editor" data-job-id={session.id}>
    <SubsectionNavigation items={sections} selected={section.id} panelId="audit-job-subsection"
      onSelect={(id) => selectSection(sections.findIndex((item) => item.id === id))} />
    <div ref={body} id="audit-job-subsection" className="audit-info-body audit-scroll-region" role="tabpanel"
      aria-labelledby={`audit-job-subsection-tab-${section.id}`} tabIndex={0}>
      <SessionMessages session={session} snapshot={snapshot} module="job" />
      <PanelHeading icon={section.icon} title={section.label} subsection={section.id} />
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
          .map((field) => {
            if (/^\/billAccess\/(gas|electric)UtilityOther$/.test(field.id)) {
              const provider = session.cell(field.id.slice(0, -5))
              if (provider.state !== 'answered' || provider.input !== 'other') return null
            }
            if (field.id === '/billAccess/gasUtility' || field.id === '/billAccess/electricUtility') {
              const cell = session.cell(field.id)
              const legacy = cell.state === 'answered' && programs.find(option => option.code === cell.input &&
                !field.options?.some(current => current.code === option.code))
              if (legacy) field = { ...field, options: [...(field.options ?? []), { ...legacy, label: `${legacy.label} (retained legacy selection)` }] }
            }
            return <FieldEditor key={field.id} field={field} session={session} snapshot={snapshot} />
          })}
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
    <SessionSaveBar session={session} snapshot={snapshot} />
  </section>
}
