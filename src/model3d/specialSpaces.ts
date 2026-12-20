import type { MapEntity } from '../types.ts'
import { isOpenSpace } from '../utils/rectanglePresets.ts'
import { area, bounds, clip, contains, edges, eps, merge, minus, point, type Shape } from './geometry.ts'
import type { Cell, Zone } from './plan.ts'
import type { BuildState } from './walls.ts'

export function roomRole(e: MapEntity): Zone['role'] {
  const label = e.label.trim().toLowerCase().replace(/\s+/g, ' ')
  if (isOpenSpace(e)) return 'open'
  if (/^car[ -]?port$/.test(label)) return 'carport'
  if (/^(?:covered )?(porch|patio|porch\s*\/\s*patio)$/.test(label)) return 'porch'
  if (/^knee[ -]?wall( flat| vertical)?$/.test(label)) return 'knee'
  if (/^sun[ -]?room$/.test(label)) return 'sunroom'
  if (/\bgarage\b/.test(label)) return 'garage'
  return 'story'
}

export const openSides = (role: Zone['role']) => role === 'porch' || role === 'carport'

// A knee-wall footprint runs from a short interior partition down to the
// eave. Prefer the side with the most occupied space immediately beside it.
export function kneeWall(c: Cell, neighbors: Zone[]): Cell {
  const b = bounds(c.shape)
  const living = merge(...neighbors.filter((n) => n.order === c.order && n.conditioned).map((n) => n.shape))
  const rise = Math.min(4, c.top - c.base)
  const candidates = [
    { x: b.x, y: b.y, w: b.w, d: 0, nx: 0, ny: -1, ratio: (_x: number, y: number) => (b.Y - y) / b.d },
    { x: b.x, y: b.Y, w: b.w, d: 0, nx: 0, ny: 1, ratio: (_x: number, y: number) => (y - b.y) / b.d },
    { x: b.x, y: b.y, w: 0, d: b.d, nx: -1, ny: 0, ratio: (x: number) => (b.X - x) / b.w },
    { x: b.X, y: b.y, w: 0, d: b.d, nx: 1, ny: 0, ratio: (x: number) => (x - b.x) / b.w },
  ]
  const score = (p: (typeof candidates)[number]) => {
    const occupied = [0.1, 0.3, 0.5, 0.7, 0.9].filter((t) =>
      contains(living, p.x + t * p.w + 0.05 * p.nx, p.y + t * p.d + 0.05 * p.ny),
    )
    return (p.w + p.d) * (occupied.length + 0.01)
  }
  const highSide = candidates.sort((a, b) => score(b) - score(a))[0]
  return { ...c, top: c.base + rise, height: (x, y) => c.base + 0.5 + (rise - 0.5) * highSide.ratio(x, y) }
}

// Split the lower room at the interstory band only for rendering. Its
// measured height stays on the original entity. Upper windows are positioned
// relative to the adjoining floor even though there is no deck in the void.
export function linkOpenSpaces(input: Cell[], warnings: Set<string>) {
  let parts = input.filter((c) => c.role !== 'open')
  for (const opening of input.filter((c) => c.role === 'open')) {
    let remaining = opening.shape
    const joined: Cell[] = []
    parts = parts.flatMap((c) => {
      if (c.order < 0 || c.order !== opening.order - 1 || openSides(c.role)) return [c]
      const common = clip(remaining, c.shape)
      if (area(common) < eps) return [c]
      remaining = minus(remaining, common)
      const remainder = minus(c.shape, common)
      const measured = common.flat(2).every((p) => c.height(...p) > opening.base + eps)
      if (!measured)
        warnings.add(
          'An Open Space has no tall ceiling below. Its upper wall height is estimated from the adjacent floor.',
        )
      joined.push({
        ...opening,
        shape: common,
        conditioned: c.conditioned,
        height: measured ? c.height : opening.height,
        top: measured ? Math.max(...common.flat(2).map((p) => c.height(...p))) : opening.top,
      })
      return [
        ...(remainder.length ? [{ ...c, shape: remainder }] : []),
        { ...c, shape: common, top: opening.bottom, height: () => opening.bottom },
      ]
    })
    parts.push(...joined)
    if (remaining.length) {
      warnings.add(
        'Part of an Open Space has no room directly below. That portion has no floor or assumed thermal boundary.',
      )
      parts.push({ ...opening, shape: remaining, conditioned: false })
    }
  }
  return parts
}

// Open structures share the house's existing exterior wall. Their remaining
// edges carry posts and beams, including intermediate posts on long spans.
export function supports(state: BuildState, parts: Cell[]) {
  for (const c of parts.filter((p) => openSides(p.role))) {
    const { house } = state
    const other = merge(...parts.filter((p) => p !== c && c.order === p.order).map((p) => p.shape))
    const occupied: Shape = c.shape
    const posts = new Set<string>()
    const inset = Math.min(0.29, bounds(occupied).w / 5, bounds(occupied).d / 5)
    edges(occupied, ([x, y], [X, Y]) => {
      const length = Math.hypot(X - x, Y - y)
      if (length < 2 * inset) return
      const dx = (X - x) / length,
        dy = (Y - y) / length
      if (contains(other, (x + X) / 2 + 0.03 * dy, (y + Y) / 2 - 0.03 * dx)) return
      const at = (d: number): [number, number] => [x + d * dx - inset * dy, y + d * dy + inset * dx]
      const beamAt = (d: number) => point(at(d), c.height(...at(d)) - 0.19)
      house.group(c.layer, 'Canopy beams').beam('Fascia', beamAt(0), beamAt(length), 0.33, 0.38)
      const count = Math.min(80, Math.max(1, Math.ceil(length / (c.role === 'carport' ? 22 : 18))))
      for (let j = 0; j <= count; j++) {
        const p = at(inset + ((length - 2 * inset) * j) / count)
        const key = p.map((n) => n.toFixed(3)).join(',')
        if (posts.has(key) || !contains(occupied, ...p)) continue
        posts.add(key)
        const width = Math.min(0.41, 1.6 * inset)
        house
          .group(c.layer, 'Support posts')
          .beam('Chalk', point(p, c.base), point(p, c.height(...p) - 0.25), width)
        house.beam('Stone', point(p, c.base), point(p, c.base + 0.38), width * 1.35)
      }
    })
  }
}
