import {
  area,
  clip,
  contains,
  eps,
  merge,
  minus,
  rect,
  type Plane,
  type Shape,
  type Vector,
  z,
} from './geometry.ts'
import type { Cell } from './plan.ts'
import type { BuildState } from './walls.ts'
import { isStair, stairNames } from '../utils/paths.ts'
import { openSides } from './specialSpaces.ts'

/** Deck cuts are indexed by the actual supporting cell, including split roof facets. */
export class AccessCuts {
  floors = new Map<Cell, Shape>()
  ceilings = new Map<Cell, Shape>()
  add(map: Map<Cell, Shape>, c: Cell, shape: Shape) {
    map.set(c, merge(map.get(c) ?? [], shape))
  }
  deck(c: Cell) {
    return minus(c.shape, this.floors.get(c) ?? [])
  }
  ceiling(c: Cell, shape: Shape) {
    return minus(shape, this.ceilings.get(c) ?? [])
  }
}

export function accessFeatures(state: BuildState, cells: Cell[]) {
  const { house, shell, warnings } = state
  const cuts = new AccessCuts()
  const seen: { shape: Shape; level: number }[] = []
  // A ceiling marker and the corresponding floor marker resolve to one physical assembly.
  const floors = new Set(cells.map((c) => c.floor))
  for (const floor of floors)
    for (const e of floor.entities) {
      if (!isStair(e.type)) continue
      const { x, y, width: w, height: h } = e
      if (w <= 0 || h <= 0) continue
      const here = cells.filter((c) => contains(c.shape, x, y) && !openSides(c.role))
      const host = here.find((c) => c.floor === floor)
      if (!host) {
        warnings.add('An access marker falls outside the mapped building. Check its location.')
        continue
      }
      const horizontal = w > h,
        run = Math.max(w, h),
        width = Math.min(w, h)
      const strip = (a: number, b: number) =>
        horizontal
          ? rect(x - w / 2 + a, y - h / 2, x - w / 2 + b, y + h / 2)
          : rect(x - w / 2, y - h / 2 + a, x + w / 2, y - h / 2 + b)
      if (e.type === 'stairs') {
        const landing = here.find(
          (c) => c.order === host.order + 1 && c.role !== 'attic' && c.role !== 'open',
        )
        const top = landing?.base ?? host.height(x, y) - 0.12
        const n = Math.min(30, Math.max(3, Math.round(run * 1.3)))
        const mesh = house.group(host.layer, stairNames[e.type])
        for (let i = 0; i < n; i++) {
          const dz = top - ((i + 1) * (top - host.base)) / (n + 1)
          const k = e.metadata.reverse ? n - i - 1 : i
          mesh.slab('Oak', strip((k * run) / n, ((k + 1) * run) / n), dz - 0.1, dz)
        }
        if (!landing) continue
      }
      const onAttic = host.role === 'attic'
      const lower = onAttic
        ? (host.room ??
          here.filter((c) => c.order < host.order && c.order >= 0).sort((a, b) => b.order - a.order)[0])
        : host
      const upper = onAttic
        ? host
        : here.filter((c) => c.order > host.order).sort((a, b) => a.order - b.order)[0]
      const plane: Plane = upper?.seat ?? lower?.height ?? (() => host.base)
      const level = plane(x, y)
      const shape = strip(0, run)
      if (seen.some((other) => Math.abs(other.level - level) < 0.3 && area(clip(other.shape, shape)) > eps))
        continue
      const support = lower ?? host
      const below = cells.filter((c) => c.floor === lower?.floor && Math.abs(c.height(x, y) - level) < 0.05)
      const above = cells.filter(
        (c) => c.floor === upper?.floor && Math.abs((c.seat?.(x, y) ?? c.bottom) - level) < 0.05,
      )
      const fits = (parts: Cell[]) => area(minus(shape, ...parts.map((c) => c.shape))) < eps
      if ((lower && !fits(below)) || (upper && !fits(above))) {
        warnings.add(
          'An attic access footprint crosses a ceiling edge or height change. Check its placement.',
        )
        continue
      }
      seen.push({ shape, level })
      for (const c of below) cuts.add(cuts.ceilings, c, shape)
      for (const c of above) cuts.add(cuts.floors, c, shape)
      const name = stairNames[e.type]
      const layer = upper?.layer ?? support.layer
      const at = (u: number, v: number): Vector => [u, v, plane(u, v)]
      // Only replace skin where opposite faces have different conditioning.
      for (const a of below)
        for (const b of above.length ? above : [undefined]) {
          if (a.conditioned === Boolean(b?.conditioned)) continue
          const patch = clip(clip(shape, a.shape), b?.shape ?? shape)
          if (patch.length)
            shell
              .group(a.conditioned ? a.layer : layer, name)
              .plate('Access', patch, at, undefined, 'Access', 'Access', !a.conditioned)
        }
      if (e.type === 'stairs') continue
      const rim = Math.min(0.13, width * 0.1)
      const inset = rect(x - w / 2 + rim, y - h / 2 + rim, x + w / 2 - rim, y + h / 2 - rim)
      const mesh = house.group(layer, name)
      mesh.plate(
        'Oak',
        minus(shape, inset),
        (u, v) => [u, v, plane(u, v) - 0.07],
        z(upper?.role === 'attic' ? 0.56 : upper ? upper.base - level + 0.14 : 0.32),
      )
      const joint = (across: number, along: number, down: number): Vector => {
        const u = horizontal ? x - run / 2 + along : x + across
        const v = horizontal ? y + across : y - run / 2 + along
        return [u, v, plane(u, v) - down]
      }
      if (e.type === 'atticHatch') {
        mesh.plate('Ash', inset, (u, v) => [u, v, plane(u, v) + 0.04], z(0.13), 'Oak', 'Limewash')
        mesh.beam('Brass', joint(-0.22, run * 0.74, -0.02), joint(0.22, run * 0.74, -0.02), 0.06)
      } else {
        // Hinge at the short end. The panel drops with the upper ladder section.
        const rise = Math.max(1, level - (lower?.base ?? level - 8))
        const depth = Math.min(run * 0.72, rise * 0.4)
        const half = Math.min(0.84, (width - 2 * rim) * 0.42)
        const rail = (side: number, t: number) => joint(side, 0.18 + t * depth, t * rise)
        const panel = Math.min(0.87, (run - 2 * rim) / Math.hypot(depth, rise))
        const corner = joint(-width / 2 + rim, 0.02, 0)
        const end = joint(-width / 2 + rim, 0.02 + depth * panel, rise * panel)
        mesh.box(
          'Ash',
          corner,
          horizontal ? [0, width - 2 * rim, 0] : [width - 2 * rim, 0, 0],
          [end[0] - corner[0], end[1] - corner[1], end[2] - corner[2]],
          horizontal ? [-0.085, 0, 0] : [0, -0.085, 0],
        )
        for (const side of [-half, half]) {
          mesh.beam('Aluminum', rail(side, 0), rail(side, 1), 0.088, 0.14)
          mesh.beam(
            'Steel',
            joint(Math.sign(side) * (width / 2 - rim), run * 0.64, 0),
            rail(side, panel * 0.55),
            0.05,
          )
          for (const t of [0, 0.333, 0.666])
            mesh.beam('Steel', rail(side, t), rail(side, t + 0.025), 0.13, 0.16)
        }
        const count = Math.max(3, Math.round(rise / 0.9))
        for (let i = 0; i < count; i++)
          mesh.beam('Aluminum', rail(-half, i / count), rail(half, i / count), 0.22, 0.07)
      }
    }
  return cuts
}
