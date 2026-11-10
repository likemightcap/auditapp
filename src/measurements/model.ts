import * as s from '../domain/audit/schema.ts'
import * as f from '../domain/audit/fields.ts'
import type { AuditJob } from '../domain/audit/model.ts'
import type { LayoutDocument } from '../layout/layoutDocument.ts'
import type { MapEntity } from '../types'
import type { ProjectDetailsReport } from '../utils/calculations.ts'
import type { BuildingMeasurements } from './BuildingMeasurements.ts'

export const atticCategorySchema = s.choice(['FLAT', 'SLOPE', 'VAULT', 'KNEE WALL'])
export type AtticCategory = s.Infer<typeof atticCategorySchema>
export type AtticSurfaceCategory = Exclude<AtticCategory, 'KNEE WALL'>
export type AtticClassification = AtticSurfaceCategory | 'STORAGE SPACE' | 'UNCLASSIFIED'
export function getAtticClassification(entity: MapEntity): AtticClassification {
  const label = entity.label.trim().toUpperCase()
  return label === 'FLAT' || label === 'SLOPE' || label === 'VAULT' || label === 'STORAGE SPACE' ? label : 'UNCLASSIFIED'
}
export type KneeWallSubtype = 'FLAT' | 'VERTICAL' | 'UNCLASSIFIED'
export function getKneeWallSubtype(entity: MapEntity): KneeWallSubtype | null {
  if (entity.type !== 'rectangle') return null
  const label = entity.label.trim().toUpperCase().replace(/\s+/g, ' ')
  if (label === 'KNEEWALL' || label === 'KNEE WALL') return 'UNCLASSIFIED'
  if (label === 'KNEEWALL FLAT' || label === 'KNEE WALL FLAT') return 'FLAT'
  if (label === 'KNEEWALL VERTICAL' || label === 'KNEE WALL VERTICAL') return 'VERTICAL'
  return null
}
export const areaOverrideSchema = f.field(s.refined(f.area,
  value => value.kind === 'range' ? value.lower >= 0 : value.value >= 0,
  'Area must not be negative'))
export type AreaField = s.Infer<typeof areaOverrideSchema>
export type AreaValue = s.Infer<typeof f.area>
export const objectReferenceSchema = s.object({ floorId: s.identifier, objectId: s.identifier })
export type ObjectReference = s.Infer<typeof objectReferenceSchema>
const assemblyLinksSchema = s.array(s.object({
    ceilingId: s.identifier, category: atticCategorySchema,
    layoutId: s.identifier, layoutRevision: s.refined(s.revision, value => value > 0, 'Expected a saved layout revision'),
    objects: s.array(objectReferenceSchema),
  }))
const legacyMeasurementSettingsSchema = s.object({
  schemaVersion: s.literal(1), jobId: s.identifier, revision: s.revision, updatedAt: s.timestamp,
  overrides: s.object({ FLAT: areaOverrideSchema, SLOPE: areaOverrideSchema, VAULT: areaOverrideSchema }),
  assemblyLinks: assemblyLinksSchema,
})
export const measurementSettingsSchema = s.object({
  schemaVersion: s.literal(2), jobId: s.identifier, revision: s.revision, updatedAt: s.timestamp,
  overrides: s.object({
    FLAT: areaOverrideSchema, SLOPE: areaOverrideSchema, VAULT: areaOverrideSchema,
    'KNEE WALL': areaOverrideSchema,
  }),
  assemblyLinks: assemblyLinksSchema,
})
export type MeasurementSettings = s.Infer<typeof measurementSettingsSchema>
export type MeasurementSettingsInput = Pick<MeasurementSettings, 'overrides' | 'assemblyLinks'>
export function decodeMeasurementSettings(value: unknown): MeasurementSettings {
  const record = s.record(value, 'measurementSettings')
  if (record.schemaVersion === 2) return measurementSettingsSchema.parse(value)
  const previous = legacyMeasurementSettingsSchema.parse(value)
  return measurementSettingsSchema.parse({
    ...previous, schemaVersion: 2,
    overrides: { ...previous.overrides, 'KNEE WALL': { state: 'unanswered' } },
  })
}
export function createMeasurementSettings(): MeasurementSettingsInput {
  return { overrides: { FLAT: { state: 'unanswered' }, SLOPE: { state: 'unanswered' },
    VAULT: { state: 'unanswered' }, 'KNEE WALL': { state: 'unanswered' } }, assemblyLinks: [] }
}

export interface MeasurementProvenance {
  jobId: string
  layoutId: string
  layoutRevision: number
  layoutUpdatedAt: string
  projectId: string
  adapterVersion: 1
  calculationMethod: 'home-layout-metrics-and-footprint-unions-v1'
}
export interface MapMeasurement {
  value: number
  unit: 'sq_ft' | 'cu_ft' | 'ft'
  status: 'valid' | 'review_required' | 'unanswered'
  verification: 'map_classification_unverified'
  objects: ObjectReference[]
}
export interface MeasurementIssue {
  code: 'invalid_dimensions' | 'rotated_attic_object' | 'unclassified_attic_object' |
    'category_overlap' | 'partial_storage_overlap' | 'storage_outside_flat' |
    'knee_wall_surface_unknown'
  severity: 'review' | 'information'
  message: string
  objects: ObjectReference[]
}
export interface KneeWallObjectMeasurement {
  reference: ObjectReference
  subtype: KneeWallSubtype
  geometry: MapEntity
  surfaceArea: MapMeasurement
}
export interface AtticObjectMeasurement {
  reference: ObjectReference
  classification: AtticClassification
  geometry: MapEntity
  area: MapMeasurement
  excludedFromMapAtticArea: boolean
}
export interface StorageRelationship {
  storage: ObjectReference
  flats: ObjectReference[]
  storageArea: number
  overlapWithFlatArea: number
  status: 'contained' | 'outside' | 'ambiguous'
  unit: 'sq_ft'
}
export interface MapMeasurements {
  schemaVersion: 1
  source: MeasurementProvenance
  conditionedArea: MapMeasurement
  conditionedVolume: MapMeasurement
  averageCeilingHeight: MapMeasurement
  building: BuildingMeasurements
  attic: {
    grossFlatArea: MapMeasurement
    storageArea: MapMeasurement
    deductedStorageArea: MapMeasurement
    netFlatArea: MapMeasurement
    slopeArea: MapMeasurement
    vaultArea: MapMeasurement
    objects: AtticObjectMeasurement[]
    storageRelationships: StorageRelationship[]
  }
  kneeWall: {
    surfaceArea: MapMeasurement
    objects: KneeWallObjectMeasurement[]
  }
  mapReport: ProjectDetailsReport
  issues: MeasurementIssue[]
}
export interface MeasurementContext {
  job: AuditJob
  layout: LayoutDocument | null
  settings: MeasurementSettings | null
}
export interface MeasurementRepository {
  getMeasurementContext(jobId: string): Promise<MeasurementContext>
  saveMeasurementSettings(jobId: string, expectedRevision: number | null, settings: MeasurementSettingsInput): Promise<MeasurementSettings>
}

export interface AtticRepository extends MeasurementRepository {
  saveAtticSnapshot(job: AuditJob, expectedSettingsRevision: number | null, settings: MeasurementSettingsInput):
    Promise<{ job: AuditJob; settings: MeasurementSettings }>
}
