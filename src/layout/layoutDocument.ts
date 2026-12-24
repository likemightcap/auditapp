import { vertices, usable } from '../utils/paths.ts'
import { currentFloorName } from '../constants/floors.ts'
import * as s from '../domain/audit/schema.ts'
import type { Project } from '../types'
import { capeCodAverageHeight, getCapeCodGeometry, isCapeCodCeiling } from '../utils/capeCodCeiling.ts'

const orientations = s.choice(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'])
const presets = s.choice(['BASEMENT_CRAWLSPACE', 'FIRST_FLOOR', 'SECOND_FLOOR', 'THIRD_FLOOR', 'ATTIC'])
const entityTypes = s.choice(['text', 'rectangle', 'line', 'pencil', 'stairs', 'atticStairs', 'atticHatch', 'door', 'window', 'skylight', 'condenser', 'heater', 'dhw', 'gas', 'electric', 'other'])
const ceilings = s.choice(['standard', 'cathedral', 'cathedral-horizontal', 'cape-cod', 'cape-cod-horizontal', 'sloped', 'sloped-horizontal', 'none'])

function knownProperties(input: Record<string, unknown>, keys: readonly string[], label: string) {
  for (const key of Object.keys(input)) {
    if (!keys.includes(key)) throw new s.AuditDataError(`${label}.${key}`, 'Unsupported property; original data was not changed')
  }
}

function metadata(value: unknown, nullable = false): Record<string, string | number | boolean> {
  const result: Record<string, string | number | boolean> = {}
  for (const [key, item] of Object.entries(s.record(value, 'metadata'))) {
    if (item === undefined) continue
    // Project metadata also permits null; entity metadata does not.
    if (nullable && item === null) continue
    result[key] = s.union(s.text, s.number, s.boolean).parse(item, `metadata.${key}`)
  }
  return result
}

function unique(ids: string[], label: string) {
  if (new Set(ids).size !== ids.length) throw new s.AuditDataError(label, 'Duplicate ID')
}

export function parseLayoutProject(value: unknown): Project {
  const input = s.record(value, 'project')
  knownProperties(input, ['projectId', 'projectName', 'address', 'orientation', 'averageCeilingHeightFt', 'floors', 'activeFloorId', 'metadata'], 'project')
  if (!Array.isArray(input.floors)) throw new s.AuditDataError('floors', 'Expected an array')
  const floors = input.floors.map((value: unknown) => {
    const floor = s.record(value, 'floor')
    knownProperties(floor, ['id', 'name', 'floorPreset', 'unconditioned', 'duplicateConditionedBaseline', 'entities', 'wallPoints', 'wallSegments'], 'floor')
    if (!Array.isArray(floor.entities) || !Array.isArray(floor.wallPoints) || !Array.isArray(floor.wallSegments)) {
      throw new s.AuditDataError('floor', 'Missing geometry arrays')
    }
    const entities = floor.entities.map((value: unknown) => {
      const entity = s.record(value, 'entity')
      knownProperties(entity, ['id', 'type', 'x', 'y', 'width', 'height', 'rotation', 'label', 'metadata'], 'entity')
      const data = metadata(entity.metadata)
      if (data.ceilingType !== undefined) ceilings.parse(data.ceilingType)
      for (const key of ['standardHeightFt', 'lowHeightFt', 'highHeightFt', 'capeCodCenterRatio',
        'bumpOutFlats', 'bumpOutAngleBias', 'bumpOutCornerInset', 'bumpOutRise', 'bumpOutCrownWidth', 'bumpOutSegmentIndex']) {
        const value = data[key]
        if (value !== undefined && (typeof value === 'boolean' || String(value).trim() === '' || !Number.isFinite(Number(value)))) {
          throw new s.AuditDataError(`metadata.${key}`, 'Expected a finite geometry value')
        }
      }
      const parsed = {
        id: s.identifier.parse(entity.id), type: entityTypes.parse(entity.type),
        x: s.number.parse(entity.x), y: s.number.parse(entity.y),
        width: s.number.parse(entity.width), height: s.number.parse(entity.height),
        rotation: s.number.parse(entity.rotation), label: s.text.parse(entity.label),
        metadata: { ...data, ...(data.ceilingType !== undefined ? { ceilingType: ceilings.parse(data.ceilingType) } : {}) },
      }
      if (parsed.type === 'rectangle' && isCapeCodCeiling(parsed.metadata.ceilingType)) {
        capeCodAverageHeight(getCapeCodGeometry(parsed), Number(data.lowHeightFt ?? 8), Number(data.highHeightFt ?? 12))
      }
      if (data.shapeType === 'polygon' || data.shapeType === 'path' || parsed.type === 'pencil') {
        const closed = data.shapeType === 'polygon'
        if (closed ? parsed.type !== 'rectangle' : parsed.type !== 'line' && parsed.type !== 'pencil')
          throw new s.AuditDataError('metadata.shapeType', 'Unexpected drawing type')
        if (parsed.type !== 'pencil' && (!Number.isInteger(parsed.x) || !Number.isInteger(parsed.y)))
          throw new s.AuditDataError('metadata.vertices', 'Drawing must use grid points')
        const points = vertices(parsed)
        if (parsed.type === 'pencil' ? points.length < 2 : !usable(points, data.shapeType === 'polygon'))
          throw new s.AuditDataError('metadata.vertices', 'Invalid drawing path')
      }
      return parsed
    })
    const wallPoints = floor.wallPoints.map((value: unknown) => {
      const point = s.record(value, 'wallPoint')
      knownProperties(point, ['id', 'x', 'y'], 'wallPoint')
      return { id: s.identifier.parse(point.id), x: s.number.parse(point.x), y: s.number.parse(point.y) }
    })
    const pointIds = new Set(wallPoints.map(({ id }) => id))
    const wallSegments = floor.wallSegments.map((value: unknown) => {
      const segment = s.record(value, 'wallSegment')
      knownProperties(segment, ['id', 'startPointId', 'endPointId', 'label', 'metadata'], 'wallSegment')
      const startPointId = s.identifier.parse(segment.startPointId)
      const endPointId = s.identifier.parse(segment.endPointId)
      if (!pointIds.has(startPointId) || !pointIds.has(endPointId)) throw new s.AuditDataError('wallSegment', 'Missing endpoint')
      return {
        id: s.identifier.parse(segment.id), startPointId, endPointId,
        ...(segment.label !== undefined ? { label: s.text.parse(segment.label) } : {}),
        ...(segment.metadata !== undefined ? { metadata: metadata(segment.metadata) } : {}),
      }
    })
    unique([...entities, ...wallPoints, ...wallSegments].map(({ id }) => id), 'floor geometry')
    const baseline = s.array(s.object({ x: s.number, y: s.number, width: s.number, height: s.number }))
    return {
      id: s.identifier.parse(floor.id), name: currentFloorName(s.text.parse(floor.name)), entities, wallPoints, wallSegments,
      ...(floor.floorPreset !== undefined ? { floorPreset: presets.parse(floor.floorPreset) } : {}),
      ...(floor.unconditioned !== undefined ? { unconditioned: s.boolean.parse(floor.unconditioned) } : {}),
      ...(floor.duplicateConditionedBaseline !== undefined ? { duplicateConditionedBaseline: baseline.parse(floor.duplicateConditionedBaseline) } : {}),
    }
  })
  unique(floors.map(({ id }) => id), 'floors')
  const activeFloorId = s.text.parse(input.activeFloorId)
  if (floors.length ? !floors.some(({ id }) => id === activeFloorId) : activeFloorId !== '') {
    throw new s.AuditDataError('activeFloorId', 'Active level does not exist')
  }
  const projectMetadata: Project['metadata'] = metadata(input.metadata, true)
  for (const [key, value] of Object.entries(s.record(input.metadata, 'metadata'))) {
    if (value === null) projectMetadata[key] = null
  }
  return {
    projectId: s.identifier.parse(input.projectId), projectName: s.text.parse(input.projectName),
    address: s.text.parse(input.address), orientation: orientations.parse(input.orientation),
    averageCeilingHeightFt: s.number.parse(input.averageCeilingHeightFt),
    floors, activeFloorId, metadata: projectMetadata,
  }
}

export interface LayoutDocument {
  schemaVersion: 1
  id: string
  jobId: string
  revision: number
  createdAt: string
  updatedAt: string
  project: Project
}
export type LayoutVersion = Pick<LayoutDocument, 'id' | 'revision'>
export function parseLayoutDocument(value: unknown): LayoutDocument {
  const input = s.record(value, 'layout')
  return {
    schemaVersion: s.literal(1).parse(input.schemaVersion), id: s.identifier.parse(input.id),
    jobId: s.identifier.parse(input.jobId), revision: s.revision.parse(input.revision),
    createdAt: s.timestamp.parse(input.createdAt), updatedAt: s.timestamp.parse(input.updatedAt),
    project: parseLayoutProject(input.project),
  }
}
export interface LayoutRepository {
  getLayout(jobId: string): Promise<LayoutDocument | null>
  saveLayout(jobId: string, expected: LayoutVersion | null, project: Project): Promise<LayoutDocument>
}
