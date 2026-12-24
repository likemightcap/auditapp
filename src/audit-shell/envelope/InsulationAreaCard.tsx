import { answered, valueOf, type Field } from '../../domain/audit/fields'
import type { AuditJob } from '../../domain/audit/model'
import type { AtticCategory, ObjectReference } from '../../measurements/model'
import { RecordCard, MoreDetails, EntryGroup } from '../RecordCard'
import { ChoiceEntry, MeasureEntry, TextEntry } from '../fields/Entries'
import { formatMeasurement, formatMeasurementDifference } from '../fields/measurementFormatting'
import { materialSwatch } from '../illustrations'
import { useRecordEditor } from '../useRecordEditor'
import type { AtticSession, AtticSnapshot } from './AtticSession'
import { amount, areaText, FramingEntry, framingSummary, insulationFacts, insulationMissing, LayerEntry, LayerNotes, MappedObjects, newLayer, sameObject, unanswered,
  type InsulationLayer } from './InsulationEntry'

type Ceiling = AuditJob['envelope']['ceilings'][number]
const list = (job: AuditJob) => job.envelope.ceilings
const manual = () => ({ source: 'manual' as const, recordedAt: new Date().toISOString(), reference: null })
const subtypes = [{ code: 'flat', label: 'Flat' }, { code: 'vertical', label: 'Vertical' }] as const

export function InsulationAreaCard({ ceiling, category, title, open, isNew = false, session, snapshot, mappedArea, remaining, onOpen, onClose }: {
  ceiling: Ceiling; category: AtticCategory; title: string; open: boolean; isNew?: boolean; session: AtticSession; snapshot: AtticSnapshot
  mappedArea: (category: AtticCategory, objects: ObjectReference[]) => number | null
  remaining: number | null; onOpen: () => void; onClose: () => void
}) {
  const editor = useRecordEditor({ session, snapshot, list, initial: ceiling, isNew })
  const { record, modify, check } = editor
  const path = `/envelope/ceilings/${encodeURIComponent(record.id)}`
  const attics = snapshot.draft?.envelope.attics ?? []
  const link = snapshot.preferences.assemblyLinks.find(item => item.ceilingId === record.id)
  const chosen = link?.objects ?? []
  const mapped = chosen.length ? mappedArea(category, chosen) : null
  const candidates = category === 'KNEE WALL' ? snapshot.map?.kneeWall.objects.map(item => ({ reference: item.reference, geometry: item.geometry, subtype: item.subtype })) ?? []
    : snapshot.map?.attic.objects.filter(item => item.classification === category).map(item => ({ reference: item.reference, geometry: item.geometry, subtype: null })) ?? []
  const floorName = (reference: ObjectReference) => snapshot.layout?.project.floors.find(floor => floor.id === reference.floorId)?.name.toLowerCase().replace(/^./, letter => letter.toUpperCase())
  const layer = (id: string, mutate: (layer: InsulationLayer) => void) => modify(next => {
    const item = next.insulation.find(entry => entry.id === id)
    if (item) mutate(item)
  })
  const selectObjects = (objects: ObjectReference[]) => modify((next, settings) => {
    settings.assemblyLinks = settings.assemblyLinks.filter(item => item.ceilingId !== record.id)
    if (!objects.length || !snapshot.map) return
    settings.assemblyLinks.push({ ceilingId: record.id, category, layoutId: snapshot.map.source.layoutId, layoutRevision: snapshot.map.source.layoutRevision, objects })
    const total = mappedArea(category, objects)
    if (total !== null) next.area = answered({ kind: 'exact', value: total, unit: 'sq_ft' }, manual())
  })
  const area = amount(record.area)
  const difference = area !== null && mapped !== null ? formatMeasurementDifference(Math.abs(area - mapped), 'area') : null
  const offer = area === null && remaining !== null && remaining > 0 ? remaining : null
  const done = () => { editor.finish(); onClose() }
  return <RecordCard path={path} title={title} subtitle="Saves as you go" open={open} isNew={isNew} changed={editor.changed} blocked={editor.blocked}
    picture={materialSwatch(valueOf(record.insulation[0]?.material ?? { state: 'unanswered' }))} icon="attic"
    value={areaText(record.area)} facts={[...insulationFacts(record.insulation), framingSummary(record)]}
    missing={[...insulationMissing(record.insulation), unanswered(record.area) && 'area']}
    onOpen={onOpen} onDone={done} onCancel={() => { if (isNew) { editor.remove(); onClose() } else editor.undo() }}
    onDelete={() => { editor.remove(); onClose() }} deleteNote="Delete this area and its mapped links?">
    {category === 'KNEE WALL' && <EntryGroup><ChoiceEntry label="Knee wall surface" options={subtypes} value={record.kneeWallSubtype as Field<'flat' | 'vertical'>}
      onChange={field => modify(next => { next.kneeWallSubtype = field })} /></EntryGroup>}
    {record.insulation.length > 1 && <p className="audit-entry-note">This area was saved with {record.insulation.length} layers. All stay editable; use a separate area for different conditions.</p>}
    {record.insulation.map((item, index) => <LayerEntry key={item.id} layer={item} path={path} check={check} change={mutate => layer(item.id, mutate)}
      title={record.insulation.length > 1 ? `Insulation layer ${index + 1}` : 'Insulation'}
      first={index === 0 && <MeasureEntry label="Area" unit="sq_ft" unitLabel="ft²" value={record.area} path={`${path}/area`} onInvalid={check('area')}
        onChange={field => modify(next => { next.area = field })}
        action={offer !== null && <button type="button" className="audit-entry-use" onClick={() => modify(next => { next.area = answered({ kind: 'exact', value: offer, unit: 'sq_ft' }, manual()) })}>
          Use {formatMeasurement(offer, 'area')} ft²</button>}
        note={mapped !== null ? `From Home Layout: ${formatMeasurement(mapped, 'area')} ft².${difference ? ` Your value differs by ${difference} ft².` : ''}`
          : chosen.length ? 'The mapped shape needs review. Enter the area by hand.' : offer !== null ? 'Unassigned area remaining in this category.' : undefined} />} />)}
    {!record.insulation.length && <button type="button" className="audit-attic-link" onClick={() => { const added = newLayer(); modify(next => { next.insulation.push(structuredClone(added)) }) }}>Add insulation</button>}
    <FramingEntry id={record.id} framing={record.framing} check={check} change={mutate => modify(next => { mutate(next.framing) })} />
    <MoreDetails label={candidates.length ? 'Mapped areas & notes' : 'Notes'} open={chosen.length > 0 && isNew}>
      <MappedObjects legend="Areas in Home Layout" hint="Selecting areas fills in their measured total." selected={chosen} onChange={selectObjects}
        used={reference => snapshot.preferences.assemblyLinks.some(item => item.ceilingId !== record.id && item.objects.some(ref => sameObject(ref, reference)))}
        items={candidates.map((item, index) => {
          const size = mappedArea(category, [item.reference])
          return { reference: item.reference, name: `${item.geometry.label.trim() || `${category} area ${index + 1}`}${item.subtype && item.subtype !== 'UNCLASSIFIED' ? ` (${item.subtype.toLowerCase()})` : ''}`,
            detail: [floorName(item.reference), size === null ? 'Area needs review' : `${formatMeasurement(size, 'area')} ft²`].filter(Boolean).join(' · ') }
        })} />
      {attics.length > 1 && <EntryGroup><ChoiceEntry label="Attic" select observations={false} value={record.atticId} options={attics.map((attic, index) => ({ code: attic.id, label: valueOf(attic.name) || `Attic ${index + 1}` }))}
        onChange={field => modify(next => { next.atticId = field })} /></EntryGroup>}
      <LayerNotes layers={record.insulation} change={layer} />
      <TextEntry label="Area notes" multiline value={record.notes} onChange={field => modify(next => { next.notes = field })} />
    </MoreDetails>
  </RecordCard>
}

type Entrance = AuditJob['envelope']['entrances'][number]
export type { Entrance }
