import type { MeasurementSettingsInput, EnvelopeLinkKind } from '../../measurements/model'
import { formatMeasurement } from '../fields/measurementFormatting'
import type { AtticSnapshot } from './AtticSession'
import { MappedObjects, sameObject } from './InsulationEntry'

/** Links one Envelope record to the walls or openings it describes in Home Layout. */
export function EnvelopeMapLinks({ kind, recordId, snapshot, modify, hint }: {
  kind: EnvelopeLinkKind; recordId: string; snapshot: AtticSnapshot; hint?: string
  modify: (mutate: (settings: MeasurementSettingsInput) => void) => void
}) {
  const { layout, preferences } = snapshot
  const items = layout?.project.floors.flatMap(floor => kind === 'wall'
    ? floor.wallSegments.map(segment => ({ reference: { floorId: floor.id, objectId: segment.id }, name: `Wall · ${floor.name}`, detail: 'Length only' }))
    : floor.entities.filter(entity => entity.type === kind).map(entity => ({ reference: { floorId: floor.id, objectId: entity.id },
      name: entity.label.trim() || `${kind[0].toUpperCase()}${kind.slice(1)} · ${floor.name}`,
      detail: `${formatMeasurement(entity.width, 'length')} × ${formatMeasurement(entity.height, 'length')} ft` }))) ?? []
  const selected = preferences.envelopeLinks.find(link => link.kind === kind && link.recordId === recordId)?.objects ?? []
  return <MappedObjects legend={`Home Layout ${kind === 'wall' ? 'walls' : `${kind}s`}`} hint={hint} items={items} selected={selected}
    used={reference => preferences.envelopeLinks.some(link => link.recordId !== recordId && link.kind === kind && link.objects.some(item => sameObject(item, reference)))}
    onChange={objects => modify(settings => {
      settings.envelopeLinks = settings.envelopeLinks.filter(link => !(link.kind === kind && link.recordId === recordId))
      if (objects.length && layout) settings.envelopeLinks.push({ recordId, kind, layoutId: layout.id, layoutRevision: layout.revision, objects })
    })} />
}
