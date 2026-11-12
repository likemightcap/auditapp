import { useEffect, useRef, useState } from 'react'
import { answered, valueOf } from '../../domain/audit/fields'
import { doorSchema, windowSchema, type AuditJob } from '../../domain/audit/model'
import { identifier } from '../../domain/audit/schema'
import { catalogs } from '../../domain/options/catalogs'
import type { ObjectReference } from '../../measurements/model'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { formatMeasurement, formatMeasurementDifference } from '../fields/measurementFormatting'
import { ChoiceField, MapSelection, MeasureField, NumberField, TextField } from './EnvelopeControls'
import { fieldArea, fieldText, useEnvelopeFields } from './envelopeFieldModel'
import { measuredOpeningArea, openingMapKinds as mapKinds } from './openingArea'
import type { AtticSession, AtticSnapshot } from './AtticSession'

type Kind = 'windows' | 'skylights' | 'doors'
type Window = AuditJob['envelope']['windows'][number]
type Door = AuditJob['envelope']['doors'][number]
type Editor = { kind: 'windows' | 'skylights'; record: Window } | { kind: 'doors'; record: Door }
const titles: Record<Kind, string> = { windows: 'Windows', skylights: 'Skylights', doors: 'Exterior doors' }
function OpeningEditor({ editor, snapshot, session, close }: {
  editor: Editor; snapshot: AtticSnapshot; session: AtticSession; close: () => void
}) {
  const { kind } = editor
  const mapKind = mapKinds[kind]
  const [record, setRecord] = useState<Window | Door>(() => structuredClone(editor.record))
  const oldLink = snapshot.preferences.envelopeLinks.find(item => item.kind === mapKind && item.recordId === record.id)
  const [selected, setSelected] = useState<ObjectReference[]>(() => structuredClone(oldLink?.objects ?? []))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const lock = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const controls = useEnvelopeFields()
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => { window.removeEventListener('beforeunload', warn); element?.close() }
  }, [])
  const change = (mutate: (value: Window | Door) => void) => setRecord(previous => {
    const next = structuredClone(previous); mutate(next); return next
  })
  const mapArea = measuredOpeningArea(snapshot, kind, selected)
  const area = fieldArea(record.area)
  const persist = async (remove: boolean) => {
    if (lock.current || Object.keys(controls.errors).length) return
    lock.current = true; setSaving(true); setError('')
    try {
      await session.saveModal((job, settings) => {
        if (kind === 'doors') {
          const index = job.envelope.doors.findIndex(item => item.id === record.id)
          if (index < 0 && snapshot.draft?.envelope.doors.some(item => item.id === record.id))
            throw new AuditRepositoryError('conflict', 'This door was removed elsewhere. Review before saving.')
          if (remove) {
            if (index < 0) throw new Error('This door is not saved.')
            job.envelope.doors.splice(index, 1)
          } else if (index < 0) job.envelope.doors.push(record as Door)
          else job.envelope.doors[index] = record as Door
        } else {
          const records = job.envelope[kind]
          const index = records.findIndex(item => item.id === record.id)
          if (index < 0 && snapshot.draft?.envelope[kind].some(item => item.id === record.id))
            throw new AuditRepositoryError('conflict', 'This opening was removed elsewhere. Review before saving.')
          if (remove) {
            if (index < 0) throw new Error('This opening is not saved.')
            records.splice(index, 1)
          } else if (index < 0) records.push(record as Window)
          else records[index] = record as Window
        }
        settings.envelopeLinks = settings.envelopeLinks.filter(link => !(link.kind === mapKind && link.recordId === record.id))
        if (!remove && selected.length) {
          if (!snapshot.layout) throw new Error('Home Layout is unavailable. Save without selecting map objects.')
          settings.envelopeLinks.push({ recordId: record.id, kind: mapKind,
            layoutId: snapshot.layout.id, layoutRevision: snapshot.layout.revision, objects: selected })
        }
      })
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Opening could not be saved. Edits remain in this modal.')
    } finally { lock.current = false; setSaving(false) }
  }
  const windowRecord = kind !== 'doors' ? record as Window : null
  const door = kind === 'doors' ? record as Door : null
  return <dialog ref={dialog} className="audit-attic-modal" aria-labelledby="audit-opening-title"
    onCancel={event => { if (saving) event.preventDefault(); else close() }}>
    <header className="audit-attic-modal-header"><h2 id="audit-opening-title">{titles[kind]} system</h2>
      <button type="button" className="audit-attic-modal-close" aria-label="Close without saving"
        disabled={saving} onClick={close}>×</button></header>
    <div className="audit-attic-modal-body">
      <TextField id="opening-location" label="Location / identifier" controls={controls}
        value={windowRecord ? windowRecord.location : door!.location}
        update={field => change(next => { if ('glazing' in next) next.location = field; else next.location = field })} />
      <NumberField id="opening-count" label="Count" controls={controls} integer value={record.count}
        update={field => change(next => { next.count = field })} />
      <MeasureField id="opening-width" label="Width (ft)" unit="ft" value={record.width} controls={controls}
        update={field => change(next => { next.width = field })} />
      <MeasureField id="opening-height" label="Height (ft)" unit="ft" value={record.height} controls={controls}
        update={field => change(next => { next.height = field })} />
      <MeasureField id="opening-area" label="Total area (sq ft)" unit="sq_ft" value={record.area} controls={controls}
        update={field => change(next => { next.area = field })} />
      <ChoiceField id="opening-orientation" label="Orientation" value={record.orientation} controls={controls}
        options={catalogs.orientations} update={field => change(next => { next.orientation = field })} />
      {windowRecord && <>
        <ChoiceField id="opening-glazing" label="Glazing" value={windowRecord.glazing} controls={controls}
          options={catalogs.glazingTypes} update={field => change(next => {
            if ('glazing' in next) next.glazing = field
          })} />
        <ChoiceField id="opening-frame" label="Frame" value={windowRecord.frame} controls={controls}
          options={catalogs.frameTypes} update={field => change(next => {
            if ('frame' in next) next.frame = field
          })} />
        {kind === 'windows' && <MeasureField id="opening-overhang" label="Overhang depth (ft)"
          unit="ft" value={windowRecord.overhangDepth} controls={controls}
          update={field => change(next => { if ('overhangDepth' in next) next.overhangDepth = field })} />}
        <MeasureField id="opening-u" label="U-factor" unit="btu_per_hour_sq_ft_deg_f"
          value={windowRecord.uFactor} controls={controls}
          update={field => change(next => { if ('uFactor' in next) next.uFactor = field })} />
        <MeasureField id="opening-shgc" label="SHGC" unit="ratio" value={windowRecord.shgc} controls={controls}
          update={field => change(next => { if ('shgc' in next) next.shgc = field })} />
      </>}
      {door && <>
        <ChoiceField id="door-type" label="Door type" value={door.type} controls={controls}
          options={catalogs.doorTypes} update={field => change(next => { if ('type' in next) next.type = field })} />
        <ChoiceField id="door-glass" label="Glass coverage" value={door.glassCoverage} controls={controls}
          options={catalogs.glassCoverage} update={field => change(next => {
            if ('glassCoverage' in next) next.glassCoverage = field
          })} />
      </>}
      <TextField id="opening-notes" label="Notes" value={record.notes} controls={controls}
        update={field => change(next => { next.notes = field })} />
      <MapSelection kind={mapKind} snapshot={snapshot} ownerId={record.id} selected={selected}
        onChange={setSelected} />
      {mapArea !== null && <p className="audit-attic-modal-note">From Home Layout · {formatMeasurement(mapArea, 'area')} sq ft
        {area !== null && formatMeasurementDifference(Math.abs(area - mapArea), 'area') !== null &&
          ` · Entered area differs by ${formatMeasurement(Math.abs(area - mapArea), 'area')} sq ft`}
        . The entered total remains in use.
        <button type="button" className="audit-attic-link" onClick={() => change(next => {
          next.area = answered({ kind: 'exact', value: mapArea, unit: 'sq_ft' }, {
            source: 'map_geometry', reference: snapshot.layout?.id ?? null,
            recordedAt: new Date().toISOString(),
          })
        })}>Use Layout Value</button></p>}
      {selected.length > 0 && mapArea === null && <p className="audit-attic-modal-note">
        From Home Layout · area not verified for this selection. Enter a manual total area.</p>}
      {error && <p role="alert">{error}</p>}
    </div>
    <footer className="audit-attic-modal-footer">
      {snapshot.draft?.envelope[kind].some(item => item.id === record.id) &&
        <button type="button" className="audit-attic-delete" disabled={saving}
          onClick={() => confirmDelete ? void persist(true) : setConfirmDelete(true)}>
          {confirmDelete ? 'Confirm delete' : 'Delete'}</button>}
      <button type="button" className="audit-button audit-button-secondary" disabled={saving} onClick={close}>Cancel</button>
      <button type="button" className="audit-button" disabled={saving || Object.keys(controls.errors).length > 0}
        onClick={() => { void persist(false) }}>{saving ? 'Saving...' : 'Save system'}</button>
    </footer>
  </dialog>
}

export function OpeningsSection({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const job = snapshot.draft
  if (!job) return null
  return <div className="audit-attic-overview">
    {(['windows', 'skylights', 'doors'] as const).map(kind => <section key={kind} className="audit-attic-category">
      <div className="audit-attic-category-header"><strong>{titles[kind]}</strong>
        <small>{job.envelope[kind].length} recorded systems</small></div>
      {job.envelope[kind].map(item => <button key={item.id} type="button"
        className="audit-attic-summary audit-attic-assembly-row" onClick={() =>
          setEditor(kind === 'doors' ? { kind, record: item as Door } : { kind, record: item as Window })}>
        <strong>{fieldText(item.location) === 'unanswered' ? titles[kind] : fieldText(item.location)}</strong>
        <span>{valueOf(item.count) ?? 'Count unknown'} openings</span>
        <span>{fieldArea(item.area) === null ? 'Area unmeasured' :
          `${formatMeasurement(fieldArea(item.area)!, 'area')} sq ft`}</span>
        <span>{'glazing' in item ? fieldText(item.glazing, catalogs.glazingTypes) :
          fieldText(item.type, catalogs.doorTypes)}</span>
        {snapshot.preferences.envelopeLinks.some(link => link.kind === mapKinds[kind] &&
          link.recordId === item.id) && <small>From Home Layout</small>}
      </button>)}
      <button type="button" className="audit-attic-add" onClick={() => {
        const record = kind === 'doors' ? doorSchema.create() : windowSchema.create()
        record.id = identifier.create()
        setEditor(kind === 'doors' ? { kind, record: record as Door } : { kind, record: record as Window })
      }}>+ Add {kind === 'doors' ? 'exterior door' : kind === 'windows' ? 'window system' : 'skylight system'}</button>
    </section>)}
    {editor && <OpeningEditor key={editor.record.id} editor={editor} snapshot={snapshot}
      session={session} close={() => setEditor(null)} />}
  </div>
}
