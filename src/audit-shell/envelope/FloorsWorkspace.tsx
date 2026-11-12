import { useEffect, useRef, useState } from 'react'
import { answered, valueOf } from '../../domain/audit/fields'
import { catalogs } from '../../domain/options/catalogs'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { formatMeasurement } from '../fields/measurementFormatting'
import { InsulationLayers, OptionalField } from './FloorFoundationFields'
import { floorCategories, garageCoverage, garageOverlap, measuredValue, newFloor, type Floor } from './floorFoundationModel'
import type { AtticSession, AtticSnapshot } from './AtticSession'
import './floor-foundation.css'

export function FloorsWorkspace({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const [record, setRecord] = useState<Floor | null>(null)
  const [isNew, setIsNew] = useState(false)
  const floors = snapshot.draft?.envelope.floors ?? []
  const mapped = garageOverlap(snapshot)
  const coverage = garageCoverage(floors, mapped)
  return <section className="audit-ff-workspace" aria-label="Floors">
    <p className="audit-attic-muted">Floor assemblies separating conditioned from unconditioned space. Map adjacency is
      used only when the conditioned floor overlap above a garage is verified; other exposed floors need measured areas.</p>
    <div className="audit-attic-overview">{floorCategories.map(category => {
      const entries = floors.filter(item => valueOf(item.type) === category.code)
      return <section key={category.code} className="audit-attic-category">
        <div className="audit-attic-category-header"><strong>{category.label}</strong>
          <small>{entries.length} insulation {entries.length === 1 ? 'assembly' : 'assemblies'}</small></div>
        {category.code === 'over_garage' && mapped !== null &&
          <p className="audit-attic-category-coverage">From Home Layout · conditioned floor overlap: {formatMeasurement(mapped, 'area')} sq ft
            {coverage.assigned > 0 && coverage.difference !== null &&
              Math.abs(coverage.difference) > 0.01 && ` · recorded area differs by ${formatMeasurement(Math.abs(coverage.difference), 'area')} sq ft`}
            {coverage.difference !== null && coverage.difference > 0.01 && ' · check overlapping assemblies'}
          </p>}
        {entries.map((item, index) => <button key={item.id} type="button" className="audit-attic-summary audit-attic-assembly-row"
          onClick={() => { setIsNew(false); setRecord(item) }}>
          <strong>{valueOf(item.locationDescription) || `Assembly ${index + 1}`}</strong>
          <span>{measuredValue(item.area) === null ? 'Area not entered' : `${formatMeasurement(measuredValue(item.area)!, 'area')} sq ft`}</span>
          <span>{item.insulation.length} insulation {item.insulation.length === 1 ? 'layer' : 'layers'}</span>
        </button>)}
        <button type="button" className="audit-attic-add" onClick={() => { setIsNew(true); setRecord(newFloor(category.code)) }}>
          Add insulation area</button>
      </section>
    })}</div>
    {record && <FloorModal key={record.id} initial={record} isNew={isNew} session={session} snapshot={snapshot}
      mapped={mapped} onClose={() => setRecord(null)} />}
  </section>
}

function FloorModal({ initial, isNew, session, snapshot, mapped, onClose }: {
  initial: Floor; isNew: boolean; session: AtticSession; snapshot: AtticSnapshot
  mapped: number | null; onClose: () => void
}) {
  const [record, setRecord] = useState(() => structuredClone(initial))
  const [invalid, setInvalid] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lock = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', prevent)
    return () => { window.removeEventListener('beforeunload', prevent); element?.close() }
  }, [])
  const change = (mutate: (next: Floor) => void) => setRecord(current => {
    const next = structuredClone(current); mutate(next); return next
  })
  const check = (key: string) => (value: boolean) => setInvalid(current => ({ ...current, [key]: value }))
  const persist = async (remove = false) => {
    if (lock.current || !remove && Object.values(invalid).some(Boolean)) return
    lock.current = true; setSaving(true); setError(null)
    try {
      await session.saveModal(job => {
        const index = job.envelope.floors.findIndex(item => item.id === record.id)
        if (isNew && index >= 0 || !isNew && index < 0)
          throw new Error('This floor assembly changed elsewhere. Review the latest audit before saving.')
        if (remove) job.envelope.floors.splice(index, 1)
        else if (index >= 0) job.envelope.floors[index] = record
        else job.envelope.floors.push(record)
      })
      onClose()
    } catch (cause) {
      setError(cause instanceof AuditRepositoryError && cause.code === 'conflict'
        ? 'The audit changed elsewhere. Your entries remain here; reload the audit before retrying.'
        : cause instanceof Error ? cause.message : 'Saving failed. Your entries remain here.')
    } finally { lock.current = false; setSaving(false) }
  }
  const category = floorCategories.find(item => item.code === valueOf(record.type))
  const elsewhere = snapshot.draft?.envelope.floors.filter(item =>
    item.id !== record.id && valueOf(item.type) === 'over_garage')
    .reduce((sum, item) => sum + (measuredValue(item.area) ?? 0), 0) ?? 0
  const remaining = mapped === null ? null : Math.max(0, mapped - elsewhere)
  return <dialog ref={dialog} className="audit-attic-modal audit-ff-modal" aria-labelledby="audit-ff-floor-title"
    onCancel={event => { if (saving) event.preventDefault(); else onClose() }}>
    <header className="audit-attic-modal-header"><h2 id="audit-ff-floor-title">{category?.label ?? 'Floor'} insulation area</h2>
      <button type="button" className="audit-attic-modal-close" disabled={saving} aria-label="Close without saving"
        onClick={onClose}>×</button></header>
    <div className="audit-attic-modal-body">
      <OptionalField label="Location / identifier" value={record.locationDescription}
        onChange={field => change(item => { item.locationDescription = field })} />
      <OptionalField label="Assembly type" value={record.type} options={catalogs.floorTypes}
        onChange={field => change(item => { item.type = field })} />
      <OptionalField label="Area" value={record.area} unit="sq_ft" onInvalid={check('area')}
        onChange={field => change(item => { item.area = field })} />
      {valueOf(record.type) === 'over_garage' && mapped !== null && <div className="audit-attic-modal-note">
        From Home Layout · {formatMeasurement(mapped, 'area')} sq ft conditioned floor over garage
        {elsewhere > 0 && ` · ${formatMeasurement(elsewhere, 'area')} sq ft already assigned elsewhere`}
        {measuredValue(record.area) !== null && Math.abs(measuredValue(record.area)! - (remaining ?? 0)) > 0.01 &&
          ` · manual value differs by ${formatMeasurement(Math.abs(measuredValue(record.area)! - (remaining ?? 0)), 'area')} sq ft`}
        {remaining !== null && remaining > 0 && <button type="button" className="audit-attic-link"
          onClick={() => change(item => { item.area = answered({ kind: 'exact', value: remaining, unit: 'sq_ft' }) })}>
          Use remaining mapped overlap</button>}
      </div>}
      <OptionalField label="Framing depth" value={record.framing.nominalSize} options={catalogs.framingSizes}
        onChange={field => change(item => { item.framing.nominalSize = field })} />
      <OptionalField label="Framing spacing" value={record.framing.spacing} unit="in"
        onInvalid={check('spacing')} onChange={field => change(item => { item.framing.spacing = field })} />
      <div className="audit-ff-layers">
        <InsulationLayers layers={record.insulation} onInvalid={(key, bad) => check(key)(bad)}
          onChange={layers => change(item => { item.insulation = layers })} />
      </div>
      <OptionalField label="Assembly notes" value={record.notes} multiline
        onChange={field => change(item => { item.notes = field })} />
      {error && <p role="alert">{error}</p>}
      {confirmDelete && <p role="alert">Delete this floor assembly? This cannot be undone.</p>}
    </div>
    <footer className="audit-attic-modal-footer">
      {!isNew && <button type="button" className="audit-attic-delete" disabled={saving}
        onClick={() => confirmDelete ? void persist(true) : setConfirmDelete(true)}>
        {confirmDelete ? 'Confirm delete' : 'Delete'}</button>}
      <button type="button" className="audit-button audit-button-secondary" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="audit-button" disabled={saving || Object.values(invalid).some(Boolean)}
        onClick={() => { void persist() }}>{saving ? 'Saving...' : 'Save floor assembly'}</button>
    </footer>
  </dialog>
}
