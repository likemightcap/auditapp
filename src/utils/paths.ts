import type { MapEntity, Point } from '../types'
export function vertices(e: MapEntity): Point[] {
  try {
    const pts = JSON.parse(String(e.metadata.vertices))
    if (Array.isArray(pts) && pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return pts
  } catch {
    /* Invalid imported paths are rejected by the layout parser. */
  }
  return []
}
export const worldVertices = (e: MapEntity) => vertices(e).map((p) => ({ x: p.x + e.x, y: p.y + e.y }))
export const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y
export function pathEntity(source: MapEntity, points: Point[], closed = false): MapEntity {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const x = Math.min(...xs),
    y = Math.min(...ys)
  return {
    ...source,
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
    type: closed ? 'rectangle' : source.type,
    metadata: {
      ...source.metadata,
      shapeType: closed ? 'polygon' : 'path',
      vertices: JSON.stringify(points.map((p) => ({ x: p.x - x, y: p.y - y }))),
    },
  }
}
export const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
export function usable(points: Point[], closed: boolean) {
  if (
    points.length < (closed ? 3 : 2) ||
    points.some((p) => !Number.isInteger(p.x) || !Number.isInteger(p.y))
  )
    return false
  const n = points.length
  if (closed && new Set(points.map((p) => p.x + ',' + p.y)).size !== n) return false
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = points[i],
      b = points[(i + 1) % n]
    if (same(a, b)) return false
    if (!closed) continue
    for (let j = i + 1; j < n; j++) {
      const c = points[j],
        d = points[(j + 1) % n]
      if (same(b, c) || same(a, d)) continue
      if (
        Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
        Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
        Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
        Math.max(c.y, d.y) < Math.min(a.y, b.y)
      )
        continue
      if (cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0) return false
    }
  }
  return !closed || points.some((p) => cross(points[0], points[1], p) !== 0)
}
export const stairNames = { stairs: 'Stairs', atticStairs: 'Attic Stairs', atticHatch: 'Attic Hatch' }
export const isStair = (type: string): type is keyof typeof stairNames => Object.hasOwn(stairNames, type)

export function bilcoFits(e: MapEntity, entities: MapEntity[]) {
  if (e.type !== 'door' || e.metadata.doorKind !== 'bilco') return true
  const host = entities.find((r) => r.type === 'rectangle' && r.id === e.metadata.hostRectId)
  if (!host || host.metadata.shapeType) return false
  const edge = e.metadata.edge
  const horizontal = edge === 'top' || edge === 'bottom'
  const x = horizontal ? e.x - e.width / 2 : e.x - (edge === 'left' ? 4 : 0)
  const y = horizontal ? e.y - (edge === 'top' ? 4 : 0) : e.y - e.width / 2
  const right = x + (horizontal ? e.width : 4),
    bottom = y + (horizontal ? 4 : e.width)
  if (
    horizontal
      ? x < host.x || right > host.x + host.width || e.y !== host.y + (edge === 'bottom' ? host.height : 0)
      : y < host.y || bottom > host.y + host.height || e.x !== host.x + (edge === 'right' ? host.width : 0)
  )
    return false
  return !entities.some(
    (r) =>
      r.type === 'rectangle' &&
      r.id !== host.id &&
      r.x < right &&
      r.y < bottom &&
      r.x + r.width > x &&
      r.y + r.height > y,
  )
}
