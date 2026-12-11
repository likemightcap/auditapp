import { answered, type Field, type Measurement } from '../domain/audit/fields.ts'
import type { AuditJob } from '../domain/audit/model.ts'
import type { MapMeasurements, MeasurementProvenance } from './model.ts'
import { buildingCalculationMethod, foundationKeys, usableBuildingValue, type BuildingDerivedValue, type BuildingMeasurementKey } from './BuildingMeasurements.ts'

type BuildingValue = number | string | boolean | string[] | Measurement
export function resolveBuildingValue(derived: BuildingDerivedValue | null, override: Field<BuildingValue>, source: MeasurementProvenance | null) {
  let automatic: Field<BuildingValue> = { state: 'unanswered' }
  if (derived && usableBuildingValue(derived) && derived.value !== null && source) {
    const value = typeof derived.value === 'number' && ['ft', 'sq_ft'].includes(derived.unit)
      ? { kind: 'exact' as const, value: derived.value, unit: derived.unit } : derived.value
    automatic = answered(value, { source: 'map_geometry', recordedAt: source.layoutUpdatedAt,
      reference: JSON.stringify({ ...source, calculationMethod: buildingCalculationMethod, objects: derived.objects }) })
  }
  let discrepancy: { severity: 'information'; difference: number | null; message: string } | null = null
  if (override.state === 'answered' && derived && usableBuildingValue(derived)) {
    const manual = override.value
    let comparison: BuildingValue = manual
    if (typeof manual === 'object' && !Array.isArray(manual)) {
      const factor = manual.unit === 'in' && derived.unit === 'ft' ? 1 / 12 : 1
      comparison = manual.kind === 'range' && typeof derived.value === 'number'
        ? Math.max(manual.lower * factor, Math.min(manual.upper * factor, derived.value))
        : manual.kind === 'range' ? manual : manual.value * factor
    }
    if (comparison !== derived.value) {
      const difference = typeof comparison === 'number' && typeof derived.value === 'number'
        ? Math.abs(comparison - derived.value) : null
      discrepancy = { severity: 'information', difference,
        message: difference === null ? 'Your selection differs from Home Layout.' :
          `Your value differs from Home Layout by ${Number(difference.toPrecision(12))} ${derived.unit === 'percent' ? 'percentage points' : derived.unit === 'sq_ft' ? 'sq ft' : derived.unit}.` }
    }
  }
  return { mapCalculated: derived, override, effective: override.state === 'unanswered' ? automatic : override, discrepancy }
}

export function resolveBuildingMeasurements(map: MapMeasurements | null, job: AuditJob) {
  const b = job.building
  const overrides: Record<BuildingMeasurementKey, Field<BuildingValue>> = {
    averageWallHeight: b.averageWallHeight, houseLength: b.houseLength, houseWidth: b.houseWidth,
    floorsAboveGrade: b.floorsAboveGrade, includesBasement: b.includesBasement, orientation: b.orientation, garageArea: b.garageArea,
    floorAboveGarageArea: b.floorAboveGarageArea, cantileverArea: b.cantileverArea,
    'foundation.basement': b.foundation.basement, 'foundation.crawlspace': b.foundation.crawlspace,
    'foundation.slab': b.foundation.slab, 'foundation.frame_floor': b.foundation.frame_floor, 'foundation.other': b.foundation.other,
  }
  const resolve = (key: BuildingMeasurementKey) => resolveBuildingValue(map?.building.values[key] ?? null, overrides[key], map?.source ?? null)
  return { averageWallHeight: resolve('averageWallHeight'), houseLength: resolve('houseLength'), houseWidth: resolve('houseWidth'),
    floorsAboveGrade: resolve('floorsAboveGrade'), includesBasement: resolve('includesBasement'), orientation: resolve('orientation'), garageArea: resolve('garageArea'),
    floorAboveGarageArea: resolve('floorAboveGarageArea'), cantileverArea: resolve('cantileverArea'),
    foundation: { basement: resolve('foundation.basement'), crawlspace: resolve('foundation.crawlspace'),
      slab: resolve('foundation.slab'), frame_floor: resolve('foundation.frame_floor'), other: resolve('foundation.other') } }
}

export function effectiveFoundation(job: AuditJob, map: MapMeasurements | null) {
  const resolved = resolveBuildingMeasurements(map, job).foundation
  const foundation = { ...job.building.foundation }
  for (const key of foundationKeys) {
    const field = resolved[key].effective
    if (field.state === 'answered') {
      if (typeof field.value !== 'number') throw new Error('Foundation measurement must be numeric.')
      foundation[key] = answered(field.value, field.provenance)
    } else foundation[key] = field
  }
  return foundation
}
