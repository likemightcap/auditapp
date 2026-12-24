import { useEffect, useRef } from 'react'
import { collectObservations } from '../../domain/validation/applicability'
import { checkPercentages } from '../../domain/validation/validateAudit'
import { valueOf } from '../../domain/audit/fields'
import { catalogs } from '../../domain/options/catalogs'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { PanelHeading } from '../DesignSystem'
import { FieldEditor, SessionMessages, SessionSaveBar } from '../fields/SessionControls'
import { jobFields, jobFieldPresentation } from '../job-info/fields'
import type { JobSession, JobSnapshot } from '../job-info/JobSession'
import { buildingFields, buildingSections, sharedHouseholdIds, type BuildingSection } from './fields'
import { useBuildingLayout } from './useBuildingLayout'
import { ConditionedArea } from './ConditionedArea'
import { DerivedBuildingField } from './DerivedBuildingField'
import { effectiveFoundation } from '../../measurements/BuildingBridge'
import { formatMeasurement } from '../fields/measurementFormatting'
import { HomePreview, useSavedLayout } from '../layout-preview/HomePreview'
import { Icon, type IconName } from '../Icon'
import '../job-info/job-information.css'
import './building-information.css'

const figureFields = ['/building/conditionedArea', '/building/houseLength', '/building/houseWidth']
const householdIcons: Record<string, IconName> = {
  '/household/occupants': 'users', '/household/bedrooms': 'bed', '/household/bathrooms': 'bath',
}

// Related questions sit together, each follow-up under the answer that opens it. Two columns on a wide tablet, one when narrow.
interface FieldGroup { title: string; icon: IconName; fields: readonly string[]; note?: string }
const groupedSections: Partial<Record<BuildingSection, readonly (readonly FieldGroup[])[]>> = {
  configuration: [[
    { title: 'Home type', icon: 'home', fields: ['homeType', 'attachedType', 'sharedWalls/left', 'sharedWalls/right', 'sharedWalls/front', 'sharedWalls/rear'], note: 'Shared-wall percentages describe each side independently.' },
    { title: 'Orientation', icon: 'map', fields: ['orientation'] },
  ], [
    { title: 'Garage', icon: 'door', fields: ['garagePresent', 'garageCapacity', 'garageArea'] },
    { title: 'Floors over a garage or open air', icon: 'floors', fields: ['floorAboveUnconditioned', 'floorAboveGarageArea', 'cantileverArea'] },
  ]],
  systems: [[
    { title: 'Recessed lighting', icon: 'attic', fields: ['recessedLighting/present', 'recessedLighting/count'] },
    { title: 'Bath fans', icon: 'fan', fields: ['bathFans/present', 'bathFans/count', 'bathFans/improperCount'] },
    { title: 'Cooking', icon: 'flame', fields: ['cooking/fuel'] },
  ], [
    { title: 'Solar PV', icon: 'bars', fields: ['solar/present', 'solar/installedYear', 'solar/panelCount', 'solar/size', 'solar/orientation', 'solar/pitch'] },
    { title: 'Pool & hot tub', icon: 'drop', fields: ['pool/present', 'pool/heated', 'pool/fuel', 'electricallyHeatedHotTub'] },
  ]],
}
const foundationNames = { basement: 'Basement', crawlspace: 'Crawlspace', slab: 'Slab' } as const

export function BuildingInformation({ session, snapshot, repository }: {
  session: JobSession; snapshot: JobSnapshot; repository: AuditRepository
}) {
  const body = useRef<HTMLDivElement>(null)
  const layout = useBuildingLayout(repository, session.id)
  const map = layout.state.status === 'ready' ? layout.state.map : null
  const saved = useSavedLayout(repository, session.id)
  useEffect(() => { session.setBuildingMeasurements(map) }, [session, map])
  const base = snapshot.base
  if (!base) throw new Error('Building Information needs a loaded record.')
  const section = buildingSections.find(item => item.id === snapshot.buildingSection)
  if (!section) throw new Error('Unknown Building subsection.')
  const preview = session.preview()
  const draft = preview.job
  const applicability = new Map(collectObservations(draft).map(item => [item.path, item.applicability]))
  const fields = buildingFields.filter(field => field.section === section.id && field.id !== '/building/foundation/complete' &&
    (applicability.get(field.id) === 'applicable' ||
      field.id === '/building/garageArea' && draft.building.garagePresent.state === 'unanswered' &&
      map?.building.values.garageArea.status === 'valid' ||
      field.id === '/building/floorAboveGarageArea' && draft.building.floorAboveUnconditioned.state === 'unanswered' &&
      valueOf(draft.building.garagePresent) !== false &&
      (draft.building.floorAboveGarageArea.state !== 'unanswered' || map?.building.values.floorAboveGarageArea.status === 'valid') ||
      field.id === '/building/cantileverArea' && draft.building.floorAboveUnconditioned.state === 'unanswered' &&
      (draft.building.cantileverArea.state !== 'unanswered' || map?.building.values.cantileverArea.status === 'valid')))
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
  // Manufactured and other home types saved before the simplified choices stay visible until a new choice replaces them.
  const retainedHomeType = (field: typeof fields[number]) => {
    if (field.id !== '/building/homeType') return field
    const cell = session.cell(field.id)
    const legacy = cell.state === 'answered' ? catalogs.homeTypes.find(option => option.code === cell.input &&
      !field.options?.some(current => current.code === option.code)) : undefined
    return legacy ? { ...field, options: [...(field.options ?? []), { ...legacy, label: `${legacy.label} (retained)` }] } : field
  }
  const renderField = (field: typeof fields[number]) => field.id === '/building/conditionedArea'
    ? <ConditionedArea key={field.id} field={field} session={session} snapshot={snapshot} draft={draft}
      draftError={preview.errors[field.id]} layout={layout.state} refresh={layout.refresh} />
    : field.derivedKey ? <DerivedBuildingField key={field.id} field={field} session={session} snapshot={snapshot}
      draft={draft} draftError={preview.errors[field.id]} layout={layout.state} />
      : <FieldEditor key={field.id} field={retainedHomeType(field)} session={session} snapshot={snapshot} />
  const width = map?.building.values.houseWidth
  const columns = groupedSections[section.id]
  const mappedFoundation = map?.building.foundation
  const mapped = mappedFoundation ? (Object.entries(foundationNames) as [keyof typeof foundationNames, string][]).filter(([key]) => mappedFoundation.areas[key] > 0) : []
  return <section className="audit-job-information audit-contextual-workspace audit-building-information" aria-label="Building information editor" data-job-id={session.id}>
    <SubsectionNavigation items={buildingSections} selected={section.id} panelId="audit-building-subsection"
      label="Building information subsections" onSelect={select} contextual />
    <div ref={body} id="audit-building-subsection" className="audit-info-body audit-scroll-region" role="tabpanel"
      aria-labelledby={`audit-building-subsection-tab-${section.id}`} tabIndex={0}>
      <SessionMessages session={session} snapshot={snapshot} module="building" />
      <PanelHeading icon={section.icon} title={section.label} subsection={section.id} />
      {sourceCaptions.length > 0 && <aside className="audit-source-summary" aria-label="Field sources">
        {sourceCaptions.map(caption => <p key={caption}>{caption}</p>)}
        <p>Shaded values are read-only. Other fields remain editable.</p>
      </aside>}
      {section.id !== 'general' && layout.state.status === 'error' && <div className="audit-storage-notice" role="alert">
        <p>Layout measurements could not be read. Manual observations are retained.</p>
        <button type="button" className="audit-button audit-button-secondary" onClick={() => { void layout.refresh() }}>Retry Layout values</button>
      </div>}
      {section.id === 'foundation' && mappedFoundation && (mapped.length > 0 || mappedFoundation.unclassifiedArea > 0) && <div className="audit-foundation-mapped" role="status">
        <Icon name="layout" /><div><p><strong>Home Layout shows {mapped.length ? mapped.map(([key, name]) => `${formatMeasurement(mappedFoundation.areas[key], 'area')} ft² of ${name.toLowerCase()}`).join(', ') : 'a foundation without a type'}.</strong>
          {mappedFoundation.completeCoverage ? ' Shares below come from the drawn foundation.' : ''}</p>
          {mappedFoundation.conflictingArea > 0 && <p>{formatMeasurement(mappedFoundation.conflictingArea, 'area')} ft² has two overlapping types. Correct it in Home Layout, or enter the shares below.</p>}
          {mappedFoundation.unclassifiedArea > 0 && <p>{formatMeasurement(mappedFoundation.unclassifiedArea, 'area')} ft² of the Foundation level has no type yet. Label it in Home Layout, or enter the shares below.</p>}
          {!mappedFoundation.completeCoverage && !mappedFoundation.conflictingArea && !mappedFoundation.unclassifiedArea && <p>The drawn shape needs review before its shares can be used. Enter the shares below.</p>}
          {mappedFoundation.unsupportedArea > 0 && <p>{formatMeasurement(mappedFoundation.unsupportedArea, 'area')} ft² of first floor reaches past the foundation. It counts as cantilever, not foundation.</p>}
          <p>Walls, conditions and insulation are recorded in Envelope › Foundations.</p></div></div>}
      {section.id === 'foundation' && <div className="audit-foundation-total" role="status" data-field-id="/building/foundation/complete">
        <strong><span data-foundation-total>{formatMeasurement(displayedTotal, 'percentage')}</span>% accounted for{total.total > 100 ? ' - exceeds 100% before display rounding' : remaining !== '0' ? ` - ${remaining}% remaining` : ''}</strong>
        <span className="audit-share-bar" aria-hidden="true">{shares.map((share, index) => {
          const value = Math.max(0, Math.min(100, valueOf(share) ?? 0))
          return value ? <i key={index} data-share={index} style={{ width: `${value}%` }} /> : null
        })}</span>
        {snapshot.errors['/building/foundation/complete'] && <p role="alert">{snapshot.errors['/building/foundation/complete']}</p>}
      </div>}
      {section.id === 'general' ? <>
        <div className="audit-building-profile">
          <div className="audit-building-figure">
            <HomePreview read={saved}>{typeof width?.value === 'number' && <span className="audit-dimension-line"><span>{formatMeasurement(width.value, 'length')}′</span></span>}</HomePreview>
            <div className="audit-building-measures">{fields.filter(field => figureFields.includes(field.id)).map(renderField)}</div>
          </div>
          <div className="audit-building-facts">{fields.filter(field => !figureFields.includes(field.id)).map(renderField)}</div>
        </div>
        <section className="audit-household-strip" aria-label="Household">
          <h3><Icon name="users" />Household <span>Shared with Job</span></h3>
          <div>{household.map(field => <div key={field.id} className="audit-household-counter"><Icon name={householdIcons[field.id]} />
            <FieldEditor field={{ ...field, label: field.id === '/household/occupants' ? 'Occupants' : field.label }} session={session} snapshot={snapshot} /></div>)}</div>
        </section>
      </> : columns ? <div className="audit-building-columns">{columns.map((column, at) => <div key={at}>{column.map(group => {
        const members = group.fields.flatMap(id => fields.filter(field => field.id === `/building/${id}`))
        if (!members.length) return null
        const [first, ...rest] = members
        return <section key={group.title} className="audit-building-group" aria-label={group.title}>
          <h3><Icon name={group.icon} />{group.title}</h3>
          {renderField(first)}
          {rest.length > 0 && <div className="audit-building-dependents">{rest.map(renderField)}</div>}
          {group.note && members.length > 2 && <p className="audit-info-hint">{group.note}</p>}
        </section>
      })}</div>)}</div> : <div className={`audit-info-fields${section.id === 'foundation' ? ' audit-foundation-fields' : ''}`}>
        {primaryFields.map(renderField)}
        {extraFoundation.length > 0 && <details className="audit-info-field-wide audit-foundation-extra" open={extraRelevant || undefined}>
          <summary>Additional foundation types</summary>
          <div className="audit-info-fields">{extraFoundation.map(renderField)}</div>
        </details>}
      </div>}
    </div>
    <SessionSaveBar session={session} snapshot={snapshot} />
  </section>
}
