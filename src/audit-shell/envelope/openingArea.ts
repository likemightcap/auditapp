import type { ObjectReference } from '../../measurements/model'
import type { AtticSnapshot } from './AtticSession'

export type OpeningKind = 'windows' | 'skylights' | 'doors'
export const openingMapKinds = { windows: 'window', skylights: 'skylight', doors: 'door' } as const

export function measuredOpeningArea(snapshot: Pick<AtticSnapshot, 'layout' | 'map'>,
  kind: OpeningKind, selection: ObjectReference[]) {
  if (!selection.length || !snapshot.layout || !snapshot.map ||
    snapshot.layout.id !== snapshot.map.source.layoutId ||
    snapshot.layout.revision !== snapshot.map.source.layoutRevision || kind === 'skylights') return null
  const openings = snapshot.map.mapReport.openingsBySide.flatMap(side => side.openings)
  let total = 0
  for (const ref of selection) {
    const opening = openings.find(item => item.floorId === ref.floorId &&
      item.id === ref.objectId && item.kind === openingMapKinds[kind])
    if (!opening || !Number.isFinite(opening.areaFt2) || opening.areaFt2 <= 0) return null
    total += opening.areaFt2
  }
  return total
}
