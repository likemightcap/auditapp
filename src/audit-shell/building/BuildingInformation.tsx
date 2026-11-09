import { useRef } from 'react'
import { collectObservations } from '../../domain/validation/applicability'
import { checkPercentages } from '../../domain/validation/validateAudit'
import { valueOf } from '../../domain/audit/fields'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { Icon } from '../Icon'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { FieldEditor, SessionMessages, SessionSaveBar } from '../fields/SessionControls'
import { jobFields, jobFieldPresentation } from '../job-info/fields'
import type { JobSession, JobSnapshot } from '../job-info/JobSession'
import { buildingFields, buildingSections, sharedHouseholdIds, type BuildingSection } from './fields'
import { useBuildingLayout } from './useBuildingLayout'
import { ConditionedArea } from './ConditionedArea'
import '../job-info/job-information.css'
import './building-information.css'

export function BuildingInformation({ session, snapshot, repository }: {
  session: JobSession; snapshot: JobSnapshot; repository: AuditRepository
}) {
  const body = useRef<HTMLDivElement>(null)
  const layout = useBuildingLayout(repository, session.id)
  const base = snapshot.base
  if (!base) throw new Error('Building Information needs a loaded record.')
  const section = buildingSections.find(item => item.id === snapshot.buildingSection)
  if (!section) throw new Error('Unknown Building subsection.')
  const sectionIndex = buildingSections.indexOf(section)
  const preview = session.preview()
  const draft = preview.job
  const applicability = new Map(collectObservations(draft).map(item => [item.path, item.applicability]))
  const fields = buildingFields.filter(field => field.section === section.id && applicability.get(field.id) === 'applicable')
  const household = section.id === 'general' ? jobFields.filter(field => sharedHouseholdIds.some(id => id === field.id)) : []
  const sourceCaptions = [...new Set([...fields, ...household].map(field => jobFieldPresentation(base, field, snapshot.ownership).caption).filter(Boolean))]
  const select = (id: BuildingSection) => {
    session.selectBuildingSection(id)
    body.current?.scrollTo({ top: 0, behavior: 'instant' })
  }
  const foundation = draft.building.foundation
  const shares = [foundation.basement, foundation.crawlspace, foundation.slab, foundation.frame_floor, foundation.other]
  const total = checkPercentages(shares, valueOf(foundation.complete) === true)
  return <section className="audit-job-information audit-building-information" aria-label="Building information editor" data-job-id={session.id}>
    <SubsectionNavigation items={buildingSections} selected={section.id} panelId="audit-building-subsection"
      label="Building information subsections" onSelect={select} />
    <div ref={body} id="audit-building-subsection" className="audit-info-body audit-scroll-region" role="tabpanel"
      aria-labelledby={`audit-building-subsection-tab-${section.id}`} tabIndex={0}>
      <SessionMessages session={session} snapshot={snapshot} module="building" />
      <h2>{section.label}</h2>
      {sourceCaptions.length > 0 && <aside className="audit-source-summary" aria-label="Field sources">
        {sourceCaptions.map(caption => <p key={caption}>{caption}</p>)}
        <p>Shaded values are read-only. Other fields remain editable.</p>
      </aside>}
      {section.id === 'general' && <p className="audit-info-hint">Only conditioned area is automatically sourced from Layout. Other measurements are field observations.</p>}
      {section.id === 'configuration' && <p className="audit-info-hint">Shared-wall percentages describe each side independently. Garage presence is separate from a floor above a garage.</p>}
      {section.id === 'foundation' && <div className="audit-foundation-total" role="status">
        <strong>Known total: <span data-foundation-total>{total.total}</span>%</strong>
        <span>{shares.filter(share => share.state === 'answered').length} of 5 shares known. A fully accounted-for distribution needs all shares, including explicit zeros, and a 100% total.</span>
      </div>}
      {section.id === 'systems' && <p className="audit-info-hint">Conditional details are retained when hidden. No equipment or energy-use assumptions are made.</p>}
      <div className="audit-info-fields">
        {fields.map(field => field.id === '/building/conditionedArea'
          ? <ConditionedArea key={field.id} field={field} session={session} snapshot={snapshot} draft={draft}
            draftError={preview.errors[field.id]} layout={layout.state} refresh={layout.refresh} />
          : <FieldEditor key={field.id} field={field} session={session} snapshot={snapshot} />)}
        {household.length > 0 && <h3 className="audit-info-field-wide audit-shared-household">Household <span>Shared with Job</span></h3>}
        {household.map(field => <FieldEditor key={field.id} field={field} session={session} snapshot={snapshot} />)}
      </div>
    </div>
    <SessionSaveBar session={session} snapshot={snapshot}>
      <nav className="audit-building-pager" aria-label="Building subsection navigation">
        <button type="button" className="audit-button audit-button-secondary" disabled={sectionIndex === 0}
          onClick={() => select(buildingSections[sectionIndex - 1].id)}><Icon name="previous" /><span>Previous</span></button>
        <button type="button" className="audit-button audit-button-secondary" disabled={sectionIndex === buildingSections.length - 1}
          onClick={() => select(buildingSections[sectionIndex + 1].id)}><span>Next</span><Icon name="next" /></button>
      </nav>
    </SessionSaveBar>
  </section>
}
