import {
  area,
  bounds,
  clip,
  contains,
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
import type { Assembly, Construction } from './construction.ts'
import { BOARD, cavity, rim } from './framing.ts'
import { isLevelAttic, type Cell } from './plan.ts'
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

const illustrativeRafters: Assembly = {
  title: 'Roof', framing: 'rafter', depthIn: 5.5, spacingIn: 24, insulation: null, solid: false,
  framingText: '2×6 rafters, 24 in on center (illustrative)', insulationText: '',
  recorded: { framing: false, insulation: false }, note: '', link: { subsection: 'attics' },
}

export function ceilingAssembly(c: Cell, construction: Construction): Assembly {
  const kind = c.source.label.trim().toUpperCase()
  const type = String((c.room ?? c).source.metadata.ceilingType ?? '')
  if (c.role === 'attic' && (!c.seat || (c.raised && kind === 'FLAT'))) return construction.flat
  if (c.role === 'attic' && kind.startsWith('SLOPE')) return construction.slope
  if (kind.startsWith('VAULT') && c.role === 'attic') return construction.vault
  return type.startsWith('cathedral') ? construction.vault : construction.slope
}

export function roof(
  state: BuildState,
  c: Cell,
  shape: Shape,
  limit: Shape,
  skin: Shape,
  underside?: Plane,
  deck: Shape = shape,
) {
  const { house, shell, used, pins, warnings } = state
  const { role } = c
  const target = c.room ?? c
  const source = target.source
  const ceiling = c.seat ?? c.height
  const garage = role === 'garage',
    attic = role === 'attic'
  const h = underside ?? c.height
  const sx = h(1, 0) - h(0, 0),
    sy = h(0, 1) - h(0, 0)
  const sloping = Math.abs(sx) + Math.abs(sy) > eps
  const alongSlope = Math.abs(sx) >= Math.abs(sy)
  const layer = garage ? 'GarageRoof' : isLevelAttic(c) ? c.layer + 'Roof' : attic ? 'Roof' : 'Cover' + c.order
  const assembly = ceilingAssembly(c, state.construction)
  const lumber = Math.min(1.25, assembly.depthIn / 12)
  // Framing above a sloped ceiling fills the space between the drywall and the roof deck.
  const framed = sloping && !garage && (Boolean(c.seat) || attic || skin.length > 0)
  const deckThick = 0.13
  const thick = garage ? 0.29
    : c.seat && !c.raised ? Math.max(0.42, BOARD + lumber - 0.24 + deckThick)
    : attic ? 0.42
    : framed ? Math.max(0.58, BOARD + lumber + deckThick)
    : sloping ? 0.58 : 0.32
  const body = (x: number, y: number): Vector => [x, y, h(x, y)]
  const holes: Shape[] = []
  for (const e of c.room ? [...c.room.floor.entities, ...c.floor.entities] : c.floor.entities) {
    if (e.type !== 'skylight' || used.has(e) || !contains(shape, e.x, e.y)) continue
    const { x, y } = e
    // Under a taller roof the opening keeps its measured size at the ceiling.
    const lean = c.raised ? ceiling : h
    const w = Math.abs(e.width) / 2 / Math.hypot(1, lean(1, 0) - lean(0, 0)),
      d = Math.abs(e.height) / 2 / Math.hypot(1, lean(0, 1) - lean(0, 0))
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
    // A light well joins the ceiling opening to the taller roof.
    if (c.raised) edges(pane(0), (a, b) => house.quad('Drywall', point(b, ceiling(...b)), point(a, ceiling(...a)), point(a, h(...a)), point(b, h(...b))))
    if (target.conditioned)
      shell
        .group(target.layer, name)
        .plate('BoundaryGlass', clip(skin, pane(0)), (u, v) => [u, v, ceiling(u, v)])
  }
  if (c.seat) {
    const open = minus(deck, ...holes)
    house
      .group(c.layer, c.raised ? 'Attic above sloped ceiling' : 'Ceiling-following attic')
      .plate('Drywall', open, (x, y) => [x, y, ceiling(x, y)], z(BOARD))
    cavity(house, c.layer, open, (x, y) => ceiling(x, y) + BOARD, alongSlope, assembly, lumber, open, c.raised ? 1.5 : 0)
  }
  const exposed = minus(extend(shape, limit, garage ? 0.53 : attic ? 0.78 : sloping ? 0.7 : 0.32), ...holes)
  house.group(layer, garage ? 'Garage roof' : attic ? 'Main roof' : sloping ? 'Sloped roof' : 'Roof cap')
  if (framed) {
    const deckFace: Plane = (x, y) => h(x, y) + thick - deckThick
    house.plate('Shingle', exposed, (x, y) => [x, y, deckFace(x, y)], z(deckThick), 'Fascia', 'Sheathing')
    rim(house, 'Fascia', exposed, h, thick - deckThick, 0.09)
    if (!c.seat && skin.length) {
      const inside = minus(shape, ...holes)
      house.group(layer, 'Sloped ceiling').plate('Drywall', inside, body, z(BOARD))
      cavity(house, layer, inside, (x, y) => h(x, y) + BOARD, alongSlope, assembly, lumber)
    } else if (!c.seat || c.raised) {
      // Roof framing over a flat ceiling is not part of the audit, so it stays a plain illustration.
      cavity(house, layer, minus(exposed, ...holes), (x, y) => deckFace(x, y) - 0.458, alongSlope, illustrativeRafters, 0.458, [])
    }
    house.group(layer, attic ? 'Main roof' : 'Sloped roof')
  } else house.plate('Shingle', exposed, body, z(thick), 'Fascia', 'Limewash')
  const pos = ([x, y]: Point, d: number): Vector => [x, y, h(x, y) + thick + d]
  edges(exposed, (a, b) => house.beam('Verge', pos(a, 0), pos(b, 0), 0.076, 0.084))
  if (skin.length) {
    shell
      .group(target.layer, 'Exposed ceiling')
      .plate(c.raised ? 'ToAttic' : sloping ? 'Vault' : c.seat ? 'ToAttic' : 'OuterWall', minus(skin, ...holes), (u, v) => [
        u,
        v,
        ceiling(u, v),
      ])
  }
  if (sloping && (!attic || c.room) && !garage && (target.role === 'story' || target.role === 'open')) {
    const { cx, cy } = bounds(shape)
    const type = String(source.metadata.ceilingType ?? '')
    if (!pins.some((p) => p.layer === layer && p.mode === 'front') && sy <= 0) {
      const title =
        type.startsWith('cathedral') || (c.seat && /^vault/i.test(c.source.label))
          ? 'Cathedral wing'
          : type.startsWith('cape-cod')
            ? 'Cape Cod ceiling'
            : 'Sloped ceiling'
      const count = target.floor.entities.filter(
        (e) => e.type === 'skylight' && e.metadata.hostRectId === source.id,
      ).length
      const heights = shape.flat(2).map((p) => ceiling(...p) - target.base)
      const low = Math.round(Math.min(...heights) * 10) / 10
      const high = Math.round(Math.max(...heights) * 10) / 10
      const detail =
        low + '–' + high + ' ft' + (count ? ' · ' + count + ' skylight' + (count === 1 ? '' : 's') : '')
      pins.push({ layer, mode: 'front', title, detail, position: point([cx, cy], h(cx, cy) + thick) })
      pins.push({
        layer: target.layer,
        mode: 'top',
        title,
        detail,
        position: point([cx, cy], ceiling(cx, cy)),
      })
      const peak = shape.flat(2).sort((a, b) => h(...b) - h(...a))[0]
      pins.push({
        layer,
        mode: peak[0] >= bounds(limit).cx ? 'right' : 'left',
        title: title.replace('wing', 'peak'),
        detail: high + ' ft above floor',
        position: point(peak, h(...peak)),
      })
    }
  }
}
