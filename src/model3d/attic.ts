import { atticPresetFor } from '../utils/rectanglePresets.ts'
import { area, bounds, clip, eps, merge, minus, type Shape } from './geometry.ts'
import { ceilingParts, type Cell } from './plan.ts'
import { gables } from './roof.ts'
import { openSides } from './specialSpaces.ts'

const hasPitch = (c: Cell) =>
  Math.abs(c.height(1, 0) - c.height(0, 0)) + Math.abs(c.height(0, 1) - c.height(0, 0)) > eps
const kind = (c: Cell) => c.source.label.trim().toUpperCase()
const pitched = (c: Cell) => /^(SLOPE[D]?|VAULT(ED)?)$/.test(kind(c))

// Use one affine plane per ceiling facet. The attic bottom, sheathing,
// thermal trace, openings and cut faces must all use the same plane.
function following(attic: Cell, room: Cell, shape: Shape): Cell {
  const seat = room.height
  const base = Math.min(...shape.flat(2).map((p) => seat(...p)))
  return { ...attic, shape, base, bottom: base, seat, room, height: (x, y) => seat(x, y) + 0.24 }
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
  for (const a of input.filter((c) => c.role === 'attic')) {
    let remaining = a.shape
    rooms = rooms.flatMap((room) => {
      if (!remaining.length || room.order < 0 || room.order >= a.order) return [room]
      const shape = clip(remaining, room.shape)
      if (area(shape) < eps) return [room]
      remaining = minus(remaining, shape)
      if (openSides(room.role) || room.role === 'knee') return [room]
      if (hasPitch(room) || room.source.metadata.ceilingType?.startsWith('cape-cod')) {
        profiled.push(following(a, room, shape))
        if (kind(a) === 'FLAT' && hasPitch(room))
          warnings.add(
            'A Flat attic area crosses a pitched ceiling. The model follows the ceiling below. Check the attic preset in 2D before using its insulation area.',
          )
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
      for (const face of facets) profiled.push(following(a, face, face.shape))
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
  return [...rooms.sort((a, b) => a.order - b.order), ...levels.flatMap((order) => gables(flat.filter((c) => c.order === order))), ...profiled]
}
