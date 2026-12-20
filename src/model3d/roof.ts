import {
  area,
  bounds,
  clip,
  contains,
  courses,
  edges,
  eps,
  merge,
  minus,
  point,
  polygon,
  positive,
  rect,
  z,
  type Plane,
  type Point,
  type Shape,
  type Vector,
} from './geometry.ts'
import type { Cell } from './plan.ts'
import type { BuildState } from './walls.ts'

// Model gables from the roof footprint, never from a file name or a known
// address. Extend a projecting gable into the larger adjoining roof, then keep
// the higher of the intersecting planes to form the two valleys.
export function gables(input: Cell[]): Cell[] {
  const candidates: Cell[] = []
  const outline = merge(...input.map((c) => c.shape))
  for (const c of input) {
    const b = bounds(c.shape)
    let { x, y, X, Y } = b
    const alongY = b.w >= b.d
    for (const main of input) {
      const r = bounds(main.shape)
      if (main === c || area(main.shape) <= area(c.shape)) continue
      if (!alongY && r.x <= x && r.X >= X) {
        if (Math.abs(r.Y - y) < eps) y = r.cy
        if (Math.abs(r.y - Y) < eps) Y = r.cy
      } else if (alongY && r.y <= y && r.Y >= Y) {
        if (Math.abs(r.X - x) < eps) x = r.cx
        if (Math.abs(r.x - X) < eps) X = r.cx
      }
    }
    const span = Math.min(b.w, b.d) / 2,
      rise = Math.min(span * 0.77, 8)
    const ridge = c.bottom + 0.65 + rise
    for (const sign of [1, -1]) {
      const end = sign === 1
      const part = alongY
        ? end
          ? rect(x, y, X, b.cy)
          : rect(x, b.cy, X, Y)
        : end
          ? rect(x, y, b.cx, Y)
          : rect(b.cx, y, X, Y)
      const height: Plane = (u, v) => ridge + (sign * rise * (alongY ? v - b.cy : u - b.cx)) / span
      const shape = clip(outline, part)
      if (shape.length) candidates.push({ ...c, shape, height })
    }
  }
  return candidates.flatMap((a, i) => {
    let shape = a.shape
    for (const [j, b] of candidates.entries()) {
      if (i === j) continue
      const overlap = clip(shape, b.shape)
      if (!overlap.length) continue
      const higher: Plane = (x, y) => b.height(x, y) - a.height(x, y)
      if (overlap.flat(2).every((p) => Math.abs(higher(...p)) < eps)) {
        if (i > j) shape = minus(shape, overlap)
      } else shape = minus(shape, positive(overlap, higher))
    }
    return shape.length ? [{ ...a, shape }] : []
  })
}

// Only extend along exposed eaves. Keep party walls and valleys flush.
function extend(shape: Shape, limit: Shape, amount: number) {
  const margins: Shape[] = []
  edges(shape, ([x, y], [X, Y]) => {
    const len = Math.hypot(X - x, Y - y),
      dx = (X - x) / len,
      dy = (Y - y) / len
    if (contains(limit, (x + X) / 2 + dy * 0.02, (y + Y) / 2 - dx * 0.02)) return
    const p = (l: number, d: number): Point => [x + l * dx + d * dy, y + l * dy - d * dx]
    const from = contains(limit, x - dx * 0.02 - dy * 0.01, y - dy * 0.02 + dx * 0.01) ? 0 : -amount
    const to = contains(limit, X + dx * 0.02 - dy * 0.01, Y + dy * 0.02 + dx * 0.01) ? len : len + amount
    margins.push(polygon([p(from, 0), p(to, 0), p(to, amount), p(from, amount)]))
  })
  return merge(shape, minus(merge(...margins), limit))
}

export function roof(state: BuildState, c: Cell, shape: Shape, limit: Shape, skin: Shape, underside?: Plane) {
  const { house, shell, used, pins, warnings } = state
  const { role, source } = c
  const garage = role === 'garage',
    attic = role === 'attic'
  const h = underside ?? c.height
  const sx = h(1, 0) - h(0, 0),
    sy = h(0, 1) - h(0, 0)
  const sloping = Math.abs(sx) + Math.abs(sy) > eps
  const layer = garage ? 'GarageRoof' : attic ? 'Roof' : 'Cover' + c.order
  const thick = garage ? 0.29 : attic ? 0.42 : sloping ? 0.58 : 0.32
  const body = (x: number, y: number): Vector => [x, y, h(x, y)]
  const holes: Shape[] = []
  for (const e of c.floor.entities) {
    if (e.type !== 'skylight' || used.has(e) || !contains(shape, e.x, e.y)) continue
    const { x, y } = e
    const w = Math.abs(e.width) / 2 / Math.hypot(1, sx),
      d = Math.abs(e.height) / 2 / Math.hypot(1, sy)
    if (Math.min(w, d) < 0.02) continue
    const pane = (a: number) => rect(x - w - a, y - d - a, x + w + a, y + d + a)
    if (area(minus(pane(0), shape)) > eps) {
      warnings.add('A skylight crosses a roof break. Verify the opening in Plans.')
      continue
    }
    const border = Math.min(w / 3, d / 3, 0.11)
    used.set(e, layer)
    holes.push(pane(0))
    pins.push({
      layer: 'roof',
      mode: 'layer',
      position: [x, y, h(x, y) + thick],
      title: 'Skylight',
      detail: e.width + ' × ' + e.height + ' ft',
    })
    const name = 'Skylight · ' + e.width + ' × ' + e.height + ' ft'
    house.group(layer, name)
    house.plate('Verge', minus(pane(0.16), pane(0)), (u, v) => [u, v, h(u, v) + thick - 0.01], z(0.08))
    house.plate('Frame', minus(pane(0), pane(-border)), body, z(thick + 0.23))
    house.plate('Rooflight', pane(-border), (u, v) => [u, v, h(u, v) + thick + 0.1], z(0.085))
    if (c.conditioned)
      shell.group(c.layer, name).plate('BoundaryGlass', clip(skin, pane(0)), (u, v) => [u, v, c.height(u, v)])
  }
  const exposed = minus(extend(shape, limit, garage ? 0.53 : attic ? 0.78 : sloping ? 0.7 : 0.32), ...holes)
  house.group(layer, garage ? 'Garage roof' : attic ? 'Main roof' : sloping ? 'Sloped roof' : 'Roof cap')
  house.plate('Zinc', exposed, body, z(thick), 'Fascia', 'Limewash')
  const pos = ([x, y]: Point, d: number): Vector => [x, y, h(x, y) + thick + d]
  edges(exposed, (a, b) => house.beam('Verge', pos(a, 0), pos(b, 0), 0.076, 0.084))
  courses(exposed, Math.abs(sx) <= Math.abs(sy), 1.47, (a, b) =>
    house.beam('Seam', pos(a, 0.018), pos(b, 0.018), 0.042, 0.058),
  )
  if (skin.length) {
    shell
      .group(c.layer, 'Exposed ceiling')
      .plate(sloping ? 'Vault' : 'OuterWall', minus(skin, ...holes), (u, v) => [u, v, c.height(u, v)])
  }
  if (sloping && !attic && !garage) {
    const { cx, cy } = bounds(shape)
    const type = String(source.metadata.ceilingType ?? '')
    if (!pins.some((p) => p.layer === layer && p.mode === 'front') && sy <= 0) {
      const title = type.startsWith('cathedral')
        ? 'Cathedral wing'
        : type.startsWith('cape-cod')
          ? 'Cape Cod ceiling'
          : 'Sloped ceiling'
      const count = c.floor.entities.filter(
        (e) => e.type === 'skylight' && e.metadata.hostRectId === source.id,
      ).length
      const detail =
        (source.metadata.lowHeightFt ?? 8) +
        '–' +
        (source.metadata.highHeightFt ?? 12) +
        ' ft' +
        (count ? ' · ' + count + ' skylight' + (count === 1 ? '' : 's') : '')
      pins.push({ layer, mode: 'front', title, detail, position: point([cx, cy], h(cx, cy) + thick) })
      pins.push({ layer: c.layer, mode: 'top', title, detail, position: point([cx, cy], c.height(cx, cy)) })
      const peak = shape.flat(2).sort((a, b) => h(...b) - h(...a))[0]
      pins.push({
        layer,
        mode: peak[0] >= bounds(limit).cx ? 'right' : 'left',
        title: title.replace('wing', 'peak'),
        detail: (source.metadata.highHeightFt ?? 12) + ' ft above floor',
        position: point(peak, h(...peak)),
      })
    }
  }
}
