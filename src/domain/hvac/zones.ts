import { answered, valueOf } from '../audit/fields.ts'
import { hvacZoneSchema, type AuditJob, type HvacSystem, type HvacZone } from '../audit/model.ts'
import { coolingApplies, heatingApplies, type Applicability } from '../validation/applicability.ts'
import { polygonFloorMetrics, bumpOutWorldPolygon, conditionedRectangleCells, cutoutCells } from '../../utils/calculations.ts'
import { isAtticArea } from '../../utils/atticAreas.ts'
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
  // The 1 ft cells this space owns ("x,y"); bump-outs keep their own outline instead.
  cells: string[]
}
export interface LayoutSpaces {
  floors: { id: string; name: string; spaces: ConditionedSpace[]; areaFt2: number }[]
  byKey: Map<string, ConditionedSpace>
  totalAreaFt2: number
}

export const isConditionedFloor = (floor: FloorData) => !floor.unconditioned
// World-space outline of a space, using the map's own bump-out geometry.
export function spaceOutline(entity: MapEntity): { x: number; y: number }[] {
  if (['polygon','bumpout'].includes(String(entity.metadata.shapeType))) return bumpOutWorldPolygon(entity)
  const x1 = Math.min(entity.x, entity.x + entity.width), x2 = Math.max(entity.x, entity.x + entity.width)
  const y1 = Math.min(entity.y, entity.y + entity.height), y2 = Math.max(entity.y, entity.y + entity.height)
  return [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }]
}
export const isConditionedRectangle = (entity: MapEntity) => entity.type === 'rectangle' && !entity.metadata.unconditioned && !isAtticArea(entity)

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
    for (const cell of cutoutCells(floor.entities)) owners.delete(cell)
    const cells = new Map<string, string[]>()
    for (const [cell, owner] of owners) (cells.get(owner) ?? cells.set(owner, []).get(owner)!).push(cell)
    const rooms = floor.entities.filter(e => e.type === 'rectangle')
    const exact = rooms.some(e => e.metadata.shapeType === 'polygon') ? polygonFloorMetrics(rooms) : null
    const spaces = rectangles.map(entity => ({
      floorId: floor.id, objectId: entity.id, floorName: floor.name,
      label: entity.label.trim(), entity, areaFt2: exact ? exact.areas.get(entity.id) ?? 0 : cells.get(entity.id)?.length ?? 0,
      cells: ['polygon','bumpout'].includes(String(entity.metadata.shapeType)) ? [] : cells.get(entity.id) ?? [],
    }))
    for (const space of spaces) result.byKey.set(spaceKey(space), space)
    result.floors.push({ id: floor.id, name: floor.name, spaces, areaFt2: exact?.surface ?? owners.size })
    result.totalAreaFt2 += exact?.surface ?? owners.size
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
  // Manual zone percentages are fixed; the remaining share is estimated by area across the other
  // participating zones and the conditioned area that no zone serves for this mode.
  const loads = (mode: LoadMode) => {
    const service = summaries.map(summary => zoneService(job, summary.zone.id, mode))
    const manuals = summaries.map(summary => valueOf(mode === 'heating' ? summary.zone.heatingLoadPercent : summary.zone.coolingLoadPercent) ?? null)
    // Overlapping zones share the space they both serve, so each conditioned space adds up to its area once.
    const covering = new Map<string, number>()
    summaries.forEach((summary, index) => {
      if (!mapped || service[index] === 'not_served') return
      for (const space of summary.spaces) covering.set(spaceKey(space), (covering.get(spaceKey(space)) ?? 0) + 1)
    })
    const participating = summaries.map((summary, index) => mapped && service[index] !== 'not_served'
      ? summary.spaces.reduce((sum, space) => sum + space.areaFt2 / (covering.get(spaceKey(space)) ?? 1), 0) : 0)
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
  // A space in several zones still counts once toward the zoned area.
  const assigned = new Set(job.hvacZones.flatMap(zone => zone.spaces.map(spaceKey)))
  const assignedAreaFt2 = [...layout.byKey.values()].reduce((sum, space) => sum + (assigned.has(spaceKey(space)) ? space.areaFt2 : 0), 0)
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
// A space may belong to several zones, so one zone's membership never removes another's.
export function applyZoneSpaces(job: AuditJob, drafts: readonly ZoneSpaceDraft[], project: Project | null) {
  const current = new Set(layoutSpaces(project).byKey.keys())
  for (const draft of drafts) {
    let zone = job.hvacZones.find(item => item.id === draft.id)
    if (!zone) {
      zone = hvacZoneSchema.create()
      zone.id = draft.id
      job.hvacZones.push(zone)
    }
    const seen = new Set<string>()
    zone.spaces = draft.spaces.filter(space => {
      const key = spaceKey(space)
      if (!current.has(key) || seen.has(key)) return false
      seen.add(key)
      return true
    }).map(space => ({ floorId: space.floorId, objectId: space.objectId }))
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

// ---- Merged zone outlines -------------------------------------------------------------------
// Touching spaces of one zone on one floor are welded into a single region with one label.
export interface ZoneShape {
  path: string
  // Top-left corner of the region, where its zone badge is drawn; null when another shape carries the badge.
  anchor: { x: number; y: number } | null
  width: number
  height: number
  // How many lower-numbered zones also cover this region; each extra layer is drawn one step further inset.
  level: number
}
export interface ZoneOverlay { number: number; color: string; dashed: boolean; shapes: ZoneShape[] }
type Cell = { x: number; y: number }
const cellKey = (x: number, y: number) => `${x},${y}`
const round = (value: number) => Math.round(value * 100) / 100

function connectedCells(keys: readonly string[]): Cell[][] {
  const remaining = new Set(keys)
  const parts: Cell[][] = []
  for (const start of keys) {
    if (!remaining.delete(start)) continue
    const part: Cell[] = []
    const queue = [start]
    while (queue.length) {
      const [x, y] = queue.pop()!.split(',').map(Number)
      part.push({ x, y })
      for (const next of [cellKey(x + 1, y), cellKey(x - 1, y), cellKey(x, y + 1), cellKey(x, y - 1)])
        if (remaining.delete(next)) queue.push(next)
    }
    parts.push(part)
  }
  return parts
}

function traceLoops(part: readonly Cell[]): Point2[][] {
  const has = new Set(part.map(cell => cellKey(cell.x, cell.y)))
  type Edge = { a: Point2; b: Point2; used: boolean }
  const out = new Map<string, Edge[]>()
  const all: Edge[] = []
  const add = (ax: number, ay: number, bx: number, by: number) => {
    const edge = { a: { x: ax, y: ay }, b: { x: bx, y: by }, used: false }
    const key = cellKey(ax, ay)
    out.set(key, [...out.get(key) ?? [], edge])
    all.push(edge)
  }
  for (const { x, y } of part) {
    if (!has.has(cellKey(x, y - 1))) add(x, y, x + 1, y)
    if (!has.has(cellKey(x + 1, y))) add(x + 1, y, x + 1, y + 1)
    if (!has.has(cellKey(x, y + 1))) add(x + 1, y + 1, x, y + 1)
    if (!has.has(cellKey(x - 1, y))) add(x, y + 1, x, y)
  }
  const loops: Point2[][] = []
  for (const first of all) {
    if (first.used) continue
    const loop: Point2[] = []
    let edge: Edge | undefined = first
    while (edge) {
      edge.used = true
      loop.push(edge.a)
      if (cellKey(edge.b.x, edge.b.y) === cellKey(first.a.x, first.a.y)) break
      edge = out.get(cellKey(edge.b.x, edge.b.y))?.find(candidate => !candidate.used)
    }
    // Drop vertices that sit on a straight run.
    loops.push(loop.filter((point, index) => {
      const before = loop[(index + loop.length - 1) % loop.length], after = loop[(index + 1) % loop.length]
      return (point.x - before.x) * (after.y - point.y) - (point.y - before.y) * (after.x - point.x) !== 0
    }))
  }
  return loops
}
type Point2 = { x: number; y: number }
const signedArea = (loop: readonly Point2[]) => loop.reduce((sum, point, index) => {
  const next = loop[(index + 1) % loop.length]
  return sum + point.x * next.y - next.x * point.y
}, 0) / 2
const loopPath = (loop: readonly Point2[]) => `M${loop.map(point => `${round(point.x)} ${round(point.y)}`).join('L')}Z`
const topLeft = (loop: readonly Point2[]) => loop.reduce((best, point) =>
  point.y < best.y || point.y === best.y && point.x < best.x ? point : best)

const EPSILON = 1e-4
const pointKey = (point: Point2) => `${Math.round(point.x / EPSILON)},${Math.round(point.y / EPSILON)}`
const contains = (loop: readonly Point2[], point: Point2) => {
  let inside = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j]
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

// Welds loops (all oriented the same way) into outer outlines and holes: edges are split where another
// loop has a vertex on them, edges shared by two loops (opposite directions) cancel, and the rest is retraced.
function weldLoops(loops: readonly Point2[][]): Point2[][] {
  const vertices = loops.flat()
  const segments = new Map<string, { a: Point2; b: Point2 }>()
  for (const loop of loops) {
    loop.forEach((a, index) => {
      const b = loop[(index + 1) % loop.length]
      const length = Math.hypot(b.x - a.x, b.y - a.y)
      const cuts = vertices.filter(point => {
        const along = ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (length * length)
        const offset = Math.abs((point.x - a.x) * (b.y - a.y) - (point.y - a.y) * (b.x - a.x)) / length
        return offset < EPSILON && along > EPSILON / length && along < 1 - EPSILON / length
      }).map(point => ({ point, along: Math.hypot(point.x - a.x, point.y - a.y) }))
        .sort((p, q) => p.along - q.along)
      const chain = [a, ...cuts.map(cut => cut.point), b]
      for (let i = 0; i + 1 < chain.length; i++) {
        if (pointKey(chain[i]) === pointKey(chain[i + 1])) continue
        segments.set(`${pointKey(chain[i])}>${pointKey(chain[i + 1])}`, { a: chain[i], b: chain[i + 1] })
      }
    })
  }
  const remaining = [...segments.entries()].filter(([key, segment]) =>
    !segments.has(`${pointKey(segment.b)}>${pointKey(segment.a)}`) && key).map(([, segment]) => ({ ...segment, used: false }))
  const outgoing = new Map<string, typeof remaining>()
  for (const segment of remaining) outgoing.set(pointKey(segment.a), [...outgoing.get(pointKey(segment.a)) ?? [], segment])
  const welded: Point2[][] = []
  for (const first of remaining) {
    if (first.used) continue
    const loop: Point2[] = []
    let segment: typeof first | undefined = first
    while (segment) {
      segment.used = true
      loop.push(segment.a)
      if (pointKey(segment.b) === pointKey(first.a)) break
      segment = outgoing.get(pointKey(segment.b))?.find(candidate => !candidate.used)
    }
    const clean = loop.filter((point, index) => {
      const before = loop[(index + loop.length - 1) % loop.length], after = loop[(index + 1) % loop.length]
      return Math.abs((point.x - before.x) * (after.y - point.y) - (point.y - before.y) * (after.x - point.x)) > EPSILON
    })
    if (clean.length >= 3) welded.push(clean)
  }
  return welded
}

export function zoneShapes(spaces: readonly ConditionedSpace[]): ZoneShape[] {
  const cellKeys = spaces.flatMap(space => space.cells)
  const loops = cellKeys.length ? traceLoops(connectedCells(cellKeys).flat()) : []
  // Bump-outs keep their true outline and weld with whatever they touch, just like rectangles.
  for (const space of spaces) {
    if (!['polygon','bumpout'].includes(String(space.entity.metadata.shapeType))) continue
    const outline = spaceOutline(space.entity)
    loops.push(signedArea(outline) < 0 ? [...outline].reverse() : outline)
  }
  const welded = weldLoops(loops)
  const outers = welded.filter(loop => signedArea(loop) > 0)
  const holes = welded.filter(loop => signedArea(loop) < 0)
  return outers.map(outer => {
    const inside = holes.filter(hole => {
      const owner = outers.filter(candidate => contains(candidate, hole[0]))
        .reduce<Point2[] | null>((best, candidate) => !best || signedArea(candidate) < signedArea(best) ? candidate : best, null)
      return owner === outer
    })
    const xs = outer.map(point => point.x), ys = outer.map(point => point.y)
    return { path: [outer, ...inside].map(loopPath).join(''), anchor: topLeft(outer),
      width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), level: 0 }
  })
}

// Overlays for one floor, from zones saved in the audit and the layout's conditioned spaces.
// A space shared by several zones is outlined once per zone, each one layer further inset in zone order.
export function zoneOverlays(zones: Pick<AuditJob, 'hvacZones'>['hvacZones'], project: Project | null | undefined,
  floorId: string): ZoneOverlay[] {
  const layout = layoutSpaces(project)
  const overlays: ZoneOverlay[] = []
  const members = zones.map(zone => new Set(zone.spaces.filter(ref => ref.floorId === floorId).map(spaceKey)))
  zones.forEach((zone, index) => {
    const spaces = zone.spaces.filter(ref => ref.floorId === floorId)
      .flatMap(ref => layout.byKey.get(spaceKey(ref)) ?? [])
    const levels = new Map<number, ConditionedSpace[]>()
    for (const space of spaces) {
      const level = members.slice(0, index).filter(other => other.has(spaceKey(space))).length
      levels.set(level, [...levels.get(level) ?? [], space])
    }
    const shapes = [...levels.entries()].sort(([a], [b]) => a - b)
      .flatMap(([level, group]) => zoneShapes(group).map(shape => ({ ...shape, level })))
    if (shapes.length) overlays.push({ number: index + 1, ...zoneStyle(index + 1), shapes })
  })
  return overlays
}

export interface ZoneMarkupOptions {
  idPrefix: string
  // Screen-pixel sizes; the markup is drawn in world units inside the scaled map group.
  inset: number
  width: number
  radius: number
  fillOpacity?: number
  minBadgePx?: { width: number; height: number }
  emphasis?: number
  // Outlines (and fills) or numbered badges only; the map stacks them at different heights.
  parts?: 'both' | 'lines' | 'badges'
  // Every overlay competing for badge space when only some of them are drawn by this call.
  badgeContext?: readonly ZoneOverlay[]
}
const BADGE_GAP = 3
// Inset outline (masked to the inside of each merged region) plus one numbered badge per region.
// Badges are placed in zone order and slide sideways past any badge already placed, so they never overlap.
export function zoneOverlayMarkup(overlays: readonly ZoneOverlay[], zoom: number, options: ZoneMarkupOptions): string {
  const px = (value: number) => round(value / zoom)
  const parts: string[] = []
  const layerStep = options.width * 1.6 + 2
  const placed = new Map<string, Point2>()
  const claimed: Point2[] = []
  const spacing = (options.radius * 2 + BADGE_GAP) / zoom
  for (const overlay of options.badgeContext ?? overlays) {
    overlay.shapes.forEach((shape, index) => {
      const big = !options.minBadgePx || shape.width * zoom > options.minBadgePx.width && shape.height * zoom > options.minBadgePx.height
      if (!shape.anchor || !big) return
      const offset = (options.radius + 5 + shape.level * layerStep) / zoom
      let x = shape.anchor.x + offset
      const y = shape.anchor.y + offset
      for (let attempt = 0; attempt < 12 && claimed.some(other => Math.hypot(other.x - x, other.y - y) < spacing); attempt++) x += spacing
      claimed.push({ x, y })
      placed.set(`${overlay.number}/${index}`, { x, y })
    })
  }
  overlays.forEach((overlay, o) => overlay.shapes.forEach((shape, i) => {
    const id = `${options.idPrefix}-${o}-${i}`
    const lines = options.parts !== 'badges'
    const dash = overlay.dashed ? ` stroke-dasharray="${px(10)} ${px(6)}"` : ''
    const fill = options.fillOpacity
      ? `<path d="${shape.path}" fill="${overlay.color}" fill-opacity="${options.fillOpacity}" fill-rule="evenodd"/>` : ''
    const width = options.width * (options.emphasis ?? 1)
    const inset = options.inset + shape.level * layerStep
    if (lines) parts.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000">`
      + `<path d="${shape.path}" fill="#fff" fill-rule="evenodd"/>`
      + `<path d="${shape.path}" fill="none" stroke="#000" stroke-width="${px(inset * 2)}" stroke-linejoin="miter"/></mask>`
      + fill
      + `<path d="${shape.path}" fill="none" stroke="${overlay.color}" stroke-width="${px((inset + width) * 2)}"`
      + ` stroke-linejoin="miter" mask="url(#${id})"${dash}/>`)
  }))
  if (options.parts !== 'lines') for (const overlay of overlays) overlay.shapes.forEach((_, index) => {
    const position = placed.get(`${overlay.number}/${index}`)
    if (!position) return
    const { x, y } = position
    parts.push(`<g transform="translate(${round(x)} ${round(y)}) scale(${Number((1 / zoom).toPrecision(6))})">`
      + `<circle r="${options.radius}" fill="${overlay.color}" stroke="#fff" stroke-width="1.5"/>`
      + `<text text-anchor="middle" dominant-baseline="central" fill="#fff" font-family="system-ui,-apple-system,Segoe UI,sans-serif"`
      + ` font-weight="800" font-size="${round(options.radius * 1.3)}">${overlay.number}</text></g>`)
  })
  return parts.join('')
}
