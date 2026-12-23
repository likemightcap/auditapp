import { answered, valueOf, type Field } from '../../domain/audit/fields.ts'
import { atticEntranceSchema, ceilingSchema, insulationSchema, type AuditJob } from '../../domain/audit/model.ts'
import { identifier } from '../../domain/audit/schema.ts'
import { catalogs } from '../../domain/options/catalogs.ts'
import type { AtticCategory, MapMeasurements, MeasurementSettingsInput, ObjectReference } from '../../measurements/model.ts'
import { resolveArea } from '../../measurements/MeasurementBridge.ts'

export const atticCategories = ['FLAT', 'SLOPE', 'KNEE WALL', 'VAULT'] as const
const ceilingTypes = { FLAT: 'flat', SLOPE: 'sloped', 'KNEE WALL': 'knee_wall', VAULT: 'vaulted' } as const
export const thicknessPresets = ['0', '3.5', '5.5', '6', '8', '10', '12', '14', '16'] as const
export const rValuePresets = ['0', '11', '13', '15', '19', '21', '30', '38', '49', '60'] as const
export const spacingPresets = ['12', '16', '19.2', '24'] as const
export const entranceDimensionPresets = ['18', '22', '24', '30', '36'] as const

export function ceilingCategory(type: Field<string>): AtticCategory | null {
  const code = valueOf(type)
  return atticCategories.find(category => ceilingTypes[category] === code) ?? null
}

export function createAtticAssembly(job: AuditJob, category: AtticCategory) {
  const ceiling = ceilingSchema.create()
  ceiling.id = identifier.create()
  ceiling.type = answered(ceilingTypes[category])
  if (job.envelope.attics.length === 1) ceiling.atticId = answered(job.envelope.attics[0].id)
  const insulation = insulationSchema.create()
  insulation.id = identifier.create()
  ceiling.insulation.push(insulation)
  job.envelope.ceilings.push(ceiling)
  return ceiling
}

export function createAtticEntrance(job: AuditJob) {
  const entrance = atticEntranceSchema.create()
  entrance.id = identifier.create()
  if (job.envelope.attics.length === 1) entrance.atticId = answered(job.envelope.attics[0].id)
  job.envelope.entrances.push(entrance)
  return entrance
}

export function atticArea(map: MapMeasurements | null, settings: MeasurementSettingsInput | null, category: AtticCategory) {
  const metric = map && { FLAT: map.attic.netFlatArea, SLOPE: map.attic.slopeArea,
    'KNEE WALL': map.kneeWall.surfaceArea, VAULT: map.attic.vaultArea }[category]
  return resolveArea(metric ?? null, settings?.overrides[category] ?? { state: 'unanswered' }, map?.source ?? null)
}

export function atticCoverage(job: AuditJob, category: AtticCategory, total: number | null, settings: MeasurementSettingsInput | null) {
  const ceilings = job.envelope.ceilings.filter(ceiling => ceilingCategory(ceiling.type) === category)
  const areas = ceilings.map(ceiling => {
    const area = valueOf(ceiling.area)
    return area?.kind === 'exact' || area?.kind === 'estimate' ? area.value : null
  })
  const assigned = areas.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const links = ceilings.flatMap(ceiling => {
    const link = settings?.assemblyLinks.find(item => item.ceilingId === ceiling.id && item.category === category)
    return link ? link.objects.map(ref => ({ ...ref, ceilingId: ceiling.id })) : []
  })
  const duplicates = links.filter((ref, index) => links.some((other, otherIndex) =>
    otherIndex < index && other.ceilingId !== ref.ceilingId && other.floorId === ref.floorId && other.objectId === ref.objectId))
  const overlap = duplicates.length > 0
  return {
    assigned, incomplete: areas.some(value => value === null), overlap,
    remaining: total === null || overlap ? null : total - assigned,
    exceeds: total !== null && assigned - total > Math.max(1e-8, Math.abs(total) * 1e-10),
  }
}

export function availableAtticObjects(map: MapMeasurements | null, category: AtticCategory): ObjectReference[] {
  return category === 'KNEE WALL' ? map?.kneeWall.objects.map(item => item.reference) ?? [] :
    map?.attic.objects.filter(item => item.classification === category && item.area.status === 'valid')
      .map(item => item.reference) ?? []
}

export const insulationOptions = catalogs.insulationTypes

// Knee walls are framed as walls; the other attic assemblies follow the ceiling or roof.
export const framingChoices = (category: AtticCategory | null) => catalogs.framingTypes.filter(option =>
  category === 'KNEE WALL' ? option.code !== 'joist' && option.code !== 'truss' : option.code !== 'stud')
