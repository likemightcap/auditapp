import { useRef, useState, type CSSProperties } from 'react'
import { answered, valueOf } from '../../domain/audit/fields'
import type { AuditJob } from '../../domain/audit/model'
import { catalogs } from '../../domain/options/catalogs'
import type { AtticCategory, MeasurementSettingsInput, ObjectReference } from '../../measurements/model'
import { measureSelectedMapArea } from '../../measurements/MapDataAdapter'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { ModalHeading, PanelHeading } from '../DesignSystem'
import { IllustratedChoice } from '../fields/IllustratedChoice'
import { illustration } from '../illustrations'
import { InsulationAreaCard } from './InsulationAreaCard'
import { Icon } from '../Icon'
import { useEditingDialog } from '../useEditingDialog'
import { useSubsectionPreference } from '../useSubsectionPreference'
import { LayoutSourceNote } from '../fields/LayoutSourceNote'
import { formatMeasurement } from '../fields/measurementFormatting'
import { atticArea, atticCategories, atticCoverage, ceilingCategory,
  createAtticAssembly, createAtticEntrance } from './atticModel'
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
  { id: 'attics', navLabel: 'Attics & Ceilings', icon: 'attic' },
  { id: 'walls', navLabel: 'Walls', icon: 'wall' },
  { id: 'openings', navLabel: 'Windows & Doors', icon: 'window' },
  { id: 'floors', navLabel: 'Floors', icon: 'floors' },
  { id: 'foundations', navLabel: 'Foundations', icon: 'foundation' },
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

const categoryNames: Record<AtticCategory, { tile: string; title: string; image: string }> = {
  FLAT: { tile: 'Flat', title: 'Flat attic', image: 'attic-flat' },
  SLOPE: { tile: 'Slope', title: 'Sloped ceiling', image: 'attic-slope' },
  'KNEE WALL': { tile: 'Knee wall', title: 'Knee wall', image: 'attic-knee' },
  VAULT: { tile: 'Vault', title: 'Vaulted ceiling', image: 'attic-vault' },
}

function AtticWorkspace({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const job = snapshot.draft
  if (!job) throw new Error('Attic editor needs a loaded audit.')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [areaEditor, setAreaEditor] = useState<AtticCategory | null>(null)
  const [selected, select] = useState<AtticCategory | null>(null)
  const [openArea, setOpenArea] = useState<string | null | undefined>(undefined)
  const deducted = snapshot.map?.attic.deductedStorageArea
  const storage = deducted?.status === 'valid' ? deducted.value : 0
  const other = job.envelope.ceilings.filter(item => ceilingCategory(item.type) === null)
  const mappedArea = (category: AtticCategory, objects: ObjectReference[]): number | null => {
    if (!snapshot.layout || !snapshot.map ||
        snapshot.layout.id !== snapshot.map.source.layoutId ||
        snapshot.layout.revision !== snapshot.map.source.layoutRevision) return null
    const result = measureSelectedMapArea(snapshot.layout, category, objects)
    return result.status === 'valid' ? result.value : null
  }
  const categories = atticCategories.map(category => {
    const result = atticArea(snapshot.map, snapshot.preferences, category)
    const effective = valueOf(result.effective)
    const area = effective?.kind === 'exact' || effective?.kind === 'estimate' ? effective.value : null
    return { category, result, effective, area, records: job.envelope.ceilings.filter(item => ceilingCategory(item.type) === category) }
  })
  const chosen = selected ?? categories.find(item => item.records.length || item.area)?.category ?? 'FLAT'
  const current = categories.find(item => item.category === chosen)!
  const { result, effective, area, records } = current
  const coverage = atticCoverage(job, chosen, area, snapshot.preferences)
  const mapValue = result.mapCalculated?.status === 'valid' ? result.mapCalculated.value : null
  const areaText = (value: typeof effective) => !value ? null : value.kind === 'range'
    ? `${formatMeasurement(value.lower, 'area')}–${formatMeasurement(value.upper, 'area')} ft²` : `${formatMeasurement(value.value, 'area')} ft²`
  const share = area ? coverage.assigned / area * 100 : 0
  const name = categoryNames[chosen]
  const recordTitle = (record: typeof records[number], index: number) => chosen === 'KNEE WALL'
    ? `Knee wall ${valueOf(record.kneeWallSubtype) === 'vertical' ? 'vertical ' : valueOf(record.kneeWallSubtype) === 'flat' ? 'flat ' : ''}area ${index + 1}`
    : `Insulation area ${index + 1}`
  const openId = openArea === undefined ? records[0]?.id : openArea
  return <>
    <IllustratedChoice label="Attic and ceiling assemblies" value={chosen} onChange={category => { select(category); setOpenArea(undefined) }}
      options={categories.map(item => ({ code: item.category, label: categoryNames[item.category].tile, image: illustration(categoryNames[item.category].image),
        detail: item.records.length || item.area ? `${areaText(item.effective) ?? 'No area'} · ${item.records.length} recorded` : undefined }))} />
    <section className="audit-attic-category" aria-label={`${chosen} insulation`}>
      <header className="audit-attic-category-title"><h3>{name.title}</h3>
        {mapValue !== null && <span className="audit-source-chip"><Icon name="layout" />From Home Layout{result.discrepancy?.difference ? ` · ${formatMeasurement(mapValue, 'area')} ft²` : ''}</span>}
        {result.discrepancy?.difference ? <span className="audit-attic-muted">Manual area differs</span> : null}
        <button type="button" className="audit-button audit-button-secondary" onClick={() => setAreaEditor(chosen)}
          aria-label={`Edit ${chosen} effective area`}><Icon name="edit" />{effective ? 'Edit total' : 'Enter total'}</button>
      </header>
      <div className="audit-area-meter" role="status">
        <span><b>{formatMeasurement(coverage.assigned, 'area')} ft²</b> assigned</span>
        <span className="audit-area-meter-bar" data-over={coverage.exceeds || undefined} data-low={share < 14 || undefined}
          style={{ '--audit-share': `${Math.min(100, share)}%` } as CSSProperties}>{area !== null && <span>{Math.round(share)}%</span>}</span>
        <span>{coverage.exceeds ? <b>{formatMeasurement(coverage.assigned - area!, 'area')} ft² over</b> :
          coverage.remaining !== null ? `${formatMeasurement(coverage.remaining, 'area')} ft² remaining` : coverage.overlap ? 'Shared area' : 'Remaining unknown'}</span>
        <span>{effective ? <><b>{areaText(effective)}</b> total</> : 'Total not entered'}</span>
      </div>
      {(coverage.overlap || coverage.incomplete || coverage.exceeds || chosen === 'FLAT' && storage > 0) && <p className="audit-attic-muted">
        {[coverage.overlap && 'Areas share a mapped rectangle; review coverage.', coverage.exceeds && 'Coverage exceeds the total area.',
          coverage.incomplete && 'Some areas are not entered.', chosen === 'FLAT' && storage > 0 && `Storage already excluded: ${formatMeasurement(storage, 'area')} ft².`].filter(Boolean).join(' ')}</p>}
      {records.map((record, index) => <InsulationAreaCard key={record.id} ceiling={record} title={recordTitle(record, index)} session={session}
        open={openId === record.id} toggle={() => setOpenArea(openId === record.id ? null : record.id)}
        edit={() => setEditor({ kind: 'ceiling', category: chosen, record })} />)}
      <button type="button" className="audit-attic-add" onClick={() => {
        const copy = structuredClone(job)
        setEditor({ kind: 'ceiling', category: chosen, record: createAtticAssembly(copy, chosen) })
      }}><Icon name="plus" />Add insulation area</button>
    </section>
    {/* Review findings open a record by its stable path, including ones in a category that is not showing. */}
    <div hidden>{categories.filter(item => item.category !== chosen).flatMap(item => item.records.map(record =>
      <button key={record.id} type="button" data-review-record={`/envelope/ceilings/${encodeURIComponent(record.id)}`}
        onClick={() => { select(item.category); setEditor({ kind: 'ceiling', category: item.category, record }) }} />))}</div>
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
        }}><Icon name="plus" />Add attic entrance</button>
      </div>
    </section>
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
