import { answered, valueOf, type Field } from '../../domain/audit/fields.ts'
import { floorSchema, foundationSchema, insulationSchema, type AuditJob } from '../../domain/audit/model.ts'
import { identifier } from '../../domain/audit/schema.ts'
import type { AtticSnapshot } from './AtticSession'

export type Floor = AuditJob['envelope']['floors'][number]
export type Foundation = AuditJob['envelope']['foundations'][number]
export type FoundationAssembly = Foundation['assemblies'][number]
export type Insulation = Floor['insulation'][number]

export const floorCategories = [
  { code: 'over_garage', label: 'Floor Above Garage' },
  { code: 'cantilever', label: 'Cantilever / Overhang' },
  { code: 'over_crawlspace', label: 'Floor Above Unconditioned Crawlspace' },
  { code: 'other', label: 'Other Exposed / Unconditioned Floor' },
] as const
export const foundationCategories = [
  { code: 'basement', label: 'Basement' },
  { code: 'crawlspace', label: 'Crawlspace' },
  { code: 'slab', label: 'Slab' },
] as const

export function floorTitle(floor: Floor): string {
  return floorCategories.find(item => item.code === valueOf(floor.type))?.label ??
    (valueOf(floor.type) ? 'Floor Assembly' : 'Floor Assembly · Type not entered')
}
export function foundationTitle(foundation: Foundation): string {
  const type = valueOf(foundation.type)
  return type === 'basement' ? 'Basement Assessment' : type === 'crawlspace' ? 'Crawlspace Assessment' :
    type === 'slab' ? 'Slab Assessment' : 'Foundation Type Not Entered'
}
export function foundationAssemblyTitle(assembly: FoundationAssembly, foundation?: Foundation): string {
  switch (valueOf(assembly.type)) {
    case 'rim_joist': return 'Rim Joist Insulation'
    case 'slab': return 'Slab Insulation'
    case 'floor_over': return 'Floor Above Crawlspace Insulation'
    case 'wall': return foundation && valueOf(foundation.type) === 'basement' ? 'Basement Wall Insulation' :
      foundation && valueOf(foundation.type) === 'crawlspace' ? 'Crawlspace Wall Insulation' : 'Foundation Wall Insulation'
    default: return 'Foundation Insulation Assembly'
  }
}

export const measuredValue = (field: Field<{ kind: 'exact' | 'estimate'; value: number; unit: string } |
  { kind: 'range'; lower: number; upper: number; unit: string }>) => {
  const value = valueOf(field)
  return value && value.kind !== 'range' ? value.value : null
}
export function newInsulation() {
  const layer = insulationSchema.create()
  layer.id = identifier.create()
  return layer
}
export function newFloor(type: (typeof floorCategories)[number]['code']): Floor {
  const record = floorSchema.create()
  record.id = identifier.create()
  record.type = answered(type)
  record.insulation.push(newInsulation())
  return record
}
export function newFoundation(type: 'basement' | 'crawlspace' | 'slab'): Foundation {
  const record = foundationSchema.create()
  record.id = identifier.create()
  record.type = answered(type)
  return record
}
export function newUnclassifiedFoundation(): Foundation {
  const record = foundationSchema.create()
  record.id = identifier.create()
  return record
}
export function newFoundationAssembly(type: 'wall' | 'floor_over' | 'rim_joist' | 'slab'): FoundationAssembly {
  const record = foundationAssemblyFactory()
  record.id = identifier.create()
  record.type = answered(type === 'rim_joist' ? 'rim_joist' : type === 'floor_over' ? 'floor_over' : type === 'slab' ? 'slab' : 'wall')
  record.insulation.push(newInsulation())
  return record
}
export function foundationAssemblyApplicable(foundation: Foundation, assembly: FoundationAssembly): boolean {
  const foundationType = valueOf(foundation.type)
  const assemblyType = valueOf(assembly.type)
  if (assemblyType === 'rim_joist') return foundationType === 'basement' || foundationType === 'crawlspace'
  if (foundationType === 'basement') return assemblyType === 'wall' &&
    ['finished_insulated', 'fiberglass_blanket'].includes(valueOf(foundation.wallCondition) ?? '')
  if (foundationType === 'crawlspace') return assemblyType === 'wall'
    ? valueOf(foundation.crawlInsulationConfiguration) === 'exterior_wall'
    : assemblyType === 'floor_over' && valueOf(foundation.crawlInsulationConfiguration) === 'living_floor'
  return foundationType === 'slab' && assemblyType === 'slab' &&
    valueOf(foundation.slabInsulation) === 'insulated'
}
export function foundationAssemblyActions(foundation: Foundation) {
  const type = valueOf(foundation.type)
  const actions: { type: 'wall' | 'floor_over' | 'rim_joist' | 'slab'; label: string }[] = []
  if (type === 'basement' && ['finished_insulated', 'fiberglass_blanket'].includes(valueOf(foundation.wallCondition) ?? ''))
    actions.push({ type: 'wall', label: 'Basement wall' })
  if (type === 'crawlspace' && valueOf(foundation.crawlInsulationConfiguration) === 'exterior_wall')
    actions.push({ type: 'wall', label: 'Crawlspace wall' })
  if (type === 'crawlspace' && valueOf(foundation.crawlInsulationConfiguration) === 'living_floor')
    actions.push({ type: 'floor_over', label: 'Floor above crawlspace' })
  if (type === 'slab' && valueOf(foundation.slabInsulation) === 'insulated')
    actions.push({ type: 'slab', label: 'Slab' })
  if (type === 'basement' || type === 'crawlspace') actions.push({ type: 'rim_joist', label: 'Rim joist' })
  return actions
}
/** What Home Layout shows for one foundation type. It says the type exists; it is never an assessment of it. */
export function detectedFoundation(snapshot: AtticSnapshot, type: 'basement' | 'crawlspace' | 'slab'): { area: number; clear: boolean; note: string } | null {
  const { layout, map } = snapshot
  if (!layout || !map || layout.id !== map.source.layoutId || layout.revision !== map.source.layoutRevision) return null
  const area = map.building.foundation.areas[type]
  if (!area) return null
  const { status, note } = map.building.values[`foundation.${type}`]
  return { area, clear: map.building.foundation.completeCoverage && status === 'valid', note }
}
// Offered as this record's area only when the mapped type is unambiguous.
export function foundationLayoutArea(snapshot: AtticSnapshot, type: 'basement' | 'crawlspace' | 'slab'): number | null {
  const detected = detectedFoundation(snapshot, type)
  return detected?.clear ? detected.area : null
}
function foundationAssemblyFactory(): FoundationAssembly {
  return { id: identifier.create(), type: { state: 'unanswered' }, linearLength: { state: 'unanswered' },
    floorArea: { state: 'unanswered' }, framing: { type: { state: 'unanswered' }, nominalSize: { state: 'unanswered' },
      depth: { state: 'unanswered' }, spacing: { state: 'unanswered' } },
    slabInsulationLocation: { state: 'unanswered' },
    insulation: [], notes: { state: 'unanswered' } } satisfies FoundationAssembly
}
export function garageOverlap(snapshot: AtticSnapshot): number | null {
  const map = snapshot.map
  if (!map || !snapshot.layout || snapshot.layout.id !== map.source.layoutId ||
    snapshot.layout.revision !== map.source.layoutRevision) return null
  const measurement = map.building.values.floorAboveGarageArea
  return measurement.status === 'valid' && typeof measurement.value === 'number' ? measurement.value : null
}
export function cantileverOverlap(snapshot: AtticSnapshot): number | null {
  const map = snapshot.map
  if (!map || !snapshot.layout || snapshot.layout.id !== map.source.layoutId ||
    snapshot.layout.revision !== map.source.layoutRevision) return null
  const measurement = map.building.values.cantileverArea
  return measurement.status === 'valid' && typeof measurement.value === 'number' ? measurement.value : null
}
export function garageCoverage(floors: Floor[], mapped: number | null) {
  const areas = floors.filter(floor => valueOf(floor.type) === 'over_garage').map(floor => measuredValue(floor.area))
  const assigned = areas.reduce<number>((sum, area) => sum + (area ?? 0), 0)
  return { assigned, incomplete: areas.some(area => area === null),
    difference: mapped === null ? null : assigned - mapped }
}
