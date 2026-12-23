import { useEffect, useRef, useState } from 'react'
import { programs } from '../../domain/options/catalogs'
import { fieldText } from '../jobs/jobDetails'
import { JobSession, type JobSnapshot } from './JobSession'
import { contactFor, jobFields, jobFieldPresentation, namedContact, sections } from './fields'
import { FieldEditor, SessionMessages, SessionSaveBar } from '../fields/SessionControls'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { PanelHeading } from '../DesignSystem'
import { Icon } from '../Icon'
import { PropertyPhoto } from '../jobs/PropertyPhoto'
import type { PropertyPhotoRepository } from '../../repositories/AuditPhotos'
import './job-information.css'

const people = [
  { id: 'primary', label: 'Homeowner', fields: ['owner-0', 'phone-primary', 'email-primary'] },
  { id: 'secondary', label: 'Secondary owner', fields: ['owner-1', 'phone-alternate', 'email-alternate'] },
] as const
type PersonId = typeof people[number]['id'] | 'other'

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return (parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts).map(part => part[0].toUpperCase()).join('')
}

// Owners and contact methods stay separate records; the tabs only group them for entry.
function CustomerFields({ session, snapshot, other }: { session: JobSession; snapshot: JobSnapshot; other: React.ReactNode }) {
  const [selected, select] = useState<PersonId>('primary')
  const tabs = [...people.map(({ id, label }) => ({ id, label })), ...(other ? [{ id: 'other', label: 'Other contacts' }] as const : [])]
  // An error in a group that is not showing would otherwise be invisible.
  const invalid = people.find(person => person.fields.some(id => snapshot.errors[id]))?.id
  useEffect(() => { if (invalid) select(invalid) }, [invalid])
  const active = selected === 'other' && !other ? 'primary' : selected
  return <>
    <div className="audit-segmented-choice audit-person-tabs" role="group" aria-label="Customer contacts">
      {tabs.map(tab => <button key={tab.id} type="button" aria-pressed={active === tab.id} onClick={() => select(tab.id)}>{tab.label}</button>)}
    </div>
    {people.map(person => {
      const name = session.cell(person.fields[0])
      const text = name.state === 'answered' && typeof name.input === 'string' ? name.input : ''
      return <div key={person.id} className="audit-person" hidden={active !== person.id}>
        <span className="audit-person-avatar" aria-hidden="true">{initials(text) || <Icon name="users" />}</span>
        {person.fields.map(id => {
          const field = jobFields.find(item => item.id === id)
          if (!field) throw new Error(`Unknown customer field: ${id}`)
          return <div key={id} className="audit-person-row" data-kind={field.kind}>
            <FieldEditor field={field} session={session} snapshot={snapshot} />
            <Icon name={field.kind === 'tel' ? 'phone' : field.kind === 'email' ? 'mail' : 'edit'} />
          </div>
        })}
      </div>
    })}
    {active === 'other' && other}
  </>
}

export function JobInformation({ session, snapshot, photos }: {
  session: JobSession; snapshot: JobSnapshot; photos?: PropertyPhotoRepository
}) {
  const sectionIndex = sections.findIndex(({ id }) => id === snapshot.section)
  const body = useRef<HTMLDivElement>(null)
  const section = sections[sectionIndex]
  const base = snapshot.base
  if (!base) throw new Error('Job Information needs a loaded record.')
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
      {section.id === 'audit' && <p className="audit-info-hint">Job stage is visit metadata, not the job's internal completion or submission status.</p>}
      {section.id === 'bills' && <p className="audit-info-hint">Retrieval methods describe access only. No utility portal or ServiceTitan connection is made.</p>}
      {section.id === 'customer' && <p className="audit-info-hint">Legal owners and contacts are separate. Phone numbers may include extensions.</p>}
      {section.id === 'customer' ? <>
        <CustomerFields session={session} snapshot={snapshot} other={extraContacts.length > 0 || base.customer.owners.length > 2 ?
          <div className="audit-retained-contacts"><h3>Additional saved people</h3><p>Retained unchanged.</p>
            {base.customer.owners.slice(2).map((owner) => <p key={owner.id}>Owner: {fieldText(owner.name)}</p>)}
            {extraContacts.map((contact) => <p key={contact.id}>{fieldText(contact.name)} - {fieldText(contact.kind)}: {fieldText(contact.value)}</p>)}
          </div> : null} />
        <div className="audit-property-card">
          <PropertyPhoto jobId={session.id} repository={photos} />
          <div><strong>{fieldText(base.property.addressLine1)}</strong>
            <p>{[base.property.addressLine2, base.property.city, base.property.state, base.property.postalCode]
              .flatMap(field => field.state === 'answered' && field.value ? [field.value] : []).join(', ') || 'Location not entered'}</p></div>
          <button type="button" className="audit-button audit-button-secondary" onClick={() => selectSection(sections.findIndex(item => item.id === 'property'))}>
            <Icon name="edit" />Edit property</button>
        </div>
      </> :
      <div className={`audit-info-fields audit-info-fields-${section.id}`}>
        {jobFields.filter((field) => field.section === section.id)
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
    </div>
    <SessionSaveBar session={session} snapshot={snapshot} />
  </section>
}
