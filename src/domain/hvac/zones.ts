import { answered, valueOf } from '../audit/fields.ts'
import { hvacZoneSchema, type AuditJob, type HvacSystem, type HvacZone } from '../audit/model.ts'
import { coolingApplies, heatingApplies, type Applicability } from '../validation/applicability.ts'
import { bumpOutWorldPolygon, conditionedRectangleCells } from '../../utils/calculations.ts'
import { sortFloorsByPresetOrder } from '../../constants/floors.ts'
import type { FloorData, MapEntity, Project } from '../../types.ts'

export type LoadMode = 'heating' | 'cooling'
export interface SpaceRef { floorId: string; objectId: string }

// Zone colors avoid the map's rectangle palette (blue, green, red, yellow, white), the
// light-blue canvas and the amber duplicate-floor hatch. Zones past six reuse the palette dashed.
export const ZONE_COLORS = ['#E8590C', '#7048E8', '#D6336C', '#0B7285', '#8F5B2E', '#343A40'] as const
export function zoneStyle(number: number) {
  const index = Math.max(0, number - 1)
  return { color: ZONE_COLORS[index % ZONE_COLORS.length], dashed: index >= ZONE_COLORS.length }
}
export const zoneLabel = (number: number) => `Zone ${number}`
export const zoneNumber = (job: Pick<AuditJob, 'hvacZones'>, zoneId: string) => {
  const index = job.hvacZones.findIndex(zone => zone.id === zoneId)
  return index < 0 ? null : index + 1
}
export const spaceKey = (space: SpaceRef) => `${space.floorId}/${space.objectId}`

export interface ConditionedSpace extends SpaceRef {
  floorName: string
  label: string
  entity: MapEntity
  // Area not covered by a later conditioned rectangle, matching the map's conditioned-area rule.
  areaFt2: number
}
export interface LayoutSpaces {
  floors: { id: string; name: string; spaces: ConditionedSpace[]; areaFt2: number }[]
  byKey: Map<string, ConditionedSpace>
  totalAreaFt2: number
}

export const isConditionedFloor = (floor: FloorData) => !floor.unconditioned
// World-space outline of a space, using the map's own bump-out geometry.
export function spaceOutline(entity: MapEntity): { x: number; y: number }[] {
  if (entity.metadata.shapeType === 'bumpout') return bumpOutWorldPolygon(entity)
  const x1 = Math.min(entity.x, entity.x + entity.width), x2 = Math.max(entity.x, entity.x + entity.width)
  const y1 = Math.min(entity.y, entity.y + entity.height), y2 = Math.max(entity.y, entity.y + entity.height)
  return [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }]
}
export const isConditionedRectangle = (entity: MapEntity) => entity.type === 'rectangle' && !entity.metadata.unconditioned

export function layoutSpaces(project: Project | null | undefined): LayoutSpaces {
  const result: LayoutSpaces = { floors: [], byKey: new Map(), totalAreaFt2: 0 }
  if (!project) return result
  for (const floor of sortFloorsByPresetOrder(project.floors)) {
    if (!isConditionedFloor(floor)) continue
    const owners = new Map<string, string>()
    const rectangles = floor.entities.filter(isConditionedRectangle)
    for (const entity of rectangles) {
      for (const cell of conditionedRectangleCells({ ...floor, entities: [entity] })) owners.set(cell, entity.id)
    }
    const areas = new Map<string, number>()
    for (const owner of owners.values()) areas.set(owner, (areas.get(owner) ?? 0) + 1)
    const spaces = rectangles.map(entity => ({
      floorId: floor.id, objectId: entity.id, floorName: floor.name,
      label: entity.label.trim(), entity, areaFt2: areas.get(entity.id) ?? 0,
    }))
    for (const space of spaces) result.byKey.set(spaceKey(space), space)
    result.floors.push({ id: floor.id, name: floor.name, spaces, areaFt2: owners.size })
    result.totalAreaFt2 += owners.size
  }
  return result
}

export type ZoneService = 'serves' | 'not_served' | 'pending'
export const zoneSystems = (job: Pick<AuditJob, 'hvacSystems'>, zoneId: string) =>
  job.hvacSystems.filter(system => valueOf(system.hvacZoneId) === zoneId)
const applies = (system: HvacSystem, mode: LoadMode): Applicability =>
  mode === 'heating' ? heatingApplies(system) : coolingApplies(system)
export const modeSystems = (job: Pick<AuditJob, 'hvacSystems'>, zoneId: string, mode: LoadMode) =>
  zoneSystems(job, zoneId).filter(system => applies(system, mode) === 'applicable')

// A zone without equipment is still expected to serve both loads until equipment says otherwise.
export function zoneService(job: Pick<AuditJob, 'hvacSystems'>, zoneId: string, mode: LoadMode): ZoneService {
  const states = zoneSystems(job, zoneId).map(system => applies(system, mode))
  if (states.includes('applicable')) return 'serves'
  return !states.length || states.includes('undetermined') ? 'pending' : 'not_served'
}

export interface ZoneLoad {
  estimate: number | null
  manual: number | null
  effective: number | null
  service: ZoneService
}
export interface ZoneSummary {
  zone: HvacZone
  number: number
  color: string
  dashed: boolean
  spaces: ConditionedSpace[]
  staleSpaces: SpaceRef[]
  areaFt2: number
  floors: string[]
  heating: ZoneLoad
  cooling: ZoneLoad
}
export interface ModeTotal { allocated: number; status: 'complete' | 'partial' | 'over' | 'none'; estimated: boolean }
export interface ZoneIssue { zoneId: string | null; severity: 'warning' | 'error'; message: string }
export interface ZoneAllocation {
  zones: ZoneSummary[]
  layout: LayoutSpaces
  mapped: boolean
  assignedAreaFt2: number
  unassignedAreaFt2: number
  unassignedSpaces: ConditionedSpace[]
  heating: ModeTotal
  cooling: ModeTotal
  issues: ZoneIssue[]
}

// Largest-remainder apportionment keeps area estimates as whole percentages that total the target.
function apportion(weights: number[], target: number): number[] {
  const total = weights.reduce((sum, value) => sum + value, 0)
  if (total <= 0 || target <= 0) return weights.map(() => 0)
  const raw = weights.map(value => value / total * target)
  const result = raw.map(Math.floor)
  let remaining = Math.round(target) - result.reduce((sum, value) => sum + value, 0)
  const order = raw.map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index)
  for (const { index } of order) {
    if (remaining <= 0) break
    result[index] += 1
    remaining -= 1
  }
  return result
}
const near = (value: number, target: number) => Math.abs(value - target) < 0.05

function modeTotal(loads: ZoneLoad[]): ModeTotal {
  const known = loads.filter(load => load.effective !== null)
  if (!known.length) return { allocated: 0, status: 'none', estimated: false }
  const allocated = Math.round(known.reduce((sum, load) => sum + (load.effective ?? 0), 0) * 10) / 10
  return { allocated, estimated: known.some(load => load.manual === null),
    status: allocated > 100.05 ? 'over' : near(allocated, 100) && known.length === loads.length ? 'complete' : 'partial' }
}

export function zoneAllocation(job: Pick<AuditJob, 'hvacZones' | 'hvacSystems'>, project: Project | null | undefined): ZoneAllocation {
  const layout = layoutSpaces(project)
  const mapped = layout.totalAreaFt2 > 0
  const summaries = job.hvacZones.map((zone, index) => {
    const spaces: ConditionedSpace[] = []
    const staleSpaces: SpaceRef[] = []
    for (const ref of zone.spaces) {
      const space = layout.byKey.get(spaceKey(ref))
      if (space) spaces.push(space)
      else staleSpaces.push(ref)
    }
    const style = zoneStyle(index + 1)
    return { zone, number: index + 1, color: style.color, dashed: style.dashed, spaces, staleSpaces,
      areaFt2: spaces.reduce((sum, space) => sum + space.areaFt2, 0),
      floors: [...new Set(spaces.map(space => space.floorName))] }
  })
  const assignedAreaFt2 = summaries.reduce((sum, zone) => sum + zone.areaFt2, 0)
  // Manual zone percentages are fixed; the remaining share is estimated by area across the other
  // participating zones and the conditioned area that no zone serves for this mode.
  const loads = (mode: LoadMode) => {
    const service = summaries.map(summary => zoneService(job, summary.zone.id, mode))
    const manuals = summaries.map(summary => valueOf(mode === 'heating' ? summary.zone.heatingLoadPercent : summary.zone.coolingLoadPercent) ?? null)
    const participating = summaries.map((summary, index) => mapped && service[index] !== 'not_served' ? summary.areaFt2 : 0)
    const remainder = Math.max(0, layout.totalAreaFt2 - participating.reduce((sum, value) => sum + value, 0))
    const claimed = manuals.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    const shares = apportion([...participating.map((area, index) => manuals[index] === null ? area : 0), remainder],
      Math.max(0, 100 - claimed))
    return summaries.map((summary, index): ZoneLoad => {
      const manual = manuals[index]
      const estimate = !mapped || service[index] === 'not_served' || summary.areaFt2 === 0 ? null
        : manual === null ? shares[index] : Math.round(participating[index] / layout.totalAreaFt2 * 100)
      return { manual, estimate, service: service[index],
        effective: manual ?? (service[index] === 'not_served' ? 0 : estimate) }
    })
  }
  const heating = loads('heating')
  const cooling = loads('cooling')
  const zones: ZoneSummary[] = summaries.map((summary, index) => ({ ...summary, heating: heating[index], cooling: cooling[index] }))
  const assigned = new Set(job.hvacZones.flatMap(zone => zone.spaces.map(spaceKey)))
  const unassignedSpaces = [...layout.byKey.values()].filter(space => !assigned.has(spaceKey(space)) && space.areaFt2 > 0)
  const result: ZoneAllocation = {
    zones, layout, mapped, assignedAreaFt2, unassignedSpaces,
    unassignedAreaFt2: Math.max(0, layout.totalAreaFt2 - assignedAreaFt2),
    heating: modeTotal(heating), cooling: modeTotal(cooling), issues: [],
  }
  result.issues = zoneIssues(job, result)
  return result
}

export function zoneIssues(job: Pick<AuditJob, 'hvacZones' | 'hvacSystems'>, allocation: ZoneAllocation): ZoneIssue[] {
  const issues: ZoneIssue[] = []
  if (!job.hvacZones.length) return issues
  for (const summary of allocation.zones) {
    const id = summary.zone.id
    const label = zoneLabel(summary.number)
    if (allocation.mapped && !summary.spaces.length)
      issues.push({ zoneId: id, severity: 'warning', message: `${label} has no Home Layout spaces assigned.` })
    if (summary.staleSpaces.length)
      issues.push({ zoneId: id, severity: 'warning', message: `${label}: ${summary.staleSpaces.length} assigned ${
        summary.staleSpaces.length === 1 ? 'space is' : 'spaces are'} no longer conditioned spaces on the map.` })
    if (!zoneSystems(job, id).length)
      issues.push({ zoneId: id, severity: 'warning', message: `${label} has no heating or cooling equipment yet.` })
    for (const mode of ['heating', 'cooling'] as const) {
      const systems = modeSystems(job, id, mode)
      if (systems.length > 1) {
        const shares = systems.map(system => valueOf(mode === 'heating' ? system.zoneHeatingSharePercent : system.zoneCoolingSharePercent))
        const total = shares.reduce<number>((sum, value) => sum + (value ?? 0), 0)
        if (shares.some(value => value === undefined) || !near(total, 100))
          issues.push({ zoneId: id, severity: total > 100.05 ? 'error' : 'warning',
            message: `${label}: split the ${mode} load between its ${systems.length} ${mode} systems (shares total ${Math.round(total)}%).` })
      }
      const load = summary[mode]
      if (load.manual !== null && load.service === 'not_served' && load.manual > 0)
        issues.push({ zoneId: id, severity: 'warning', message: `${label} has a ${mode} load but no ${mode} equipment.` })
    }
  }
  if (allocation.mapped && allocation.unassignedAreaFt2 > 0)
    issues.push({ zoneId: null, severity: 'warning',
      message: `${Math.round(allocation.unassignedAreaFt2).toLocaleString('en-US')} sq ft of conditioned space is not assigned to a zone.` })
  if (allocation.heating.status === 'over' || allocation.cooling.status === 'over')
    issues.push({ zoneId: null, severity: 'error', message: 'Zone load allocations exceed 100%. Adjust the manual percentages.' })
  if (allocation.heating.status === 'partial')
    issues.push({ zoneId: null, severity: 'warning', message: `Heating allocation is incomplete (${allocation.heating.allocated}% assigned); Snugg Pro expects 100%.` })
  if (allocation.heating.status === 'none' && allocation.cooling.status === 'none')
    issues.push({ zoneId: null, severity: 'warning', message: allocation.mapped
      ? 'Load allocations cannot be estimated until zones have Home Layout spaces or manual percentages.'
      : 'Map conditioned spaces in Home Layout or enter zone load percentages manually.' })
  return issues
}

export interface EquipmentLoad { percent: number | null; basis: 'zone' | 'zone_share' | 'equipment' | 'none' }
// The percentage of the whole-home load served by one system, for system-level reporting and
// integrations that expect equipment-level load shares (for example Snugg Pro).
export function equipmentLoad(job: Pick<AuditJob, 'hvacSystems'>, allocation: ZoneAllocation, system: HvacSystem, mode: LoadMode): EquipmentLoad {
  if (applies(system, mode) === 'inapplicable') return { percent: null, basis: 'none' }
  const zoneId = valueOf(system.hvacZoneId)
  if (!zoneId) {
    const legacy = valueOf(mode === 'heating' ? system.heatingLoadPercent : system.coolingLoadPercent)
    return legacy === undefined ? { percent: null, basis: 'none' } : { percent: legacy, basis: 'equipment' }
  }
  const zone = allocation.zones.find(summary => summary.zone.id === zoneId)
  const zoneLoad = zone?.[mode].effective ?? null
  if (zoneLoad === null) return { percent: null, basis: 'none' }
  const peers = modeSystems(job, zoneId, mode)
  if (peers.length <= 1) return { percent: zoneLoad, basis: 'zone' }
  const share = valueOf(mode === 'heating' ? system.zoneHeatingSharePercent : system.zoneCoolingSharePercent)
  return share === undefined ? { percent: null, basis: 'none' }
    : { percent: Math.round(zoneLoad * share) / 100, basis: 'zone_share' }
}

export function createZone(job: AuditJob): HvacZone {
  const zone = hvacZoneSchema.create()
  job.hvacZones.push(zone)
  return zone
}
// Removing a zone keeps its equipment as unassigned records; later zones renumber with their spaces.
export function removeZone(job: AuditJob, zoneId: string) {
  const index = job.hvacZones.findIndex(zone => zone.id === zoneId)
  if (index < 0) throw new Error('This zone changed elsewhere. Review the latest audit before saving.')
  for (const system of zoneSystems(job, zoneId)) assignSystemZone(job, system.id, null)
  job.hvacZones.splice(index, 1)
}
export function assignSystemZone(job: AuditJob, systemId: string, zoneId: string | null) {
  const system = job.hvacSystems.find(item => item.id === systemId)
  if (!system) throw new Error('This equipment changed elsewhere. Review the latest audit before saving.')
  if (zoneId && !job.hvacZones.some(zone => zone.id === zoneId)) throw new Error('This zone no longer exists.')
  if (valueOf(system.hvacZoneId) === (zoneId ?? undefined)) return
  system.hvacZoneId = zoneId ? answered(zoneId) : { state: 'unanswered' }
  system.zoneHeatingSharePercent = { state: 'unanswered' }
  system.zoneCoolingSharePercent = { state: 'unanswered' }
}

export interface ZoneSpaceDraft { id: string; spaces: SpaceRef[] }
// Applies Home Layout zone edits onto the latest saved audit. Existing zones keep their
// equipment, distribution and allocations; only space membership and new zones change.
export function applyZoneSpaces(job: AuditJob, drafts: readonly ZoneSpaceDraft[], project: Project | null) {
  const current = new Set(layoutSpaces(project).byKey.keys())
  const claimed = new Set<string>()
  for (const draft of drafts) {
    let zone = job.hvacZones.find(item => item.id === draft.id)
    if (!zone) {
      zone = hvacZoneSchema.create()
      zone.id = draft.id
      job.hvacZones.push(zone)
    }
    const spaces: SpaceRef[] = []
    for (const space of draft.spaces) {
      const key = spaceKey(space)
      if (!current.has(key) || claimed.has(key)) continue
      claimed.add(key)
      spaces.push({ floorId: space.floorId, objectId: space.objectId })
    }
    zone.spaces = spaces
  }
  for (const zone of job.hvacZones) {
    if (drafts.some(draft => draft.id === zone.id)) continue
    zone.spaces = zone.spaces.filter(space => !claimed.has(spaceKey(space)))
  }
}

export function validateZones(job: AuditJob) {
  for (const zone of job.hvacZones) {
    for (const field of [zone.heatingLoadPercent, zone.coolingLoadPercent]) {
      const value = valueOf(field)
      if (value !== undefined && (value < 0 || value > 100)) throw new Error('Zone load percent must be between 0 and 100.')
    }
  }
  for (const mode of ['heating', 'cooling'] as const) {
    const manual = job.hvacZones.reduce((sum, zone) =>
      sum + (valueOf(mode === 'heating' ? zone.heatingLoadPercent : zone.coolingLoadPercent) ?? 0), 0)
    if (manual > 100.05) throw new Error(`Manual zone ${mode} allocations exceed 100%.`)
    for (const zone of job.hvacZones) {
      const shares = modeSystems(job, zone.id, mode).map(system =>
        valueOf(mode === 'heating' ? system.zoneHeatingSharePercent : system.zoneCoolingSharePercent) ?? 0)
      if (shares.some(value => value < 0 || value > 100) || shares.reduce((sum, value) => sum + value, 0) > 100.05)
        throw new Error(`Equipment ${mode} shares within a zone cannot exceed 100%.`)
    }
  }
}
