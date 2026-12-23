import { useRef, useState } from 'react'
import { ModalHeading } from '../DesignSystem'
import { Icon } from '../Icon'
import { illustration } from '../illustrations'
import { useEditingDialog } from '../useEditingDialog'
import { answered } from '../../domain/audit/fields'
import { doorSchema, windowSchema, type AuditJob } from '../../domain/audit/model'
import { identifier } from '../../domain/audit/schema'
import { catalogs } from '../../domain/options/catalogs'
import { isLayoutManaged } from '../../domain/envelope/layoutOpenings'
import type { ObjectReference } from '../../measurements/model'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { formatMeasurement, formatMeasurementDifference } from '../fields/measurementFormatting'
import { ChoiceField, MapSelection, MeasureField, NumberField, TextField } from './EnvelopeControls'
import { fieldArea, useEnvelopeFields } from './envelopeFieldModel'
import { measuredOpeningArea, openingMapKinds as mapKinds } from './openingArea'
import { mappedOpeningCount, openingCountSummary, openingTitle } from './openingSystems'
import type { AtticSession, AtticSnapshot } from './AtticSession'

type Kind = 'windows' | 'skylights' | 'doors'
type Window = AuditJob['envelope']['windows'][number]
type Door = AuditJob['envelope']['doors'][number]
type Editor = { kind: 'windows' | 'skylights'; record: Window } | { kind: 'doors'; record: Door }
const titles: Record<Kind, string> = { windows: 'Windows', skylights: 'Skylights', doors: 'Exterior doors' }
const openingPictures = { windows: 'open-window', skylights: 'open-skylight', doors: 'open-door' } as const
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
  const dialog = useEditingDialog()
  const controls = useEnvelopeFields()
  const change = (mutate: (value: Window | Door) => void) => setRecord(previous => {
    const next = structuredClone(previous); mutate(next); return next
  })
  const mapArea = measuredOpeningArea(snapshot, kind, selected)
  const mappedCount = mappedOpeningCount(snapshot, kind)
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
        const selectionChanged = JSON.stringify(selected) !== JSON.stringify(oldLink?.objects ?? [])
        if (remove || selectionChanged) settings.envelopeLinks = settings.envelopeLinks.filter(link =>
          !(link.kind === mapKind && link.recordId === record.id))
        if (!remove && selectionChanged && selected.length) {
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
  const managed = isLayoutManaged(record)
  const typeNoun = kind === 'doors' ? 'system' : 'type'
  const choiceLabel = (options: readonly { code: string; label: string }[],
    field: { state: string; value?: string }) =>
    options.find(option => field.state === 'answered' && option.code === field.value)?.label ?? 'Not specified'
  const fixed = (label: string, text: string) => <p className="audit-attic-association">{label}<br /><strong>{text}</strong></p>
  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal" aria-labelledby="audit-opening-title"
    onCancel={event => { if (saving) event.preventDefault(); else close() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-opening-title" icon="home"
      title={openingTitle(kind, record)} subtitle={kind === 'doors' ? 'Opening system and mapped quantities'
        : `${kind === 'windows' ? 'Window' : 'Skylight'} type and mapped quantities`} />
      <button type="button" className="audit-attic-modal-close" aria-label="Close without saving"
        disabled={saving} onClick={close}><Icon name="close" /></button></header>
    <div className="audit-attic-modal-body">
      {managed && <p className="audit-attic-modal-note">
        This {kind === 'doors' ? 'door' : 'window'} type comes from Home Layout. Its {kind === 'doors' ? 'door type, glass coverage' : 'glazing, frame'} and
        count are set by the {kind === 'doors' ? 'doors' : 'windows'} placed there; change them in Home Layout. Everything else can be completed here.</p>}
      {windowRecord && <>
        {managed ? fixed('Glazing', choiceLabel(catalogs.glazingTypes, windowRecord.glazing)) :
          <ChoiceField id="opening-glazing" label="Glazing" value={windowRecord.glazing} controls={controls}
            options={catalogs.glazingTypes} update={field => change(next => {
              if ('glazing' in next) next.glazing = field
            })} />}
        {managed ? fixed('Frame', choiceLabel(catalogs.frameTypes, windowRecord.frame)) :
          <ChoiceField id="opening-frame" label="Frame" value={windowRecord.frame} controls={controls}
            options={catalogs.frameTypes} update={field => change(next => {
              if ('frame' in next) next.frame = field
            })} />}
        <MeasureField id="opening-u" label="U-factor" unit="btu_per_hour_sq_ft_deg_f"
          value={windowRecord.uFactor} controls={controls}
          update={field => change(next => { if ('uFactor' in next) next.uFactor = field })} />
        <MeasureField id="opening-shgc" label="SHGC" unit="ratio" max={1} value={windowRecord.shgc} controls={controls}
          update={field => change(next => { if ('shgc' in next) next.shgc = field })} />
      </>}
      {door && <>
        {managed ? fixed('Door type', choiceLabel(catalogs.doorTypes, door.type)) :
          <ChoiceField id="door-type" label="Door type" value={door.type} controls={controls}
            options={catalogs.doorTypes} update={field => change(next => { if ('type' in next) next.type = field })} />}
        {managed ? fixed('Glass coverage', choiceLabel(catalogs.glassCoverage, door.glassCoverage)) :
          <ChoiceField id="door-glass" label="Glass coverage" value={door.glassCoverage} controls={controls}
            options={catalogs.glassCoverage} update={field => change(next => {
              if ('glassCoverage' in next) next.glassCoverage = field
            })} />}
      </>}
      {managed ? fixed('Count', record.count.state === 'answered' ? String(record.count.value) : 'Not specified') :
        <NumberField id="opening-count" label="Count" controls={controls} integer value={record.count}
          update={field => change(next => { next.count = field })} />}
      <TextField id="opening-notes" label="Notes" value={record.notes} controls={controls}
        update={field => change(next => { next.notes = field })} />
      {mappedCount !== null && !managed && <p className="audit-attic-modal-note">
        From Home Layout · {mappedCount} {kind}
        {record.count.state === 'answered' && record.count.value !== mappedCount && snapshot.draft?.envelope[kind].length === 0 &&
          ' · Entered count differs from mapped total'}
      </p>}
      {kind === 'doors' && snapshot.layout && <p className="audit-attic-modal-note">
        Home Layout does not distinguish exterior from interior doors; door types created from it count every door placed there.</p>}
      {!managed && (oldLink || kind !== 'doors' && snapshot.layout) && <details className="audit-envelope-optional-map">
        <summary>Mapped opening associations (optional)</summary>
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
        Mapped geometry needs review. Existing area observations are preserved.</p>}
      </details>}
      {error && <p role="alert">{error}</p>}
    </div>
    <footer className="audit-attic-modal-footer">
      {snapshot.draft?.envelope[kind].some(item => item.id === record.id) && !managed &&
        <button type="button" className="audit-attic-delete" disabled={saving}
          onClick={() => confirmDelete ? void persist(true) : setConfirmDelete(true)}>
          {confirmDelete ? 'Confirm delete' : 'Delete'}</button>}
      <button type="button" className="audit-button audit-button-secondary" disabled={saving} onClick={close}>Cancel</button>
      <button type="button" className="audit-button" disabled={saving || Object.keys(controls.errors).length > 0}
        onClick={() => { void persist(false) }}>{saving ? 'Saving...' : `Save ${typeNoun}`}</button>
    </footer>
  </dialog>
}

export function OpeningsSection({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const job = snapshot.draft
  if (!job) return null
  return <div className="audit-attic-overview">
    {(['windows', 'skylights', 'doors'] as const).map(kind => {
      const mapped = mappedOpeningCount(snapshot, kind)
      const summary = openingCountSummary(job.envelope[kind], mapped)
      return <section key={kind} className="audit-attic-category">
      <div className="audit-assembly-heading"><img src={illustration(openingPictures[kind])} alt="" />
        <div><strong>{titles[kind]}</strong><small>{job.envelope[kind].length} recorded {kind === 'doors' ? 'systems' : 'types'}
          {mapped !== null && ` · Home Layout: ${mapped}`}</small></div></div>
      {mapped !== null && job.envelope[kind].length > 0 &&
        <p className="audit-attic-category-coverage">Recorded: {summary.recorded}{!summary.complete && ' + unmeasured'}
          {' · '}From Home Layout: {mapped}
          {summary.difference !== null && summary.difference !== 0 &&
            ' · Entered total differs from mapped count'}</p>}
      {job.envelope[kind].map(item => <button key={item.id} type="button"
        className="audit-attic-summary audit-attic-assembly-row" data-review-record={`/envelope/${kind}/${encodeURIComponent(item.id)}`} onClick={() =>
          setEditor(kind === 'doors' ? { kind, record: item as Door } : { kind, record: item as Window })}>
        <strong>{openingTitle(kind, item)}</strong>
        {(isLayoutManaged(item) || snapshot.preferences.envelopeLinks.some(link => link.kind === mapKinds[kind] &&
          link.recordId === item.id)) && <small>From Home Layout</small>}
      </button>)}
      <button type="button" className="audit-attic-add" onClick={() => {
        const record = kind === 'doors' ? doorSchema.create() : windowSchema.create()
        record.id = identifier.create()
        if (job.envelope[kind].length === 0 && mapped !== null)
          record.count = answered(mapped, { source: 'map_geometry', reference: snapshot.layout?.id ?? null,
            recordedAt: new Date().toISOString() })
        setEditor(kind === 'doors' ? { kind, record: record as Door } : { kind, record: record as Window })
      }}><Icon name="plus" />Add {kind === 'doors' ? 'exterior door' : kind === 'windows' ? 'window type' : 'skylight type'}</button>
    </section>})}
    {editor && <OpeningEditor key={editor.record.id} editor={editor} snapshot={snapshot}
      session={session} close={() => setEditor(null)} />}
  </div>
}
