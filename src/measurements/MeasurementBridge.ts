import { answered } from '../domain/audit/fields.ts'
import { parseAuditJob, type AuditJob } from '../domain/audit/model.ts'
import { extractMapMeasurements } from './MapDataAdapter.ts'
import { resolveBuildingMeasurements } from './BuildingBridge.ts'
import {
  areaOverrideSchema, createMeasurementSettings, type AreaField, type MapMeasurement,
  type MeasurementProvenance, type MeasurementRepository,
} from './model.ts'

export function restoreLayoutValue(): AreaField {
  return { state: 'unanswered' }
}

export function withConditionedAreaOverride(job: AuditJob, override: AreaField): AuditJob {
  return parseAuditJob({ ...job, building: { ...job.building, conditionedArea: areaOverrideSchema.parse(override) } })
}

export function resolveArea(map: MapMeasurement | null, override: AreaField, source: MeasurementProvenance | null) {
  const manual = areaOverrideSchema.parse(override)
  const automatic = map?.status === 'valid' && map.unit === 'sq_ft' && source
    ? answered({ kind: 'exact' as const, value: map.value, unit: 'sq_ft' as const }, {
      source: 'map_geometry', recordedAt: source.layoutUpdatedAt,
      reference: JSON.stringify({ ...source, objects: map.objects }),
    }) : restoreLayoutValue()
  const effective = manual.state === 'unanswered' ? automatic : manual
  let discrepancy: { severity: 'information'; difference: number; unit: 'sq_ft'; message: string } | null = null
  if (manual.state === 'answered' && map?.status === 'valid' && map.unit === 'sq_ft') {
    const comparison = manual.value.kind === 'range'
      ? Math.max(manual.value.lower, Math.min(manual.value.upper, map.value)) : manual.value.value
    const difference = Math.abs(comparison - map.value)
    if (difference > 0) {
      const displayed = Number(difference.toPrecision(12))
      discrepancy = { severity: 'information', difference, unit: 'sq_ft',
        message: manual.value.kind === 'range'
          ? `The Home Layout calculation is ${displayed} sq ft outside your entered area range.`
          : `Your entered area differs from the Home Layout calculation by ${displayed} sq ft.` }
    }
  }
  return { mapCalculated: map, override: manual, effective, discrepancy }
}

export async function readJobMeasurements(repository: MeasurementRepository, jobId: string) {
  const { job, layout, settings } = await repository.getMeasurementContext(jobId)
  const map = layout ? extractMapMeasurements(layout) : null
  const preferences = settings ?? createMeasurementSettings()
  const source = map?.source ?? null
  const assemblies = preferences.assemblyLinks.map(link => {
    const assembly = job.envelope.ceilings.find(ceiling => ceiling.id === link.ceilingId) ?? null
    const objects = link.objects.map(ref => (link.category === 'KNEE WALL' ? map?.kneeWall.objects : map?.attic.objects)?.find(object =>
      object.reference.floorId === ref.floorId && object.reference.objectId === ref.objectId) ?? null)
    const status = !assembly || !map || link.layoutId !== map.source.layoutId ||
      objects.some(object => !object || (link.category !== 'KNEE WALL' && (!('classification' in object) || object.classification !== link.category)))
      ? 'reference_missing_or_changed' : link.layoutRevision !== map.source.layoutRevision ? 'layout_changed' : 'current'
    return { link, assembly, objects, status }
  })
  return {
    jobId, auditRevision: job.revision, settingsRevision: settings?.revision ?? null,
    settings: preferences, map,
    building: resolveBuildingMeasurements(map, job),
    conditionedArea: resolveArea(map?.conditionedArea ?? null, job.building.conditionedArea, source),
    attic: {
      FLAT: resolveArea(map?.attic.netFlatArea ?? null, preferences.overrides.FLAT, source),
      SLOPE: resolveArea(map?.attic.slopeArea ?? null, preferences.overrides.SLOPE, source),
      VAULT: resolveArea(map?.attic.vaultArea ?? null, preferences.overrides.VAULT, source),
    },
    kneeWall: {
      surfaceArea: resolveArea(map?.kneeWall.surfaceArea ?? null, preferences.overrides['KNEE WALL'], source),
      objects: map?.kneeWall.objects ?? [],
    },
    assemblies,
  }
}
