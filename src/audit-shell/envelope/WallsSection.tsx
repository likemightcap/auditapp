import { valueOf } from '../../domain/audit/fields'
import { wallSchema, type AuditJob } from '../../domain/audit/model'
import { identifier } from '../../domain/audit/schema'
import { catalogs } from '../../domain/options/catalogs'
import { formatMeasurement } from '../fields/measurementFormatting'
import { ChoiceEntry, MeasureEntry, TextEntry } from '../fields/Entries'
import { Icon } from '../Icon'
import { illustration, materialSwatch } from '../illustrations'
import { EntryGroup, MoreDetails, RecordCard } from '../RecordCard'
import { useRecordCards, useRecordEditor } from '../useRecordEditor'
import type { AtticSession, AtticSnapshot } from './AtticSession'
import { fieldArea, fieldText } from './envelopeFieldModel'
import { amount, areaText, FramingEntry, insulationFacts, insulationMissing, LayerEntry, LayerNotes, newLayer, unanswered, type InsulationLayer } from './InsulationEntry'
import { EnvelopeMapLinks } from './EnvelopeMapLinks'

type Wall = AuditJob['envelope']['walls'][number]
type Layer = 'insulation' | 'continuousInsulation'
const list = (job: AuditJob) => job.envelope.walls
const solid = (wall: Wall) => ['masonry', 'concrete'].includes(valueOf(wall.construction) ?? '')

function WallCard({ wall, open, isNew, session, snapshot, onOpen, onClose }: {
  wall: Wall; open: boolean; isNew: boolean; session: AtticSession; snapshot: AtticSnapshot; onOpen: () => void; onClose: () => void
}) {
  const editor = useRecordEditor({ session, snapshot, list, initial: wall, isNew })
  const { record, modify, check } = editor
  const path = `/envelope/walls/${encodeURIComponent(record.id)}`
  const layer = (key: Layer, id: string, mutate: (layer: InsulationLayer) => void) => modify(next => {
    const item = next[key].find(entry => entry.id === id)
    if (item) mutate(item)
  })
  const total = fieldArea(record.area)
  const assigned = record.insulation.map(item => {
    const coverage = valueOf(item.coveragePercent)
    return coverage !== undefined && total !== null ? total * coverage / 100 : null
  })
  const sum = assigned.reduce<number>((value, area) => value + (area ?? 0), 0)
  const spacing = amount(record.framing.spacing)
  const linked = snapshot.preferences.envelopeLinks.some(link => link.kind === 'wall' && link.recordId === record.id)
  const [continuous] = record.continuousInsulation
  return <RecordCard path={path} title={valueOf(record.system) ? `${fieldText(record.system, catalogs.wallSystems)} wall` : isNew ? 'New wall system' : 'Wall system'} subtitle="Saves as you go"
    icon="wall" picture={materialSwatch(valueOf(record.insulation[0]?.material ?? { state: 'unanswered' }))} source={linked && 'Home Layout'}
    open={open} isNew={isNew} changed={editor.changed} blocked={editor.blocked} value={areaText(record.area)}
    facts={[valueOf(record.construction) && fieldText(record.construction, catalogs.wallConstruction), spacing !== null && `${formatMeasurement(spacing, 'length')}″ o.c.`,
      ...insulationFacts(record.insulation), continuous && 'Continuous insulation']}
    missing={[unanswered(record.system) && 'wall type', unanswered(record.construction) && 'construction', ...(solid(record) ? [] : insulationMissing(record.insulation)), unanswered(record.area) && 'area']}
    onOpen={onOpen} onDone={() => { editor.finish(); onClose() }} onCancel={() => { if (isNew) { editor.remove(); onClose() } else editor.undo() }}
    onDelete={() => { editor.remove(); onClose() }} deleteNote="Delete this wall system?">
    <EntryGroup title="Wall">
      <ChoiceEntry label="Wall type" options={catalogs.wallSystems} value={record.system} onChange={field => modify(next => { next.system = field })} />
      <ChoiceEntry label="Construction" options={catalogs.wallConstruction} value={record.construction} onChange={field => modify(next => { next.construction = field })} />
      <ChoiceEntry label="Exterior finish" select options={catalogs.sidingTypes} value={record.siding} onChange={field => modify(next => { next.siding = field })} />
      <MeasureEntry label="Wall area" unit="sq_ft" unitLabel="ft²" value={record.area} path={`${path}/area`} onInvalid={check('area')} onChange={field => modify(next => { next.area = field })} />
    </EntryGroup>
    {(['insulation', 'continuousInsulation'] as const).map(key => <section key={key} aria-label={key === 'insulation' ? 'Cavity insulation' : 'Continuous insulation'}>
      {record[key].length > 1 && <p className="audit-entry-note">This wall was saved with {record[key].length} configurations. All stay editable; use a separate wall system for different conditions.</p>}
      {record[key].map((item, index) => <LayerEntry key={item.id} layer={item} path={path} check={check} coverage change={mutate => layer(key, item.id, mutate)}
        title={`${key === 'insulation' ? 'Cavity insulation' : 'Continuous insulation'}${record[key].length > 1 ? ` ${index + 1}` : ''}`} />)}
      {record[key].length === 0 ? <button type="button" className="audit-attic-link" onClick={() => { const added = newLayer(); modify(next => { next[key].push(structuredClone(added)) }) }}>
        + Add {key === 'insulation' ? 'cavity' : 'continuous'} insulation</button> : key === 'continuousInsulation' && record[key].length === 1 &&
        <button type="button" className="audit-attic-link" onClick={() => modify(next => { next[key] = [] })}>Remove continuous insulation</button>}
    </section>)}
    {total !== null && assigned.length > 0 && !assigned.some(area => area === null) && <p className="audit-entry-note" role="status">
      {formatMeasurement(sum, 'area')} of {formatMeasurement(total, 'area')} ft² has cavity insulation{sum - total > 1e-8 ? '. Coverage exceeds the wall area; review the entries' : sum < total ? ` · ${formatMeasurement(total - sum, 'area')} ft² remaining` : ''}.</p>}
    <FramingEntry id={record.id} framing={record.framing} sized={record.framing.nominalSize.state !== 'unanswered' || record.framing.depth.state !== 'unanswered'} check={check} change={mutate => modify(next => { mutate(next.framing) })} />
    <MoreDetails label={snapshot.layout?.project.floors.some(floor => floor.wallSegments.length) ? 'Mapped walls & notes' : 'Notes'}>
      <EnvelopeMapLinks kind="wall" recordId={record.id} snapshot={snapshot} modify={mutate => modify((_, settings) => mutate(settings))}
        hint="Mapped length does not establish wall area or opening deductions." />
      <LayerNotes layers={[...record.insulation, ...record.continuousInsulation]} change={(id, mutate) => modify(next => {
        const item = [...next.insulation, ...next.continuousInsulation].find(entry => entry.id === id)
        if (item) mutate(item)
      })} />
      <TextEntry label="Wall notes" multiline value={record.notes} onChange={field => modify(next => { next.notes = field })} />
    </MoreDetails>
  </RecordCard>
}

export function WallsSection({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const cards = useRecordCards<Wall>()
  const walls = snapshot.draft?.envelope.walls ?? []
  const fresh = cards.fresh?.record
  return <>
    <div className="audit-assembly-intro"><img src={illustration('wall-frame')} alt="" />
      <div><h3>Wall systems</h3><p>Record each construction or insulation assembly separately.</p>
        <button type="button" className="audit-button" disabled={fresh !== undefined} onClick={() => {
          const wall = wallSchema.create(); wall.id = identifier.create()
          wall.insulation.push(newLayer())
          cards.add(wall, undefined)
        }}><Icon name="plus" />Add wall system</button></div></div>
    <div className="audit-record-stack">{[...(fresh ? [fresh] : []), ...walls.filter(wall => wall.id !== fresh?.id)].map(wall =>
      <WallCard key={wall.id} wall={wall} isNew={wall.id === fresh?.id} open={cards.openId === wall.id} session={session} snapshot={snapshot}
        onOpen={() => cards.open(wall.id)} onClose={cards.close} />)}</div>
  </>
}
