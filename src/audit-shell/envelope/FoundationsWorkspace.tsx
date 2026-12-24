import { useState } from 'react'
import { valueOf, type Field } from '../../domain/audit/fields'
import type { AuditJob } from '../../domain/audit/model'
import { catalogs } from '../../domain/options/catalogs'
import { formatMeasurement } from '../fields/measurementFormatting'
import { ChoiceEntry, MeasureEntry, TextEntry } from '../fields/Entries'
import { Icon } from '../Icon'
import { illustration } from '../illustrations'
import { EntryGroup, MoreDetails, RecordCard } from '../RecordCard'
import { useRecordCards, useRecordEditor } from '../useRecordEditor'
import type { AtticSession, AtticSnapshot } from './AtticSession'
import { amount, areaText, FramingEntry, insulationFacts, LayerEntry, LayerNotes, newLayer, unanswered, type InsulationLayer } from './InsulationEntry'
import { detectedFoundation, foundationAssemblyActions, foundationAssemblyApplicable, foundationAssemblyTitle, foundationCategories, foundationLayoutArea, foundationTitle,
  measuredValue, newFoundation, newFoundationAssembly, type Foundation, type FoundationAssembly } from './floorFoundationModel'
import './floor-foundation.css'

type Category = (typeof foundationCategories)[number]['code']
const pictures = { basement: 'found-basement', crawlspace: 'found-crawl', slab: 'found-slab' } as const
const list = (job: AuditJob) => job.envelope.foundations
const feet = (value: number) => `${formatMeasurement(value, 'area')} ft²`
const slabChoices = [{ code: 'insulated', label: 'Insulated' }, { code: 'uninsulated', label: 'Uninsulated' }] as const

function AssemblyFields({ assembly, foundation, path, change, remove, check }: {
  assembly: FoundationAssembly; foundation: Foundation; path: string; change: (mutate: (item: FoundationAssembly) => void) => void; remove: () => void
  check: (key: string) => (invalid: boolean) => void
}) {
  const type = valueOf(assembly.type), base = `${path}/assemblies/${encodeURIComponent(assembly.id)}`
  const layer = (id: string, mutate: (layer: InsulationLayer) => void) => change(item => {
    const found = item.insulation.find(entry => entry.id === id)
    if (found) mutate(found)
  })
  const active = foundationAssemblyApplicable(foundation, assembly)
  return <section className="audit-foundation-assembly" aria-label={foundationAssemblyTitle(assembly, foundation)} data-review-inactive={!active || undefined}>
    <header><h4>{foundationAssemblyTitle(assembly, foundation)}</h4><button type="button" className="audit-attic-link" onClick={remove}>Remove</button></header>
    {!active && <p className="audit-entry-note">Saved · not currently applicable to the choices above. Kept for review and not counted as active.</p>}
    {assembly.insulation.length > 1 && <p className="audit-entry-note">Existing multiple insulation layers are retained separately and stay editable.</p>}
    {assembly.insulation.map((item, index) => <LayerEntry key={item.id} layer={item} path={base} check={check} change={mutate => layer(item.id, mutate)}
      title={assembly.insulation.length > 1 ? `Insulation layer ${index + 1}` : 'Insulation'}
      first={index === 0 && <>
        {type !== 'slab' && <MeasureEntry label={type === 'rim_joist' ? 'Rim joist length' : 'Insulated wall length'} unit="ft" value={assembly.linearLength}
          onInvalid={check(`${assembly.id}-length`)} onChange={field => change(next => { next.linearLength = field })} />}
        <MeasureEntry label={type === 'rim_joist' ? 'Rim joist area, if measured' : 'Insulated area'} unit="sq_ft" unitLabel="ft²" value={assembly.floorArea}
          onInvalid={check(`${assembly.id}-area`)} onChange={field => change(next => { next.floorArea = field })} />
        {type === 'slab' && <TextEntry label="Insulation placement" value={assembly.slabInsulationLocation} onChange={field => change(next => { next.slabInsulationLocation = field })} />}</>} />)}
    {!assembly.insulation.length && <button type="button" className="audit-attic-link" onClick={() => { const added = newLayer(); change(next => { next.insulation.push(structuredClone(added)) }) }}>Add insulation</button>}
    {(type === 'floor_over' || type === 'wall' && valueOf(foundation.type) === 'basement') &&
      <FramingEntry id={assembly.id} framing={assembly.framing} check={check} change={mutate => change(next => { mutate(next.framing) })} />}
    <MoreDetails label="Insulation notes"><LayerNotes layers={assembly.insulation} change={layer} />
      <TextEntry label="Assembly notes" multiline value={assembly.notes} onChange={field => change(next => { next.notes = field })} /></MoreDetails>
  </section>
}

export function FoundationCard({ foundation, open, isNew, session, snapshot, onOpen, onClose }: {
  foundation: Foundation; open: boolean; isNew: boolean; session: AtticSession; snapshot: AtticSnapshot; onOpen: () => void; onClose: () => void
}) {
  const editor = useRecordEditor({ session, snapshot, list, initial: foundation, isNew, keepUntouched: true })
  const { record, modify, check } = editor
  const type = valueOf(record.type) as Category | undefined
  const path = `/envelope/foundations/${encodeURIComponent(record.id)}`
  const alone = !snapshot.draft?.envelope.foundations.some(item => item.id !== record.id && valueOf(item.type) === type)
  const detected = type && type in pictures ? foundationLayoutArea(snapshot, type) : null
  const area = measuredValue(record.area)
  const active = record.assemblies.filter(part => foundationAssemblyApplicable(record, part))
  const perimeter = amount(record.wallLength), height = amount(record.wallHeight)
  const name = foundationCategories.find(item => item.code === type)?.label ?? 'Foundation'
  const assembly = (id: string, mutate: (item: FoundationAssembly) => void) => modify(next => {
    const found = next.assemblies.find(item => item.id === id)
    if (found) mutate(found)
  })
  const text = (options: readonly { code: string; label: string }[], field: Field<string>) => options.find(item => item.code === valueOf(field))?.label
  return <RecordCard path={path} title={isNew ? `New: ${foundationTitle(record)}` : foundationTitle(record)} subtitle="Saves as you go" icon="foundation" picture={type && type in pictures ? illustration(pictures[type]) : null}
    open={open} isNew={isNew} changed={editor.changed} blocked={editor.blocked}
    value={areaText(record.area) ?? (detected !== null && alone ? feet(detected) : null)}
    source={area === null && detected !== null && alone && 'Home Layout area'}
    facts={[perimeter !== null && `${formatMeasurement(perimeter, 'length')} ft perimeter`, height !== null && `${formatMeasurement(height, 'length')} ft high`,
      type === 'basement' && text(catalogs.basementWallConditions, record.wallCondition), type === 'crawlspace' && text(catalogs.crawlConditions, record.crawlCondition),
      type === 'slab' && text(slabChoices, record.slabInsulation), ...active.map(part => `${foundationAssemblyTitle(part, record).replace(' Insulation', '')}: ${insulationFacts(part.insulation).filter(Boolean).join(', ') || 'details not entered'}`),
      record.assemblies.length > active.length && `${record.assemblies.length - active.length} saved, not applicable`]}
    missing={[unanswered(record.area) && !(detected !== null && alone) && 'area', type !== 'slab' && unanswered(record.wallLength) && 'wall perimeter', type !== 'slab' && unanswered(record.wallHeight) && 'wall height',
      type === 'basement' && unanswered(record.wallCondition) && 'wall finish', type === 'crawlspace' && unanswered(record.crawlInsulationConfiguration) && 'insulation location', type === 'slab' && unanswered(record.slabInsulation) && 'slab insulation']}
    onOpen={onOpen} onDone={() => { editor.finish(); onClose() }} onCancel={() => { if (isNew) { editor.remove(); onClose() } else editor.undo() }}
    onDelete={() => { editor.remove(); onClose() }} deleteNote="Delete this foundation and its insulation records?">
    <EntryGroup title={type === 'slab' ? 'Slab' : `${name} walls and area`}>
      <MeasureEntry label={`${name} area`} unit="sq_ft" unitLabel="ft²" value={record.area} path={`${path}/area`} onInvalid={check('area')} onChange={field => modify(next => { next.area = field })}
        placeholder={detected !== null && alone ? `${formatMeasurement(detected, 'area')} from Home Layout` : undefined}
        action={detected !== null && alone && area !== null && <button type="button" className="audit-entry-use" onClick={() => modify(next => { next.area = { state: 'unanswered' } })}>Use Layout Value</button>}
        note={detected === null ? undefined : !alone ? `Home Layout total for this type: ${feet(detected)}. Divide it between these records.` :
          `From Home Layout: ${feet(detected)}.${area !== null && Math.abs(area - detected) > 0.01 ? ` Your value differs by ${feet(Math.abs(area - detected))}.` : ''}`} />
      {type !== 'slab' && <>
        <MeasureEntry label="Wall perimeter" unit="ft" value={record.wallLength} path={`${path}/wallLength`} onInvalid={check('length')} onChange={field => modify(next => { next.wallLength = field })} />
        <MeasureEntry label="Wall height" unit="ft" presets={[3, 4, 7, 8, 9]} value={record.wallHeight} path={`${path}/wallHeight`} onInvalid={check('height')} onChange={field => modify(next => { next.wallHeight = field })} /></>}
      {type === 'slab' && <ChoiceEntry label="Slab insulation" options={slabChoices} value={record.slabInsulation as Field<'insulated' | 'uninsulated'>} onChange={field => modify(next => { next.slabInsulation = field })} />}
    </EntryGroup>
    {type === 'basement' && <EntryGroup title="Conditions">
      <ChoiceEntry label="Conditioning status" select options={catalogs.basementConditioningModes} value={record.basementConditioning} onChange={field => modify(next => { next.basementConditioning = field })} />
      <ChoiceEntry label="Wall finish / construction" select options={catalogs.basementWallConditions} value={record.wallCondition} onChange={field => modify(next => { next.wallCondition = field })} />
      {record.conditioning.state !== 'unanswered' && <ChoiceEntry label="Previously recorded conditioning" select options={catalogs.conditioning} value={record.conditioning} onChange={field => modify(next => { next.conditioning = field })} />}
    </EntryGroup>}
    {type === 'crawlspace' && <EntryGroup title="Conditions">
      <ChoiceEntry label="Conditioning status" options={catalogs.conditioning} value={record.conditioning} onChange={field => modify(next => { next.conditioning = field })} />
      <ChoiceEntry label="Crawlspace ventilation / conditioning" select options={catalogs.crawlConditions} value={record.crawlCondition} onChange={field => modify(next => { next.crawlCondition = field })} />
      <ChoiceEntry label="Insulation location" select options={catalogs.crawlInsulationConfigurations} value={record.crawlInsulationConfiguration} onChange={field => modify(next => { next.crawlInsulationConfiguration = field })} />
    </EntryGroup>}
    {record.assemblies.map(part => <AssemblyFields key={part.id} assembly={part} foundation={record} path={path} check={check} change={mutate => assembly(part.id, mutate)}
      remove={() => modify(next => { next.assemblies = next.assemblies.filter(item => item.id !== part.id) })} />)}
    <div className="audit-ff-add-assemblies">{foundationAssemblyActions(record).map(action => <button type="button" className="audit-attic-add" key={action.type}
      onClick={() => { const added = newFoundationAssembly(action.type); modify(next => { next.assemblies.push(structuredClone(added)) }) }}><Icon name="plus" />Add {action.label.toLowerCase()} insulation</button>)}</div>
    <MoreDetails label="Foundation notes"><TextEntry label="Foundation notes" multiline value={record.notes} onChange={field => modify(next => { next.notes = field })} /></MoreDetails>
  </RecordCard>
}

export function FoundationsWorkspace({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const cards = useRecordCards<Foundation, Category>()
  const [associationError, setAssociationError] = useState<string | null>(null)
  const foundations = snapshot.draft?.envelope.foundations ?? []
  const base = foundations.filter(item => ['basement', 'crawlspace'].includes(valueOf(item.type) ?? ''))
  const unassigned = foundations.filter(item => !foundationCategories.some(category => category.code === valueOf(item.type)))
  const associate = async (parentId: string, assemblyId: string, destinationId: string) => {
    setAssociationError(null)
    try {
      await session.saveModal(job => {
        const source = job.envelope.foundations.find(item => item.id === parentId)
        const destination = job.envelope.foundations.find(item => item.id === destinationId)
        if (!source || !destination || !['basement', 'crawlspace'].includes(valueOf(destination.type) ?? ''))
          throw new Error('The foundation changed. Review the latest audit before associating the rim joist.')
        const index = source.assemblies.findIndex(item => item.id === assemblyId)
        if (index < 0 || valueOf(source.assemblies[index].type) !== 'rim_joist' || destination.assemblies.some(item => item.id === assemblyId))
          throw new Error('The rim joist changed. Review the latest audit before associating it.')
        destination.assemblies.push(source.assemblies.splice(index, 1)[0])
        if (source.type.state === 'unanswered' && source.assemblies.length === 0)
          job.envelope.foundations.splice(job.envelope.foundations.indexOf(source), 1)
      })
    } catch (cause) {
      setAssociationError(cause instanceof Error ? cause.message : 'Association failed. The rim joist remains unassigned.')
    }
  }
  const card = (item: Foundation, isNew = false) => <FoundationCard key={item.id} foundation={item} isNew={isNew} open={cards.openId === item.id} session={session} snapshot={snapshot}
    onOpen={() => cards.open(item.id)} onClose={cards.close} />
  return <section className="audit-ff-workspace" aria-label="Foundations">
    <p className="audit-attic-muted">Walls, conditions and insulation for each foundation. How the home divides between types is set in Building.</p>
    <div className="audit-assembly-sections">{foundationCategories.map(category => {
      const group = foundations.filter(item => valueOf(item.type) === category.code)
      const detected = detectedFoundation(snapshot, category.code)
      const fresh = cards.fresh?.context === category.code ? cards.fresh.record : null
      return <section className="audit-attic-category" key={category.code} aria-label={category.label}>
        <div className="audit-assembly-heading"><img src={illustration(pictures[category.code])} alt="" />
          <div><strong>{category.label}</strong><small>{group.length ? `${group.length} assessed` : detected ? 'In Home Layout · not assessed yet' : 'Not recorded'}</small></div>
          <button type="button" className="audit-attic-add" disabled={fresh !== null} onClick={() => cards.add(newFoundation(category.code), category.code)}><Icon name="plus" />
            {detected && !group.length ? 'Assess' : 'Add'} {category.label.toLowerCase()}</button></div>
        {detected && <p className="audit-record-detected"><Icon name="layout" /><b>{feet(detected.area)} of {category.label.toLowerCase()}</b> from Home Layout.
          {!detected.clear ? ` ${detected.note}` : !group.length ? ' Wall height, perimeter, finish and insulation still need an assessment.' : ''}</p>}
        <div className="audit-record-stack">{fresh && card(fresh, true)}{group.filter(item => item.id !== fresh?.id).map(item => card(item))}</div>
      </section>
    })}</div>
    {unassigned.length > 0 && <section className="audit-attic-category audit-ff-legacy" aria-label="Unassigned foundation records">
      <div className="audit-attic-category-header"><strong>Unassigned foundation records</strong><small>{unassigned.length} saved</small></div>
      <p className="audit-ff-legacy-note">Previously saved observations remain available. Assign rim joists only after identifying their foundation.</p>
      <div className="audit-record-stack">{unassigned.map(parent => <div key={parent.id}>{card(parent)}
        {parent.assemblies.filter(part => valueOf(part.type) === 'rim_joist' && base.length > 0).map(part => <label key={part.id} className="audit-attic-association">Associate with foundation
          <select value="" onChange={event => { if (event.target.value) void associate(parent.id, part.id, event.target.value) }}>
            <option value="">Choose foundation...</option>
            {base.map((item, index) => <option key={item.id} value={item.id}>{foundationTitle(item)} {index + 1}</option>)}
          </select></label>)}</div>)}</div>
      {associationError && <p role="alert">{associationError}</p>}
    </section>}
  </section>
}
