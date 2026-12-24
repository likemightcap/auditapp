import { doorType, doorGlassCoverage } from '../shared/openings.ts'
import {
  add,
  area,
  bounds,
  clip,
  courses,
  cross,
  edges,
  eps,
  merge,
  minus,
  point,
  polygon,
  rect,
  scale,
  unit,
  z,
  sub,
  type Material,
  type Mesh,
  type Point,
  type Shape,
  type Vector,
} from './geometry.ts'
import { openSides } from './specialSpaces.ts'
import type { Cell } from './plan.ts'
import type { MapEntity } from '../types.ts'
import type { Construction } from './construction.ts'
import { BOARD, LUMBER, framingName, insulationName, strips } from './framing.ts'

export type Side = { cell: Cell; a: Point; b: Point; length: number; dx: number; dy: number }
export function perimeter(cells: Cell[]) {
  const out: Side[] = []
  for (const cell of cells)
    edges(cell.shape, (a, b) => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      out.push({ a, b, length, dx: (b[0] - a[0]) / length, dy: (b[1] - a[1]) / length, cell })
    })
  return out
}
const contact = (cell: Cell): Material =>
  cell.role === 'garage'
    ? 'ToGarage'
    : cell.role === 'attic' || cell.role === 'knee'
      ? 'ToAtticWall'
      : cell.role === 'crawl' || cell.role === 'basement'
        ? 'ToCrawl'
        : cell.role === 'slab'
          ? 'ToGround'
          : 'OuterWall'

export interface Pin {
  position: Vector
  layer: string
  title: string
  detail: string
  mode: 'front' | 'rear' | 'exploded' | 'top' | 'below' | 'underside' | 'layer' | 'left' | 'right'
}
export type BuildState = {
  construction: Construction
  cells: Cell[]
  house: Mesh
  shell: Mesh
  pins: Pin[]
  used: Map<MapEntity, string>
  warnings: Set<string>
  assumedBays: number
  shared: number
  overGarage: number
  overCrawl: number
  exposed: number
  flat: number
  contacts: Map<string, { overGarage: number; exposed: number }>
}
// Siding and sheathing outside the wall framing.
const SKIN = 0.085
export function walls(state: BuildState, cells: Cell[]) {
  const { house, shell, pins, used } = state
  const sides = perimeter(cells.filter((c) => !openSides(c.role) && (!c.seat || c.raised)))
  const garages = new Set<string>()
  for (const edge of sides) {
    const { a, b, cell: c, length, dx, dy } = edge
    const { role, layer, source, base, conditioned } = c
    const below = c.order < 0,
      attic = role === 'attic',
      garage = role === 'garage'
    const u = unit([dx, dy, 0]),
      n = cross(u, z(1)),
      o = point(a, 0)
    const local = (x: number, h: number, d = 0): Vector => add(add(o, scale(u, x)), add(z(h), scale(n, d)))
    const along = (x: number, y: number) => (x - a[0]) * dx + (y - a[1]) * dy
    const offset = (x: number, y: number) => (x - a[0]) * dy - (y - a[1]) * dx
    const top = (p: Point) => c.height(...p)
    const foot = (cell: Cell, p: Point) => (cell.raised && cell.seat ? cell.seat(...p) : cell.bottom)
    const full = merge(
      polygon([
        [0, foot(c, a)],
        [length, foot(c, b)],
        [length, top(b)],
        [0, top(a)],
      ]),
    )
    let surface = full,
      boundary = conditioned ? full : []
    const adjacent: { shape: Shape; m: Material }[] = []
    let partition: Shape = []
    // Compare vertical polygons on opposing collinear edges across *all*
    // stories. This cancels interior faces beside a two-story vaulted wing.
    for (const other of sides) {
      if (dx * other.dx + dy * other.dy > -0.999999 || Math.abs(offset(...other.a)) > eps) continue
      const s = along(...other.b),
        t = along(...other.a)
      if (t < eps || s > length - eps) continue
      const d = other.cell
      const section = polygon([
        [s, foot(d, other.b)],
        [t, foot(d, other.a)],
        [t, d.height(...other.a)],
        [s, d.height(...other.b)],
      ])
      const common = clip(full, section)
      if (!common.length || area(common) < eps) continue
      if (d.conditioned || (!conditioned && d.order === c.order)) surface = minus(surface, common)
      // Rooms on one level are drawn open to each other. An upper room and a tall room below are not:
      // without an Open Space between them there is a wall.
      if (conditioned && d.conditioned && role === 'story' && d.role === 'story' && c.order > d.order)
        partition = merge(partition, common)
      if (conditioned) {
        boundary = minus(boundary, common)
        if (!d.conditioned) {
          const m = contact(d)
          if (m === 'ToGarage') state.shared += area(common)
          adjacent.push({ shape: common, m })
        }
      }
    }
    if (!surface.length && !boundary.length && !adjacent.length && !partition.length) continue
    const beyond = adjacent.filter((part) => part.m === 'ToAtticWall').reduce((sum, part) => sum + area(part.shape), 0)
    const assembly = state.construction[beyond > area(full) / 2 ? 'knee' : 'wall']
    const framedWall = conditioned && !below && role !== 'sunroom' && !assembly.solid
    const depth = below ? 0.58
      : Math.min(framedWall ? Math.min(1.2, assembly.depthIn / 12) + BOARD + SKIN : 0.37, length / 4)
    const bay = depth - BOARD - SKIN
    // The deck already fills the band below a finished upper floor.
    if (role !== 'open' && !below && base > c.bottom)
      surface = minus(surface, rect(-1, c.bottom - 1, length + 1, base))
    if (below) surface = clip(surface, rect(-1, c.bottom, length + 1, -0.63))
    const key = garage
      ? 'Garage walls'
      : below
        ? 'Foundation wall'
        : attic
          ? 'Gable and eaves'
          : 'Exterior walls'
    const box = (mat: Material, x: number, h: number, X: number, H: number, d: number, D: number) => {
      if (X - x > eps && H - h > eps)
        house.box(mat, local(x, h, d), scale(u, X - x), z(H - h), scale(n, D - d))
    }
    // Inferred gables inherit the story's source, not another set of openings.
    const openings =
      layer === 'Roof'
        ? []
        : c.floor.entities.filter(
            (e) =>
              (e.type === 'door' || e.type === 'window') &&
              Math.abs(offset(e.x, e.y)) < 0.025 &&
              along(e.x, e.y) > -Math.abs(e.width) / 2 &&
              along(e.x, e.y) < length + Math.abs(e.width) / 2,
          )
    const holes: Shape[] = [],
      trim: Shape[] = []
    for (const e of openings) {
      const center = along(e.x, e.y),
        wdw = e.type === 'window',
        w = Math.abs(e.width),
        h = Math.abs(e.height)
      if (w < 0.1 || h < 0.1 || c.role === 'slab') continue
      const l = center - w / 2,
        r = center + w / 2,
        head = Math.min(7, c.height(e.x, e.y) - base - 0.35)
      const sill = base + (wdw ? Math.max(0.06, head - h) : 0),
        j = sill + h
      const hole = rect(l, sill, r, j)
      const cut = clip(hole, surface)
      if (!cut.length || (c.raised && area(minus(hole, surface)) > eps)) continue
      holes.push(hole)
      trim.push(rect(l - 0.15, sill - 0.14, r + 0.15, j + 0.15))
      const name =
        (wdw
          ? 'Window'
          : e.metadata.doorKind === 'bilco'
            ? 'Cellar door'
            : e.metadata.doorKind === 'knee'
              ? 'Knee wall hatch'
              : e.metadata.doorKind === 'double'
                ? 'Double door'
                : e.metadata.doorKind === 'sliding'
                  ? 'Sliding door'
                  : 'Door') +
        ' · ' +
        w +
        ' × ' +
        h +
        ' ft'
      if (conditioned) {
        const path = clip(cut, merge(boundary, ...adjacent.map((r) => r.shape)))
        shell
          .group(layer, name)
          .plate(
            wdw ? 'BoundaryGlass' : e.metadata.doorKind === 'knee' ? 'Access' : 'BoundaryDoor',
            path,
            local,
          )
        if (wdw && w >= 5) {
          shell
            .group(layer, 'Sashes')
            .plate('Frame', clip(path, rect(center - 0.05, sill, center + 0.05, j)), (x, y) =>
              local(x, y, 0.01),
            )
        }
      }
      if (used.has(e) || center < -0.01 || center > length + 0.01) continue
      used.set(e, layer)
      if (j > c.height(e.x, e.y) + 0.005)
        state.warnings.add('An opening is taller than its wall. Verify the opening and ceiling heights.')
      house.group(layer, name)
      if (e.metadata.doorKind === 'bilco') {
        const grade = Math.max(0, base)
        box('Fascia', l, grade, r, grade + 0.48, 0, 4)
        box('Frame', l, grade + 0.48, center - 0.04, grade + 0.56, 0, 4)
        box('Frame', center + 0.04, grade + 0.48, r, grade + 0.56, 0, 4)
      }
      box('Fascia', l - 0.14, sill, l, j + 0.12, -0.11, 0.13)
      box('Fascia', r, sill, r + 0.14, j + 0.12, -0.11, 0.13)
      box('Fascia', l - 0.18, j, r + 0.18, j + 0.14, -0.08, 0.16)
      if (wdw) box('Fascia', l - 0.18, sill - 0.15, r + 0.18, sill, -0.11, 0.22)
      const frame = (mat: Material, x: number, X: number, y: number, Y: number, t: number) => {
        for (const q of [x, X - t]) box(mat, q, y, q + t, Y, -depth, 0.055)
        for (const q of [y, Y - t]) box(mat, x + t, q, X - t, q + t, -depth, 0.055)
      }
      frame('Frame', l, r, sill, j, 0.115)
      if (wdw || e.metadata.doorKind === 'sliding') {
        const count = w >= 5 || !wdw ? 2 : 1
        for (let i = 0; i < count; i++) {
          const x = l + 0.115 + (i * (w - 0.23)) / count,
            X = x + (w - 0.23) / count,
            t = wdw ? 0.058 : 0.175
          frame('Frame', x, X, sill + 0.115, j - 0.115, t)
          if (!wdw && i === 0) {
            const grip = X - t / 2
            for (const y of [sill + h * 0.4, sill + h * 0.54])
              box('Steel', grip - 0.04, y, grip + 0.04, y + 0.06, 0.05, 0.19)
            box('Steel', grip - 0.04, sill + h * 0.4, grip + 0.04, sill + h * 0.54 + 0.06, 0.15, 0.22)
          }
          box(
            role === 'sunroom' ? 'Screen' : 'Glass',
            x + t,
            sill + 0.115 + t,
            X - t,
            j - 0.115 - t,
            -0.17,
            -0.094,
          )
          if (wdw && h >= 3.9) box('Frame', x, j - 1.49, X, j - 1.42, -0.2, 0.045)
        }
      } else if (e.metadata.doorKind === 'knee') {
        box('Ash', l + 0.13, sill + 0.13, r - 0.13, j - 0.13, -depth, 0.02)
        frame('Oak', l + 0.13, r - 0.13, sill + 0.13, j - 0.13, 0.1)
        box('Brass', r - 0.39, sill + h * 0.42, r - 0.28, sill + h * 0.58, -depth - 0.05, 0.09)
      } else {
        const type = doorType(e)
        const material: Material =
          type === 'insulated_steel'
            ? 'Steel'
            : type === 'fiberglass'
              ? 'Fiberglass'
              : type === 'glass'
                ? 'Aluminum'
                : 'Oak'
        const coverage = type === 'glass' ? 'mostly_glass' : doorGlassCoverage(e)
        const count = e.metadata.doorKind === 'double' ? 2 : 1
        for (let i = 0; i < count; i++) {
          const x = l + 0.115 + (i * (w - 0.23)) / count,
            X = x + (w - 0.23) / count
          const bottom = sill + 0.115,
            top = j - 0.115,
            leafHeight = top - bottom
          const rail = Math.min(0.21, (X - x) * 0.12)
          const low = coverage === 'partial' ? bottom + 0.59 * leafHeight : bottom + 0.11 * leafHeight
          const high = top - 0.08 * leafHeight
          if (coverage === 'partial' || coverage === 'mostly_glass') {
            box(material, x, bottom, X, low, -0.2, 0.01)
            box(material, x, high, X, top, -0.2, 0.01)
            for (const edge of [x, X - rail]) box(material, edge, low, edge + rail, high, -0.2, 0.01)
            box('Glass', x + rail, low, X - rail, high, -0.12, -0.08)
          } else box(material, x, bottom, X, top, -0.2, 0.01)
          const handle = i === 0 && (count === 2 || !e.metadata.mirrored) ? X - rail * 0.62 : x + rail * 0.62
          box('Brass', handle - 0.035, sill + h * 0.4, handle + 0.035, sill + h * 0.51, 0.01, 0.12)
          if (count === 2 && i === 0) box('Reveal', X - 0.024, bottom, X + 0.024, top, 0.01, 0.04)
        }
      }
      const facing = Math.abs(dx) > 0.7 ? (dx < 0 ? 'front' : 'rear') : dy < 0 ? 'left' : 'right'
      if (!wdw || facing === 'left' || facing === 'right') {
        const title = wdw
          ? c.order > 0
            ? 'Upper window'
            : 'Window'
          : e.metadata.doorKind === 'knee' || e.metadata.doorKind === 'bilco'
            ? name.split(' · ')[0]
            : facing === 'front'
              ? 'Entry door'
              : name.split(' · ')[0]
        pins.push({
          layer,
          mode: facing,
          position: local(center, sill + h * 0.5),
          title,
          detail: w + ' × ' + h + ' ft',
        })
      }
    }
    // A short paved walk is context only. Stop before any other footprint.
    if (c.order === 0 && dx < -0.999 && !garage) {
      const door = openings.find(
        (e) => e.type === 'door' && !['bilco', 'knee'].includes(String(e.metadata.doorKind)) && used.has(e),
      )
      if (door) {
        const x = door.x,
          y = door.y,
          r = Math.max(1.7, Math.min(3, door.width * 0.63))
        const outline = merge(...cells.filter((v) => v.order === 0).map((v) => v.shape))
        const site = house.group('Site', 'Illustrative entry')
        for (let k = 0; k < 6; k++) {
          const p = rect(x - r, y + k * 2 + 0.05, x + r, y + k * 2 + 1.98)
          if (clip(p, outline).length) break
          site.slab('Stone', p, -0.45, k ? -0.225 : -0.08)
        }
      }
    }
    // A large unobstructed front garage edge can carry an illustrative
    // overhead door. Never overwrite a mapped opening or a party wall.
    if (
      garage &&
      dx < -0.999 &&
      length >= 9 &&
      !openings.length &&
      !garages.has(source.id) &&
      !c.floor.entities.some((e) => e.type === 'door' && e.metadata.hostRectId === source.id && e.width > 7)
    ) {
      const w = length >= 19 ? 16 : Math.min(9, length - 1.5),
        h = Math.min(7, c.top - base - 0.5)
      const l = (length - w) / 2,
        r = l + w,
        hole = rect(l, base, r, base + h)
      if (h > 4 && area(clip(surface, hole)) >= w * h - eps) {
        garages.add(source.id)
        state.assumedBays++
        holes.push(hole)
        trim.push(rect(l - 0.2, base, r + 0.2, base + h + 0.2))
        house.group(layer, 'Assumed overhead door · ' + w + ' × ' + h + ' ft')
        box('Aluminum', l, base, r, base + h, -0.22, -0.14)
        const cols = w > 12 ? 8 : 4
        for (let row = 0; row < 4; row++) {
          const y = base + (row * h) / 4
          box('Frame', l, y + 0.035, r, y + h / 4, -0.15, -0.09)
          for (let col = 0; col < cols; col++) {
            const x = l + (col * w) / cols
            const x2 = x + w / cols
            // Shallow raised borders leave the panel centres recessed.
            for (const q of [x + 0.12, x2 - 0.18])
              box('Frame', q, y + 0.14, q + 0.06, y + h / 4 - 0.12, -0.09, -0.035)
            for (const q of [y + 0.14, y + h / 4 - 0.18])
              box('Frame', x + 0.18, q, x2 - 0.18, q + 0.06, -0.09, -0.035)
          }
        }
        for (const q of [l - 0.2, r]) box('Fascia', q, base, q + 0.2, base + h, -0.17, 0.14)
        box('Fascia', l - 0.2, base + h, r + 0.2, base + h + 0.2, -0.16, 0.14)
        if (conditioned) shell.group(layer, 'Garage door').plate('BoundaryDoor', hole, local)
        if (c.order === 0)
          for (let k = 0; k < 3; k++) {
            house
              .group('Site', 'Illustrative driveway')
              .slab(
                'Stone',
                rect(b[0] + 0.5, b[1] + k * 3 + 0.033, a[0] - 0.5, b[1] + (k + 1) * 3),
                -0.42,
                -0.19,
              )
          }
      }
    }
    const punched = minus(surface, ...holes)
    const between = partition.length ? minus(partition, rect(-1, c.bottom - 1, length + 1, base), ...holes) : []
    if (between.length) {
      const { y, Y } = bounds(between)
      const studs = merge(strips(rect(0, y, length, Y), false, 16 / 12), rect(-1, y, length + 1, y + LUMBER))
      house.group(layer, 'Interior wall')
      for (const d of [-0.37, -BOARD]) house.plate('Drywall', between, (x, h) => local(x, h, d), scale(n, BOARD))
      house.plate('Lumber', clip(between, studs), (x, h) => local(x, h, BOARD - 0.37), scale(n, 0.37 - 2 * BOARD))
    }
    if (conditioned) {
      shell
        .group(layer, key)
        .plate(
          below ? 'ToGround' : role === 'sunroom' ? 'BoundaryGlass' : 'OuterWall',
          minus(boundary, ...holes),
          local,
        )
      for (const part of adjacent)
        shell.group(layer, 'Shared wall').plate(part.m, minus(part.shape, ...holes), local)
    }
    if (!punched.length) continue
    if (role === 'sunroom') {
      const panels = house.group(layer, 'Glazed enclosure')
      panels.plate('Screen', punched, (x, h) => local(x, h, -0.08))
      // Framing terminates at actual mapped windows and doors.
      const framing = (shape: Shape) =>
        panels.plate('Frame', clip(punched, shape), (x, h) => local(x, h, -0.17), scale(n, 0.2))
      const count = Math.min(80, Math.ceil(length / 3.5))
      for (let i = 0; i <= count; i++) {
        const x = (i * length) / count
        framing(rect(x - 0.065, c.bottom, x + 0.065, Math.max(top(a), top(b))))
      }
      for (const h of [base, base + 2.6]) framing(rect(0, h, length, h + 0.105))
      framing(
        polygon([
          [0, top(a) - 0.2],
          [length, top(b) - 0.2],
          [length, top(b)],
          [0, top(a)],
        ]),
      )
      continue
    }
    const wallColor = below ? 'Concrete' : 'Chalk'
    if (framedWall && bay > 0.1) {
      house.group(layer, key).plate(wallColor, punched, (x, h) => local(x, h, -SKIN), scale(n, SKIN), 'Reveal', 'Sheathing')
      // The neighboring wall's siding covers each corner, so everything inside it stops short.
      const core = clip(punched, rect(SKIN, -1e3, length - SKIN, 1e3))
      house.group(layer, 'Interior finish').plate('Drywall', core, (x, h) => local(x, h, -depth), scale(n, BOARD))
      const { y, Y } = bounds(punched)
      const studs = strips(rect(SKIN, y, length - SKIN, Y), false, assembly.spacingIn / 12)
      // Lumber also frames each opening and closes the bottom of the wall.
      const around = holes.map((hole) => {
        const b = bounds(hole)
        return rect(b.x - LUMBER, b.y - LUMBER, b.X + LUMBER, b.Y + LUMBER)
      })
      const lumber = merge(studs, ...around, rect(-1, y, length + 1, y + LUMBER))
      const inside = (x: number, h: number) => local(x, h, -depth + BOARD)
      house.group(layer, framingName(assembly)).plate('Lumber', clip(core, lumber), inside, scale(n, bay))
      const fill = assembly.insulation
      if (fill)
        house
          .group(layer, insulationName(assembly))
          .plate(fill.material, minus(core, lumber), inside, scale(n, Math.max(0.03, Math.min(bay - 0.01, fill.thicknessIn / 12))))
    } else house
      .group(layer, key)
      .plate(
        wallColor,
        punched,
        (x, h) => local(x, h, -depth),
        scale(n, depth),
        below ? 'Concrete' : 'Reveal',
        below ? 'Concrete' : 'Limewash',
      )
    if (below) {
      const lo = bounds(punched).y
      box('Footing', 0, lo - 0.35, length, lo, -depth - 0.22, 0.22)
      continue
    }
    const visible = minus(punched, ...trim, ...adjacent.map((p) => p.shape))
    if (!visible.length) continue
    house.group(layer, 'Exterior trim')
    const vertical = attic || c.order > 0
    courses(visible, vertical, vertical ? 1.04 : 0.54, (l, r) => {
      const w = vertical ? 0.085 : 0.026
      const a = local(...l, 0.012),
        b = local(...r, 0.012)
      if (Math.hypot(...sub(a, b)) > 0.05) house.beam(vertical ? 'Limewash' : 'Reveal', a, b, w, w)
    })
    for (const s of [0.08, length - 0.08]) {
      const corner = clip(visible, rect(s - 0.078, base, s + 0.078, Math.min(top(a), top(b))))
      if (corner.length) house.plate('Fascia', corner, local, scale(n, 0.078))
    }
  }
}
