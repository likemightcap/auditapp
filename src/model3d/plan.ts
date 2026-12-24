import type { Project, FloorData, MapEntity } from '../types.ts'
import { inferFloorPresetFromName, sortFloorsByPresetOrder } from '../constants/floors.ts'
import { kneeWall, linkOpenSpaces, openSides, roomRole } from './specialSpaces.ts'
import { isOpenSpace } from '../utils/rectanglePresets.ts'
import { ceilingEnds, isAtticArea, isAtticLevel, isCutout } from '../utils/atticAreas.ts'
import { bumpOutWorldPolygon } from '../utils/calculations.ts'
import { getCapeCodGeometry, isCapeCodCeiling } from '../utils/capeCodCeiling.ts'
import {
  area,
  bounds,
  clip,
  eps,
  merge,
  minus,
  polygon,
  rect,
  type Shape,
  type Plane,
  type Ring,
} from './geometry.ts'

export interface Zone {
  floor: FloorData
  source: MapEntity
  layer: string
  role:
    | 'garage'
    | 'crawl'
    | 'basement'
    | 'slab'
    | 'attic'
    | 'story'
    | 'open'
    | 'knee'
    | 'sunroom'
    | 'porch'
    | 'carport'
  conditioned: boolean
  shape: Shape
  base: number
  bottom: number
  top: number
  order: number
}
export interface Cell extends Zone {
  height: Plane
  // Bottom of a thin attic assembly that follows the room ceiling.
  seat?: Plane
  // The roof rises above that ceiling and leaves attic space between them.
  raised?: boolean
  room?: Cell
}
export const levelType = (floor: FloorData) => floor.floorPreset ?? inferFloorPresetFromName(floor.name)
// Marked attic areas share a level with living space, so they get their own layer beside that story.
export const isLevelAttic = (zone: Pick<Zone, 'role' | 'floor' | 'source'>) =>
  zone.role === 'attic' && isAtticArea(zone.source) && !isAtticLevel(zone.floor)
export const standard = (e: MapEntity) => Math.max(1, Number(e.metadata.standardHeightFt ?? 8))
export const footprint = (e: MapEntity) => {
  if (e.metadata.shapeType === 'polygon' || e.metadata.shapeType === 'bumpout') return merge(polygon(bumpOutWorldPolygon(e).map((p) => [p.x, p.y])))
  return merge(rect(e.x, e.y, e.x + e.width, e.y + e.height))
}

function loop(floor: FloorData): Shape {
  if (floor.wallSegments.length < 3) return []
  const points = new Map(floor.wallPoints.map((p) => [p.id, p]))
  const segments = new Set(floor.wallSegments)
  const start = floor.wallSegments[0].startPointId
  let id = start
  const ring: Ring = []
  while (segments.size) {
    const p = points.get(id)
    const edge = [...segments].find((s) => s.startPointId === id || s.endPointId === id)
    if (!p || !edge) return []
    ring.push([p.x, p.y])
    id = edge.startPointId === id ? edge.endPointId : edge.startPointId
    segments.delete(edge)
  }
  return id === start ? merge(polygon(ring)) : []
}

// Split into affine planes at the same dividers as the editor. In the vertical
// cathedral preset the arrows run along y, so the ridge itself runs along x.
export function ceilingParts(zone: Zone): Cell[] {
  const e = zone.source,
    m = e.metadata,
    type = m.ceilingType ?? 'standard'
  if (zone.role === 'attic' || zone.order < 0 || type === 'standard' || type === 'none')
    return [{ ...zone, height: () => zone.top }]
  const cape = isCapeCodCeiling(type) ? getCapeCodGeometry(e) : null
  const alongY = cape ? cape.horizontal : !type.endsWith('-horizontal')
  const { x, y, X, Y } = bounds(footprint(e))
  const size = alongY ? Y - y : X - x
  const lo = zone.base + Number(m.lowHeightFt ?? 8),
    hi = zone.base + Number(m.highHeightFt ?? 12)
  const split = cape?.slopeWidthFt ?? size / 2
  const sections = type.startsWith('sloped')
    ? [[0, size, hi, lo]]
    : [
        [0, split, lo, hi],
        [split, size - split, hi, hi],
        [size - split, size, hi, lo],
      ]
  return sections.flatMap(([a, b, h, k]) => {
    if (b - a < eps) return []
    const shape = clip(zone.shape, alongY ? rect(x, y + a, X, y + b) : rect(x + a, y, x + b, Y))
    const height: Plane = (u, v) => h + ((k - h) * ((alongY ? v - y : u - x) - a)) / (b - a)
    return shape.length ? [{ ...zone, shape, height }] : []
  })
}

// Height from this level's floor to the underside of the one above.
export function levelHeightOf(floor: FloorData, above: FloorData | undefined, rects = floor.entities.filter((e) => e.type === 'rectangle')) {
  const upper = above && levelType(above) !== 'ATTIC' ? above : undefined
  // A double-height room is not the datum for the entire next floor.
  const voids = upper ? merge(...upper.entities.filter(isOpenSpace).map(footprint)) : []
  const main = rects.filter(
    (e) => !isAtticArea(e) && roomRole(e) === 'story' && (!voids.length || minus(footprint(e), voids).length),
  )
  // The next floor rests on the rooms beneath it. A taller room beside the stack, with nothing above it,
  // keeps its own ceiling without lifting that floor. An edge in common is not a room beneath.
  const resting = upper
    ? merge(...upper.entities.filter((e) => e.type === 'rectangle' && !isCutout(e)).map(footprint), loop(upper))
    : []
  const supporting = resting.length ? main.filter((e) => area(clip(footprint(e), resting)) > eps) : []
  // Slope ends can be saved in either order; the next floor meets the lower one.
  const heights = (supporting.length ? supporting : main.length ? main : rects.filter((e) => !isAtticArea(e))).map((e) =>
    e.metadata.ceilingType && !['standard', 'none'].includes(e.metadata.ceilingType)
      ? ceilingEnds(e).low
      : standard(e),
  )
  return voids.length && !main.length
    ? Math.max(1, Math.min(9, (Math.max(...heights) - 1) / 2))
    : Math.max(1, ...heights)
}

export function readPlan(project: Project, warnings: Set<string>) {
  const zones: Zone[] = []
  let story = 0,
    base = 0
  const levels = sortFloorsByPresetOrder(project.floors)
  for (const [index, floor] of levels.entries()) {
    const preset = levelType(floor),
      foundation = preset === 'BASEMENT_CRAWLSPACE',
      attic = preset === 'ATTIC'
    const rects = floor.entities.filter((e) => e.type === 'rectangle' && Math.abs(e.width * e.height) > eps)
    let wallShape: Shape = []
    if (floor.wallSegments.length) {
      wallShape = loop(floor)
      if (!wallShape.length)
        warnings.add(
          'Open or branched wall lines are shown in Plans only. Close a wall loop or add a rectangle to model that area.',
        )
      else {
        const { x, y, w, d } = bounds(wallShape)
        rects.push({
          id: 'wall-loop',
          type: 'rectangle',
          x,
          y,
          width: w,
          height: d,
          rotation: 0,
          label: '',
          metadata: { standardHeightFt: project.averageCeilingHeightFt || 8 },
        })
      }
    }
    if (!rects.length) continue
    const levelHeight = levelHeightOf(floor, foundation || attic ? undefined : levels[index + 1], rects)
    let covered: Shape = []
    const order = foundation ? -1 : story
    // A recently drawn area takes precedence over an overlapping earlier one.
    // Attic storage annotations are cut out of the insulation measurement by
    // the audit. They are not additional upper stories.
    const priority = [...rects].reverse().sort((a, b) => Number(isCutout(b)) - Number(isCutout(a)))
    for (const e of priority) {
      const levelAttic = !attic && !foundation && isAtticArea(e)
      if ((attic || levelAttic) && /storage/i.test(e.label) && rects.length > 1) continue
      const raw = e.id === 'wall-loop' ? wallShape : footprint(e)
      const shape = minus(raw, covered)
      if (!shape.length) continue
      covered = merge(covered, shape)
      const role = foundation
        ? /slab/i.test(e.label)
          ? 'slab'
          : /crawl/i.test(e.label)
            ? 'crawl'
            : 'basement'
        : attic || levelAttic
          ? 'attic'
          : roomRole(e)
      const layer = levelAttic ? 'Attic' + story : role === 'story' ? 'Story' + story : role[0].toUpperCase() + role.slice(1)
      const conditioned =
        !floor.unconditioned &&
        !e.metadata.unconditioned &&
        role !== 'slab' &&
        role !== 'open' &&
        role !== 'knee' &&
        !openSides(role)
      const floorZ = foundation
        ? role === 'slab'
          ? -0.63
          : -standard(e) - 0.63
        : (attic || levelAttic) && story
          ? base - 1
          : base
      const bottom = foundation ? floorZ : story && role !== 'attic' ? floorZ - 1 : floorZ
      const top = foundation ? 0 : floorZ + (e.metadata.ceilingType === 'none' ? levelHeight : standard(e))
      zones.push({ floor, source: e, role, layer, conditioned, base: floorZ, bottom, top, shape, order })
      if (role === 'knee')
        warnings.add('Knee-wall height and eave direction are estimated from the adjoining room.')
      if (openSides(role)) warnings.add('Open sides, beams and post spacing are illustrative.')
      if (role === 'sunroom')
        warnings.add(
          'Sunroom glazing between mapped openings is illustrative and excluded from the window count.',
        )
      if (role === 'garage' && conditioned)
        warnings.add(
          'A garage is marked conditioned in the plan. Its thermal treatment follows that setting.',
        )
    }
    if (!attic && !foundation) {
      base += levelHeight + 1
      story++
    }
  }
  if (!zones.length)
    throw new Error('Draw at least one footprint or a closed wall loop before opening the 3D model.')
  const shape = merge(...zones.map((r) => r.shape)),
    box = bounds(shape)
  if (!Number.isFinite(area(shape)) || !area(shape))
    throw new Error('Check the floor dimensions and try again.')
  const cells = zones.flatMap(ceilingParts).map((c) => (c.role === 'knee' ? kneeWall(c, zones) : c))
  return { zones, shape, box, parts: linkOpenSpaces(cells, warnings) }
}
