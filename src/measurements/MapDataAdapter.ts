import { inferFloorPresetFromName, isAtticPreset } from '../constants/floors.ts'
import { parseLayoutDocument, type LayoutDocument } from '../layout/layoutDocument.ts'
import { calculateProjectDetailsReport, calculateProjectMetrics } from '../utils/calculations.ts'
import { AuditDataError } from '../domain/audit/schema.ts'
import { extractBuildingMeasurements } from './BuildingMeasurements.ts'
import { getAtticClassification as classification, getKneeWallSubtype } from './model.ts'
import type { FloorData, MapEntity, Project } from '../types'
import type {
  AtticSurfaceCategory, AtticClassification, AtticObjectMeasurement, KneeWallObjectMeasurement, MapMeasurement, MapMeasurements,
  MeasurementIssue, ObjectReference, StorageRelationship,
} from './model.ts'

const categories: AtticSurfaceCategory[] = ['FLAT', 'SLOPE', 'VAULT']
const reference = (floor: FloorData, entity: MapEntity): ObjectReference => ({ floorId: floor.id, objectId: entity.id })
const invalidDimensions = (entity: MapEntity) => entity.width <= 0 || entity.height <= 0
function metric(value: number, unit: MapMeasurement['unit'], objects: ObjectReference[], present: boolean): MapMeasurement {
  if (!Number.isFinite(value) || value < 0) throw new AuditDataError('measurement', 'Map calculation did not produce a finite nonnegative measurement')
  return { value, unit, objects, status: present ? 'valid' : 'unanswered', verification: 'map_classification_unverified' }
}

// Probe the existing cell-union calculation; never duplicate its rounding or bumpout algorithms.
function footprintUnion(project: Project, floor: FloorData) {
  const cache = new Map<string, number>()
  return (entities: MapEntity[]): number => {
    const unique = [...new Map(entities.map(entity => [entity.id, entity])).values()]
    const key = JSON.stringify(unique.map(entity => entity.id).sort())
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    const probe: Project = {
      ...project, activeFloorId: floor.id,
      floors: [{
        ...floor, unconditioned: false, wallPoints: [], wallSegments: [],
        entities: unique.map(entity => ({ ...entity, metadata: { ...entity.metadata, unconditioned: false } })),
      }],
    }
    const area = calculateProjectMetrics(probe).activeFloor.rectangleAreaFt2
    cache.set(key, area)
    return area
  }
}

export function extractMapMeasurements(input: LayoutDocument): MapMeasurements {
  const layout = parseLayoutDocument(input)
  if (layout.revision < 1) throw new AuditDataError('layout.revision', 'Measurements require a saved layout revision')
  const project = layout.project
  for (const floor of project.floors) {
    for (const entity of floor.entities.filter(entity => entity.type === 'rectangle')) {
      if (![entity.x, entity.y, entity.x + entity.width, entity.y + entity.height]
        .every(value => Number.isSafeInteger(Math.round(value)))) {
        throw new AuditDataError('geometry', 'Coordinates exceed the map cell calculation numeric precision')
      }
    }
  }
  const metrics = calculateProjectMetrics(project)
  const issues: MeasurementIssue[] = []
  const geometryRefs = project.floors.flatMap(floor => [
    ...floor.entities.filter(entity => entity.type === 'rectangle').map(entity => reference(floor, entity)),
    ...floor.wallSegments.map(segment => ({ floorId: floor.id, objectId: segment.id })),
    ...floor.wallPoints.map(point => ({ floorId: floor.id, objectId: point.id })),
  ])
  const objects: AtticObjectMeasurement[] = []
  const kneeWallObjects: KneeWallObjectMeasurement[] = []
  let kneeWallArea = 0
  let kneeWallReview = false
  const storageRelationships: StorageRelationship[] = []
  const totals = { FLAT: 0, SLOPE: 0, VAULT: 0, storage: 0, deducted: 0 }
  const review = new Set<AtticSurfaceCategory>()
  let netReview = false
  let storageReview = false

  for (const floor of project.floors) {
    const rectangles = floor.entities.filter(entity => entity.type === 'rectangle')
    const kneeWalls = rectangles.filter(entity => getKneeWallSubtype(entity) !== null)
    if (kneeWalls.length) {
      const union = footprintUnion(project, floor)
      kneeWallArea += union(kneeWalls.filter(entity =>
        getKneeWallSubtype(entity) !== 'VERTICAL' && !invalidDimensions(entity) && entity.rotation % 360 === 0))
      for (const entity of kneeWalls) {
        const subtype = getKneeWallSubtype(entity)!
        // The Home Layout "Kneewall" preset has no Flat/Vertical split, so its footprint is the mapped area.
        const usable = subtype !== 'VERTICAL' && !invalidDimensions(entity) && entity.rotation % 360 === 0
        const surfaceArea = metric(usable ? union([entity]) : 0, 'sq_ft', [reference(floor, entity)], true)
        if (!usable) {
          surfaceArea.status = 'review_required'
          kneeWallReview = true
          issues.push({ code: 'knee_wall_surface_unknown', severity: 'review',
            message: subtype === 'VERTICAL'
              ? 'Vertical Knee Wall height is not stored; its footprint is not wall surface area. Enter measured coverage manually.'
              : subtype === 'FLAT'
                ? 'Flat Knee Wall geometry is invalid or rotated; confirm the surface area manually.'
                : 'Knee Wall geometry is invalid or rotated; confirm the surface area manually.',
            objects: [reference(floor, entity)] })
        }
        kneeWallObjects.push({ reference: reference(floor, entity), subtype, geometry: entity, surfaceArea })
      }
    }
    for (const entity of rectangles.filter(invalidDimensions)) {
      issues.push({ code: 'invalid_dimensions', severity: 'review',
        message: 'Nonpositive rectangle dimensions: preserved map output is not an automatically usable audit measurement.',
        objects: [reference(floor, entity)] })
    }
    if (!isAtticPreset(floor.floorPreset ?? inferFloorPresetFromName(floor.name))) continue
    const area = footprintUnion(project, floor)
    const atticRectangles = rectangles.filter(entity => getKneeWallSubtype(entity) === null)
    const eligible = atticRectangles.filter(entity => !entity.metadata.unconditioned)
    const groups = {
      FLAT: eligible.filter(entity => classification(entity) === 'FLAT'),
      SLOPE: eligible.filter(entity => classification(entity) === 'SLOPE'),
      VAULT: eligible.filter(entity => classification(entity) === 'VAULT'),
    }
    const storage = atticRectangles.filter(entity => classification(entity) === 'STORAGE SPACE')
    for (const entity of atticRectangles) {
      const kind = classification(entity)
      const uncertain = invalidDimensions(entity) || entity.rotation % 360 !== 0 || kind === 'UNCLASSIFIED'
      const measured = metric(area([entity]), 'sq_ft', [reference(floor, entity)], true)
      if (uncertain) {
        measured.status = 'review_required'
        if (kind === 'STORAGE SPACE') { storageReview = true; netReview = true }
        else if (kind === 'UNCLASSIFIED') { categories.forEach(category => review.add(category)); netReview = true }
        else if (!entity.metadata.unconditioned) review.add(kind)
      }
      if (entity.rotation % 360 !== 0) issues.push({ code: 'rotated_attic_object', severity: 'review',
        message: 'The map footprint calculation does not rotate rectangles; confirm this attic relationship.', objects: [reference(floor, entity)] })
      if (kind === 'UNCLASSIFIED') issues.push({ code: 'unclassified_attic_object', severity: 'review',
        message: 'Attic rectangle has no supported preset label; no category was inferred.', objects: [reference(floor, entity)] })
      objects.push({ reference: reference(floor, entity), classification: kind, geometry: entity,
        area: measured, excludedFromMapAtticArea: Boolean(entity.metadata.unconditioned) })
    }
    for (const category of categories) totals[category] += area(groups[category])
    for (let i = 0; i < categories.length; i++) {
      for (const other of categories.slice(i + 1)) {
        const category = categories[i]
        if (area(groups[category]) + area(groups[other]) > area([...groups[category], ...groups[other]])) {
          review.add(category); review.add(other)
          issues.push({ code: 'category_overlap', severity: 'review',
            message: `${category} and ${other} overlap. Category unions are retained separately, not allocated or added together.`,
            objects: [...groups[category], ...groups[other]].map(entity => reference(floor, entity)) })
        }
      }
    }
    const applicable: MapEntity[] = []
    totals.storage += area(storage)
    for (const entity of storage) {
      const storageArea = area([entity])
      const overlap = area(groups.FLAT) + storageArea - area([...groups.FLAT, entity])
      const flats = groups.FLAT.filter(flat => area([flat]) + storageArea > area([flat, entity]))
      const uncertain = invalidDimensions(entity) || entity.rotation % 360 !== 0 ||
        flats.some(flat => invalidDimensions(flat) || flat.rotation % 360 !== 0) ||
        overlap > 0 && overlap < storageArea
      const status = uncertain ? 'ambiguous' : overlap === 0 ? 'outside' : 'contained'
      storageRelationships.push({ storage: reference(floor, entity), flats: flats.map(flat => reference(floor, flat)),
        storageArea, overlapWithFlatArea: overlap, status, unit: 'sq_ft' })
      if (status === 'contained') applicable.push(entity)
      else if (status === 'ambiguous') {
        netReview = true
        issues.push({ code: 'partial_storage_overlap', severity: 'review',
          message: 'Storage-to-Flat allocation is unresolved. No speculative partial deduction was applied.',
          objects: [entity, ...flats].map(item => reference(floor, item)) })
      } else {
        issues.push({ code: 'storage_outside_flat', severity: 'information',
          message: 'Storage is not covered by eligible Flat geometry. It may be unrelated or already excluded; no deduction was applied.',
          objects: [reference(floor, entity)] })
      }
    }
    totals.deducted += area(applicable)
  }

  const categoryRefs = (category: AtticClassification) => objects
    .filter(object => object.classification === category && (category === 'STORAGE SPACE' || !object.excludedFromMapAtticArea))
    .map(object => object.reference)
  const atticPresent = project.floors.some(floor => isAtticPreset(floor.floorPreset ?? inferFloorPresetFromName(floor.name))) && objects.length > 0
  const categoryMetric = (category: AtticSurfaceCategory) => {
    const result = metric(totals[category], 'sq_ft', categoryRefs(category), atticPresent)
    if (review.has(category)) result.status = 'review_required'
    return result
  }
  const grossFlatArea = categoryMetric('FLAT')
  const storageArea = metric(totals.storage, 'sq_ft', categoryRefs('STORAGE SPACE'), atticPresent)
  if (storageReview) storageArea.status = 'review_required'
  const deductedStorageArea = metric(totals.deducted, 'sq_ft',
    storageRelationships.filter(item => item.status === 'contained').map(item => item.storage), atticPresent)
  const netFlatArea = metric(totals.FLAT - totals.deducted, 'sq_ft',
    [...grossFlatArea.objects, ...storageArea.objects], atticPresent)
  if (netReview || review.has('FLAT')) netFlatArea.status = 'review_required'
  if (netReview) deductedStorageArea.status = 'review_required'
  const conditionedArea = metric(metrics.conditionedAreaFt2, 'sq_ft', geometryRefs, geometryRefs.length > 0)
  const conditionedVolume = metric(metrics.volumeFt3, 'cu_ft', geometryRefs, geometryRefs.length > 0)
  const averageCeilingHeight = metric(metrics.averageCeilingHeightFt, 'ft', geometryRefs, metrics.conditionedAreaFt2 > 0)
  const kneeWallSurfaceArea = metric(kneeWallArea, 'sq_ft', kneeWallObjects.map(object => object.reference), kneeWallObjects.length > 0)
  if (kneeWallReview) kneeWallSurfaceArea.status = 'review_required'
  if (issues.some(issue => issue.code === 'invalid_dimensions')) {
    conditionedArea.status = conditionedVolume.status = averageCeilingHeight.status = 'review_required'
  }
  return {
    schemaVersion: 1,
    source: { jobId: layout.jobId, layoutId: layout.id, layoutRevision: layout.revision,
      layoutUpdatedAt: layout.updatedAt, projectId: project.projectId, adapterVersion: 1,
      calculationMethod: 'home-layout-metrics-and-footprint-unions-v1' },
    conditionedArea, conditionedVolume, averageCeilingHeight,
    building: extractBuildingMeasurements(project, averageCeilingHeight),
    attic: { grossFlatArea, storageArea, deductedStorageArea, netFlatArea,
      slopeArea: categoryMetric('SLOPE'), vaultArea: categoryMetric('VAULT'), objects, storageRelationships },
    kneeWall: { surfaceArea: kneeWallSurfaceArea, objects: kneeWallObjects },
    mapReport: calculateProjectDetailsReport(project), issues,
  }
}

export function measureSelectedMapArea(
  input: LayoutDocument,
  category: AtticSurfaceCategory | 'KNEE WALL',
  references: readonly ObjectReference[] | 'ALL',
): MapMeasurement {
  const layout = parseLayoutDocument(input)
  const map = extractMapMeasurements(layout)
  const all = category === 'KNEE WALL' ? map.kneeWall.objects : map.attic.objects
  const categoryObjects = all.filter(object => category === 'KNEE WALL'
    ? 'subtype' in object : !('subtype' in object) && object.classification === category && !object.excludedFromMapAtticArea)
  const total = category === 'KNEE WALL' ? map.kneeWall.surfaceArea :
    category === 'FLAT' ? map.attic.netFlatArea : category === 'SLOPE' ? map.attic.slopeArea : map.attic.vaultArea
  if (references === 'ALL') return { ...total, objects: [...total.objects] }
  if (!references.length) return metric(0, 'sq_ft', [], false)
  const selected = new Map(references.map(ref => [`${ref.floorId}\0${ref.objectId}`, ref]))
  const chosen = categoryObjects.filter(object => selected.delete(`${object.reference.floorId}\0${object.reference.objectId}`))
  const result = metric(0, 'sq_ft', chosen.map(object => object.reference), true)
  if (selected.size) result.status = 'review_required'
  if (!chosen.length) {
    result.status = 'review_required'
    return result
  }
  if (category === 'KNEE WALL' && chosen.some(object => !('subtype' in object) || object.subtype === 'VERTICAL')) result.status = 'review_required'
  if (chosen.some(object => 'surfaceArea' in object ? object.surfaceArea.status !== 'valid' : object.area.status !== 'valid')) {
    result.status = 'review_required'
  }
  for (const floor of layout.project.floors) {
    const onFloor = chosen.filter(object => object.reference.floorId === floor.id)
    if (!onFloor.length) continue
    const union = footprintUnion(layout.project, floor)
    const rectangles = onFloor.map(object => object.geometry)
    const flat = category === 'KNEE WALL'
      ? onFloor.filter(object => 'subtype' in object && object.surfaceArea.status === 'valid').map(object => object.geometry)
      : rectangles
    const footprint = union(flat)
    if (category !== 'FLAT') {
      result.value += footprint
      continue
    }
    const relationships = map.attic.storageRelationships.filter(item => item.storage.floorId === floor.id)
    const storage = relationships.filter(item => item.status === 'contained').map(item =>
      floor.entities.find(entity => entity.id === item.storage.objectId)!)
    const deduction = footprint + union(storage) - union([...flat, ...storage])
    result.value += footprint - deduction
    if (deduction > 0) result.objects.push(...relationships.filter(item => item.status === 'contained' &&
      flat.some(entity => item.flats.some(ref => ref.objectId === entity.id))).map(item => item.storage))
    if (relationships.some(item => item.status === 'ambiguous' &&
      item.flats.some(ref => onFloor.some(object => object.reference.objectId === ref.objectId)))) {
      result.status = 'review_required'
    }
    if (map.issues.some(issue => issue.code === 'category_overlap' &&
      issue.objects.some(ref => chosen.some(object =>
        object.reference.floorId === ref.floorId && object.reference.objectId === ref.objectId)))) result.status = 'review_required'
  }
  return result
}
