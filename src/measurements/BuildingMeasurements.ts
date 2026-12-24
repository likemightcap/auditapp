import type { FloorData, MapEntity, Project } from '../types'
import { withoutAtticMarker } from '../utils/atticAreas.ts'
import { calculateProjectDetailsReport, calculateProjectMetrics, conditionedRectangleCells } from '../utils/calculations.ts'
import type { MapMeasurement, ObjectReference } from './model.ts'

export const buildingCalculationMethod = 'home-layout-conditioned-cells-building-v1'
export const foundationKeys = ['basement', 'crawlspace', 'slab', 'frame_floor', 'other'] as const
export type FoundationKey = typeof foundationKeys[number]
export type BuildingMeasurementKey = 'averageWallHeight' | 'houseLength' | 'houseWidth' | 'floorsAboveGrade' | 'includesBasement' |
  'orientation' | 'garageArea' | 'floorAboveGarageArea' | 'cantileverArea' | `foundation.${FoundationKey}`
export interface BuildingDerivedValue {
  value: number | boolean | string | null
  unit: 'ft' | 'sq_ft' | 'percent' | 'direction' | 'boolean' | 'floors'
  status: 'valid' | 'suggested' | 'review_required' | 'unanswered'
  note: string
  objects: ObjectReference[]
}
export interface BuildingMeasurements {
  calculationMethod: typeof buildingCalculationMethod
  values: Record<BuildingMeasurementKey, BuildingDerivedValue>
  floors: Array<{ floorId: string; preset: FloorData['floorPreset']; area: number;
    width: number | null; length: number | null; perimeter: number; status: BuildingDerivedValue['status'];
    geometry: MapEntity[] }>
  garageRelationships: Array<{ garageFloorId: string; upperFloorId: string | null; area: number | null;
    status: 'valid' | 'review_required'; objects: ObjectReference[] }>
  // `completeCoverage` means every mapped foundation area has one clear type. Conditioned floor beyond the mapped
  // foundation (bays, overhangs) is `unsupportedArea`: a cantilever, never part of the distribution.
  foundation: { footprintArea: number; classifiedArea: number; conflictingArea: number; unclassifiedArea: number; unsupportedArea: number;
    areas: Record<FoundationKey, number>; completeCoverage: boolean }
}
const union = (...sets: Set<string>[]) => new Set(sets.flatMap(set => [...set]))
const intersection = (a: Set<string>, b: Set<string>) => new Set([...a].filter(key => b.has(key)))
const refs = (floor: FloorData, entities: MapEntity[]): ObjectReference[] =>
  entities.map(entity => ({ floorId: floor.id, objectId: entity.id }))
const label = (entity: MapEntity) => entity.label.trim().toUpperCase()
const usableShape = (entity: MapEntity) => entity.width > 0 && entity.height > 0 && entity.rotation % 360 === 0
const measure = (unit: BuildingDerivedValue['unit'], note: string): BuildingDerivedValue =>
  ({ value: null, unit, status: 'unanswered', note, objects: [] })
export const usableBuildingValue = (value: BuildingDerivedValue) =>
  value.value !== null && (value.status === 'valid' || value.status === 'suggested')

function bounds(cells: Set<string>) {
  if (!cells.size) return { width: null, length: null, perimeter: 0, components: 0 }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, perimeter = 0
  for (const cell of cells) {
    const [x, y] = cell.split(',').map(Number)
    minX = Math.min(minX, x); minY = Math.min(minY, y)
    maxX = Math.max(maxX, x + 1); maxY = Math.max(maxY, y + 1)
    for (const neighbor of [`${x - 1},${y}`, `${x + 1},${y}`, `${x},${y - 1}`, `${x},${y + 1}`]) {
      if (!cells.has(neighbor)) perimeter++
    }
  }
  const remaining = new Set(cells)
  let components = 0
  for (const cell of cells) {
    if (!remaining.delete(cell)) continue
    components++
    const stack = [cell]
    while (stack.length) {
      const current = stack.pop()
      if (current === undefined) break
      const [x, y] = current.split(',').map(Number)
      for (const neighbor of [`${x - 1},${y}`, `${x + 1},${y}`, `${x},${y - 1}`, `${x},${y + 1}`]) {
        if (remaining.delete(neighbor)) stack.push(neighbor)
      }
    }
  }
  return { width: maxX - minX, length: maxY - minY, perimeter, components }
}

export function extractBuildingMeasurements(project: Project, ceiling: MapMeasurement): BuildingMeasurements {
  const values: BuildingMeasurements['values'] = {
    averageWallHeight: measure('ft', 'Ceiling height is not a verified exterior-wall measurement.'),
    houseLength: measure('ft', 'No usable conditioned footprint.'),
    houseWidth: measure('ft', 'No usable conditioned footprint.'),
    floorsAboveGrade: measure('floors', 'No conditioned above-grade level is mapped in Home Layout.'),
    includesBasement: measure('boolean', 'No complete-layout verification is stored; absence of a basement cannot be inferred.'),
    orientation: measure('direction', 'Layout front-door direction; confirm the map setting, which defaults to S.'),
    garageArea: measure('sq_ft', 'No explicitly classified garage footprint.'),
    floorAboveGarageArea: measure('sq_ft', 'No verified adjacent garage/floor relationship; manual entry is available.'),
    cantileverArea: measure('sq_ft', 'No cantilever or overhang area was identified in Home Layout; manual entry is available.'),
    'foundation.basement': measure('percent', 'Foundation classification or coverage is incomplete.'),
    'foundation.crawlspace': measure('percent', 'Foundation classification or coverage is incomplete.'),
    'foundation.slab': measure('percent', 'Foundation classification or coverage is incomplete.'),
    'foundation.frame_floor': measure('percent', 'Foundation classification or coverage is incomplete.'),
    'foundation.other': measure('percent', 'Foundation classification or coverage is incomplete.'),
  }
  const data = project.floors.map(floor => {
    const rectangles = floor.entities.filter(entity => entity.type === 'rectangle')
    const conditioned = rectangles.filter(entity => !entity.metadata.unconditioned)
    const classifiedCells = (entities: MapEntity[]) => conditionedRectangleCells({
      ...floor, entities: entities.map(withoutAtticMarker),
    })
    const cells = floor.unconditioned ? new Set<string>() : conditionedRectangleCells(floor)
    const floorMetrics = calculateProjectMetrics({ ...project, activeFloorId: floor.id }).activeFloor
    const conditioningConflict = intersection(cells, classifiedCells(rectangles.filter(entity => entity.metadata.unconditioned))).size > 0
    const ambiguous = rectangles.some(entity => !usableShape(entity)) || floorMetrics.wallLoopAreaFt2 > 0 || conditioningConflict
    const dimensions = bounds(cells)
    const irregular = dimensions.width !== null && dimensions.length !== null && cells.size !== dimensions.width * dimensions.length
    const extraPerimeter = dimensions.width !== null && dimensions.length !== null &&
      dimensions.perimeter > 2 * (dimensions.width + dimensions.length)
    const status: BuildingDerivedValue['status'] = !cells.size ? 'unanswered' :
      ambiguous || extraPerimeter || dimensions.components > 1 ? 'review_required' : irregular ? 'suggested' : 'valid'
    const garages = rectangles.filter(entity => label(entity) === 'GARAGE' &&
      (floor.unconditioned || entity.metadata.unconditioned))
    return { floor, rectangles, conditioned, cells, ambiguous, conditioningConflict, dimensions, status, classifiedCells, garages,
      garageCells: classifiedCells(garages) }
  })
  const floors = data.map(item => ({ floorId: item.floor.id, preset: item.floor.floorPreset, area: item.cells.size,
    ...item.dimensions, status: item.status, geometry: item.rectangles }))
  const contributing = data.filter(item => !item.floor.unconditioned && (item.cells.size || item.ambiguous))
  const footprintRefs = contributing.flatMap(item => refs(item.floor, item.conditioned))
  if (contributing.some(item => item.cells.size)) {
    // Rotated, wall-loop and conflicting geometry still needs review; L, U and separated outlines keep their bounding rectangle.
    const review = contributing.some(item => item.ambiguous)
    const irregular = contributing.some(item => item.status !== 'valid')
    const note = review ? 'Footprint needs review: rotated, wall-loop, or conflicting conditioning geometry. Bounds are not verified Snugg dimensions.' :
      irregular ? 'Conditioned footprint bounds; U-shaped or separated outlines are not the exterior wall area. Verify before modeling.' :
        'Maximum conditioned extent across mapped levels. Width follows canvas X/front; length follows Y/front-to-back. Compass changes direction labels, not dimensions.'
    for (const [key, axis] of [['houseLength', 'length'], ['houseWidth', 'width']] as const) {
      values[key] = { value: Math.max(...contributing.map(item => item.dimensions[axis] ?? 0)),
        unit: 'ft', status: review ? 'review_required' : irregular ? 'suggested' : 'valid', note, objects: footprintRefs }
    }
  }
  if (ceiling.status === 'valid' && ceiling.value > 0) {
    const conventional = contributing.length > 0 && contributing.every(item => !item.ambiguous && item.conditioned.every(entity =>
      (entity.metadata.ceilingType ?? 'standard') === 'standard'))
    // The average is carried unrounded so a value such as 8.2 ft is shown as calculated, not snapped to a preset.
    values.averageWallHeight = { value: ceiling.value, unit: 'ft', status: 'suggested',
      note: conventional ? 'Suggested from average ceiling height; verify exterior wall height.' :
        'Unusual ceilings or wall-loop geometry: average ceiling height may differ from the exterior wall height; verify.', objects: ceiling.objects }
  }
  // Regular above-grade levels only: basements and attics are not counted.
  const aboveGrade = contributing.filter(item => ['FIRST_FLOOR', 'SECOND_FLOOR', 'THIRD_FLOOR'].includes(item.floor.floorPreset ?? ''))
  if (aboveGrade.length) {
    values.floorsAboveGrade = { value: new Set(aboveGrade.map(item => item.floor.floorPreset)).size, unit: 'floors',
      status: aboveGrade.some(item => item.ambiguous) ? 'suggested' : 'valid',
      note: 'Conditioned First, Second and Third Floor levels in Home Layout; basement and attic levels are not counted.',
      objects: aboveGrade.flatMap(item => refs(item.floor, item.conditioned)) }
  }
  if (data.some(item => item.rectangles.length || item.floor.wallSegments.length)) {
    values.orientation = { ...values.orientation, value: project.orientation.toLowerCase(), status: 'valid',
      objects: data.flatMap(item => refs(item.floor, item.rectangles)) }
  }
  const foundations = data.filter(item => item.floor.floorPreset === 'BASEMENT_CRAWLSPACE')
  if (foundations.length === 1) {
    const item = foundations[0]
    const basement = item.rectangles.filter(entity => label(entity) === 'BASEMENT' && !entity.metadata.unconditioned)
    if (!item.floor.unconditioned && !item.ambiguous && item.classifiedCells(basement).size > 0) {
      values.includesBasement = { value: true, unit: 'boolean', status: 'valid',
        note: 'Explicit Basement geometry contributes to the map conditioned-area calculation; Crawlspace is not treated as Basement.',
        objects: refs(item.floor, basement) }
    }
  }
  const garageItems = data.filter(item => item.garages.length)
  if (garageItems.length) {
    values.garageArea = { value: union(...garageItems.map(item => item.garageCells)).size, unit: 'sq_ft',
      status: garageItems.some(item => item.conditioningConflict || item.garages.some(entity => !usableShape(entity))) ? 'review_required' : 'valid',
      note: 'Plan-view union of explicitly unconditioned Garage footprints; not floor insulation area.',
      objects: garageItems.flatMap(item => refs(item.floor, item.garages)) }
  }
  const garageRelationships: BuildingMeasurements['garageRelationships'] = []
  for (const lower of garageItems) {
    const next = lower.floor.floorPreset === 'FIRST_FLOOR' ? 'SECOND_FLOOR' :
      lower.floor.floorPreset === 'SECOND_FLOOR' ? 'THIRD_FLOOR' : null
    const sameLevel = data.filter(item => item.floor.floorPreset === lower.floor.floorPreset)
    const upperCandidates = data.filter(item => next !== null && item.floor.floorPreset === next)
    const upper = upperCandidates.length === 1 ? upperCandidates[0] : null
    const valid = sameLevel.length === 1 && upper !== null && !upper.ambiguous && !lower.ambiguous &&
      lower.garages.every(usableShape) && upper.rectangles.length > 0
    garageRelationships.push({ garageFloorId: lower.floor.id, upperFloorId: upper?.floor.id ?? null,
      area: valid && upper ? intersection(lower.garageCells, upper.cells).size : null,
      status: valid ? 'valid' : 'review_required',
      objects: [...refs(lower.floor, lower.garages), ...(upper ? refs(upper.floor, upper.conditioned) : [])] })
  }
  if (garageRelationships.length) {
    const valid = garageRelationships.every(item => item.status === 'valid')
    values.floorAboveGarageArea = { value: valid ? garageRelationships.reduce((sum, item) => sum + (item.area ?? 0), 0) : null,
      unit: 'sq_ft', status: valid ? 'valid' : 'review_required',
      note: valid ? 'Intersection with the unique immediately higher numbered level, using shared map coordinates. Verify split levels/elevations in the field.' :
        'Adjacent numbered levels are missing, duplicated, or ambiguous. No upper-floor area was invented.',
      objects: garageRelationships.flatMap(item => item.objects) }
  }
  const overhangs = calculateProjectDetailsReport(project).overhangs
  if (overhangs.totalAreaFt2 > 0) {
    values.cantileverArea = { value: overhangs.totalAreaFt2, unit: 'sq_ft',
      status: data.some(item => item.ambiguous) ? 'review_required' : 'valid',
      note: 'Total Home Layout overhang area: conditioned floor extending beyond the lower level or foundation and not over a labeled unconditioned space.',
      objects: overhangs.areas.flatMap(area => {
        const item = data.find(entry => entry.floor.id === area.floorId)
        return item ? refs(item.floor, item.conditioned) : []
      }) }
  }
  const foundation: BuildingMeasurements['foundation'] = { footprintArea: 0, classifiedArea: 0, conflictingArea: 0, unclassifiedArea: 0, unsupportedArea: 0,
    areas: { basement: 0, crawlspace: 0, slab: 0, frame_floor: 0, other: 0 }, completeCoverage: false }
  const firstFloors = data.filter(item => item.floor.floorPreset === 'FIRST_FLOOR')
  if (foundations.length === 1) {
    const lower = foundations[0], first = firstFloors.length === 1 ? firstFloors[0] : null
    // Without one clear first floor to compare with, the drawn foundation stands on its own.
    const footprint = first ? union(first.cells, lower.cells) : lower.classifiedCells(lower.rectangles)
    foundation.footprintArea = footprint.size
    foundation.unclassifiedArea = intersection(lower.classifiedCells(lower.rectangles.filter(entity =>
      !['BASEMENT', 'CRAWLSPACE', 'SLAB'].includes(label(entity)))), footprint).size
    const classified = new Map<string, Set<FoundationKey>>()
    for (const entity of lower.rectangles) {
      const category = foundationKeys.find(key => key.toUpperCase() === label(entity))
      if (!category || !['basement', 'crawlspace', 'slab'].includes(category)) continue
      for (const cell of intersection(lower.classifiedCells([entity]), footprint)) {
        const kinds = classified.get(cell) ?? new Set<FoundationKey>()
        kinds.add(category); classified.set(cell, kinds)
      }
    }
    for (const kinds of classified.values()) {
      if (kinds.size > 1) foundation.conflictingArea++
      else { for (const kind of kinds) foundation.areas[kind]++ }
    }
    if (foundation.conflictingArea > 0 && values.includesBasement.value === true) {
      values.includesBasement.status = 'review_required'
      values.includesBasement.note = 'Overlapping foundation classifications need review before confirming basement inclusion.'
    }
    foundation.classifiedArea = classified.size
    foundation.unsupportedArea = first ? [...first.cells].filter(cell => !classified.has(cell) && !lower.cells.has(cell)).length : 0
    foundation.completeCoverage = classified.size > 0 &&
      foundation.conflictingArea === 0 && foundation.unclassifiedArea === 0 && !lower.ambiguous
    if (footprint.size) for (const key of foundationKeys) {
      values[`foundation.${key}`] = { value: classified.size ? foundation.areas[key] / classified.size * 100 : null,
        unit: 'percent', status: foundation.completeCoverage ? 'valid' : 'review_required',
        note: foundation.completeCoverage ? 'Share of the foundation drawn in Home Layout. Floor area beyond the foundation counts as cantilever.' :
          !classified.size ? 'No Basement, Crawlspace or Slab is drawn on the Foundation level under this home.' :
          foundation.conflictingArea > 0 ? 'Foundation types overlap in Home Layout. Measured shares are kept for review, not filled in.' :
          foundation.unclassifiedArea > 0 ? 'Part of the Foundation level has no type in Home Layout. Measured shares are kept for review, not filled in.' :
          'Rotated, wall-loop or overlapping foundation geometry needs review. Measured shares are not filled in.',
        objects: refs(lower.floor, lower.rectangles) }
    }
  }
  return { calculationMethod: buildingCalculationMethod, values, floors, garageRelationships, foundation }
}
