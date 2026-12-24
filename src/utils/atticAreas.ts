import { inferFloorPresetFromName, isAtticPreset } from '../constants/floors.ts'
import type { FloorData, MapEntity } from '../types.ts'
import { atticPresetFor, isOpenSpace } from './rectanglePresets.ts'

// A rectangle on a regular level that the auditor marked as attic. The explicit marker matters: older
// drawings can carry FLAT, SLOPE or VAULT as plain text on a regular level, and those keep their meaning.
export const isAtticArea = (entity: MapEntity) => entity.type === 'rectangle' && entity.metadata.atticArea === true

// Areas cut out of any room drawn underneath them on the same level.
export const isCutout = (entity: MapEntity) => isOpenSpace(entity) || isAtticArea(entity)

export const isAtticLevel = (floor: FloorData) => isAtticPreset(floor.floorPreset ?? inferFloorPresetFromName(floor.name))

// Everything the attic measurements consider: all of an Attic level, and only marked areas elsewhere.
export const isAtticObject = (floor: FloorData, entity: MapEntity) =>
  entity.type === 'rectangle' && (isAtticLevel(floor) || isAtticArea(entity))

// On an Attic level the unconditioned flag means "leave out of the attic total". Marked areas always carry it.
export const isExcludedAttic = (floor: FloorData, entity: MapEntity) =>
  isAtticLevel(floor) && Boolean(entity.metadata.unconditioned)

export const withoutAtticMarker = (entity: MapEntity): MapEntity =>
  ({ ...entity, metadata: { ...entity.metadata, atticArea: false, unconditioned: false } })

export const ceilingEnds = (entity: MapEntity) => {
  const low = Number(entity.metadata.lowHeightFt ?? 8), high = Number(entity.metadata.highHeightFt ?? 12)
  return { low: Math.min(low, high), high: Math.max(low, high) }
}
// Sloped, cathedral and Cape Cod ceilings that actually rise.
export const hasRaisedCeiling = (entity: MapEntity) => {
  const { low, high } = ceilingEnds(entity)
  return entity.type === 'rectangle' && !isCutout(entity) && atticPresetFor(entity) !== 'FLAT' && high > low
}

export const atticAreaMetadata = (color = 'YELLOW'): MapEntity['metadata'] => ({
  color, atticArea: true, unconditioned: true, ceilingType: 'standard', standardHeightFt: 8, lowHeightFt: 8, highHeightFt: 12,
})
