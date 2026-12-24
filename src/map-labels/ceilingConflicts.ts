import { sortFloorsByPresetOrder } from '../constants/floors.ts'
import { area, bounds, clip, eps, merge, minus, type Shape } from '../model3d/geometry.ts'
import { footprint, levelHeightOf, levelType } from '../model3d/plan.ts'
import { openSides, roomRole } from '../model3d/specialSpaces.ts'
import type { FloorData, MapEntity, Project } from '../types.ts'
import { atticAreaMetadata, ceilingEnds, hasRaisedCeiling, isCutout } from '../utils/atticAreas.ts'
import { pathEntity, usable } from '../utils/paths.ts'

const regular = (floor: FloorData) => !['ATTIC', 'BASEMENT_CRAWLSPACE'].includes(levelType(floor))

// The regular level whose ceilings this level sits on.
export function levelBelow(project: Project, floor: FloorData): FloorData | undefined {
  if (!regular(floor)) return undefined
  const levels = sortFloorsByPresetOrder(project.floors).filter(regular)
  return levels[levels.findIndex((item) => item.id === floor.id) - 1]
}
// Shared floor area only. Rooms that merely touch along an edge do not overlap.
export const overlapsRoom = (a: MapEntity, b: MapEntity) => area(clip(footprint(a), footprint(b))) > eps

export interface CeilingConflict {
  room: MapEntity
  below: MapEntity[]
  shape: Shape
  areaFt2: number
  peakFt: number
  storyFt: number
  // Identifies the exact overlap, so "keep as drawn" stops applying once either room changes.
  signature: string
}

export function ceilingConflicts(project: Project, floor: FloorData): CeilingConflict[] {
  const lower = levelBelow(project, floor)
  if (!lower) return []
  const storyFt = levelHeightOf(lower, floor)
  const raised = lower.entities.filter((e) => hasRaisedCeiling(e) && !openSides(roomRole(e)) && ceilingEnds(e).high > storyFt + eps)
  if (!raised.length) return []
  const cut = merge(...floor.entities.filter(isCutout).map(footprint))
  let owned: Shape = cut
  // The newest room owns an overlap, matching the area totals, so one overlap is only asked about once.
  return [...floor.entities].reverse().flatMap((room) => {
    if (room.type !== 'rectangle' || isCutout(room)) return []
    const free = minus(footprint(room), owned)
    owned = merge(owned, footprint(room))
    const below = raised.filter((e) => free.length && area(clip(free, footprint(e))) > eps)
    if (!below.length) return []
    const shape = clip(free, merge(...below.map(footprint)))
    const signature = JSON.stringify([shape.flat(2).map((point) => point.map((n) => Math.round(n * 100) / 100)), below.map((e) => [e.id, ceilingEnds(e).low, ceilingEnds(e).high])])
    if (room.metadata.ceilingOverlapKept === signature) return []
    return [{ room, below, shape, areaFt2: area(shape), peakFt: Math.max(...below.map((e) => ceilingEnds(e).high)), storyFt, signature }]
  })
}

const openSpace = { color: 'YELLOW', unconditioned: true, ceilingType: 'none' } as const

// Adds the attic area or opening over just the overlapping part, or null when that part cannot be drawn on the grid.
export function resolveConflict(conflict: CeilingConflict, choice: 'attic' | 'open' | 'keep', newId: () => string): MapEntity[] | null {
  const { room, shape, signature } = conflict
  if (choice === 'keep') return [{ ...room, metadata: { ...room.metadata, ceilingOverlapKept: signature } }]
  const label = choice === 'attic' ? 'VAULT' : 'OPEN SPACE'
  const metadata = choice === 'attic' ? atticAreaMetadata() : { ...openSpace }
  if (area(footprint(room)) - conflict.areaFt2 < eps) {
    const { shapeType, vertices } = room.metadata
    return [{ ...room, label, metadata: { ...(shapeType === undefined ? {} : { ...room.metadata, shapeType, vertices }), ...metadata, atticArea: metadata.atticArea } }]
  }
  const parts: MapEntity[] = []
  for (const piece of shape) {
    const { x, y, X, Y } = bounds([piece])
    const base: MapEntity = { id: newId(), type: 'rectangle', x, y, width: X - x, height: Y - y, rotation: 0, label, metadata: { ...metadata } }
    if (Math.abs(area([piece]) - base.width * base.height) < eps) {
      if (![x, y, X, Y].every(Number.isInteger)) return null
      parts.push(base)
      continue
    }
    const ring = piece[0].map(([px, py]) => ({ x: px, y: py }))
    const points = ring.length > 1 && ring[0].x === ring.at(-1)!.x && ring[0].y === ring.at(-1)!.y ? ring.slice(0, -1) : ring
    if (piece.length > 1 || !usable(points, true)) return null
    parts.push(pathEntity(base, points, true))
  }
  return parts
}
