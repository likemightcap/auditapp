import { answered, valueOf } from '../../domain/audit/fields'
import type { AuditJob } from '../../domain/audit/model'
import { catalogs } from '../../domain/options/catalogs'
import { formatMeasurement } from '../fields/measurementFormatting'
import { ChoiceEntry, MeasureEntry, TextEntry } from '../fields/Entries'
import { Icon } from '../Icon'
import { illustration, materialSwatch } from '../illustrations'
import { EntryGroup, MoreDetails, RecordCard } from '../RecordCard'
import { useRecordCards, useRecordEditor } from '../useRecordEditor'
import type { AtticSession, AtticSnapshot } from './AtticSession'
import { areaText, FramingEntry, framingSummary, insulationFacts, insulationMissing, LayerEntry, LayerNotes, newLayer, unanswered, type InsulationLayer } from './InsulationEntry'
import { floorCategories, floorTitle, cantileverOverlap, garageOverlap, measuredValue, newFloor, type Floor } from './floorFoundationModel'
import './floor-foundation.css'

const pictures = { over_garage: 'floor-garage', cantilever: 'floor-cantilever', over_crawlspace: 'floor-crawl', other: 'floor-other' } as const
const list = (job: AuditJob) => job.envelope.floors
const feet = (value: number) => `${formatMeasurement(value, 'area')} ft²`

export function FloorCard({ floor, mapped, open, isNew, session, snapshot, onOpen, onClose }: {
  floor: Floor; mapped: number | null; open: boolean; isNew: boolean; session: AtticSession; snapshot: AtticSnapshot; onOpen: () => void; onClose: () => void
}) {
  const editor = useRecordEditor({ session, snapshot, list, initial: floor, isNew })
  const { record, modify, check } = editor
  const path = `/envelope/floors/${encodeURIComponent(record.id)}`
  const layer = (id: string, mutate: (layer: InsulationLayer) => void) => modify(next => {
    const item = next.insulation.find(entry => entry.id === id)
    if (item) mutate(item)
  })
  const elsewhere = snapshot.draft?.envelope.floors.filter(item => item.id !== record.id && valueOf(item.type) === valueOf(record.type))
    .reduce((sum, item) => sum + (measuredValue(item.area) ?? 0), 0) ?? 0
  const remaining = mapped === null ? null : Math.max(0, mapped - elsewhere)
  const area = measuredValue(record.area)
  return <RecordCard path={path} title={isNew ? `New: ${floorTitle(record)}` : floorTitle(record)} subtitle="Saves as you go" icon="floors"
    picture={materialSwatch(valueOf(record.insulation[0]?.material ?? { state: 'unanswered' }))} open={open} isNew={isNew} changed={editor.changed} blocked={editor.blocked}
    value={areaText(record.area)} facts={[...insulationFacts(record.insulation), framingSummary(record)]}
    missing={[unanswered(record.area) && 'area', ...insulationMissing(record.insulation)]}
    onOpen={onOpen} onDone={() => { editor.finish(); onClose() }} onCancel={() => { if (isNew) { editor.remove(); onClose() } else editor.undo() }}
    onDelete={() => { editor.remove(); onClose() }} deleteNote="Delete this floor assembly?">
    {record.insulation.length > 1 && <p className="audit-entry-note">Existing multiple insulation layers are retained separately and stay editable.</p>}
    {record.insulation.map((item, index) => <LayerEntry key={item.id} layer={item} path={path} check={check} change={mutate => layer(item.id, mutate)}
      title={record.insulation.length > 1 ? `Insulation layer ${index + 1}` : 'Insulation'}
      first={index === 0 && <MeasureEntry label="Floor area" unit="sq_ft" unitLabel="ft²" value={record.area} path={`${path}/area`} onInvalid={check('area')}
        onChange={field => modify(next => { next.area = field })}
        action={remaining !== null && remaining > 0 && area !== remaining && <button type="button" className="audit-entry-use"
          onClick={() => modify(next => { next.area = answered({ kind: 'exact', value: remaining, unit: 'sq_ft' }) })}>Use {feet(remaining)}</button>}
        note={mapped !== null ? `From Home Layout: ${feet(mapped)}${elsewhere > 0 ? `, ${feet(elsewhere)} already assigned` : ''}.${area !== null && Math.abs(area - (remaining ?? 0)) > 0.01 ? ` Your value differs by ${feet(Math.abs(area - (remaining ?? 0)))}.` : ''}` : undefined} />} />)}
    {!record.insulation.length && <>
      <EntryGroup><MeasureEntry label="Floor area" unit="sq_ft" unitLabel="ft²" value={record.area} path={`${path}/area`} onInvalid={check('area')} onChange={field => modify(next => { next.area = field })} /></EntryGroup>
      <button type="button" className="audit-attic-link" onClick={() => { const added = newLayer(); modify(next => { next.insulation.push(structuredClone(added)) }) }}>Add insulation</button></>}
    <FramingEntry id={record.id} framing={record.framing} check={check} change={mutate => modify(next => { mutate(next.framing) })} />
    <MoreDetails label="Assembly type & notes">
      <EntryGroup><ChoiceEntry label="Assembly type" select options={catalogs.floorTypes} value={record.type} onChange={field => modify(next => { next.type = field })} /></EntryGroup>
      <LayerNotes layers={record.insulation} change={layer} />
      <TextEntry label="Assembly notes" multiline value={record.notes} onChange={field => modify(next => { next.notes = field })} />
    </MoreDetails>
  </RecordCard>
}

export function FloorsWorkspace({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const cards = useRecordCards<Floor, string>()
  const floors = snapshot.draft?.envelope.floors ?? []
  const layoutAreas: Record<string, number | null> = { over_garage: garageOverlap(snapshot), cantilever: cantileverOverlap(snapshot) }
  const untyped = floors.filter(item => !floorCategories.some(category => category.code === valueOf(item.type)))
  const stack = (code: string, entries: readonly Floor[], fresh: Floor | null) => <div className="audit-record-stack">
    {[...(fresh ? [fresh] : []), ...entries.filter(item => item.id !== fresh?.id)].map(item => <FloorCard key={item.id} floor={item} mapped={layoutAreas[code] ?? null}
      isNew={item.id === fresh?.id} open={cards.openId === item.id} session={session} snapshot={snapshot} onOpen={() => cards.open(item.id)} onClose={cards.close} />)}</div>
  return <section className="audit-ff-workspace" aria-label="Floors">
    <p className="audit-attic-muted">Floors separating conditioned from unconditioned space or the outdoors.</p>
    <div className="audit-assembly-sections">{floorCategories.map(category => {
      const entries = floors.filter(item => valueOf(item.type) === category.code)
      const mapped = layoutAreas[category.code] ?? null
      const assigned = entries.reduce((sum, item) => sum + (measuredValue(item.area) ?? 0), 0)
      const fresh = cards.fresh?.context === category.code ? cards.fresh.record : null
      return <section key={category.code} className="audit-attic-category" aria-label={category.label}>
        <div className="audit-assembly-heading"><img src={illustration(pictures[category.code])} alt="" />
          <div><strong>{category.label}</strong><small>{entries.length ? `${feet(assigned)} recorded in ${entries.length} ${entries.length === 1 ? 'assembly' : 'assemblies'}` : 'Nothing recorded'}
            {mapped !== null && ` · Home Layout: ${feet(mapped)}`}</small>
            {mapped !== null && entries.length > 0 && Math.abs(assigned - mapped) > 0.01 && <small className="audit-record-missing">
              {assigned > mapped ? `${feet(assigned - mapped)} more than Home Layout; check overlapping assemblies` : `${feet(mapped - assigned)} not yet assigned`}</small>}</div>
          <button type="button" className="audit-attic-add" disabled={fresh !== null} onClick={() => cards.add(newFloor(category.code), category.code)}><Icon name="plus" />Add floor assembly</button></div>
        {stack(category.code, entries, fresh)}
      </section>
    })}
    {untyped.length > 0 && <section className="audit-attic-category" aria-label="Floors without a type"><div className="audit-assembly-heading"><div><strong>Type not entered</strong><small>Open to choose an assembly type</small></div></div>{stack('', untyped, null)}</section>}</div>
  </section>
}
