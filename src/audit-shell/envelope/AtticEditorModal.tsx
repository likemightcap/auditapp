import { useEffect, useRef, useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { insulationSchema, type AuditJob } from '../../domain/audit/model'
import { catalogSchema, catalogs, type Option } from '../../domain/options/catalogs'
import type { AtticCategory, MeasurementSettingsInput, ObjectReference } from '../../measurements/model'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { AuditFieldInput, type AuditFieldDefinition } from '../fields/AuditFieldInput'
import { formatMeasurement, formatMeasurementDifference } from '../fields/measurementFormatting'
import type { InputCell } from '../fields/fieldInput'
import { cellFrom } from '../job-info/fields'
import { entranceDimensionPresets, insulationOptions, rValuePresets, spacingPresets } from './atticModel'
import type { AtticSession, AtticSnapshot } from './AtticSession'

type Ceiling = AuditJob['envelope']['ceilings'][number]
type Entrance = AuditJob['envelope']['entrances'][number]
type Editor = { kind: 'ceiling'; category: AtticCategory; record: Ceiling } |
  { kind: 'entrance'; record: Entrance }
type Link = MeasurementSettingsInput['assemblyLinks'][number]
const access = { editable: true, sourceLabel: null, caption: null }
const timestamp = () => ({ source: 'manual' as const, recordedAt: new Date().toISOString(), reference: null })
const dimension = <const U extends 'sq_ft' | 'in' | 'r_value'>(raw: string, unit: U): { kind: 'exact'; value: number; unit: U } => {
  const value = Number(raw)
  if (!raw.trim() || !Number.isFinite(value) || value < 0) throw new Error('Enter a nonnegative number.')
  return { kind: 'exact' as const, value, unit }
}
function parseField<T>(cell: InputCell, parse: (raw: string) => T): Field<T> {
  if (cell.state === 'answered') {
    if (typeof cell.input !== 'string') throw new Error('Expected one field value.')
    return answered(parse(cell.input), timestamp())
  }
  return cell.state === 'unanswered' ? { state: 'unanswered' } : { state: cell.state, reason: cell.reason }
}
function sameObject(a: ObjectReference, b: ObjectReference) {
  return a.floorId === b.floorId && a.objectId === b.objectId
}
function recordArea(record: Ceiling) {
  const area = valueOf(record.area)
  return area?.kind === 'exact' || area?.kind === 'estimate' ? area.value : null
}
export function ModalField<T extends string | number | boolean | Measurement>({ id, label, value, kind, parse, onCommit, options,
  presets, unit, format, inputs, setInputs, errors, setErrors, observationActions = true, buttonFirst = true }: {
  id: string; label: string; value: Field<T>; kind: AuditFieldDefinition['kind']
  parse: (raw: string) => T; onCommit: (value: Field<T>) => void
  options?: readonly Option[]; presets?: readonly { code: string; label: string }[]
  unit?: string; format?: AuditFieldDefinition['measurementFormat']; observationActions?: boolean
  buttonFirst?: boolean
  inputs: Record<string, string>; setInputs: React.Dispatch<React.SetStateAction<Record<string, string>>>
  errors: Record<string, string>; setErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>
}) {
  const [customMode, setCustomMode] = useState(false)
  const current = cellFrom(value)
  const cell: InputCell = Object.hasOwn(inputs, id)
    ? { ...current, state: inputs[id].trim() ? 'answered' : 'unanswered', input: inputs[id] } : current
  const field: AuditFieldDefinition = { id, label, kind, options, presets, unit, buttonFirst,
    unknownChoice: true, observationActions, numericMode: 'decimal', measurementFormat: format }
  const commit = (next: InputCell) => {
    try {
      onCommit(parseField(next, parse))
      setErrors(previous => { const updated = { ...previous }; delete updated[id]; return updated })
    } catch (error) {
      setErrors(previous => ({ ...previous, [id]: error instanceof Error ? error.message : 'Invalid value.' }))
    }
  }
  return <AuditFieldInput field={field} cell={cell} access={access} error={errors[id]}
    customMode={customMode} onCustomMode={setCustomMode} onFocus={() => {}} onBlur={() => {
      if (!errors[id]) setInputs(previous => { const updated = { ...previous }; delete updated[id]; return updated })
    }} onChange={(next, immediate) => {
      if (immediate) {
        setInputs(previous => { const updated = { ...previous }; delete updated[id]; return updated })
      } else setInputs(previous => ({ ...previous, [id]: String(next.input) }))
      commit(next)
    }} />
}

export function AtticEditorModal({ editor, session, snapshot, onClose, mappedArea }: {
  editor: Editor; session: AtticSession; snapshot: AtticSnapshot; onClose: () => void
  mappedArea: (category: AtticCategory, objects: ObjectReference[]) => number | null
}) {
  const [record, setRecord] = useState(() => structuredClone(editor.record))
  const [link, setLink] = useState<Link | null>(() => editor.kind === 'ceiling'
    ? structuredClone(snapshot.preferences.assemblyLinks.find(item => item.ceilingId === editor.record.id) ?? null) : null)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingLock = useRef(false)
  const [deleting, setDeleting] = useState(false)
  const [allowReuse, setAllowReuse] = useState(false)
  const [manualCoverage, setManualCoverage] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', beforeUnload)
    return () => { window.removeEventListener('beforeunload', beforeUnload); element?.close() }
  }, [])
  const ceiling = editor.kind === 'ceiling' ? record as Ceiling : null
  const entrance = editor.kind === 'entrance' ? record as Entrance : null
  const modify = (change: (current: Ceiling) => void) => setRecord(previous => {
    const next = structuredClone(previous) as Ceiling
    change(next)
    return next
  })
  const modifyEntrance = (change: (current: Entrance) => void) => setRecord(previous => {
    const next = structuredClone(previous) as Entrance
    change(next)
    return next
  })
  const fieldState = { inputs, setInputs, errors, setErrors }
  const category = editor.kind === 'ceiling' ? editor.category : null
  const candidates = category === 'KNEE WALL'
    ? snapshot.map?.kneeWall.objects.map(item => ({ reference: item.reference, geometry: item.geometry,
      area: item.surfaceArea, subtype: item.subtype })) ?? []
    : snapshot.map?.attic.objects.filter(item => item.classification === category)
      .map(item => ({ reference: item.reference, geometry: item.geometry, area: item.area,
        subtype: null })) ?? []
  const chosen = link?.objects ?? []
  const mapped = category && chosen.length ? mappedArea(category, chosen) : null
  const coverage = ceiling ? recordArea(ceiling) : null
  const difference = coverage !== null && mapped !== null
    ? formatMeasurementDifference(Math.abs(coverage - mapped), 'area') : null
  const save = async (remove = false) => {
    if (savingLock.current || !remove && Object.keys(errors).length) return
    savingLock.current = true
    setSaving(true); setError(null)
    try {
      await session.saveModal((job, settings) => {
        if (editor.kind === 'ceiling') {
          const current = job.envelope.ceilings.findIndex(item => item.id === record.id)
          if (current < 0 && snapshot.draft?.envelope.ceilings.some(item => item.id === editor.record.id))
            throw new Error('This insulation area was removed in another tab. Review before saving.')
          if (current < 0 && snapshot.draft?.envelope.entrances.some(item => item.id === editor.record.id))
            throw new Error('This entrance was removed in another tab. Review before saving.')
          if (remove) {
            if (current < 0) throw new Error('This insulation area was already deleted. Review the latest audit.')
            job.envelope.ceilings.splice(current, 1)
          } else if (current < 0) job.envelope.ceilings.push(record as Ceiling)
          else job.envelope.ceilings[current] = record as Ceiling
          settings.assemblyLinks = settings.assemblyLinks.filter(item => item.ceilingId !== record.id)
          if (!remove && link?.objects.length) settings.assemblyLinks.push(link)
        } else {
          const current = job.envelope.entrances.findIndex(item => item.id === record.id)
          if (remove) {
            if (current < 0) throw new Error('This entrance was already deleted. Review the latest audit.')
            job.envelope.entrances.splice(current, 1)
          } else if (current < 0) job.envelope.entrances.push(record as Entrance)
          else job.envelope.entrances[current] = record as Entrance
        }
      })
      onClose()
    } catch (cause) {
      setConflict(cause instanceof AuditRepositoryError && cause.code === 'conflict')
      setError(cause instanceof Error ? cause.message : 'Saving failed. Your entries remain in this modal.')
    } finally { savingLock.current = false; setSaving(false) }
  }
  const selectObjects = (objects: ObjectReference[]) => {
    if (!category || !snapshot.map) return
    if (objects.length) setLink({ ceilingId: record.id, category, layoutId: snapshot.map.source.layoutId,
      layoutRevision: snapshot.map.source.layoutRevision, objects })
    else setLink(null)
    const total = objects.length ? mappedArea(category, objects) : null
    if (total !== null && ceiling) {
      modify(next => { next.area = answered({ kind: 'exact', value: total, unit: 'sq_ft' }, timestamp()) })
      setManualCoverage(false)
    }
  }
  const renderAssociation = (value: Field<string>, update: (next: Field<string>) => void) =>
    snapshot.draft && snapshot.draft.envelope.attics.length > 1 && <label className="audit-attic-association">Attic
      <select value={valueOf(value) ?? ''} onChange={event => update(event.target.value
        ? answered(event.target.value) : { state: 'unanswered' })}>
        <option value="">Not assigned</option>
        {snapshot.draft.envelope.attics.map((attic, index) => <option key={attic.id} value={attic.id}>
          {valueOf(attic.name) || `Attic ${index + 1}`}</option>)}
      </select>
    </label>
  return <dialog ref={dialog} className="audit-attic-modal" aria-labelledby="audit-attic-modal-title"
    onCancel={event => { if (saving) event.preventDefault(); else onClose() }}>
    <header className="audit-attic-modal-header"><h2 id="audit-attic-modal-title">
      {editor.kind === 'entrance' ? 'Attic entrance' : `${editor.category} insulation area`}
    </h2><button type="button" className="audit-attic-modal-close" aria-label="Close without saving"
      disabled={saving} onClick={onClose}>×</button></header>
    <div className="audit-attic-modal-body">
      {ceiling && category && <>
        <fieldset className="audit-attic-mapped"><legend>Mapped area (optional)</legend>
          {candidates.length === 0 ? <p className="audit-attic-muted">No mapped rectangles for this category. Enter coverage manually.</p> : <>
            <label className="audit-attic-object"><input type="checkbox" checked={chosen.length === candidates.length}
              disabled={!allowReuse && candidates.some(item => snapshot.preferences.assemblyLinks.some(other =>
                other.ceilingId !== record.id && other.objects.some(ref => sameObject(ref, item.reference))) &&
                !chosen.some(ref => sameObject(ref, item.reference)))}
              onChange={() => selectObjects(chosen.length === candidates.length ? [] : candidates.map(item => item.reference))} />
              Total {category} <span>{mappedArea(category, candidates.map(item => item.reference)) === null
                ? 'Area needs review' : `${formatMeasurement(mappedArea(category, candidates.map(item => item.reference))!, 'area')} sq ft`}</span></label>
            <div className="audit-attic-mapped-grid">{candidates.map((item, index) => {
              const checked = chosen.some(ref => sameObject(ref, item.reference))
              const used = snapshot.preferences.assemblyLinks.some(other => other.ceilingId !== record.id &&
                other.objects.some(ref => sameObject(ref, item.reference)))
              const individualArea = category ? mappedArea(category, [item.reference]) : null
              return <label key={`${item.reference.floorId}:${item.reference.objectId}`}
                className={`audit-attic-object${used && !checked ? ' audit-attic-object-used' : ''}`}>
                <input type="checkbox" checked={checked} disabled={used && !checked && !allowReuse}
                  onChange={() => selectObjects(checked ? chosen.filter(ref => !sameObject(ref, item.reference))
                    : [...chosen, item.reference])} />
                <span>{item.geometry.label.trim() || `${category} area ${index + 1}`}
                  {item.subtype && item.subtype !== 'UNCLASSIFIED' ? ` (${item.subtype.toLowerCase()})` : ''}
                  {individualArea !== null ? ` · ${formatMeasurement(individualArea, 'area')} sq ft` : ' · Area needs review'}
                  <small>From Home Layout</small></span>
                {used && <em>Used</em>}
              </label>
            })}</div>
            {candidates.some(item => snapshot.preferences.assemblyLinks.some(other => other.ceilingId !== record.id &&
              other.objects.some(ref => sameObject(ref, item.reference)))) &&
              <label className="audit-attic-reuse"><input type="checkbox" checked={allowReuse}
                onChange={event => setAllowReuse(event.target.checked)} /> Intentionally reuse a mapped area already used elsewhere</label>}
          </>}
        </fieldset>
        {category === 'KNEE WALL' && <ModalField id="knee-subtype" label="Knee Wall subtype"
          value={ceiling.kneeWallSubtype} kind="option" options={[{ code: 'flat', label: 'Flat', source: 'application' },
            { code: 'vertical', label: 'Vertical', source: 'application' }]}
          parse={raw => {
            if (raw !== 'flat' && raw !== 'vertical') throw new Error('Choose a Knee Wall subtype.')
            return raw
          }}
          onCommit={value => modify(next => { next.kneeWallSubtype = value })} {...fieldState} />}
        {renderAssociation(ceiling.atticId, value => modify(next => { next.atticId = value }))}
        <label className="audit-attic-association">Location / identifier
          <input type="text" list="audit-attic-location-presets" value={valueOf(ceiling.locationDescription) ?? ''}
            placeholder="Not entered" onChange={event => modify(next => {
              next.locationDescription = event.target.value ? answered(event.target.value, timestamp()) : { state: 'unanswered' }
            })} />
          <datalist id="audit-attic-location-presets">{['Main', 'Front', 'Rear', 'Left', 'Right', 'Addition', 'Garage', 'Other']
            .map(label => <option key={label} value={label} />)}</datalist>
        </label>
        <ModalField id="area-coverage" label="Coverage area" value={ceiling.area}
          kind="number" unit="sq ft" format="area" parse={raw => dimension(raw, 'sq_ft')}
          onCommit={value => { modify(next => { next.area = value }); setManualCoverage(true) }} {...fieldState} />
        {mapped !== null && <p className="audit-attic-modal-note" role="status">From Home Layout · {formatMeasurement(mapped, 'area')} sq ft
          {difference && <> · Manual value differs by {difference} sq ft</>}
          {manualCoverage && !difference && ' · Using mapped value'}</p>}
        {chosen.length > 0 && mapped === null && <p className="audit-attic-modal-note">Mapped geometry needs review. Enter coverage manually.</p>}
        <ModalField id="framing-depth" label="Framing depth" value={ceiling.framing.nominalSize}
          kind="option" options={catalogs.framingSizes} parse={raw => catalogSchema(catalogs.framingSizes).parse(raw)}
          onCommit={value => modify(next => { next.framing.nominalSize = value })} {...fieldState} />
        <ModalField id="framing-spacing" label="Framing spacing" value={ceiling.framing.spacing} kind="number"
          unit="in o.c." format="length" presets={spacingPresets.map(code => ({ code, label: `${code} in` }))}
          parse={raw => dimension(raw, 'in')}
          onCommit={value => modify(next => { next.framing.spacing = value })} {...fieldState} />
        {ceiling.insulation.length > 1 && <p className="audit-attic-modal-note">
          This saved area has {ceiling.insulation.length} insulation configurations. They remain intact and
          editable below. Create a separate insulation area for different conditions going forward.</p>}
        {ceiling.insulation.map((layer, index) => <div key={layer.id} className="audit-attic-modal-layer">
          <div className="audit-attic-modal-layer-title"><h3>
            {ceiling.insulation.length > 1 ? `Saved insulation configuration ${index + 1}` : 'Insulation'}</h3></div>
          <div className="audit-attic-modal-grid">
            <ModalField id={`material-${layer.id}`} label="Insulation type" value={layer.material}
              kind="option" buttonFirst={false} options={insulationOptions} parse={raw => catalogSchema(insulationOptions).parse(raw)}
              onCommit={value => modify(next => { next.insulation.find(item => item.id === layer.id)!.material = value })} {...fieldState} />
            <div className="audit-attic-thickness"><label htmlFor={`thickness-${layer.id}`}>Thickness</label>
              <select id={`thickness-${layer.id}`} value={layer.thickness.state === 'answered' &&
                layer.thickness.value.kind === 'exact' && Number.isInteger(layer.thickness.value.value) &&
                layer.thickness.value.value >= 0 && layer.thickness.value.value <= 18
                ? String(layer.thickness.value.value) : layer.thickness.state === 'unanswered' ? '' : 'exact'}
                onChange={event => {
                  const raw = event.target.value
                  modify(next => { next.insulation.find(item => item.id === layer.id)!.thickness =
                    raw === '' || raw === 'exact' ? { state: 'unanswered' } :
                      answered(dimension(raw, 'in'), timestamp()) })
                  setInputs(previous => {
                    const updated = { ...previous }
                    if (raw === 'exact') updated[`exact-${layer.id}`] = ''
                    else delete updated[`exact-${layer.id}`]
                    return updated
                  })
                }}>
                <option value="exact">Other / Exact</option><option value="">Choose...</option>
                {Array.from({ length: 19 }, (_, value) => <option key={value} value={String(value)}>
                  {value === 0 ? 'None / 0 in.' : `${value} in.`}</option>)}
              </select>
              {(Object.hasOwn(inputs, `exact-${layer.id}`) || layer.thickness.state === 'answered' &&
                (layer.thickness.value.kind !== 'exact' || !Number.isInteger(layer.thickness.value.value) ||
                  layer.thickness.value.value > 18)) && <input type="text" inputMode="decimal"
                aria-label="Exact insulation thickness in inches" value={inputs[`exact-${layer.id}`] ??
                  (layer.thickness.state === 'answered' && layer.thickness.value.kind !== 'range'
                    ? String(layer.thickness.value.value) : '')}
                onChange={event => {
                  const raw = event.target.value
                  setInputs(previous => ({ ...previous, [`exact-${layer.id}`]: raw }))
                  try {
                    modify(next => { next.insulation.find(item => item.id === layer.id)!.thickness =
                      answered(dimension(raw, 'in'), timestamp()) })
                    setErrors(previous => { const copy = { ...previous }; delete copy[`exact-${layer.id}`]; return copy })
                  } catch (cause) {
                    setErrors(previous => ({ ...previous, [`exact-${layer.id}`]: cause instanceof Error ? cause.message : 'Invalid thickness.' }))
                  }
                }} aria-invalid={Boolean(errors[`exact-${layer.id}`])} />}
              {errors[`exact-${layer.id}`] && <span role="alert">{errors[`exact-${layer.id}`]}</span>}
              {layer.thickness.state === 'answered' && layer.thickness.value.kind === 'range' &&
                <span className="audit-attic-modal-note">Saved range: {formatMeasurement(layer.thickness.value.lower, 'length')}–
                  {formatMeasurement(layer.thickness.value.upper, 'length')} in. Enter an exact thickness to replace it.</span>}
            </div>
            <ModalField id={`rvalue-${layer.id}`} label="R-value" value={layer.rValue} kind="number" unit="R"
              buttonFirst={false}
              format="rValue" presets={rValuePresets.map(code => ({ code, label: `R-${code}` }))}
              parse={raw => dimension(raw, 'r_value')}
              onCommit={value => modify(next => { next.insulation.find(item => item.id === layer.id)!.rValue = value })} {...fieldState} />
            <div className="audit-attic-condition"><span>Condition</span><div role="group" aria-label="Condition">
              {['Good', 'Fair', 'Poor'].map(choice => <button key={choice} type="button"
                aria-pressed={valueOf(layer.condition)?.toLowerCase() === choice.toLowerCase()}
                onClick={() => modify(next => { next.insulation.find(item => item.id === layer.id)!.condition =
                  valueOf(layer.condition)?.toLowerCase() === choice.toLowerCase()
                    ? { state: 'unanswered' } : answered(choice) })}>
                {choice}</button>)}</div>
              <details className="audit-attic-condition-states"><summary>Other observations</summary>
                {(['unknown', 'not_observed', 'not_applicable'] as const).map(state =>
                  <button type="button" key={state} onClick={() => modify(next => {
                    next.insulation.find(item => item.id === layer.id)!.condition = { state, reason: '' }
                  })}>{state.replaceAll('_', ' ')}</button>)}
              </details>
            </div>
            {layer.condition.state !== 'unanswered' &&
              (layer.condition.state !== 'answered' ||
                !['good', 'fair', 'poor'].includes(layer.condition.value.toLowerCase())) &&
              <p className="audit-attic-modal-note">Existing condition: {layer.condition.state === 'answered'
                ? layer.condition.value : layer.condition.state.replaceAll('_', ' ')}</p>}
            <ModalField id={`details-${layer.id}`} label="Material details / notes" value={layer.notes}
              kind="notes" parse={raw => raw} observationActions={false}
              onCommit={value => modify(next => { next.insulation.find(item => item.id === layer.id)!.notes = value })} {...fieldState} />
          </div>
        </div>)}
        {ceiling.insulation.length === 0 && <button type="button" className="audit-attic-link"
          onClick={() => modify(next => {
            const layer = insulationSchema.create()
            layer.id = crypto.randomUUID()
            next.insulation.push(layer)
          })}>Add insulation configuration</button>}
        <ModalField id="area-notes" label="Area notes" value={ceiling.notes} kind="notes"
          parse={raw => raw} observationActions={false}
          onCommit={value => modify(next => { next.notes = value })} {...fieldState} />
      </>}
      {entrance && <>
        {renderAssociation(entrance.atticId, value => modifyEntrance(next => { next.atticId = value }))}
        <div className="audit-attic-modal-grid">
          <ModalField id="entrance-type" label="Entrance type" value={entrance.type} kind="option"
            buttonFirst={false}
            options={catalogs.entranceTypes} parse={raw => catalogSchema(catalogs.entranceTypes).parse(raw)}
            onCommit={value => modifyEntrance(next => { next.type = value })} {...fieldState} />
          <ModalField id="entrance-location" label="Location" value={entrance.location} kind="text"
            parse={raw => raw} observationActions={false}
            onCommit={value => modifyEntrance(next => { next.location = value })} {...fieldState} />
          {(['width', 'length'] as const).map(key => <ModalField key={key} id={`entrance-${key}`}
            label={key === 'width' ? 'Width' : 'Length / height'} value={entrance[key]} kind="number"
            unit="in" format="length" presets={entranceDimensionPresets.map(code => ({ code, label: `${code} in` }))}
            parse={raw => dimension(raw, 'in')}
            onCommit={value => modifyEntrance(next => { next[key] = value })} {...fieldState} />)}
          {(['insulated', 'sealed'] as const).map(key => <ModalField key={key} id={`entrance-${key}`}
            label={key === 'sealed' ? 'Weatherstripped / sealed' : 'Insulated'} value={entrance[key]}
            kind="boolean" parse={raw => {
              if (raw !== 'true' && raw !== 'false') throw new Error('Choose Yes or No.')
              return raw === 'true'
            }}
            onCommit={value => modifyEntrance(next => { next[key] = value })} {...fieldState} />)}
          <ModalField id="entrance-size-description" label="Approximate size / description"
            value={entrance.approximateSizeDescription} kind="text" parse={raw => raw}
            observationActions={false}
            onCommit={value => modifyEntrance(next => { next.approximateSizeDescription = value })} {...fieldState} />
          <ModalField id="entrance-notes" label="Optional notes" value={entrance.notes}
            kind="notes" parse={raw => raw} observationActions={false}
            onCommit={value => modifyEntrance(next => { next.notes = value })} {...fieldState} />
        </div>
      </>}
      {error && <div className="audit-save-error" role="alert">{error}
        {conflict && <button type="button" onClick={() => { void session.load().then(() => {
          const current = session.getSnapshot()
          if (current.readError) throw current.readError
          setConflict(false); setError(null)
        }).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not load the latest record.')) }}>
          Load latest version before retrying my changes</button>}</div>}
      {Object.keys(errors).length > 0 && <p role="alert">Correct the highlighted entries before saving.</p>}
      {deleting && <p role="alert">Delete this record and its mapped associations? This cannot be undone.</p>}
    </div>
    <footer className="audit-attic-modal-footer">
      {editor.record && snapshot.draft && (editor.kind === 'ceiling'
        ? snapshot.draft.envelope.ceilings.some(item => item.id === editor.record.id)
        : snapshot.draft.envelope.entrances.some(item => item.id === editor.record.id)) &&
        <button type="button" className="audit-attic-delete" disabled={saving}
          onClick={() => { if (deleting) void save(true); else setDeleting(true) }}>
          {deleting ? 'Confirm delete' : 'Delete'}</button>}
      <button type="button" className="audit-button audit-button-secondary" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="audit-button" disabled={saving || Object.keys(errors).length > 0}
        onClick={() => { void save() }}>{saving ? 'Saving...' : editor.kind === 'entrance' ? 'Save entrance' : 'Save insulation area'}</button>
    </footer>
  </dialog>
}
