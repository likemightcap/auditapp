import { useRef, useState } from 'react'
import { answered, valueOf } from '../../domain/audit/fields'
import type { AuditJob } from '../../domain/audit/model'
import { catalogs } from '../../domain/options/catalogs'
import type { AtticCategory, MeasurementSettingsInput, ObjectReference } from '../../measurements/model'
import { measureSelectedMapArea } from '../../measurements/MapDataAdapter'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { ModalHeading, PanelHeading, RecordRequirement } from '../DesignSystem'
import { Icon } from '../Icon'
import { useEditingDialog } from '../useEditingDialog'
import { useSubsectionPreference } from '../useSubsectionPreference'
import { LayoutSourceNote } from '../fields/LayoutSourceNote'
import { formatMeasurement } from '../fields/measurementFormatting'
import { atticArea, atticCategories, atticCoverage, ceilingCategory,
  createAtticAssembly, createAtticEntrance, insulationOptions } from './atticModel'
import { AtticEditorModal } from './AtticEditorModal'
import { AtticSession, type AtticSnapshot } from './AtticSession'
import { WallsSection } from './WallsSection'
import { OpeningsSection } from './OpeningsSection'
import { FloorsWorkspace } from './FloorsWorkspace'
import { FoundationsWorkspace } from './FoundationsWorkspace'
import '../job-info/job-information.css'
import './envelope-information.css'

type Subsection = 'attics' | 'walls' | 'openings' | 'floors' | 'foundations'
const sections = [
  { id: 'attics', navLabel: 'Attics & Ceilings', icon: 'envelope' },
  { id: 'walls', navLabel: 'Walls', icon: 'building' },
  { id: 'openings', navLabel: 'Windows & Doors', icon: 'home' },
  { id: 'floors', navLabel: 'Floors', icon: 'layout' },
  { id: 'foundations', navLabel: 'Foundations', icon: 'badge' },
] as const
type Editor = { kind: 'ceiling'; category: AtticCategory; record: AuditJob['envelope']['ceilings'][number] } |
  { kind: 'entrance'; record: AuditJob['envelope']['entrances'][number] }

function AreaEditor({ category, session, snapshot, onClose }: {
  category: AtticCategory; session: AtticSession; snapshot: AtticSnapshot; onClose: () => void
}) {
  const result = atticArea(snapshot.map, snapshot.preferences, category)
  const current = snapshot.preferences.overrides[category]
  const value = valueOf(current)
  const [input, setInput] = useState(value && value.kind !== 'range' ? String(value.value) : '')
  const [status, setStatus] = useState<'value' | 'unknown' | 'not_observed' | 'not_applicable'>(
    current.state === 'unknown' || current.state === 'not_observed' || current.state === 'not_applicable'
      ? current.state : 'value')
  const [saving, setSaving] = useState(false)
  const savingLock = useRef(false)
  const [touched, setTouched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState(false)
  const dialog = useEditingDialog()
  const mapValue = result.mapCalculated?.status === 'valid' ? result.mapCalculated.value : null
  const persist = async (reset: boolean) => {
    if (savingLock.current) return
    let updated: MeasurementSettingsInput['overrides'][AtticCategory]
    if (reset) updated = { state: 'unanswered' }
    else if (status !== 'value') updated = { state: status, reason: '' }
    else if (!input.trim()) updated = !touched && value?.kind === 'range' ? current : { state: 'unanswered' }
    else {
      const number = Number(input)
      if (!Number.isFinite(number) || number < 0) { setError('Enter a nonnegative area.'); return }
      updated = answered({ kind: 'exact', value: number, unit: 'sq_ft' })
    }
    savingLock.current = true; setSaving(true); setError(null)
    try {
      await session.saveModal((_job, settings) => { settings.overrides[category] = updated })
      onClose()
    } catch (cause) {
      setConflict(cause instanceof AuditRepositoryError && cause.code === 'conflict')
      setError(cause instanceof Error ? cause.message : 'Area could not be saved. Your entry remains here.')
    } finally { savingLock.current = false; setSaving(false) }
  }
  return <dialog ref={dialog}
    className="audit-attic-modal audit-attic-area-modal" aria-labelledby="audit-attic-area-title"
    onCancel={event => { if (saving) event.preventDefault(); else onClose() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-attic-area-title" icon="layout"
      title={`${category} effective area`} subtitle="Measured area and manual override" />
      <button type="button" className="audit-attic-modal-close" aria-label="Close without saving"
        disabled={saving} onClick={onClose}><Icon name="close" /></button></header>
    <div className="audit-attic-modal-body">
      <label className="audit-attic-association">Area (sq ft)
        <input type="text" inputMode="decimal" value={input} disabled={status !== 'value'}
          onChange={event => { setInput(event.target.value); setTouched(true) }} />
      </label>
      <div className="audit-attic-states" role="group" aria-label="Area observation">
        {(['value', 'unknown', 'not_observed', 'not_applicable'] as const).map(item =>
          <button key={item} type="button" aria-pressed={status === item}
            onClick={() => setStatus(item)}>{item.replace('_', ' ')}</button>)}
      </div>
      {value?.kind === 'range' && <p className="audit-attic-muted">Saved range: {formatMeasurement(value.lower, 'area')}–
        {formatMeasurement(value.upper, 'area')} sq ft. Enter an exact area to replace it.</p>}
      {mapValue !== null && <LayoutSourceNote value={formatMeasurement(mapValue, 'area')} unit="sq ft"
        format="area" difference={result.discrepancy?.difference} />}
      {category === 'FLAT' && snapshot.map?.attic.deductedStorageArea.status === 'valid' &&
        snapshot.map.attic.deductedStorageArea.value > 0 && <p className="audit-attic-muted">
          Storage already excluded: {formatMeasurement(snapshot.map.attic.deductedStorageArea.value, 'area')} sq ft.</p>}
      {error && <p role="alert">{error}
        {conflict && <button type="button" onClick={() => { void session.load().then(() => {
          const current = session.getSnapshot()
          if (current.readError) throw current.readError
          setConflict(false); setError(null)
        }).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not load the latest record.')) }}>
          Load latest version before retrying my area</button>}
      </p>}
    </div>
    <footer className="audit-attic-modal-footer">
      {current.state !== 'unanswered' && <button type="button" className="audit-attic-link"
        disabled={saving} onClick={() => { void persist(true) }}>Use Layout Value</button>}
      <button type="button" className="audit-button audit-button-secondary" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="audit-button" disabled={saving} onClick={() => { void persist(false) }}>
        {saving ? 'Saving...' : 'Save area'}</button>
    </footer>
  </dialog>
}

function AtticWorkspace({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const job = snapshot.draft
  if (!job) throw new Error('Attic editor needs a loaded audit.')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [areaEditor, setAreaEditor] = useState<AtticCategory | null>(null)
  const other = job.envelope.ceilings.filter(item => ceilingCategory(item.type) === null)
  const mappedArea = (category: AtticCategory, objects: ObjectReference[]): number | null => {
    if (!snapshot.layout || !snapshot.map ||
        snapshot.layout.id !== snapshot.map.source.layoutId ||
        snapshot.layout.revision !== snapshot.map.source.layoutRevision) return null
    const result = measureSelectedMapArea(snapshot.layout, category, objects)
    return result.status === 'valid' ? result.value : null
  }
  return <>
    <section className="audit-attic-entrances" aria-label="Attic entrances">
      <h3>Attic entrances</h3>
      <div className="audit-attic-entrance-list">
        {job.envelope.entrances.map((entrance, index) => {
          const width = valueOf(entrance.width), length = valueOf(entrance.length)
          const size = width?.kind !== 'range' && length?.kind !== 'range' && width && length
            ? `${formatMeasurement(width.value, 'length')}″ × ${formatMeasurement(length.value, 'length')}″` : null
          return <button type="button" key={entrance.id} className="audit-attic-summary"
            onClick={() => setEditor({ kind: 'entrance', record: entrance })}>
            <strong>{catalogs.entranceTypes.find(item => item.code === valueOf(entrance.type))?.label ?? `Entrance ${index + 1}`}</strong>
            {size && <span>{size}</span>}
            <span>{valueOf(entrance.location) || 'Location not entered'}</span>
          </button>
        })}
        <button type="button" className="audit-attic-add" onClick={() => {
          const copy = structuredClone(job)
          setEditor({ kind: 'entrance', record: createAtticEntrance(copy) })
        }}>+ Add attic entrance</button>
      </div>
    </section>
    <div className="audit-attic-overview">
      {atticCategories.map(category => {
        const result = atticArea(snapshot.map, snapshot.preferences, category)
        const effective = valueOf(result.effective)
        const area = effective?.kind === 'exact' || effective?.kind === 'estimate' ? effective.value : null
        const coverage = atticCoverage(job, category, area, snapshot.preferences)
        const mapValue = result.mapCalculated?.status === 'valid' ? result.mapCalculated.value : null
        return <section className="audit-attic-category" key={category} aria-label={`${category} insulation`}>
          <button type="button" className="audit-attic-category-header" onClick={() => setAreaEditor(category)}
            aria-label={`Edit ${category} effective area`}>
            <strong>{category}</strong>
            <span>{effective ? effective.kind === 'range'
              ? `${formatMeasurement(effective.lower, 'area')}–${formatMeasurement(effective.upper, 'area')} sq ft`
              : `${formatMeasurement(effective.value, 'area')} sq ft` : 'Area not entered'}</span>
            {mapValue !== null && <small>From Home Layout · {formatMeasurement(mapValue, 'area')} sq ft
              {result.discrepancy?.difference ? ' · Manual area differs' : ''}</small>}
            {category === 'FLAT' && snapshot.map?.attic.deductedStorageArea.status === 'valid' &&
              snapshot.map.attic.deductedStorageArea.value > 0 &&
              <small>Storage excluded · {formatMeasurement(snapshot.map.attic.deductedStorageArea.value, 'area')} sq ft</small>}
          </button>
          <div className="audit-attic-category-coverage" role="status">
            Assigned {formatMeasurement(coverage.assigned, 'area')} sq ft
            {coverage.remaining !== null && <> · Remaining {formatMeasurement(coverage.remaining, 'area')} sq ft</>}
            {coverage.overlap && <> · Shared mapped area; review coverage</>}
            {coverage.exceeds && <> · Coverage exceeds category area</>}
            {coverage.incomplete && <> · Some areas unanswered</>}
          </div>
          {job.envelope.ceilings.filter(item => ceilingCategory(item.type) === category).map((ceiling, index, records) => {
            const layer = ceiling.insulation[0]
            const material = insulationOptions.find(option => option.code === (layer ? valueOf(layer.material) : undefined))?.label
            const coverageArea = valueOf(ceiling.area)
            const framing = catalogs.framingSizes.find(option => option.code === valueOf(ceiling.framing.nominalSize))?.label
            const spacing = valueOf(ceiling.framing.spacing)
            const thickness = layer ? valueOf(layer.thickness) : undefined
            const rValue = layer ? valueOf(layer.rValue) : undefined
            return <button type="button" className="audit-attic-summary audit-attic-assembly-row" key={ceiling.id}
              data-review-record={`/envelope/ceilings/${encodeURIComponent(ceiling.id)}`}
              onClick={() => setEditor({ kind: 'ceiling', category, record: ceiling })}>
              <strong>{category === 'KNEE WALL'
                ? `Knee Wall ${valueOf(ceiling.kneeWallSubtype) === 'vertical' ? 'Vertical' : valueOf(ceiling.kneeWallSubtype) === 'flat' ? 'Flat' : 'Area'}`
                  + ` ${records.slice(0, index + 1).filter(item => valueOf(item.kneeWallSubtype) === valueOf(ceiling.kneeWallSubtype)).length}`
                : `${category[0]}${category.slice(1).toLowerCase()} Area ${index + 1}`} <RecordRequirement path={`/envelope/ceilings/${encodeURIComponent(ceiling.id)}`} /></strong>
              <span>{coverageArea ? coverageArea.kind === 'range'
                ? `${formatMeasurement(coverageArea.lower, 'area')}–${formatMeasurement(coverageArea.upper, 'area')} sq ft`
                : `${formatMeasurement(coverageArea.value, 'area')} sq ft` : 'Area not entered'}</span>
              {framing && <span>{framing}{spacing && spacing.kind !== 'range'
                ? ` / ${formatMeasurement(spacing.value, 'length')}″ OC` : ''}</span>}
              <span>{material ?? 'Insulation not recorded'}{ceiling.insulation.length > 1 ? ` · ${ceiling.insulation.length} layers` : ''}</span>
              {thickness && thickness.kind !== 'range' && <span>{formatMeasurement(thickness.value, 'length')}″</span>}
              {rValue && rValue.kind !== 'range' && <span>R-{formatMeasurement(rValue.value, 'rValue')}</span>}
              {layer && valueOf(layer.condition) && <span>{valueOf(layer.condition)}</span>}
            </button>
          })}
          <button type="button" className="audit-attic-add" onClick={() => {
            const copy = structuredClone(job)
            setEditor({ kind: 'ceiling', category, record: createAtticAssembly(copy, category) })
          }}>+ Add insulation area</button>
        </section>
      })}
    </div>
    {snapshot.map?.issues.length ? <p className="audit-attic-muted">Some mapped classifications need review in Home Layout.</p> : null}
    {other.length > 0 && <p className="audit-attic-muted">{other.length} other existing ceiling
      {other.length === 1 ? '' : 's'} retained outside these four categories.</p>}
    {editor && <AtticEditorModal key={editor.record.id} editor={editor} session={session} snapshot={snapshot}
      mappedArea={mappedArea} onClose={() => setEditor(null)} />}
    {areaEditor && <AreaEditor key={areaEditor} category={areaEditor} session={session} snapshot={snapshot}
      onClose={() => setAreaEditor(null)} />}
  </>
}

export function EnvelopeInformation({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const preference = useSubsectionPreference<Subsection>(session.id, 'envelope', sections, 'attics')
  const section = preference.selected
  const selected = sections.find(item => item.id === section)!
  const body = useRef<HTMLDivElement>(null)
  const [reviewError, setReviewError] = useState<string | null>(null)
  return <section className="audit-job-information audit-contextual-workspace audit-envelope-information" aria-label="Envelope information editor">
    <SubsectionNavigation items={sections} selected={section} panelId="audit-envelope-subsection"
      label="Envelope subsections" onSelect={id => { preference.select(id); body.current?.scrollTo({ top: 0, behavior: 'instant' }) }} />
    <div className="audit-info-body audit-scroll-region" ref={body} id="audit-envelope-subsection" role="tabpanel"
      aria-labelledby={`audit-envelope-subsection-tab-${section}`} tabIndex={0}>
      {preference.error && <p role="alert">{preference.error}</p>}
      <PanelHeading icon={selected.icon} title={selected.navLabel} subsection={selected.id} />
      {snapshot.status === 'loading' && <p role="status">Loading attic observations and saved Layout...</p>}
      {snapshot.readError !== null && <div className="audit-storage-notice" role="alert">
        <p>Attic measurements could not be read. Existing edits remain in this tab.</p>
        <button type="button" className="audit-button audit-button-secondary" onClick={() => { void session.load() }}>Retry reading</button>
      </div>}
      {snapshot.error !== null && <div className="audit-save-error" role="alert">
        <p>{snapshot.error instanceof Error ? snapshot.error.message : 'Attic save failed. Your edits remain in this tab.'}</p>
        <button type="button" className="audit-button audit-button-secondary" onClick={() => {
          void session.retry().catch(error => setReviewError(error instanceof Error ? error.message : 'Unable to review changes.'))
        }}>{snapshot.error instanceof AuditRepositoryError && snapshot.error.code === 'conflict' ? 'Review latest' : 'Retry save'}</button>
      </div>}
      {reviewError && <p role="alert">{reviewError}</p>}
      {snapshot.review && <div className="audit-conflict-review">
        <p>A newer audit or measurement version exists. Your attic edits remain unsaved.
          Applying them will replace the newer Envelope observations and attic measurement settings.
          Other audit modules remain as saved in the newer version.</p>
        <button type="button" className="audit-button" onClick={() => session.applyReviewed()}>Apply my attic edits to reviewed version</button>
      </div>}
      {Object.keys(snapshot.errors).length > 0 && <div className="audit-info-validation" role="alert">
        {Object.values(snapshot.errors).map((error, index) => <p key={index}>{error}</p>)}
      </div>}
      {section === 'attics' && snapshot.draft && <AtticWorkspace session={session} snapshot={snapshot} />}
      {section === 'walls' && snapshot.draft && <WallsSection session={session} snapshot={snapshot} />}
      {section === 'openings' && snapshot.draft && <OpeningsSection session={session} snapshot={snapshot} />}
      {section === 'floors' && snapshot.draft && <FloorsWorkspace session={session} snapshot={snapshot} />}
      {section === 'foundations' && snapshot.draft && <FoundationsWorkspace session={session} snapshot={snapshot} />}
    </div>
    <div className="audit-info-savebar" data-save-state={snapshot.saving ? 'saving' : snapshot.error ? 'error' :
      Object.keys(snapshot.errors).length ? 'invalid' : snapshot.dirty ? 'dirty' : snapshot.saved ? 'saved' : 'loaded'}>
      {(snapshot.error || snapshot.dirty || Object.keys(snapshot.errors).length > 0) && <span role="status">{snapshot.error ? 'Save failed. Edits retained.' :
        Object.keys(snapshot.errors).length ? 'Correct attic entries before saving.' :
          'Text saves after leaving the field.'}</span>}
      <button type="button" className="audit-button" disabled={snapshot.saving} onClick={() => {
        void session.flush().catch(error => setReviewError(error instanceof Error ? error.message : 'Unable to save attic entries.'))
      }}>{snapshot.saving ? 'Saving...' : snapshot.error ? 'Retry save' : 'Save now'}</button>
    </div>
  </section>
}
