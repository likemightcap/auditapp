import { useRef, useState } from 'react'
import { ModalHeading } from '../DesignSystem'
import { Icon } from '../Icon'
import { useEditingDialog } from '../useEditingDialog'
import { valueOf } from '../../domain/audit/fields'
import { insulationSchema, wallSchema, type AuditJob } from '../../domain/audit/model'
import { identifier } from '../../domain/audit/schema'
import { catalogs } from '../../domain/options/catalogs'
import type { ObjectReference } from '../../measurements/model'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { formatMeasurement } from '../fields/measurementFormatting'
import { ChoiceField, ConditionField, MapSelection, MeasureField, NumberField, TextField, ThicknessField } from './EnvelopeControls'
import { fieldArea, fieldText, useEnvelopeFields } from './envelopeFieldModel'
import { rValuePresets, spacingPresets } from './atticModel'
import { MaterialField, materialName } from '../fields/IllustratedChoice'
import { illustration, materialSwatch } from '../illustrations'
import type { AtticSession, AtticSnapshot } from './AtticSession'

type Wall = AuditJob['envelope']['walls'][number]
type Insulation = Wall['insulation'][number]
type Layer = 'insulation' | 'continuousInsulation'

function WallEditor({ initial, snapshot, session, close }: {
  initial: Wall; snapshot: AtticSnapshot; session: AtticSession; close: () => void
}) {
  const [wall, setWall] = useState(() => structuredClone(initial))
  const oldLink = snapshot.preferences.envelopeLinks.find(item => item.kind === 'wall' && item.recordId === initial.id)
  const [selected, setSelected] = useState<ObjectReference[]>(() => structuredClone(oldLink?.objects ?? []))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const lock = useRef(false)
  const dialog = useEditingDialog()
  const controls = useEnvelopeFields()
  const update = (mutate: (next: Wall) => void) => setWall(previous => {
    const next = structuredClone(previous); mutate(next); return next
  })
  const layer = (key: Layer) => <section className="audit-attic-modal-layer">
    <div className="audit-attic-modal-layer-title"><h3>{key === 'insulation' ? 'Cavity insulation' : 'Continuous insulation'}</h3>
      {wall[key].length === 0 && <button type="button" className="audit-attic-link" onClick={() => update(next => {
        const item = insulationSchema.create(); item.id = identifier.create(); next[key].push(item)
      })}>+ Add {key === 'insulation' ? 'cavity' : 'continuous'} insulation</button>}</div>
    {wall[key].length > 1 && <p className="audit-attic-modal-note">This saved wall has {wall[key].length} insulation
      configurations. All remain available below; new walls use one configuration. Create another wall
      system for different insulation conditions.</p>}
    {wall[key].map((item, index) => {
      const change = (mutate: (next: Insulation) => void) => update(next => mutate(next[key][index]))
      return <div key={item.id} className="audit-envelope-layer">
        <div className="audit-attic-modal-layer-title">{wall[key].length > 1 && <strong>Saved configuration {index + 1}</strong>}
          {key === 'continuousInsulation' && wall[key].length === 1 &&
            <button type="button" className="audit-attic-link" onClick={() =>
              update(next => { next[key] = [] })}>Remove continuous insulation</button>}</div>
        <div className="audit-attic-modal-grid">
          <MaterialField value={item.material} onChange={field => change(next => { next.material = field })} />
          <ThicknessField value={item.thickness} update={field => change(next => { next.thickness = field })} />
          <MeasureField id={`${item.id}-r`} label="R-value" unit="r_value"
            presets={rValuePresets.map(code => ({ code, label: `R-${code}` }))}
            value={item.rValue} controls={controls} update={field => change(next => { next.rValue = field })} />
          <NumberField id={`${item.id}-coverage`} label="Coverage (% of wall area)" controls={controls} max={100}
            value={item.coveragePercent} update={field => change(next => { next.coveragePercent = field })} />
          <ConditionField value={item.condition} update={field => change(next => { next.condition = field })} />
          {item.notes.state !== 'unanswered' && <TextField id={`${item.id}-notes`} label="Saved insulation notes"
            value={item.notes} controls={controls} update={field => change(next => { next.notes = field })} />}
        </div>
      </div>
    })}
  </section>
  const persist = async (remove: boolean) => {
    if (lock.current || Object.keys(controls.errors).length) return
    lock.current = true; setSaving(true); setError('')
    try {
      await session.saveModal((job, settings) => {
        const index = job.envelope.walls.findIndex(item => item.id === wall.id)
        if (index < 0 && snapshot.draft?.envelope.walls.some(item => item.id === wall.id))
          throw new AuditRepositoryError('conflict', 'This wall was deleted in another tab. Review before saving.')
        if (remove) {
          if (index < 0) throw new Error('This wall has not been saved.')
          job.envelope.walls.splice(index, 1)
        } else if (index < 0) job.envelope.walls.push(wall)
        else job.envelope.walls[index] = wall
        settings.envelopeLinks = settings.envelopeLinks.filter(link => !(link.kind === 'wall' && link.recordId === wall.id))
        if (!remove && selected.length) {
          if (!snapshot.layout) throw new Error('Home Layout is unavailable. Save the wall without map selection.')
          settings.envelopeLinks.push({ kind: 'wall', recordId: wall.id,
            layoutId: snapshot.layout.id, layoutRevision: snapshot.layout.revision, objects: selected })
        }
      })
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Wall could not be saved. Edits remain in this modal.')
    } finally { lock.current = false; setSaving(false) }
  }
  const assigned = wall.insulation.map(item => {
    const coverage = valueOf(item.coveragePercent), area = fieldArea(wall.area)
    return coverage !== undefined && area !== null ? area * coverage / 100 : null
  })
  const total = fieldArea(wall.area)
  const sum = assigned.reduce<number>((value, area) => value + (area ?? 0), 0)
  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal" aria-labelledby="audit-wall-modal-title"
    onCancel={event => { if (saving) event.preventDefault(); else close() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-wall-modal-title" icon="building"
      title={valueOf(wall.system) ? `${fieldText(wall.system, catalogs.wallSystems)} Wall` : 'Wall system'}
      subtitle="Construction, coverage and insulation" />
      <button type="button" className="audit-attic-modal-close" aria-label="Close without saving"
        disabled={saving} onClick={close}><Icon name="close" /></button></header>
    <div className="audit-attic-modal-body">
      <ChoiceField id="wall-type" label="Wall type" value={wall.system} controls={controls}
        options={catalogs.wallSystems} update={field => update(next => { next.system = field })} />
      <ChoiceField id="wall-construction" label="Construction" value={wall.construction}
        controls={controls} options={catalogs.wallConstruction}
        update={field => update(next => { next.construction = field })} />
      <ChoiceField id="wall-framing-type" label="Framing type" value={wall.framing.type} controls={controls}
        options={catalogs.framingTypes.filter(option => option.code === 'stud' || option.code === 'other' || option.code === valueOf(wall.framing.type))}
        update={field => update(next => { next.framing.type = field })} />
      <MeasureField id="wall-framing-spacing" label="Framing spacing" value={wall.framing.spacing} unit="in" controls={controls}
        presets={spacingPresets.map(code => ({ code, label: `${code} in` }))}
        update={field => update(next => { next.framing.spacing = field })} />
      <ChoiceField id="wall-siding" label="Exterior finish" value={wall.siding}
        controls={controls} options={catalogs.sidingTypes}
        update={field => update(next => { next.siding = field })} />
      <MeasureField id="wall-area" label="Wall area (sq ft)" value={wall.area} unit="sq_ft"
        controls={controls} update={field => update(next => { next.area = field })} />
      {wall.framing.nominalSize.state !== 'unanswered' && <p className="audit-attic-modal-note">
        Previously recorded framing: {fieldText(wall.framing.nominalSize, catalogs.framingSizes)}.
        This observation remains saved separately from Construction.</p>}
      <MapSelection kind="wall" snapshot={snapshot} ownerId={wall.id} selected={selected} onChange={setSelected} />
      {selected.length > 0 && <p className="audit-attic-modal-note">
        Mapped wall length does not establish wall area or opening deductions.</p>}
      {layer('insulation')}{layer('continuousInsulation')}
      <p className="audit-attic-modal-note">Effective area: {total === null ? 'unmeasured' : `${formatMeasurement(total, 'area')} sq ft`}
        {' · '}Assigned cavity area: {!assigned.length ? 'not recorded' :
          assigned.some(area => area === null) ? 'partly unmeasured' : `${formatMeasurement(sum, 'area')} sq ft`}
        {total !== null && assigned.length > 0 && !assigned.some(area => area === null) &&
          ` · Remaining: ${formatMeasurement(total - sum, 'area')} sq ft`}
        {total !== null && sum - total > 1e-8 && ' · Coverage exceeds wall area; review entered measurements.'}
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
    <footer className="audit-attic-modal-footer">
      {snapshot.draft?.envelope.walls.some(item => item.id === wall.id) &&
        <button type="button" className="audit-attic-delete" disabled={saving}
          onClick={() => confirmDelete ? void persist(true) : setConfirmDelete(true)}>
          {confirmDelete ? 'Confirm delete wall' : 'Delete'}</button>}
      <button type="button" className="audit-button audit-button-secondary" disabled={saving} onClick={close}>Cancel</button>
      <button type="button" className="audit-button" disabled={saving || Object.keys(controls.errors).length > 0}
        onClick={() => { void persist(false) }}>{saving ? 'Saving...' : 'Save wall'}</button>
    </footer>
  </dialog>
}

export function WallsSection({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const [editor, setEditor] = useState<Wall | null>(null)
  const walls = snapshot.draft?.envelope.walls ?? []
  return <>
    <div className="audit-assembly-intro"><img src={illustration('wall-frame')} alt="" />
      <div><h3>Wall systems</h3><p>Record each construction or insulation assembly separately.</p>
        <button type="button" className="audit-button" onClick={() => {
          const wall = wallSchema.create(); wall.id = identifier.create()
          const cavity = insulationSchema.create(); cavity.id = identifier.create(); wall.insulation.push(cavity)
          setEditor(wall)
        }}><Icon name="plus" />Add wall system</button></div></div>
    <div className="audit-record-list">{walls.map(wall => {
      const layer = wall.insulation[0], material = layer && valueOf(layer.material), spacing = valueOf(wall.framing.spacing)
      const swatch = materialSwatch(material), thickness = layer && valueOf(layer.thickness)
      return <button key={wall.id} type="button" className="audit-attic-summary audit-attic-assembly-row audit-record-row"
        data-review-record={`/envelope/walls/${encodeURIComponent(wall.id)}`} onClick={() => setEditor(wall)}>
        <span className="audit-record-picture">{swatch ? <img src={swatch} alt="" /> : <Icon name="wall" />}</span>
        <span className="audit-record-text"><strong>{valueOf(wall.system) ? `${fieldText(wall.system, catalogs.wallSystems)} Wall` : 'Wall system'}</strong>
          <span>{[valueOf(wall.construction) ? fieldText(wall.construction, catalogs.wallConstruction) : 'Construction unrecorded',
            spacing && spacing.kind !== 'range' ? `${formatMeasurement(spacing.value, 'length')}″ o.c.` : null,
            wall.insulation.length ? materialName(catalogs.insulationTypes, material) ?? 'Cavity material unrecorded' : 'No cavity observation',
            thickness && thickness.kind !== 'range' ? `${formatMeasurement(thickness.value, 'length')}″` : null,
            wall.insulation.length > 1 ? `+ ${wall.insulation.length - 1} saved configurations` : null,
            wall.continuousInsulation.length > 0 ? 'Continuous insulation' : null].filter(Boolean).join(' · ')}</span></span>
        <span className="audit-record-value">{fieldArea(wall.area) === null ? 'Area unmeasured' : `${formatMeasurement(fieldArea(wall.area)!, 'area')} ft²`}
          {snapshot.preferences.envelopeLinks.some(link => link.kind === 'wall' && link.recordId === wall.id) && <small>From Home Layout</small>}</span>
        <Icon name="next" />
      </button>
    })}</div>
    {editor && <WallEditor key={editor.id} initial={editor} snapshot={snapshot} session={session}
      close={() => setEditor(null)} />}
  </>
}
