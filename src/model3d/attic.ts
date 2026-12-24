import { atticPresetFor } from '../utils/rectanglePresets.ts'
import { area, bounds, clip, eps, merge, minus, positive, rect, type Plane, type Point, type Shape } from './geometry.ts'
import { ceilingParts, type Cell } from './plan.ts'
import { gables } from './roof.ts'
import { openSides } from './specialSpaces.ts'

const hasPitch = (c: Cell) =>
  Math.abs(c.height(1, 0) - c.height(0, 0)) + Math.abs(c.height(0, 1) - c.height(0, 0)) > eps
const kind = (c: Cell) => c.source.label.trim().toUpperCase()
// Labels that describe attic space an auditor can reach. A Vault is ceiling, framing and roof in one assembly.
const roomy = (c: Cell) => /^(FLAT|SLOPE[D]?)$/.test(kind(c))
const pitched = (c: Cell) => /^(SLOPE[D]?|VAULT(ED)?)$/.test(kind(c))

// Use one affine plane per ceiling facet. The attic bottom, sheathing,
// thermal trace, openings and cut faces must all use the same plane.
function following(attic: Cell, room: Cell, shape: Shape): Cell {
  const seat = room.height
  const base = Math.min(...shape.flat(2).map((p) => seat(...p)))
  return { ...attic, shape, base, bottom: base, seat, room, height: (x, y) => seat(x, y) + 0.24 }
}

// Where a neighboring roof climbs away from one side of an area, the area's own roof can run back until they meet.
const far = 1e4
function behind(shape: Shape, plane: Plane, roof: Cell) {
  const { x, y, X, Y } = bounds(shape)
  return ([[0, -1, rect(x, y - far, X, y)], [0, 1, rect(x, Y, X, Y + far)], [-1, 0, rect(x - far, y, x, Y)], [1, 0, rect(X, y, X + far, Y)]] as const)
    .flatMap(([dx, dy, strip]) => {
      const part = clip(roof.shape, strip)
      if (!part.length) return []
      const along = ([u, v]: Point) => u * dx + v * dy
      const near = Math.min(...part.flat(2).map(along))
      if (Math.abs(near - Math.max(...shape.flat(2).map(along))) > eps) return []
      const climbs = roof.height(dx, dy) - roof.height(0, 0) - (plane(dx, dy) - plane(0, 0))
      const end = Math.max(...part.flat(2).map(along))
      return climbs > eps ? [{ part, ridge: part.flat(2).filter((p) => end - along(p) < eps) }] : []
    })
}
function join(roofs: Cell[], raised: Cell[]) {
  return raised.reduce((all, area) => all.flatMap((roof) => {
    const over = merge(...behind(area.shape, area.height, roof).map(({ part }) => positive(part, (x, y) => area.height(x, y) - roof.height(x, y))))
    if (!over.length) return [roof]
    const rest = minus(roof.shape, over)
    return [...(rest.length ? [{ ...roof, shape: rest }] : []), { ...roof, shape: over, height: area.height }]
  }), roofs)
}

const HEEL = 1
// A Flat or Slope attic can be entered, so its roof is taller than the ceiling below. Each roof plane starts just
// above the low end of the ceiling and climbs faster than it, up to a ridge or the taller wall beside it.
function above(attic: Cell, room: Cell, shape: Shape, facets: Cell[], upper: Cell[], roofs: Cell[]): Cell[] {
  const slopes = facets.filter(hasPitch)
  if (!slopes.length) return [following(attic, room, shape)]
  const heights = facets.flatMap((f) => f.shape.flat(2).map((p) => f.height(...p)))
  const low = Math.min(...heights), high = Math.max(...heights)
  // Over a flat center the two slopes continue until they meet.
  const parts = hasPitch(room)
    ? [{ slope: room, shape }]
    : slopes.map((slope, i) => ({
        slope,
        shape: slopes.reduce((rest, other, j) => i === j ? rest : positive(rest, (x, y) => other.height(x, y) - slope.height(x, y)), shape),
      })).filter((part) => part.shape.length)
  const { x, y, X, Y } = bounds(merge(...facets.map((f) => f.shape)))
  const ridge = Math.max(high, ...(slopes.length > 1 && facets.length > slopes.length
    ? [Math.min(...slopes.map((s) => s.height((x + X) / 2, (y + Y) / 2)))] : []))
  const run = (high - low) / Math.max(...slopes.map((s) => Math.hypot(s.height(1, 0) - s.height(0, 0), s.height(0, 1) - s.height(0, 0))))
  // Stay below the eave of a taller story next door.
  const around = rect(x - 0.1, y - 0.1, X + 0.1, Y + 0.1)
  const eave = Math.min(Infinity, ...upper.filter((c) => clip(c.shape, around).length).flatMap((c) => c.shape.flat(2).map((p) => c.height(...p))))
  const wanted = Math.max(2, Math.min(4, run * 0.35)) - (ridge - high)
  // Meet a larger roof beside it at or below that roof's ridge.
  const meets = parts.flatMap(({ slope, shape }) => roofs.flatMap((roof) => behind(shape, slope.height, roof)
    .flatMap(({ ridge: line }) => line.map((p) => ({ at: slope.height(...p), limit: roof.height(...p) })))))
    .filter(({ at }) => at > low + eps)
    .map(({ at, limit }) => ((limit - HEEL - at) * (ridge - low)) / (at - low))
  const lift = Math.max(ridge > high || meets.length ? 0 : 1, Math.min(wanted, eave - 0.6 - ridge - HEEL, ...meets))
  return parts.map(({ slope, shape }) => ({
    ...following(attic, room, shape),
    raised: true,
    height: (u, v) => {
      const at = slope.height(u, v)
      return at + HEEL + (lift * (at - low)) / (ridge - low)
    },
  }))
}

function estimate(attic: Cell, shape: Shape, base: number) {
  const b = bounds(attic.shape)
  const vault = kind(attic).startsWith('VAULT')
  const source = attic.source
  const type =
    atticPresetFor(source) === (vault ? 'VAULT' : 'SLOPE')
      ? source.metadata.ceilingType
      : vault
        ? b.d > b.w
          ? 'cathedral-horizontal'
          : 'cathedral'
        : b.d > b.w
          ? 'sloped-horizontal'
          : 'sloped'
  const rise = Math.max(1, Math.min(6, Math.min(b.w, b.d) * 0.32))
  const measured = atticPresetFor(source) !== 'FLAT'
  const low = measured ? Number(source.metadata.lowHeightFt ?? 8) : 8
  const high = measured ? Number(source.metadata.highHeightFt ?? 12) : low + rise
  return ceilingParts({
    ...attic,
    role: 'story',
    shape,
    base: base - low,
    source: {
      ...source,
      metadata: { ...source.metadata, ceilingType: type, lowHeightFt: low, highHeightFt: high },
    },
  })
}

// Match by polygon overlap, never array position or a shared rectangle ID.
// Old drawings copied every ceiling as FLAT. A measured pitch takes priority
// for geometry without reclassifying stored insulation measurements.
export function alignAttics(input: Cell[], warnings: Set<string>) {
  let rooms = input.filter((c) => c.role !== 'attic').sort((a, b) => b.order - a.order)
  const flat: Cell[] = [],
    profiled: Cell[] = []
  // Taller roofs wait until the gables they may run into are known.
  const waiting: ((roofs: Cell[]) => Cell[])[] = []
  for (const a of input.filter((c) => c.role === 'attic')) {
    let remaining = a.shape
    rooms = rooms.flatMap((room) => {
      if (!remaining.length || room.order < 0 || room.order >= a.order) return [room]
      const shape = clip(remaining, room.shape)
      if (area(shape) < eps) return [room]
      remaining = minus(remaining, shape)
      if (openSides(room.role) || room.role === 'knee') return [room]
      if (hasPitch(room) || room.source.metadata.ceilingType?.startsWith('cape-cod')) {
        if (roomy(a)) {
          const facets = input.filter((c) => c.source === room.source && c.order === room.order && c.role === room.role)
          const upper = input.filter((c) => c.order > room.order && c.role === 'story')
          waiting.push((roofs) => above(a, room, shape, facets, upper, roofs.filter((c) => c.order === a.order)))
          warnings.add(
            'Attic space above a sloped ceiling is illustrative. If the roof follows the ceiling with no attic space, set that attic area to Vault in 2D.',
          )
        } else profiled.push(following(a, room, shape))
        return [room]
      }
      const base = room.height(0, 0)
      if (!pitched(a)) {
        const adjacent = flat.find((f) => f.source === a.source && f.base === base)
        if (adjacent) adjacent.shape = merge(adjacent.shape, shape)
        else flat.push({ ...a, shape, base, bottom: base })
        return [room]
      }
      warnings.add(
        'An attic slope or vault has no measured pitch below. Its rise and direction are estimated. The audit retains the entered room measurements.',
      )
      const rest = minus(room.shape, shape)
      const facets = estimate(a, shape, base).map((p) => ({ ...room, shape: p.shape, height: p.height }))
      const upper = input.filter((c) => c.order > room.order && c.role === 'story')
      for (const face of facets) {
        if (roomy(a)) waiting.push((roofs) => above(a, face, face.shape, facets, upper, roofs.filter((c) => c.order === a.order)))
        else profiled.push(following(a, face, face.shape))
      }
      return [...(rest.length ? [{ ...room, shape: rest }] : []), ...facets]
    })
    if (remaining.length) {
      if (pitched(a)) {
        warnings.add('An attic profile without a room below uses an estimated pitch.')
        for (const face of estimate(a, remaining, a.base))
          profiled.push({ ...following(a, face, face.shape), room: undefined })
      } else flat.push({ ...a, shape: remaining })
    }
  }
  // Gables join only within one level. An attic beside the upper story never merges with the one above it.
  const levels = [...new Set(flat.map((c) => c.order))]
  const roofs = levels.flatMap((order) => gables(flat.filter((c) => c.order === order)))
  const raised = waiting.flatMap((build) => build(roofs))
  const joined = levels.flatMap((order) => join(roofs.filter((c) => c.order === order), raised.filter((c) => c.order === order)))
  return [...rooms.sort((a, b) => a.order - b.order), ...joined, ...profiled, ...raised]
}
