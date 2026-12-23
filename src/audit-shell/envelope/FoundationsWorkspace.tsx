import { useRef, useState } from 'react'
import { ModalHeading } from '../DesignSystem'
import { Icon } from '../Icon'
import { useEditingDialog } from '../useEditingDialog'
import { valueOf } from '../../domain/audit/fields'
import { catalogs } from '../../domain/options/catalogs'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { formatMeasurement } from '../fields/measurementFormatting'
import { illustration } from '../illustrations'
import { FramingFields, InsulationLayers, OptionalField } from './FloorFoundationFields'
import { foundationCategories, foundationTitle, foundationAssemblyTitle, foundationAssemblyActions, foundationAssemblyApplicable,
  foundationLayoutArea, measuredValue, newFoundation, newFoundationAssembly,
  type Foundation, type FoundationAssembly } from './floorFoundationModel'
import type { AtticSession, AtticSnapshot } from './AtticSession'
import './floor-foundation.css'

type Category = (typeof foundationCategories)[number]['code']
type Editor = { kind: 'foundation'; record: Foundation; isNew: boolean } |
  { kind: 'assembly'; parent: Foundation; record: FoundationAssembly; isNew: boolean; parentNew?: boolean }
const foundationType = (record: Foundation) => valueOf(record.type)

const foundationPictures = { basement: 'found-basement', crawlspace: 'found-crawl', slab: 'found-slab' } as const

export function FoundationsWorkspace({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const [associationError, setAssociationError] = useState<string | null>(null)
  const foundations = snapshot.draft?.envelope.foundations ?? []
  const base = foundations.filter(item => foundationType(item) === 'basement' || foundationType(item) === 'crawlspace')
  const unassigned = foundations.filter(item => !foundationCategories.some(category => category.code === foundationType(item)))
  const openNew = (category: Category) => {
    setEditor({ kind: 'foundation', record: newFoundation(category), isNew: true })
  }
  const associate = async (parentId: string, assemblyId: string, destinationId: string) => {
    setAssociationError(null)
    try {
      await session.saveModal(job => {
        const source = job.envelope.foundations.find(item => item.id === parentId)
        const destination = job.envelope.foundations.find(item => item.id === destinationId)
        if (!source || !destination || !['basement', 'crawlspace'].includes(foundationType(destination) ?? ''))
          throw new Error('The foundation changed. Review the latest audit before associating the rim joist.')
        const index = source.assemblies.findIndex(item => item.id === assemblyId)
        if (index < 0 || valueOf(source.assemblies[index].type) !== 'rim_joist' ||
          destination.assemblies.some(item => item.id === assemblyId))
          throw new Error('The rim joist changed. Review the latest audit before associating it.')
        destination.assemblies.push(source.assemblies.splice(index, 1)[0])
        if (source.type.state === 'unanswered' && source.assemblies.length === 0)
          job.envelope.foundations.splice(job.envelope.foundations.indexOf(source), 1)
      })
    } catch (cause) {
      setAssociationError(cause instanceof Error ? cause.message : 'Association failed. The rim joist remains unassigned.')
    }
  }
  return <section className="audit-ff-workspace" aria-label="Foundations">
    <p className="audit-attic-muted">Foundation distribution remains in Building Information. Enter wall perimeter and height
      from field measurements; Home Layout does not classify exterior boundaries or foundation-level heights.</p>
    <div className="audit-attic-overview">{foundationCategories.map(category => {
      const group = foundations.filter(item => foundationType(item) === category.code)
      const mapped = category.code === 'slab' ? null : foundationLayoutArea(snapshot, category.code)
      return <section className="audit-attic-category" key={category.code}>
        <div className="audit-assembly-heading"><img src={illustration(foundationPictures[category.code])} alt="" />
          <div><strong>{category.label}</strong><small>{group.length} recorded</small></div></div>
        {mapped !== null && <p className="audit-attic-category-coverage">From Home Layout · {formatMeasurement(mapped, 'area')} sq ft</p>}
        {group.map(item => <div key={item.id}>
          <button type="button" className="audit-attic-summary audit-attic-assembly-row"
            onClick={() => setEditor({ kind: 'foundation', record: item, isNew: false })}>
            <strong>{foundationTitle(item)}</strong>
            <span>{measuredValue(item.area) !== null ? `${formatMeasurement(measuredValue(item.area)!, 'area')} sq ft` :
              mapped !== null && group.length === 1 ? `${formatMeasurement(mapped, 'area')} sq ft · Home Layout` : 'Area not entered'}</span>
            <span>{item.assemblies.filter(part => foundationAssemblyApplicable(item, part)).length} active insulation assemblies</span>
          </button>
          {item.assemblies.map(assembly => <button key={assembly.id} type="button"
            className="audit-attic-summary audit-attic-assembly-row"
            onClick={() => setEditor({ kind: 'assembly', parent: item, record: assembly, isNew: false })}>
            {foundationAssemblyTitle(assembly, item)} · {foundationAssemblyApplicable(item, assembly)
              ? `${assembly.insulation.length} insulation ${assembly.insulation.length === 1 ? 'layer' : 'layers'}` : 'Saved · not currently applicable'}
          </button>)}
        </div>)}
        <button type="button" className="audit-attic-add" onClick={() => openNew(category.code)}>
          <Icon name="plus" />Add {category.label.toLowerCase()}</button>
      </section>
    })}</div>
    {unassigned.length > 0 && <section className="audit-attic-category audit-ff-legacy" aria-label="Unassigned foundation records">
      <div className="audit-attic-category-header"><strong>Unassigned foundation records</strong>
        <small>{unassigned.length} saved</small></div>
      <p className="audit-ff-legacy-note">Previously saved observations remain available. Assign rim joists only after identifying their foundation.</p>
      {unassigned.map(parent => <div key={parent.id}>
        <button type="button" className="audit-attic-summary" onClick={() => setEditor({
          kind: 'foundation', record: parent, isNew: false,
        })}>Foundation type not entered · {parent.assemblies.length} saved assemblies</button>
        {parent.assemblies.map(part => <div key={part.id}>
          <button type="button" className="audit-attic-summary" onClick={() => setEditor({
            kind: 'assembly', parent, record: part, isNew: false,
          })}>{foundationAssemblyTitle(part, parent)}</button>
          {valueOf(part.type) === 'rim_joist' && base.length > 0 && <label className="audit-attic-association">
            Associate with foundation
            <select value="" onChange={event => { if (event.target.value) void associate(parent.id, part.id, event.target.value) }}>
              <option value="">Choose foundation...</option>
              {base.map((item, index) => <option key={item.id} value={item.id}>{foundationTitle(item)} {index + 1}</option>)}
            </select>
          </label>}
        </div>)}
      </div>)}
      {associationError && <p role="alert">{associationError}</p>}
    </section>}
    {editor && <FoundationModal key={editor.record.id} editor={editor} session={session}
      snapshot={snapshot} onClose={() => setEditor(null)} />}
  </section>
}

export function FoundationModal({ editor, session, snapshot, onClose }: {
  editor: Editor; session: AtticSession; snapshot: AtticSnapshot; onClose: () => void
}) {
  const [record, setRecord] = useState(() => structuredClone(editor.record))
  const [activeAssemblyId, setActiveAssemblyId] = useState<string | null>(null)
  const [invalid, setInvalid] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lock = useRef(false)
  const dialog = useEditingDialog()
  const foundation = editor.kind === 'foundation' ? record as Foundation : null
  const assembly = editor.kind === 'assembly' ? record as FoundationAssembly : null
  const changeFoundation = (mutate: (item: Foundation) => void) => setRecord(current => {
    const next = structuredClone(current) as Foundation; mutate(next); return next
  })
  const changeAssembly = (mutate: (item: FoundationAssembly) => void) => setRecord(current => {
    const next = structuredClone(current) as FoundationAssembly; mutate(next); return next
  })
  const check = (key: string) => (bad: boolean) => setInvalid(current => ({ ...current, [key]: bad }))
  const clearAssemblyValidation = () => setInvalid(previous => Object.fromEntries(Object.entries(previous)
    .filter(([key]) => ['area', 'length', 'height'].includes(key))))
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
  const mapped = foundation && ['basement', 'crawlspace'].includes(type ?? '') ?
    foundationLayoutArea(snapshot, type as 'basement' | 'crawlspace') : null
  const currentArea = foundation ? measuredValue(foundation.area) : null
  const sameCategoryCount = snapshot.draft?.envelope.foundations.filter(item =>
    item.id !== foundation?.id && foundationType(item) === type).length ?? 0
  const remainingArea = sameCategoryCount === 0 ? mapped : null
  const contextFoundation = foundation ?? (editor.kind === 'assembly' ? editor.parent : null)
  const activeApplicable = !!(activeAssembly && contextFoundation &&
    foundationAssemblyApplicable(contextFoundation, activeAssembly))
  const changeClassification = (mutate: (item: Foundation) => void) => {
    changeFoundation(mutate)
    setActiveAssemblyId(null)
    clearAssemblyValidation()
  }
  const areaNote = remainingArea !== null ? <p className="audit-attic-modal-note audit-ff-source" role="status">
    From Home Layout · {formatMeasurement(remainingArea, 'area')} sq ft
    {currentArea !== null && Math.abs(currentArea - remainingArea) > 0.01 &&
      ` · Manual value differs by ${formatMeasurement(Math.abs(currentArea - remainingArea), 'area')} sq ft`}
    {currentArea !== null && <button className="audit-attic-link" type="button" onClick={() =>
      changeFoundation(item => { item.area = { state: 'unanswered' } })}>Use Layout Value</button>}
  </p> : mapped !== null && sameCategoryCount > 0 ?
    <p className="audit-attic-modal-note audit-ff-source">
      Home Layout category total: {formatMeasurement(mapped, 'area')} sq ft. Multiple assessments need manually allocated areas.
    </p> : null
  return <dialog ref={dialog} className="audit-attic-modal audit-ff-modal audit-design-modal" aria-labelledby="audit-ff-foundation-title"
    onCancel={event => { if (saving) event.preventDefault(); else onClose() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-ff-foundation-title" icon="badge"
      title={foundation ? foundationTitle(foundation) : foundationAssemblyTitle(assembly!, editor.kind === 'assembly' ? editor.parent : undefined)}
      subtitle="Foundation conditions and insulation" />
      <button type="button" className="audit-attic-modal-close" disabled={saving}
        aria-label="Close without saving" onClick={onClose}><Icon name="close" /></button></header>
    <div className="audit-attic-modal-body">
      {foundation && <>
        <OptionalField label={`${type === 'basement' ? 'Basement' : type === 'crawlspace' ? 'Crawlspace' : 'Foundation'} area`}
          value={foundation.area} unit="sq_ft" onInvalid={check('area')}
          placeholder={remainingArea !== null ? `${formatMeasurement(remainingArea, 'area')} from Home Layout` : undefined}
          onChange={field => changeFoundation(item => { item.area = field })} />
        {type === 'slab' && areaNote}
        {type !== 'slab' && <>
          <OptionalField label="Foundation wall perimeter" value={foundation.wallLength} unit="ft"
            onInvalid={check('length')} onChange={field => changeFoundation(item => { item.wallLength = field })} />
          {areaNote}
          <OptionalField label="Foundation wall height" value={foundation.wallHeight} unit="ft"
            onInvalid={check('height')} onChange={field => changeFoundation(item => { item.wallHeight = field })} />
          {type === 'basement' && <OptionalField label="Conditioning status" value={foundation.basementConditioning}
            options={catalogs.basementConditioningModes} observations preferSelect
            onChange={field => changeFoundation(item => { item.basementConditioning = field })} />}
          {type === 'crawlspace' && <OptionalField label="Conditioning status" value={foundation.conditioning}
            options={catalogs.conditioning} observations
            onChange={field => changeFoundation(item => { item.conditioning = field })} />
          }
        </>}
        {type === 'basement' && <>
          <OptionalField label="Wall finish / construction" value={foundation.wallCondition} observations
            options={catalogs.basementWallConditions} onChange={field =>
              changeClassification(item => { item.wallCondition = field })} />
          {foundation.conditioning.state !== 'unanswered' && <OptionalField label="Previously recorded conditioning"
            value={foundation.conditioning} options={catalogs.conditioning} observations
            onChange={field => changeFoundation(item => { item.conditioning = field })} />}
        </>}
        {type === 'crawlspace' && <>
          <OptionalField label="Crawlspace insulation configuration" value={foundation.crawlInsulationConfiguration}
            options={catalogs.crawlInsulationConfigurations} observations allowUnknown preferSelect
            onChange={field => changeClassification(item => { item.crawlInsulationConfiguration = field })} />
          <OptionalField label="Crawlspace ventilation / conditioning" value={foundation.crawlCondition}
            options={catalogs.crawlConditions} observations
            onChange={field => changeFoundation(item => { item.crawlCondition = field })} />
        </>}
        <OptionalField label="Foundation notes" value={foundation.notes} multiline
          onChange={field => changeFoundation(item => { item.notes = field })} />
        {type === 'slab' && <OptionalField label="Slab insulation" value={foundation.slabInsulation}
          options={[{ code: 'insulated', label: 'Insulated' }, { code: 'uninsulated', label: 'Uninsulated' }]}
          allowUnknown onChange={field => changeClassification(item => { item.slabInsulation = field })} />}
        <section className="audit-ff-layers" aria-label="Foundation insulation assemblies">
          <h3>Insulation assemblies</h3>
          {foundation.assemblies.some(part => !foundationAssemblyApplicable(foundation, part)) &&
            <p className="audit-ff-legacy-note">Saved insulation observations not applicable to the current selection are retained for review, not counted as active.</p>}
          {foundation.assemblies.map((part, index) => <button key={part.id} type="button"
            className="audit-attic-summary audit-attic-assembly-row"
            aria-pressed={activeAssemblyId === part.id}
            onClick={() => { clearAssemblyValidation(); setActiveAssemblyId(part.id) }}>
            {foundationAssemblyTitle(part, foundation)} {index + 1} · {foundationAssemblyApplicable(foundation, part)
              ? `${part.insulation.length} insulation ${part.insulation.length === 1 ? 'layer' : 'layers'}`
              : 'Saved · not currently applicable'}
          </button>)}
          <div className="audit-ff-add-assemblies">
            {foundationAssemblyActions(foundation).map(action =>
              <button type="button" className="audit-attic-link" key={action.type} onClick={() => {
                const added = newFoundationAssembly(action.type)
                changeFoundation(item => { item.assemblies.push(added) })
                clearAssemblyValidation()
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
                delete next[`${activeAssemblyId}-framing-depth`]
                delete next[`${activeAssemblyId}-framing-spacing`]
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
      {activeAssembly && <>
        {foundation && <h3 className="audit-ff-layers">{foundationAssemblyTitle(activeAssembly, foundation)} details</h3>}
        {!activeApplicable && <p className="audit-ff-legacy-note">
          This saved observation is not applicable to the current foundation selection. Its data is preserved for review.</p>}
        {valueOf(activeAssembly.type) !== 'slab' && <OptionalField key={`${activeAssembly.id}-length`}
          label={valueOf(activeAssembly.type) === 'rim_joist' ? 'Rim-joist linear length' : 'Insulated wall length'}
          value={activeAssembly.linearLength} unit="ft" onInvalid={check(`${activeAssembly.id}-length`)}
          onChange={field => editActiveAssembly(item => { item.linearLength = field })} />}
        <OptionalField key={`${activeAssembly.id}-area`}
          label={valueOf(activeAssembly.type) === 'rim_joist' ? 'Rim-joist area (only if measured)' : 'Insulated area'}
          value={activeAssembly.floorArea} unit="sq_ft" onInvalid={check(`${activeAssembly.id}-area`)}
          onChange={field => editActiveAssembly(item => { item.floorArea = field })} />
        {valueOf(activeAssembly.type) === 'slab' && <OptionalField label="Insulation placement"
          value={activeAssembly.slabInsulationLocation} onChange={field => editActiveAssembly(item => {
            item.slabInsulationLocation = field
          })} />}
        {(valueOf(activeAssembly.type) === 'floor_over' || valueOf(activeAssembly.type) === 'wall' &&
          contextFoundation && foundationType(contextFoundation) === 'basement') &&
          <FramingFields framing={activeAssembly.framing}
            onInvalid={(field, bad) => check(`${activeAssembly.id}-framing-${field}`)(bad)}
            onChange={mutate => editActiveAssembly(item => { mutate(item.framing) })} />}
        <div className="audit-ff-layers">
          {activeAssembly.insulation.length > 1 && <p className="audit-ff-legacy-note">Existing multiple insulation layers are retained separately. Review each layer before changing this assembly.</p>}
          <InsulationLayers layers={activeAssembly.insulation} onInvalid={(key, bad) => check(key)(bad)}
            onChange={layers => editActiveAssembly(item => { item.insulation = layers })} singleConfiguration />
        </div>
        <OptionalField key={`${activeAssembly.id}-notes`}
          label="Insulation notes"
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
