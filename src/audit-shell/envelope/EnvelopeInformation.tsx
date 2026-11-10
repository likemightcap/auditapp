import { useRef, useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { insulationSchema, type AuditJob } from '../../domain/audit/model'
import { catalogSchema, catalogs, type Option } from '../../domain/options/catalogs'
import type { AtticCategory, MeasurementSettingsInput } from '../../measurements/model'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { AuditFieldInput, type AuditFieldDefinition } from '../fields/AuditFieldInput'
import { LayoutSourceNote } from '../fields/LayoutSourceNote'
import { formatMeasurement } from '../fields/measurementFormatting'
import { cellFrom } from '../job-info/fields'
import type { InputCell } from '../fields/fieldInput'
import { atticArea, atticCategories, atticCoverage, availableAtticObjects, ceilingCategory,
  createAtticAssembly, createAtticEntrance, entranceDimensionPresets, insulationOptions, rValuePresets,
  spacingPresets, thicknessPresets } from './atticModel'
import { AtticSession, type AtticSnapshot } from './AtticSession'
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
const access = { editable: true, sourceLabel: null, caption: null }
const provenance = () => ({ source: 'manual' as const, recordedAt: new Date().toISOString(), reference: null })
function nonnegative(raw: string): number {
  const parsed = Number(raw)
  if (!raw.trim() || !Number.isFinite(parsed) || parsed < 0) throw new Error('Enter a nonnegative number.')
  return parsed
}
function measured<const U extends 'sq_ft' | 'in' | 'r_value'>(unit: U, raw: string): { kind: 'exact'; value: number; unit: U } {
  return { kind: 'exact', value: nonnegative(raw), unit }
}
function asField<T>(cell: InputCell, parse: (raw: string) => T): Field<T> {
  if (cell.state === 'answered') {
    if (typeof cell.input !== 'string') throw new Error('Expected one field value.')
    return answered(parse(cell.input), provenance())
  }
  if (cell.state === 'unanswered') return { state: 'unanswered' }
  return { state: cell.state, reason: cell.reason }
}

function AtticInput<T extends string | number | boolean | Measurement>({ session, snapshot, id, label, value, kind,
  parse, onCommit, options, presets, unit, format, observationActions = true, automatic }: {
  session: AtticSession; snapshot: AtticSnapshot; id: string; label: string; value: Field<T>
  kind: AuditFieldDefinition['kind']; parse: (raw: string) => T; onCommit: (value: Field<T>) => void
  options?: readonly Option[]; presets?: readonly { code: string; label: string }[]
  unit?: string; format?: AuditFieldDefinition['measurementFormat']; observationActions?: boolean
  automatic?: number | null
}) {
  const [customMode, setCustomMode] = useState(false)
  const field: AuditFieldDefinition = { id, label, kind, options, presets, unit, buttonFirst: true,
    unknownChoice: true, observationActions, numericMode: 'decimal', measurementFormat: format }
  const pending = snapshot.inputs[id]
  const saved = automatic !== null && automatic !== undefined && value.state === 'unanswered'
    ? { ...cellFrom(value), state: 'answered' as const, input: formatMeasurement(automatic, format ?? 'area', false) }
    : cellFrom(value)
  const cell: InputCell = pending === undefined ? saved :
    { ...saved, state: pending.trim() ? 'answered' : 'unanswered', input: pending }
  const commit = (next: InputCell) => onCommit(asField(next, parse))
  return <AuditFieldInput field={field} cell={cell} access={access} error={snapshot.errors[id]}
    customMode={customMode} onCustomMode={setCustomMode} onFocus={() => {}} onBlur={() => session.commitText(id)}
    onChange={(next, immediate) => {
      if (immediate) commit(next)
      else session.text(id, String(next.input), raw => commit({ ...next, input: raw }))
    }} />
}

function AtticWorkspace({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const { draft: job, map, preferences } = snapshot
  if (!job) throw new Error('Attic editor needs a loaded audit.')
  const [category, selectCategory] = useState<AtticCategory>('FLAT')
  const [newCard, setNewCard] = useState<string | null>(null)
  const edit = (mutator: (draft: AuditJob, data: MeasurementSettingsInput) => void) => session.edit(mutator)
  const result = atticArea(map, preferences, category)
  const mapValue = result.mapCalculated?.status === 'valid' ? result.mapCalculated.value : null
  const effective = valueOf(result.effective)
  const area = effective?.kind === 'exact' || effective?.kind === 'estimate' ? effective.value : null
  const range = effective?.kind === 'range' ? effective : null
  const coverage = atticCoverage(job, category, area, preferences)
  const ceilings = job.envelope.ceilings.filter(ceiling => ceilingCategory(ceiling.type) === category)
  const candidates = availableAtticObjects(map, category)
  const existingOther = job.envelope.ceilings.filter(ceiling => ceilingCategory(ceiling.type) === null)
  return <>
    <div className="audit-attic-categories" role="group" aria-label="Attic area categories">
      {atticCategories.map(item => {
        const categoryArea = atticArea(map, preferences, item)
        const areaValue = valueOf(categoryArea.effective)
        return <button type="button" key={item} aria-pressed={category === item} onClick={() => selectCategory(item)}>
          <strong>{item}</strong><span>{areaValue
            ? areaValue.kind === 'range' ? `${formatMeasurement(areaValue.lower, 'area')}–${formatMeasurement(areaValue.upper, 'area')} sq ft`
              : `${formatMeasurement(areaValue.value, 'area')} sq ft` : 'Not entered'}</span>
        </button>
      })}
    </div>
    <section className="audit-attic-area" aria-label={`${category} attic area`}>
      <h3>{category} area</h3>
      <AtticInput key={`area-${category}`} id={`attic-${category}-area`} session={session} snapshot={snapshot}
        label={`${category} effective area`} value={preferences.overrides[category]} automatic={mapValue} kind="number" unit="sq ft" format="area"
        parse={raw => measured('sq_ft', raw)}
        onCommit={value => edit((_job, data) => { data.overrides[category] = value })} />
      {range && <p className="audit-attic-muted">Recorded range: {formatMeasurement(range.lower, 'area')}–
        {formatMeasurement(range.upper, 'area')} sq ft. Enter an exact area to replace the range; coverage remains unallocated until then.</p>}
      {mapValue !== null && <LayoutSourceNote value={formatMeasurement(mapValue, 'area')} unit="sq ft" format="area"
        difference={result.discrepancy?.difference}
        onReset={preferences.overrides[category].state !== 'unanswered'
          ? () => edit((_job, data) => { data.overrides[category] = { state: 'unanswered' } }) : undefined} />}
      {map && mapValue === null && <p className="audit-attic-muted">Layout area needs review or has not been measured. Enter a manual area if known.</p>}
      {category === 'FLAT' && map?.attic.deductedStorageArea.status === 'valid' &&
        map.attic.deductedStorageArea.value > 0 && <p className="audit-attic-muted">
          Storage excluded from Flat: {formatMeasurement(map.attic.deductedStorageArea.value, 'area')} sq ft.
        </p>}
      {map && map.issues.length > 0 && <p className="audit-attic-muted">Some mapped attic classifications need review in Home Layout.</p>}
    </section>
    <section className="audit-attic-coverage" role="status">
      <strong>Coverage · {category}</strong>
      <span>Effective {area === null ? 'not entered' : `${formatMeasurement(area, 'area')} sq ft`} ·
        Assigned {formatMeasurement(coverage.assigned, 'area')} sq ft
        {coverage.remaining !== null && <> · Remaining {formatMeasurement(coverage.remaining, 'area')} sq ft</>}</span>
      {coverage.incomplete && <span>Assemblies without area are not counted as zero.</span>}
      {coverage.exceeds && <span className="audit-attic-warning">Assembly coverage exceeds the effective category area.</span>}
      {coverage.overlap && <span className="audit-attic-warning">Assemblies share a mapped area. Review their coverage; overlapping areas cannot be allocated automatically.</span>}
    </section>
    <div className="audit-attic-heading"><h3>Insulation areas</h3><button type="button" className="audit-button audit-button-secondary"
      onClick={() => edit(draft => { setNewCard(createAtticAssembly(draft, category).id) })}>Add insulation area</button></div>
    {ceilings.length === 0 && <p className="audit-attic-muted">No insulation areas recorded for {category}.</p>}
    {ceilings.map((ceiling, index) => {
      const link = preferences.assemblyLinks.find(item => item.ceilingId === ceiling.id)
      const material = valueOf(ceiling.insulation[0]?.material)
      return <details className="audit-attic-card" key={ceiling.id} open={newCard === ceiling.id || undefined}>
        <summary><strong>{valueOf(ceiling.locationDescription) || `${category} insulation area ${index + 1}`}</strong>
          <span>{ceiling.area.state === 'answered' && ceiling.area.value.kind !== 'range'
            ? `${formatMeasurement(ceiling.area.value.value, 'area')} sq ft` : 'Area not entered'} ·
            {insulationOptions.find(option => option.code === material)?.label ?? 'Insulation not recorded'}</span></summary>
        <div className="audit-attic-card-fields">
          {job.envelope.attics.length > 1 && <label className="audit-attic-association">Attic
            <select value={valueOf(ceiling.atticId) ?? ''} onChange={event => edit(draft => {
              draft.envelope.ceilings.find(item => item.id === ceiling.id)!.atticId =
                event.target.value ? answered(event.target.value) : { state: 'unanswered' }
            })}>
              <option value="">Not assigned</option>
              {job.envelope.attics.map((attic, position) => <option key={attic.id} value={attic.id}>
                {valueOf(attic.name) || `Attic ${position + 1}`}</option>)}
            </select>
          </label>}
          <AtticInput id={`ceiling-${ceiling.id}-name`} session={session} snapshot={snapshot} label="Location / identifier"
            value={ceiling.locationDescription} kind="text" observationActions={false} parse={raw => raw}
            onCommit={value => edit(draft => { draft.envelope.ceilings.find(item => item.id === ceiling.id)!.locationDescription = value })} />
          <AtticInput id={`ceiling-${ceiling.id}-area`} session={session} snapshot={snapshot} label="Coverage area"
            value={ceiling.area} kind="number" unit="sq ft" format="area" parse={raw => measured('sq_ft', raw)}
            onCommit={value => edit(draft => { draft.envelope.ceilings.find(item => item.id === ceiling.id)!.area = value })} />
          {ceiling.insulation.map((insulation, layer) => <div key={insulation.id} className="audit-attic-layer">
            <h4>Insulation {layer + 1}</h4>
            <div className="audit-attic-card-fields">
              <AtticInput id={`material-${insulation.id}`} session={session} snapshot={snapshot} label="Insulation type"
                value={insulation.material} kind="option" options={insulationOptions}
                parse={raw => catalogSchema(insulationOptions).parse(raw)}
                onCommit={value => edit(draft => { draft.envelope.ceilings.find(item => item.id === ceiling.id)!.insulation.find(item => item.id === insulation.id)!.material = value })} />
              <AtticInput id={`thickness-${insulation.id}`} session={session} snapshot={snapshot} label="Thickness"
                value={insulation.thickness} kind="number" unit="in" format="length"
                presets={thicknessPresets.map(code => ({ code, label: code === '0' ? 'None / 0' : `${code} in` }))}
                parse={raw => measured('in', raw)}
                onCommit={value => edit(draft => { draft.envelope.ceilings.find(item => item.id === ceiling.id)!.insulation.find(item => item.id === insulation.id)!.thickness = value })} />
              <AtticInput id={`rvalue-${insulation.id}`} session={session} snapshot={snapshot} label="R-value"
                value={insulation.rValue} kind="number" unit="R" format="rValue"
                presets={rValuePresets.map(code => ({ code, label: `R-${code}` }))}
                parse={raw => measured('r_value', raw)}
                onCommit={value => edit(draft => { draft.envelope.ceilings.find(item => item.id === ceiling.id)!.insulation.find(item => item.id === insulation.id)!.rValue = value })} />
              <AtticInput id={`condition-${insulation.id}`} session={session} snapshot={snapshot} label="Condition"
                value={insulation.condition} kind="text" observationActions={false} parse={raw => raw}
                onCommit={value => edit(draft => { draft.envelope.ceilings.find(item => item.id === ceiling.id)!.insulation.find(item => item.id === insulation.id)!.condition = value })} />
              {(material === 'other' || insulation.notes.state !== 'unanswered') && <AtticInput id={`details-${insulation.id}`}
                session={session} snapshot={snapshot} label="Material details / notes" value={insulation.notes}
                kind="notes" observationActions={false} parse={raw => raw}
                onCommit={value => edit(draft => { draft.envelope.ceilings.find(item => item.id === ceiling.id)!.insulation.find(item => item.id === insulation.id)!.notes = value })} />}
            </div>
            <button type="button" className="audit-attic-link" onClick={() => edit(draft => {
              const parent = draft.envelope.ceilings.find(item => item.id === ceiling.id)!
              parent.insulation = parent.insulation.filter(item => item.id !== insulation.id)
            })}>Remove insulation layer</button>
          </div>)}
          <button type="button" className="audit-attic-link" onClick={() => edit(draft => {
            const parent = draft.envelope.ceilings.find(item => item.id === ceiling.id)!
            const layer = insulationSchema.create()
            layer.id = crypto.randomUUID()
            parent.insulation.push(layer)
          })}>Add insulation layer</button>
          <details className="audit-attic-secondary"><summary>Framing and mapped area</summary>
            <div className="audit-attic-card-fields">
              <AtticInput id={`framing-${ceiling.id}`} session={session} snapshot={snapshot} label="Framing depth"
                value={ceiling.framing.nominalSize} kind="option" options={catalogs.framingSizes}
                parse={raw => catalogSchema(catalogs.framingSizes).parse(raw)}
                onCommit={value => edit(draft => { draft.envelope.ceilings.find(item => item.id === ceiling.id)!.framing.nominalSize = value })} />
              <AtticInput id={`spacing-${ceiling.id}`} session={session} snapshot={snapshot} label="Framing spacing"
                value={ceiling.framing.spacing} kind="number" unit="in o.c." format="length"
                presets={spacingPresets.map(code => ({ code, label: `${code} in` }))}
                parse={raw => measured('in', raw)}
                onCommit={value => edit(draft => { draft.envelope.ceilings.find(item => item.id === ceiling.id)!.framing.spacing = value })} />
            </div>
            {candidates.length > 0 && <fieldset className="audit-attic-objects"><legend>Mapped area association (optional)</legend>
              {candidates.map((ref, position) => {
                const checked = Boolean(link?.objects.some(item => item.floorId === ref.floorId && item.objectId === ref.objectId))
                return <label key={`${ref.floorId}:${ref.objectId}`}><input type="checkbox" checked={checked}
                  onChange={() => edit((_draft, data) => {
                    const selected = data.assemblyLinks.find(item => item.ceilingId === ceiling.id)
                    const objects = checked ? selected!.objects.filter(item => item.floorId !== ref.floorId || item.objectId !== ref.objectId)
                      : [...(selected?.objects ?? []), ref]
                    data.assemblyLinks = data.assemblyLinks.filter(item => item.ceilingId !== ceiling.id)
                    if (objects.length && map) data.assemblyLinks.push({ ceilingId: ceiling.id, category,
                      layoutId: map.source.layoutId, layoutRevision: map.source.layoutRevision, objects })
                  })} />{category} mapped area {position + 1}</label>
              })}
            </fieldset>}
            {link && <p className="audit-attic-muted">{link.objects.length} mapped area{link.objects.length === 1 ? '' : 's'} linked.
              {map && link.layoutRevision !== map.source.layoutRevision ? ' Layout changed; verify this association.' : ''}</p>}
          </details>
          <button type="button" className="audit-attic-remove" onClick={() => edit((draft, data) => {
            draft.envelope.ceilings = draft.envelope.ceilings.filter(item => item.id !== ceiling.id)
            data.assemblyLinks = data.assemblyLinks.filter(item => item.ceilingId !== ceiling.id)
          })}>Delete insulation area</button>
        </div>
      </details>
    })}
    {existingOther.length > 0 && <p className="audit-attic-warning">{existingOther.length} existing ceiling
      {existingOther.length === 1 ? '' : 's'} use another classification. Their records remain unchanged and are not included in these category totals.</p>}
    <div className="audit-attic-heading"><h3>Attic entrances</h3><button type="button" className="audit-button audit-button-secondary"
      onClick={() => edit(draft => { setNewCard(createAtticEntrance(draft).id) })}>Add attic entrance</button></div>
    {job.envelope.entrances.map((entrance, index) => <details className="audit-attic-card" key={entrance.id}
      open={newCard === entrance.id || undefined}>
      <summary><strong>{valueOf(entrance.location) || `Entrance ${index + 1}`}</strong>
        <span>{catalogs.entranceTypes.find(item => item.code === valueOf(entrance.type))?.label ?? 'Type not recorded'}</span></summary>
      <div className="audit-attic-card-fields">
        {job.envelope.attics.length > 1 && <label className="audit-attic-association">Attic
          <select value={valueOf(entrance.atticId) ?? ''} onChange={event => edit(draft => {
            draft.envelope.entrances.find(item => item.id === entrance.id)!.atticId =
              event.target.value ? answered(event.target.value) : { state: 'unanswered' }
          })}>
            <option value="">Not assigned</option>
            {job.envelope.attics.map((attic, position) => <option key={attic.id} value={attic.id}>
              {valueOf(attic.name) || `Attic ${position + 1}`}</option>)}
          </select>
        </label>}
        <AtticInput id={`entrance-${entrance.id}-type`} session={session} snapshot={snapshot} label="Entrance type"
          value={entrance.type} kind="option" options={catalogs.entranceTypes}
          parse={raw => catalogSchema(catalogs.entranceTypes).parse(raw)}
          onCommit={value => edit(draft => { draft.envelope.entrances.find(item => item.id === entrance.id)!.type = value })} />
        <AtticInput id={`entrance-${entrance.id}-location`} session={session} snapshot={snapshot} label="Location"
          value={entrance.location} kind="text" observationActions={false} parse={raw => raw}
          onCommit={value => edit(draft => { draft.envelope.entrances.find(item => item.id === entrance.id)!.location = value })} />
        {(['width', 'length'] as const).map(dimension => <AtticInput key={dimension}
          id={`entrance-${entrance.id}-${dimension}`} session={session} snapshot={snapshot}
          label={dimension === 'width' ? 'Width' : 'Length / height'} value={entrance[dimension]}
          kind="number" unit="in" format="length"
          presets={entranceDimensionPresets.map(code => ({ code, label: `${code} in` }))}
          parse={raw => measured('in', raw)}
          onCommit={value => edit(draft => { draft.envelope.entrances.find(item => item.id === entrance.id)![dimension] = value })} />)}
        {(['insulated', 'sealed'] as const).map(key => <AtticInput key={key} id={`entrance-${entrance.id}-${key}`}
          session={session} snapshot={snapshot} label={key === 'sealed' ? 'Weatherstripped / sealed' : 'Insulated'}
          value={entrance[key]} kind="boolean" parse={raw => raw === 'true'}
          onCommit={value => edit(draft => { draft.envelope.entrances.find(item => item.id === entrance.id)![key] = value })} />)}
        <AtticInput id={`entrance-${entrance.id}-notes`} session={session} snapshot={snapshot} label="Optional notes"
          value={entrance.notes} kind="notes" observationActions={false} parse={raw => raw}
          onCommit={value => edit(draft => { draft.envelope.entrances.find(item => item.id === entrance.id)!.notes = value })} />
        <button type="button" className="audit-attic-remove" onClick={() => edit(draft => {
          draft.envelope.entrances = draft.envelope.entrances.filter(item => item.id !== entrance.id)
        })}>Delete entrance</button>
      </div>
    </details>)}
    <p className="audit-attic-muted">Recorded entrances: {job.envelope.entrances.length}.</p>
  </>
}

export function EnvelopeInformation({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const [section, setSection] = useState<Subsection>('attics')
  const body = useRef<HTMLDivElement>(null)
  const [reviewError, setReviewError] = useState<string | null>(null)
  return <section className="audit-job-information audit-envelope-information" aria-label="Envelope information editor">
    <SubsectionNavigation items={sections} selected={section} panelId="audit-envelope-subsection"
      label="Envelope subsections" onSelect={id => { setSection(id); body.current?.scrollTo({ top: 0, behavior: 'instant' }) }} />
    <div className="audit-info-body audit-scroll-region" ref={body} id="audit-envelope-subsection" role="tabpanel"
      aria-labelledby={`audit-envelope-subsection-tab-${section}`} tabIndex={0}>
      <h2>{sections.find(item => item.id === section)?.navLabel}</h2>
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
      {section !== 'attics' && <p className="audit-attic-muted">{sections.find(item => item.id === section)?.navLabel} is planned for a later Envelope phase. No fields are edited here.</p>}
    </div>
    <div className="audit-info-savebar" data-save-state={snapshot.saving ? 'saving' : snapshot.error ? 'error' :
      Object.keys(snapshot.errors).length ? 'invalid' : snapshot.dirty ? 'dirty' : snapshot.saved ? 'saved' : 'loaded'}>
      <span role="status">{snapshot.saving ? 'Saving attic observations...' : snapshot.error ? 'Save failed. Edits retained.' :
        Object.keys(snapshot.errors).length ? 'Correct attic entries before saving.' :
        snapshot.dirty ? 'Unsaved edits. Text saves after leaving the field.' : snapshot.saved ? 'Saved locally.' : 'Local record loaded.'}</span>
      <button type="button" className="audit-button" disabled={snapshot.saving} onClick={() => {
        void session.flush().catch(error => setReviewError(error instanceof Error ? error.message : 'Unable to save attic entries.'))
      }}>Save now</button>
    </div>
  </section>
}
