import { useEffect, useRef, useState } from 'react'
import { valueOf } from '../../domain/audit/fields'
import { catalogs } from '../../domain/options/catalogs'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { formatMeasurement } from '../fields/measurementFormatting'
import { InsulationLayers, OptionalField } from './FloorFoundationFields'
import { foundationCategories, measuredValue, newFoundation, newFoundationAssembly,
  newUnclassifiedFoundation,
  type Foundation, type FoundationAssembly } from './floorFoundationModel'
import type { AtticSession, AtticSnapshot } from './AtticSession'
import './floor-foundation.css'

type Category = (typeof foundationCategories)[number]['code']
type Editor = { kind: 'foundation'; record: Foundation; isNew: boolean } |
  { kind: 'assembly'; parent: Foundation; record: FoundationAssembly; isNew: boolean; parentNew?: boolean }
const foundationType = (record: Foundation) => valueOf(record.type)
const assemblyTitle = (type: string | undefined) => catalogs.foundationAssemblyTypes.find(item => item.code === type)?.label ?? 'Assembly'

export function FoundationsWorkspace({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const foundations = snapshot.draft?.envelope.foundations ?? []
  const base = foundations.filter(item => foundationType(item) === 'basement' || foundationType(item) === 'crawlspace')
  const openNew = (category: Category) => {
    if (category === 'rim_joist') return
    setEditor({ kind: 'foundation', record: newFoundation(category), isNew: true })
  }
  return <section className="audit-ff-workspace" aria-label="Foundations">
    <p className="audit-attic-muted">Record foundation construction and insulation here. Foundation distribution percentages
      remain in Building Information. Map classifications do not establish wall height, perimeter, or slab insulation;
      enter measured values where known.</p>
    <div className="audit-attic-overview">{foundationCategories.map(category => {
      const entries = category.code === 'rim_joist' ? foundations.flatMap(parent =>
        parent.assemblies.filter(item => valueOf(item.type) === 'rim_joist').map(record => ({ parent, record }))) : []
      const group = foundations.filter(item => foundationType(item) === category.code)
      return <section className="audit-attic-category" key={category.code}>
        <div className="audit-attic-category-header"><strong>{category.label}</strong>
          <small>{category.code === 'rim_joist' ? entries.length : group.length} recorded</small></div>
        {category.code === 'rim_joist' ? entries.map(({ parent, record }, index) =>
          <button type="button" className="audit-attic-summary audit-attic-assembly-row" key={record.id}
            onClick={() => setEditor({ kind: 'assembly', parent, record, isNew: false })}>
            <strong>{valueOf(parent.location) || `Rim joist ${index + 1}`}</strong>
            <span>{measuredValue(record.linearLength) === null ? 'Length not entered' :
              `${formatMeasurement(measuredValue(record.linearLength)!, 'length')} linear ft`}</span>
          </button>) : group.map((item, index) => <div key={item.id}>
          <button type="button" className="audit-attic-summary audit-attic-assembly-row"
            onClick={() => setEditor({ kind: 'foundation', record: item, isNew: false })}>
            <strong>{valueOf(item.location) || `${category.label} ${index + 1}`}</strong>
            <span>{item.assemblies.length} insulation {item.assemblies.length === 1 ? 'assembly' : 'assemblies'}</span>
          </button>
          {item.assemblies.map(assembly => <button key={assembly.id} type="button"
            className="audit-attic-summary audit-attic-assembly-row"
            onClick={() => setEditor({ kind: 'assembly', parent: item, record: assembly, isNew: false })}>
            {assemblyTitle(valueOf(assembly.type))} · {assembly.insulation.length} insulation layers
          </button>)}
          {(category.code === 'crawlspace'
            ? [{ type: 'wall', label: 'Crawlspace wall' }, { type: 'floor_over', label: 'Floor above crawlspace' },
              { type: 'rim_joist', label: 'Rim joist' }]
            : category.code === 'basement'
              ? [{ type: 'wall', label: 'Basement wall' }, { type: 'rim_joist', label: 'Rim joist' }]
              : [{ type: 'slab', label: 'Slab' }]).map(action =>
            <button type="button" key={action.type} className="audit-attic-link" onClick={() => setEditor({
              kind: 'assembly', parent: item, record: newFoundationAssembly(action.type as 'wall' | 'floor_over' | 'rim_joist' | 'slab'),
              isNew: true,
            })}>Add {action.label.toLowerCase()} insulation</button>)}
        </div>)}
        {category.code === 'rim_joist' ? <>
          <button type="button" className="audit-attic-add" onClick={() => setEditor({
            kind: 'assembly', parent: newUnclassifiedFoundation(), record: newFoundationAssembly('rim_joist'),
            isNew: true, parentNew: true,
          })}>Add rim joist (foundation not classified)</button>
          {base.length > 0 && <label className="audit-attic-association">Or add rim joist to foundation
            <select value="" onChange={event => {
              const parent = foundations.find(item => item.id === event.target.value)
              if (parent) setEditor({ kind: 'assembly', parent, record: newFoundationAssembly('rim_joist'), isNew: true })
            }}><option value="">Choose foundation...</option>
              {base.map((item, index) => <option key={item.id} value={item.id}>
                {valueOf(item.location) || `${foundationType(item)} ${index + 1}`}</option>)}
            </select></label>}
        </>
          : <button type="button" className="audit-attic-add" onClick={() => openNew(category.code)}>
            Add {category.label.toLowerCase()}</button>}
      </section>
    })}</div>
    {editor && <FoundationModal key={editor.record.id} editor={editor} session={session}
      onClose={() => setEditor(null)} />}
  </section>
}

export function FoundationModal({ editor, session, onClose }: {
  editor: Editor; session: AtticSession; onClose: () => void
}) {
  const [record, setRecord] = useState(() => structuredClone(editor.record))
  const [activeAssemblyId, setActiveAssemblyId] = useState<string | null>(null)
  const [rimLocation, setRimLocation] = useState(() => structuredClone(editor.kind === 'assembly'
    ? editor.parent.location : { state: 'unanswered' as const }))
  const [invalid, setInvalid] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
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
  const foundation = editor.kind === 'foundation' ? record as Foundation : null
  const assembly = editor.kind === 'assembly' ? record as FoundationAssembly : null
  const changeFoundation = (mutate: (item: Foundation) => void) => setRecord(current => {
    const next = structuredClone(current) as Foundation; mutate(next); return next
  })
  const changeAssembly = (mutate: (item: FoundationAssembly) => void) => setRecord(current => {
    const next = structuredClone(current) as FoundationAssembly; mutate(next); return next
  })
  const check = (key: string) => (bad: boolean) => setInvalid(current => ({ ...current, [key]: bad }))
  const save = async (remove = false) => {
    if (lock.current || !remove && Object.values(invalid).some(Boolean)) return
    lock.current = true; setSaving(true); setError(null)
    try {
      await session.saveModal(job => {
        const foundations = job.envelope.foundations
        if (editor.kind === 'foundation') {
          const index = foundations.findIndex(item => item.id === record.id)
          if (editor.isNew && index >= 0 || !editor.isNew && index < 0)
            throw new Error('This foundation changed elsewhere. Review the latest audit.')
          if (remove) foundations.splice(index, 1)
          else if (index >= 0) {
            const current = foundations[index]
            const originallySeen = new Set(editor.record.assemblies.map(item => item.id))
            const draft = record as Foundation
            foundations[index] = { ...draft, assemblies: [
              ...current.assemblies.filter(item => !originallySeen.has(item.id) &&
                !draft.assemblies.some(other => other.id === item.id)),
              ...draft.assemblies,
            ] }
          } else foundations.push(record as Foundation)
        } else {
          let parent = foundations.find(item => item.id === editor.parent.id)
          if (!parent && editor.parentNew && !remove) {
            parent = structuredClone(editor.parent)
            foundations.push(parent)
          }
          if (!parent) throw new Error('This foundation was removed. Review the latest audit.')
          if (parent.type.state === 'unanswered') parent.location = rimLocation
          const index = parent.assemblies.findIndex(item => item.id === record.id)
          if (editor.isNew && index >= 0 || !editor.isNew && index < 0)
            throw new Error('This insulation assembly changed elsewhere. Review the latest audit.')
          if (remove) {
            parent.assemblies.splice(index, 1)
            if (parent.type.state === 'unanswered' && parent.assemblies.length === 0)
              foundations.splice(foundations.indexOf(parent), 1)
          }
          else if (index >= 0) parent.assemblies[index] = record as FoundationAssembly
          else parent.assemblies.push(record as FoundationAssembly)
        }
      })
      onClose()
    } catch (cause) {
      setError(cause instanceof AuditRepositoryError && cause.code === 'conflict'
        ? 'The audit changed elsewhere. Your entries remain here; reload the audit before retrying.'
        : cause instanceof Error ? cause.message : 'Saving failed. Your entries remain here.')
    } finally { lock.current = false; setSaving(false) }
  }
  const type = foundation ? foundationType(foundation) : valueOf(assembly!.type)
  const activeAssembly = foundation?.assemblies.find(item => item.id === activeAssemblyId) ?? assembly
  const editActiveAssembly = (mutate: (item: FoundationAssembly) => void) => {
    if (foundation) changeFoundation(item => {
      const current = item.assemblies.find(part => part.id === activeAssemblyId)
      if (current) mutate(current)
    })
    else changeAssembly(mutate)
  }
  return <dialog ref={dialog} className="audit-attic-modal audit-ff-modal" aria-labelledby="audit-ff-foundation-title"
    onCancel={event => { if (saving) event.preventDefault(); else onClose() }}>
    <header className="audit-attic-modal-header"><h2 id="audit-ff-foundation-title">
      {foundation ? catalogs.foundationTypes.find(item => item.code === type)?.label : assemblyTitle(type)} assessment
    </h2><button type="button" className="audit-attic-modal-close" disabled={saving}
      aria-label="Close without saving" onClick={onClose}>×</button></header>
    <div className="audit-attic-modal-body">
      {foundation && <>
        <OptionalField label="Location / identifier" value={foundation.location}
          onChange={field => changeFoundation(item => { item.location = field })} />
        <OptionalField label="Area" value={foundation.area} unit="sq_ft" onInvalid={check('area')}
          onChange={field => changeFoundation(item => { item.area = field })} />
        {type !== 'slab' && <>
          <OptionalField label="Foundation wall length / perimeter" value={foundation.wallLength} unit="ft"
            onInvalid={check('length')} onChange={field => changeFoundation(item => { item.wallLength = field })} />
          <OptionalField label="Wall height" value={foundation.wallHeight} unit="ft"
            onInvalid={check('height')} onChange={field => changeFoundation(item => { item.wallHeight = field })} />
          <OptionalField label="Conditioning status" value={foundation.conditioning} options={catalogs.conditioning} observations
            onChange={field => changeFoundation(item => { item.conditioning = field })} />
        </>}
        {type === 'basement' && <OptionalField label="Wall finish / construction" value={foundation.wallCondition} observations
          options={catalogs.basementWallConditions} onChange={field => changeFoundation(item => { item.wallCondition = field })} />}
        {type === 'crawlspace' && <OptionalField label="Crawlspace ventilation / conditioning"
          value={foundation.crawlCondition} options={catalogs.crawlConditions} observations
          onChange={field => changeFoundation(item => { item.crawlCondition = field })} />}
        <OptionalField label="Foundation notes" value={foundation.notes} multiline
          onChange={field => changeFoundation(item => { item.notes = field })} />
        <section className="audit-ff-layers" aria-label="Foundation insulation assemblies">
          <h3>Insulation assemblies</h3>
          {foundation.assemblies.map((part, index) => <button key={part.id} type="button"
            className="audit-attic-summary audit-attic-assembly-row"
            aria-pressed={activeAssemblyId === part.id}
            onClick={() => setActiveAssemblyId(part.id)}>
            {assemblyTitle(valueOf(part.type))} {index + 1} · {part.insulation.length} insulation layers
          </button>)}
          <div className="audit-ff-add-assemblies">
            {(type === 'crawlspace'
              ? [{ type: 'wall', label: 'Crawlspace wall' }, { type: 'floor_over', label: 'Floor above crawlspace' },
                { type: 'rim_joist', label: 'Rim joist' }]
              : type === 'basement'
                ? [{ type: 'wall', label: 'Basement wall' }, { type: 'rim_joist', label: 'Rim joist' }]
                : [{ type: 'slab', label: 'Slab' }]).map(action =>
              <button type="button" className="audit-attic-link" key={action.type} onClick={() => {
                const added = newFoundationAssembly(action.type as 'wall' | 'floor_over' | 'rim_joist' | 'slab')
                changeFoundation(item => { item.assemblies.push(added) })
                setActiveAssemblyId(added.id)
              }}>Add {action.label.toLowerCase()} insulation</button>)}
          </div>
          {activeAssemblyId && <button type="button" className="audit-attic-delete"
            onClick={() => {
              const removed = foundation.assemblies.find(part => part.id === activeAssemblyId)
              changeFoundation(item => { item.assemblies = item.assemblies.filter(part => part.id !== activeAssemblyId) })
              setInvalid(previous => {
                const next = { ...previous }
                delete next[`${activeAssemblyId}-length`]
                delete next[`${activeAssemblyId}-area`]
                removed?.insulation.forEach(layer => {
                  delete next[`${layer.id}-thickness`]
                  delete next[`${layer.id}-r`]
                })
                return next
              })
              setActiveAssemblyId(null)
            }}>Remove selected insulation assembly</button>}
        </section>
      </>}
      {assembly && editor.kind === 'assembly' && editor.parent.type.state === 'unanswered' &&
        <OptionalField label="Rim-joist location / identifier" value={rimLocation}
          onChange={setRimLocation} />}
      {activeAssembly && <>
        {foundation && <h3 className="audit-ff-layers">{assemblyTitle(valueOf(activeAssembly.type))} details</h3>}
        <OptionalField label="Insulation assembly location" value={activeAssembly.type}
          options={editor.kind === 'assembly' && editor.parent.type.state === 'unanswered'
            ? catalogs.foundationAssemblyTypes.filter(item => item.code === 'rim_joist')
            : catalogs.foundationAssemblyTypes}
          onChange={field => editActiveAssembly(item => { item.type = field })} />
        <OptionalField key={`${activeAssembly.id}-length`}
          label={valueOf(activeAssembly.type) === 'rim_joist' ? 'Rim-joist linear length' : 'Wall / edge linear length'}
          value={activeAssembly.linearLength} unit="ft" onInvalid={check(`${activeAssembly.id}-length`)}
          onChange={field => editActiveAssembly(item => { item.linearLength = field })} />
        <OptionalField key={`${activeAssembly.id}-area`}
          label={valueOf(activeAssembly.type) === 'rim_joist' ? 'Rim-joist area (only if measured)' : 'Insulated area'}
          value={activeAssembly.floorArea} unit="sq_ft" onInvalid={check(`${activeAssembly.id}-area`)}
          onChange={field => editActiveAssembly(item => { item.floorArea = field })} />
        {valueOf(activeAssembly.type) === 'slab' && <div className="audit-attic-modal-note">
          Insulation present: record a material below, select None if absent, or mark Unknown / Not observed.
          Area and perimeter are independent measurements; linear feet are never converted to square feet.</div>}
        {valueOf(activeAssembly.type) === 'floor_over' && <p className="audit-attic-modal-note">
          Floor above crawlspace insulation is assessed here; floor assemblies can also be recorded under Floors.</p>}
        <div className="audit-ff-layers">
          <InsulationLayers layers={activeAssembly.insulation} onInvalid={(key, bad) => check(key)(bad)}
            onChange={layers => editActiveAssembly(item => { item.insulation = layers })} />
        </div>
        <OptionalField key={`${activeAssembly.id}-notes`}
          label={valueOf(activeAssembly.type) === 'slab' ? 'Insulation location / assembly notes' : 'Location / assembly notes'}
          value={activeAssembly.notes} multiline onChange={field => editActiveAssembly(item => { item.notes = field })} />
      </>}
      {error && <p role="alert">{error}</p>}
      {deleting && <p role="alert">Delete this record? This cannot be undone.</p>}
    </div>
    <footer className="audit-attic-modal-footer">
      {!editor.isNew && <button type="button" className="audit-attic-delete" disabled={saving}
        onClick={() => deleting ? void save(true) : setDeleting(true)}>{deleting ? 'Confirm delete' : 'Delete'}</button>}
      <button type="button" className="audit-button audit-button-secondary" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="audit-button" disabled={saving || Object.values(invalid).some(Boolean)}
        onClick={() => { void save() }}>{saving ? 'Saving...' : 'Save assessment'}</button>
    </footer>
  </dialog>
}
