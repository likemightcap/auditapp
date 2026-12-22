import type { MapEntity, Point } from '../types.ts'
import { area, minus, polygon, rect } from '../model3d/geometry.ts'
import { bumpOutWorldPolygon } from '../utils/calculations.ts'

export function stairHost(e: MapEntity, entities: MapEntity[]) {
  const left = e.x - e.width / 2,
    top = e.y - e.height / 2,
    right = left + e.width,
    bottom = top + e.height
  return entities.find((r) => {
    if (r.type !== 'rectangle') return false
    if (r.metadata.shapeType === 'polygon' || r.metadata.shapeType === 'bumpout') {
      const outline = polygon(bumpOutWorldPolygon(r).map((p) => [p.x, p.y]))
      return area(minus(rect(left, top, right, bottom), outline)) < 1e-6
    }
    return (
      left >= Math.min(r.x, r.x + r.width) &&
      right <= Math.max(r.x, r.x + r.width) &&
      top >= Math.min(r.y, r.y + r.height) &&
      bottom <= Math.max(r.y, r.y + r.height)
    )
  })
}

// Traverse only touching faces on the same side of a straight wall.
export function windowRun(e: MapEntity, rectangles: MapEntity[]) {
  if (e.type !== 'window' || !e.metadata.edge) return
  const edge = e.metadata.edge,
    horizontal = edge === 'top' || edge === 'bottom'
  const spans = rectangles
    .filter((r) => r.type === 'rectangle' && !['bumpout', 'polygon'].includes(String(r.metadata.shapeType)))
    .map((r) => {
      const x = Math.min(r.x, r.x + r.width),
        y = Math.min(r.y, r.y + r.height)
      const line = horizontal
        ? y + (edge === 'bottom' ? Math.abs(r.height) : 0)
        : x + (edge === 'right' ? Math.abs(r.width) : 0)
      const start = horizontal ? x : y
      return { id: r.id, line, start, end: start + Math.abs(horizontal ? r.width : r.height) }
    })
  const host = spans.find((s) => s.id === e.metadata.hostRectId)
  if (!host) return
  const members = [host]
  let { start, end } = host
  for (let i = 0; i < members.length; i++)
    for (const s of spans) {
      if (s.line !== host.line || s.start > end || s.end < start || members.includes(s)) continue
      members.push(s)
      start = Math.min(start, s.start)
      end = Math.max(end, s.end)
    }
  return { horizontal, start, end, members }
}

export function windowAt(point: Point, entities: MapEntity[], padding: number) {
  let hit: MapEntity | undefined,
    best = Infinity
  for (const e of entities) {
    if (e.type !== 'window') continue
    const a = (e.rotation * Math.PI) / 180,
      x = point.x - e.x,
      y = point.y - e.y
    const distance = Math.hypot(
      Math.max(0, Math.abs(x * Math.cos(a) + y * Math.sin(a)) - Math.abs(e.width) / 2),
      x * Math.sin(a) - y * Math.cos(a),
    )
    if (distance <= padding && distance < best) {
      hit = e
      best = distance
    }
  }
  return hit
}

export function rehostWindow(e: MapEntity, entities: MapEntity[]) {
  if (e.type !== 'window') return e
  const run = windowRun(e, entities)
  if (!run) return e
  const axis = run.horizontal ? e.x : e.y
  const host = run.members.find((s) => s.start <= axis && s.end >= axis)
  return host && host.id !== e.metadata.hostRectId
    ? { ...e, metadata: { ...e.metadata, hostRectId: host.id } }
    : e
}
