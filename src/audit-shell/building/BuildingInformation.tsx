import { useEffect, useRef } from 'react'
import { collectObservations } from '../../domain/validation/applicability'
import { checkPercentages } from '../../domain/validation/validateAudit'
import { valueOf } from '../../domain/audit/fields'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { Icon } from '../Icon'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { StatusMarker } from '../DesignSystem'
import { FieldEditor, SessionMessages, SessionSaveBar } from '../fields/SessionControls'
import { jobFields, jobFieldPresentation } from '../job-info/fields'
import type { JobSession, JobSnapshot } from '../job-info/JobSession'
import { buildingFields, buildingSections, sharedHouseholdIds, type BuildingSection } from './fields'
import { useBuildingLayout } from './useBuildingLayout'
import { ConditionedArea } from './ConditionedArea'
import { DerivedBuildingField } from './DerivedBuildingField'
import { effectiveFoundation } from '../../measurements/BuildingBridge'
import { formatMeasurement } from '../fields/measurementFormatting'
import '../job-info/job-information.css'
import './building-information.css'

export function BuildingInformation({ session, snapshot, repository }: {
  session: JobSession; snapshot: JobSnapshot; repository: AuditRepository
}) {
  const body = useRef<HTMLDivElement>(null)
  const layout = useBuildingLayout(repository, session.id)
  const map = layout.state.status === 'ready' ? layout.state.map : null
  useEffect(() => { session.setBuildingMeasurements(map) }, [session, map])
  const base = snapshot.base
  if (!base) throw new Error('Building Information needs a loaded record.')
  const section = buildingSections.find(item => item.id === snapshot.buildingSection)
  if (!section) throw new Error('Unknown Building subsection.')
  const sectionIndex = buildingSections.indexOf(section)
  const preview = session.preview()
  const draft = preview.job
  const applicability = new Map(collectObservations(draft).map(item => [item.path, item.applicability]))
  const fields = buildingFields.filter(field => field.section === section.id && field.id !== '/building/foundation/complete' &&
    (applicability.get(field.id) === 'applicable' ||
      field.id === '/building/garageArea' && draft.building.garagePresent.state === 'unanswered' &&
      map?.building.values.garageArea.status === 'valid' ||
      field.id === '/building/floorAboveGarageArea' && draft.building.floorAboveUnconditioned.state === 'unanswered' &&
      valueOf(draft.building.garagePresent) !== false &&
      (draft.building.floorAboveGarageArea.state !== 'unanswered' || map?.building.values.floorAboveGarageArea.status === 'valid')))
  const household = section.id === 'general' ? jobFields.filter(field => sharedHouseholdIds.some(id => id === field.id)) : []
  const sourceCaptions = [...new Set([...fields, ...household].map(field => jobFieldPresentation(base, field, snapshot.ownership).caption).filter(Boolean))]
  const select = (id: BuildingSection) => {
    session.selectBuildingSection(id)
    body.current?.scrollTo({ top: 0, behavior: 'instant' })
  }
  const foundation = effectiveFoundation(draft, map)
  const shares = [foundation.basement, foundation.crawlspace, foundation.slab, foundation.frame_floor, foundation.other]
  const total = checkPercentages(shares, valueOf(foundation.complete) === true)
  const displayedTotal = shares.reduce((sum, share) => sum + (valueOf(share) ?? 0), 0)
  const remaining = formatMeasurement(Math.max(0, 100 - displayedTotal), 'percentage')
  const extraFoundation = fields.filter(field => ['/building/foundation/frame_floor', '/building/foundation/other', '/building/foundation/otherDescription'].includes(field.id))
  const primaryFields = fields.filter(field => !extraFoundation.includes(field))
  const extraRelevant = extraFoundation.some(field => {
    const value = field.get(draft)
    return snapshot.errors[field.id] || value.state === 'answered' && value.value !== 0 && value.value !== ''
  })
  const renderField = (field: typeof fields[number]) => field.id === '/building/conditionedArea'
    ? <ConditionedArea key={field.id} field={field} session={session} snapshot={snapshot} draft={draft}
      draftError={preview.errors[field.id]} layout={layout.state} refresh={layout.refresh} />
    : field.derivedKey ? <DerivedBuildingField key={field.id} field={field} session={session} snapshot={snapshot}
      draft={draft} draftError={preview.errors[field.id]} layout={layout.state} />
      : <FieldEditor key={field.id} field={field} session={session} snapshot={snapshot} />
  return <section className="audit-job-information audit-building-information" aria-label="Building information editor" data-job-id={session.id}>
    <SubsectionNavigation items={buildingSections} selected={section.id} panelId="audit-building-subsection"
      label="Building information subsections" onSelect={select} contextual />
    <div ref={body} id="audit-building-subsection" className="audit-info-body audit-scroll-region" role="tabpanel"
      aria-labelledby={`audit-building-subsection-tab-${section.id}`} tabIndex={0}>
      <SessionMessages session={session} snapshot={snapshot} module="building" />
      <div className="audit-panel-heading"><h2><Icon name={section.icon} />{section.id === 'general' ? 'General Building Information' : section.label}</h2>
        <StatusMarker state="not_configured" compact /></div>
      {sourceCaptions.length > 0 && <aside className="audit-source-summary" aria-label="Field sources">
        {sourceCaptions.map(caption => <p key={caption}>{caption}</p>)}
        <p>Shaded values are read-only. Other fields remain editable.</p>
      </aside>}
      {section.id !== 'general' && layout.state.status === 'error' && <div className="audit-storage-notice" role="alert">
        <p>Layout measurements could not be read. Manual observations are retained.</p>
        <button type="button" className="audit-button audit-button-secondary" onClick={() => { void layout.refresh() }}>Retry Layout values</button>
      </div>}
      {section.id === 'configuration' && fields.some(field => field.id.startsWith('/building/sharedWalls/')) &&
        <p className="audit-info-hint">Shared-wall percentages describe each side independently.</p>}
      {section.id === 'foundation' && <div className="audit-foundation-total" role="status" data-field-id="/building/foundation/complete">
        <strong><span data-foundation-total>{formatMeasurement(displayedTotal, 'percentage')}</span>% accounted for{total.total > 100 ? ' - exceeds 100% before display rounding' : remaining !== '0' ? ` - ${remaining}% remaining` : ''}</strong>
        {snapshot.errors['/building/foundation/complete'] && <p role="alert">{snapshot.errors['/building/foundation/complete']}</p>}
      </div>}
      <div className={`audit-info-fields${section.id === 'foundation' ? ' audit-foundation-fields' : ''}`}>
        {primaryFields.map(renderField)}
        {extraFoundation.length > 0 && <details className="audit-info-field-wide audit-foundation-extra" open={extraRelevant || undefined}>
          <summary>Additional foundation types</summary>
          <div className="audit-info-fields">{extraFoundation.map(renderField)}</div>
        </details>}
        {household.length > 0 && <h3 className="audit-info-field-wide audit-shared-household">Household <span>Shared with Job</span></h3>}
        {household.map(field => <FieldEditor key={field.id} field={field} session={session} snapshot={snapshot} />)}
      </div>
    </div>
    <SessionSaveBar session={session} snapshot={snapshot}>
      <nav className="audit-building-pager" aria-label="Building subsection navigation">
        <button type="button" className="audit-button audit-button-secondary" disabled={sectionIndex === 0}
          aria-label="Previous Building subsection" onClick={() => select(buildingSections[sectionIndex - 1].id)}><Icon name="previous" /><span>Previous</span></button>
        <button type="button" className="audit-button audit-button-secondary" disabled={sectionIndex === buildingSections.length - 1}
          aria-label="Next Building subsection" onClick={() => select(buildingSections[sectionIndex + 1].id)}><span>Next</span><Icon name="next" /></button>
      </nav>
    </SessionSaveBar>
  </section>
}
